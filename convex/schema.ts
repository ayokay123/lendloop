import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const categories = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;

export const conditions = ["like_new", "good", "fair", "worn"] as const;

export const categoryValidator = v.union(...categories.map((c) => v.literal(c)));
export const conditionValidator = v.union(...conditions.map((c) => v.literal(c)));

export const loanStatusValidator = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const eventTypeValidator = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    status: v.union(v.literal("available"), v.literal("on_loan")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_status", ["status"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    toolName: v.string(),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Outbound webhook deliveries to n8n. One row per event, retried until sent
  // or exhausted, so a failed delivery is always visible.
  outbox: defineTable({
    loanId: v.id("loans"),
    type: eventTypeValidator,
    recipientId: v.id("users"),
    status: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed")),
    attempts: v.number(),
    lastError: v.optional(v.string()),
  })
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),

  // Reminder results written back by n8n. `key` makes the write-back idempotent.
  reminders: defineTable({
    loanId: v.id("loans"),
    key: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    receivedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"]),
});
