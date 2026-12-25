import { v } from "convex/values";
import { internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, internalQuery, MutationCtx } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/signing";

export const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [0, 30_000, 120_000, 600_000, 1_800_000];

type LoanEvent = {
  loanId: Id<"loans">;
  type: "loan.requested" | "loan.approved" | "loan.declined" | "loan.cancelled" | "loan.returned";
  recipientId: Id<"users">;
};

// Called inside the mutation that changes a loan, so the event exists if and
// only if the change committed. Delivery happens afterwards, outside it.
export async function enqueueLoanEvent(ctx: MutationCtx, event: LoanEvent): Promise<void> {
  const outboxId = await ctx.db.insert("outbox", { ...event, status: "pending", attempts: 0 });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { outboxId });
}

export const loadDelivery = internalQuery({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("outbox", args.outboxId);
    if (row === null || row.status !== "pending") return null;
    const [loan, recipient] = await Promise.all([
      ctx.db.get("loans", row.loanId),
      ctx.db.get("users", row.recipientId),
    ]);
    if (loan === null || recipient === null) return null;
    // Data minimization: n8n gets only what the notification needs.
    return {
      eventId: row._id,
      type: row.type,
      loanId: loan._id,
      toolName: loan.toolName,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
    };
  },
});

export const recordDelivery = internalMutation({
  args: { outboxId: v.id("outbox"), ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("outbox", args.outboxId);
    if (row === null || row.status !== "pending") return null;
    const attempts = row.attempts + 1;
    if (args.ok) {
      await ctx.db.patch("outbox", row._id, { status: "sent", attempts, lastError: undefined });
      return null;
    }
    if (attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch("outbox", row._id, { status: "failed", attempts, lastError: args.error });
      console.error(`Notification ${row._id} failed after ${attempts} attempts: ${args.error}`);
      return null;
    }
    await ctx.db.patch("outbox", row._id, { attempts, lastError: args.error });
    await ctx.scheduler.runAfter(BACKOFF_MS[attempts] ?? 1_800_000, internal.automation.deliver, {
      outboxId: row._id,
    });
    return null;
  },
});

export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, args) => {
    const event = await ctx.runQuery(internal.automation.loadDelivery, { outboxId: args.outboxId });
    if (event === null) return null;

    const url = env.N8N_WEBHOOK_URL;
    const secret = env.N8N_SIGNING_SECRET;
    let error: string | undefined;
    if (!url || !secret) {
      error = "N8N_WEBHOOK_URL or N8N_SIGNING_SECRET is not set";
    } else {
      // The signed string is sent verbatim as `data`, so the receiver verifies
      // exactly the bytes that were signed. `eventId` lets it deduplicate.
      const data = JSON.stringify(event);
      const timestamp = String(Date.now());
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [TIMESTAMP_HEADER]: timestamp,
            [SIGNATURE_HEADER]: await sign(secret, timestamp, data),
          },
          body: JSON.stringify({ data }),
        });
        if (!response.ok) error = `n8n responded ${response.status}`;
      } catch (e) {
        error = e instanceof Error ? e.message : "request failed";
      }
    }
    await ctx.runMutation(internal.automation.recordDelivery, {
      outboxId: args.outboxId,
      ok: error === undefined,
      error,
    });
    return null;
  },
});

export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", args.today))
      .take(200);
    return await Promise.all(
      loans.map(async (loan) => {
        const borrower = await ctx.db.get("users", loan.borrowerId);
        return {
          loanId: loan._id,
          // One reminder per loan per day: a retried run reuses the same key.
          reminderKey: `${loan._id}:${args.today}`,
          toolName: loan.toolName,
          dueDate: loan.endDate,
          borrowerName: borrower?.name ?? "Neighbor",
          borrowerEmail: borrower?.email ?? "",
        };
      }),
    );
  },
});

export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (loanId === null || !args.reminderKey.startsWith(`${loanId}:`)) {
      return { ok: false as const, reason: "unknown loan" };
    }
    const loan = await ctx.db.get("loans", loanId);
    if (loan === null) return { ok: false as const, reason: "unknown loan" };

    const existing = await ctx.db
      .query("reminders")
      .withIndex("by_key", (q) => q.eq("key", args.reminderKey))
      .unique();
    if (existing !== null) {
      // A retry may upgrade a failed attempt to sent; it never adds a row.
      if (existing.status === "failed" && args.status === "sent") {
        await ctx.db.patch("reminders", existing._id, { status: "sent", receivedAt: Date.now() });
      }
      return { ok: true as const, duplicate: true };
    }
    await ctx.db.insert("reminders", {
      loanId,
      key: args.reminderKey,
      status: args.status,
      receivedAt: Date.now(),
    });
    return { ok: true as const, duplicate: false };
  },
});

