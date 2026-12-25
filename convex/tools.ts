import { ConvexError, v } from "convex/values";
import { Doc } from "./_generated/dataModel";
import { mutation, query, QueryCtx } from "./_generated/server";
import { isAdmin, requireUser } from "./lib/access";
import { categoryValidator, conditionValidator } from "./schema";
import { enqueueLoanEvent } from "./automation";

const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;
const PAGE = 200;

function cleanText(value: string, max: number, label: string): string {
  const text = value.trim();
  if (text.length === 0) throw new ConvexError(`${label} is required.`);
  if (text.length > max) throw new ConvexError(`${label} must be at most ${max} characters.`);
  return text;
}

// Public page: name and category only. No owner, description or ids of people.
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "available"))
      .order("desc")
      .take(60);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

async function withOwner(ctx: QueryCtx, tools: Doc<"tools">[], viewerId: Doc<"users">["_id"]) {
  const ownerIds = [...new Set(tools.map((t) => t.ownerId))];
  const owners = await Promise.all(ownerIds.map((id) => ctx.db.get("users", id)));
  const byId = new Map(ownerIds.map((id, i) => [id, owners[i]]));
  return tools.map((t) => {
    const owner = byId.get(t.ownerId);
    return {
      _id: t._id,
      name: t.name,
      category: t.category,
      condition: t.condition,
      description: t.description,
      status: t.status,
      ownerName: owner?.name ?? "Unknown",
      ownerTrusted: owner?.trustedLender ?? false,
      mine: t.ownerId === viewerId,
    };
  });
}

export const list = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const category = args.category;
    const tools =
      category === undefined
        ? await ctx.db.query("tools").order("desc").take(PAGE)
        : await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", category))
            .order("desc")
            .take(PAGE);
    return await withOwner(ctx, tools, user._id);
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(PAGE);
    return await withOwner(ctx, tools, user._id);
  },
});

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name: cleanText(args.name, MAX_NAME, "Name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, MAX_DESCRIPTION, "Description"),
      status: "available",
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get("tools", args.toolId);
    if (tool === null) throw new ConvexError("Tool not found.");
    if (tool.ownerId !== user._id) throw new ConvexError("You can only edit your own listings.");
    await ctx.db.patch("tools", args.toolId, {
      name: cleanText(args.name, MAX_NAME, "Name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, MAX_DESCRIPTION, "Description"),
    });
    return null;
  },
});

// Owners remove their own listings; admins can remove any.
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get("tools", args.toolId);
    if (tool === null) throw new ConvexError("Tool not found.");
    if (tool.ownerId !== user._id && !isAdmin(user)) {
      throw new ConvexError("You can only delete your own listings.");
    }
    if (tool.status === "on_loan") {
      throw new ConvexError("Mark the current loan as returned before removing this tool.");
    }
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
      .take(100);
    for (const loan of pending) {
      await ctx.db.patch("loans", loan._id, { status: "cancelled" });
      await enqueueLoanEvent(ctx, { loanId: loan._id, type: "loan.cancelled", recipientId: loan.borrowerId });
    }
    await ctx.db.delete("tools", tool._id);
    return null;
  },
});
