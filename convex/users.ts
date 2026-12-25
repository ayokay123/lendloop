import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";
import { action, env, internalMutation, mutation, query } from "./_generated/server";
import { currentUser, requireAdmin } from "./lib/access";
import { fetchClerkProfile, Profile } from "./lib/clerk";

function adminEmails(): string[] {
  return (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0);
}

// Called once after sign-in. The role is decided on the server from the
// user's verified email; the client can never choose it. The email comes from
// the Clerk token when the instance adds it as a claim, otherwise from Clerk's
// API, which is why this is an action and the write is an internal mutation.
export const ensure = action({
  args: {},
  handler: async (ctx): Promise<Id<"users">> => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) throw new ConvexError("Sign in to continue.");
    const fromToken: Profile = {
      name: identity.name ?? identity.nickname ?? null,
      email: identity.email ?? null,
      emailVerified: identity.emailVerified === true,
    };
    const profile = fromToken.email ? fromToken : ((await fetchClerkProfile(identity.subject)) ?? fromToken);
    return await ctx.runMutation(internal.users.upsert, {
      tokenIdentifier: identity.tokenIdentifier,
      name: profile.name ?? undefined,
      email: profile.email ?? undefined,
      emailVerified: profile.emailVerified,
    });
  },
});

export const upsert = internalMutation({
  args: {
    tokenIdentifier: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerified: v.boolean(),
  },
  handler: async (ctx, args) => {
    const email = (args.email ?? "").trim().toLowerCase();
    const name = [args.name, email.split("@")[0]].map((candidate) => candidate?.trim()).find((candidate) => candidate) ?? "Neighbor";
    const shouldBeAdmin = args.emailVerified && email !== "" && adminEmails().includes(email);

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", args.tokenIdentifier))
      .unique();
    if (existing !== null) {
      const role = shouldBeAdmin ? "admin" : existing.role;
      if (existing.name !== name || existing.email !== email || existing.role !== role) {
        await ctx.db.patch("users", existing._id, { name, email, role });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: args.tokenIdentifier,
      name,
      email,
      role: shouldBeAdmin ? "admin" : "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (user === null) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

export const listLenders = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(200);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get("users", args.userId);
    if (target === null) throw new ConvexError("User not found.");
    await ctx.db.patch("users", args.userId, { trustedLender: args.trusted });
    return null;
  },
});
