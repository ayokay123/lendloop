import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { mutation, query, QueryCtx } from "./_generated/server";
import { isAdmin, requireAdmin, requireUser } from "./lib/access";
import { enqueueLoanEvent } from "./automation";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LOAN_DAYS = 30;
const PAGE = 100;

function parseDate(value: string, label: string): number {
  if (!DATE.test(value)) throw new ConvexError(`${label} must be a date (YYYY-MM-DD).`);
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new ConvexError(`${label} is not a real date.`);
  }
  return ms;
}

async function activityFor(ctx: QueryCtx, loanId: Id<"loans">) {
  const [deliveries, reminders] = await Promise.all([
    ctx.db.query("outbox").withIndex("by_loan", (q) => q.eq("loanId", loanId)).order("desc").take(3),
    ctx.db.query("reminders").withIndex("by_loan", (q) => q.eq("loanId", loanId)).order("desc").take(3),
  ]);
  return [
    ...deliveries.map((d) => ({ kind: "notification" as const, label: d.type, status: d.status, at: d._creationTime })),
    ...reminders.map((r) => ({ kind: "reminder" as const, label: "overdue reminder", status: r.status, at: r.receivedAt })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 4);
}

async function present(ctx: QueryCtx, loans: Doc<"loans">[]) {
  return await Promise.all(
    loans.map(async (loan) => {
      const [owner, borrower, activity] = await Promise.all([
        ctx.db.get("users", loan.ownerId),
        ctx.db.get("users", loan.borrowerId),
        activityFor(ctx, loan._id),
      ]);
      return {
        _id: loan._id,
        toolName: loan.toolName,
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        ownerName: owner?.name ?? "Unknown",
        borrowerName: borrower?.name ?? "Unknown",
        activity,
      };
    }),
  );
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const start = parseDate(args.startDate, "Start date");
    const end = parseDate(args.endDate, "End date");
    if (end < start) throw new ConvexError("End date must be on or after the start date.");
    if ((end - start) / 86_400_000 > MAX_LOAN_DAYS) {
      throw new ConvexError(`A loan can be at most ${MAX_LOAN_DAYS} days.`);
    }
    const today = new Date().toISOString().slice(0, 10);
    if (args.startDate < today) throw new ConvexError("Start date cannot be in the past.");

    const tool = await ctx.db.get("tools", args.toolId);
    if (tool === null) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) throw new ConvexError("You cannot borrow your own tool.");

    const open = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
      .take(100);
    if (open.some((l) => l.borrowerId === user._id)) {
      throw new ConvexError("You already have an open request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      toolName: tool.name,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
    });
    await enqueueLoanEvent(ctx, { loanId, type: "loan.requested", recipientId: tool.ownerId });
    return loanId;
  },
});

// Only the tool's owner decides on a request.
export const decide = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get("loans", args.loanId);
    if (loan === null) throw new ConvexError("Request not found.");
    if (loan.ownerId !== user._id) throw new ConvexError("Only the tool's owner can decide on this request.");
    if (loan.status !== "requested") throw new ConvexError("This request has already been handled.");

    if (!args.approve) {
      await ctx.db.patch("loans", loan._id, { status: "declined" });
      await enqueueLoanEvent(ctx, { loanId: loan._id, type: "loan.declined", recipientId: loan.borrowerId });
      return null;
    }
    const tool = await ctx.db.get("tools", loan.toolId);
    if (tool === null) throw new ConvexError("Tool not found.");
    if (tool.status === "on_loan") throw new ConvexError("This tool is already on loan.");
    await ctx.db.patch("loans", loan._id, { status: "approved" });
    await ctx.db.patch("tools", tool._id, { status: "on_loan" });
    await enqueueLoanEvent(ctx, { loanId: loan._id, type: "loan.approved", recipientId: loan.borrowerId });
    return null;
  },
});

// Only the borrower withdraws their own pending request.
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get("loans", args.loanId);
    if (loan === null) throw new ConvexError("Request not found.");
    if (loan.borrowerId !== user._id) throw new ConvexError("You can only cancel your own requests.");
    if (loan.status !== "requested") throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch("loans", loan._id, { status: "cancelled" });
    await enqueueLoanEvent(ctx, { loanId: loan._id, type: "loan.cancelled", recipientId: loan.ownerId });
    return null;
  },
});

// The owner confirms the tool came back; an admin can do it for any loan.
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get("loans", args.loanId);
    if (loan === null) throw new ConvexError("Loan not found.");
    if (loan.ownerId !== user._id && !isAdmin(user)) {
      throw new ConvexError("Only the tool's owner can mark this loan as returned.");
    }
    if (loan.status !== "approved") throw new ConvexError("Only active loans can be marked as returned.");
    await ctx.db.patch("loans", loan._id, { status: "returned" });
    const tool = await ctx.db.get("tools", loan.toolId);
    if (tool !== null) await ctx.db.patch("tools", tool._id, { status: "available" });
    await enqueueLoanEvent(ctx, { loanId: loan._id, type: "loan.returned", recipientId: loan.borrowerId });
    return null;
  },
});

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(PAGE);
    return await present(ctx, loans);
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(PAGE);
    return await present(ctx, loans);
  },
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(PAGE);
    return await present(ctx, loans);
  },
});
