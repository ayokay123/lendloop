import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

const tool = { name: "Cordless drill", category: "power_tools", condition: "good", description: "18V, two batteries" } as const;

function setup() {
  const t = convexTest(schema, modules);
  const as = (email: string) =>
    t.withIdentity({ tokenIdentifier: `test|${email}`, email, emailVerified: true, name: email.split("@")[0] });
  return { t, as };
}

async function signedUp(as: ReturnType<typeof setup>["as"], email: string) {
  const user = as(email);
  const id = await user.action(api.users.ensure, {});
  return { user, id };
}

describe("roles", () => {
  it("makes a user admin only from the server-side email list", async () => {
    const { as } = setup();
    const admin = await signedUp(as, "admin@example.com");
    const alice = await signedUp(as, "alice@example.com");
    expect((await admin.user.query(api.users.me, {}))?.role).toBe("admin");
    expect((await alice.user.query(api.users.me, {}))?.role).toBe("user");
  });

  it("does not grant admin to an unverified email", async () => {
    const { t } = setup();
    const spoof = t.withIdentity({ tokenIdentifier: "test|spoof", email: "admin@example.com", emailVerified: false });
    await spoof.action(api.users.ensure, {});
    expect((await spoof.query(api.users.me, {}))?.role).toBe("user");
  });

  it("gives a token without name or email claims a plain member row", async () => {
    const { t } = setup();
    const bare = t.withIdentity({ tokenIdentifier: "test|bare" });
    await bare.action(api.users.ensure, {});
    const me = await bare.query(api.users.me, {});
    expect(me?.name).toBe("Neighbor");
    expect(me?.role).toBe("user");
  });

  describe("when the token has no email claim", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    function clerkReturns(status: number, body: unknown) {
      const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
      vi.stubEnv("CLERK_SECRET_KEY", "test-clerk-key");
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    const clerkUser = (email: string, status: string) => ({
      first_name: "Ada",
      last_name: "Admin",
      primary_email_address_id: "idn_1",
      email_addresses: [
        { id: "idn_0", email_address: "other@example.com", verification: { status: "verified" } },
        { id: "idn_1", email_address: email, verification: { status } },
      ],
    });

    it("reads the verified primary email from Clerk and grants admin from it", async () => {
      const { t } = setup();
      const fetchMock = clerkReturns(200, clerkUser("Admin@Example.com", "verified"));
      const user = t.withIdentity({ tokenIdentifier: "test|user_abc123", subject: "user_abc123" });
      await user.action(api.users.ensure, {});
      expect(fetchMock).toHaveBeenCalledWith("https://api.clerk.com/v1/users/user_abc123", {
        headers: { Authorization: "Bearer test-clerk-key" },
      });
      expect(await user.query(api.users.me, {})).toMatchObject({ name: "Ada Admin", role: "admin" });
    });

    it("does not grant admin when Clerk reports the email as unverified", async () => {
      const { t } = setup();
      clerkReturns(200, clerkUser("admin@example.com", "unverified"));
      const user = t.withIdentity({ tokenIdentifier: "test|user_abc123", subject: "user_abc123" });
      await user.action(api.users.ensure, {});
      expect((await user.query(api.users.me, {}))?.role).toBe("user");
    });

    it("still signs the user up as a member when the Clerk lookup fails", async () => {
      const { t } = setup();
      clerkReturns(500, { errors: [] });
      const user = t.withIdentity({ tokenIdentifier: "test|user_abc123", subject: "user_abc123" });
      await user.action(api.users.ensure, {});
      expect(await user.query(api.users.me, {})).toMatchObject({ name: "Neighbor", role: "user" });
    });

    it("never sends a subject that is not a Clerk user id to Clerk", async () => {
      const { t } = setup();
      const fetchMock = clerkReturns(200, clerkUser("admin@example.com", "verified"));
      const user = t.withIdentity({ tokenIdentifier: "test|odd", subject: "../organizations" });
      await user.action(api.users.ensure, {});
      expect(fetchMock).not.toHaveBeenCalled();
      expect((await user.query(api.users.me, {}))?.role).toBe("user");
    });
  });

  it("blocks non-admins from admin functions", async () => {
    const { as } = setup();
    const alice = await signedUp(as, "alice@example.com");
    const bob = await signedUp(as, "bob@example.com");
    await expect(alice.user.query(api.loans.listAll, {})).rejects.toThrow("Admins only");
    await expect(alice.user.query(api.users.listLenders, {})).rejects.toThrow("Admins only");
    await expect(alice.user.mutation(api.users.setTrustedLender, { userId: bob.id, trusted: true })).rejects.toThrow("Admins only");
  });

  it("lets an admin mark a trusted lender", async () => {
    const { as } = setup();
    const admin = await signedUp(as, "admin@example.com");
    const alice = await signedUp(as, "alice@example.com");
    await admin.user.mutation(api.users.setTrustedLender, { userId: alice.id, trusted: true });
    expect((await alice.user.query(api.users.me, {}))?.trustedLender).toBe(true);
  });
});

describe("listings", () => {
  it("shows only name and category to signed-out visitors", async () => {
    const { t, as } = setup();
    const alice = await signedUp(as, "alice@example.com");
    await alice.user.mutation(api.tools.create, tool);
    const rows = await t.query(api.tools.listPublic, {});
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  it("rejects signed-out callers on member functions", async () => {
    const { t } = setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow("Sign in");
    await expect(t.mutation(api.tools.create, tool)).rejects.toThrow("Sign in");
  });

  it("lets only the owner edit, and the owner or an admin delete", async () => {
    const { as } = setup();
    const admin = await signedUp(as, "admin@example.com");
    const alice = await signedUp(as, "alice@example.com");
    const bob = await signedUp(as, "bob@example.com");
    const toolId = await alice.user.mutation(api.tools.create, tool);

    await expect(bob.user.mutation(api.tools.update, { toolId, ...tool, name: "Mine now" })).rejects.toThrow("your own listings");
    await expect(admin.user.mutation(api.tools.update, { toolId, ...tool, name: "Admin edit" })).rejects.toThrow("your own listings");
    await expect(bob.user.mutation(api.tools.remove, { toolId })).rejects.toThrow("your own listings");

    await admin.user.mutation(api.tools.remove, { toolId });
    expect(await alice.user.query(api.tools.mine, {})).toHaveLength(0);
  });
});

describe("loans", () => {
  async function requested() {
    const ctx = setup();
    const alice = await signedUp(ctx.as, "alice@example.com");
    const bob = await signedUp(ctx.as, "bob@example.com");
    const carol = await signedUp(ctx.as, "carol@example.com");
    const toolId = await alice.user.mutation(api.tools.create, tool);
    const start = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const loanId = await bob.user.mutation(api.loans.request, { toolId, startDate: start, endDate: end });
    return { ...ctx, alice, bob, carol, toolId, loanId, start, end };
  }

  it("lets only the owner approve, and marks the tool on loan", async () => {
    const { alice, bob, carol, loanId } = await requested();
    await expect(bob.user.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow("owner");
    await expect(carol.user.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow("owner");
    await alice.user.mutation(api.loans.decide, { loanId, approve: true });
    expect((await alice.user.query(api.tools.mine, {}))[0].status).toBe("on_loan");
  });

  it("keeps a stranger out of someone else's request and loan", async () => {
    const { alice, carol, loanId } = await requested();
    await expect(carol.user.mutation(api.loans.cancel, { loanId })).rejects.toThrow("your own requests");
    await alice.user.mutation(api.loans.decide, { loanId, approve: true });
    await expect(carol.user.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("owner");
    expect(await carol.user.query(api.loans.myRequests, {})).toHaveLength(0);
    expect(await carol.user.query(api.loans.incoming, {})).toHaveLength(0);
  });

  it("frees the tool when the owner marks the loan returned", async () => {
    const { alice, loanId } = await requested();
    await alice.user.mutation(api.loans.decide, { loanId, approve: true });
    await alice.user.mutation(api.loans.markReturned, { loanId });
    expect((await alice.user.query(api.tools.mine, {}))[0].status).toBe("available");
  });

  it("refuses to borrow your own tool or a second approval while on loan", async () => {
    const { alice, bob, carol, toolId, loanId, start, end } = await requested();
    await expect(alice.user.mutation(api.loans.request, { toolId, startDate: start, endDate: end })).rejects.toThrow("own tool");
    const second = await carol.user.mutation(api.loans.request, { toolId, startDate: start, endDate: end });
    await alice.user.mutation(api.loans.decide, { loanId, approve: true });
    await expect(alice.user.mutation(api.loans.decide, { loanId: second, approve: true })).rejects.toThrow("already on loan");
    await expect(bob.user.mutation(api.loans.request, { toolId, startDate: end, endDate: start })).rejects.toThrow("End date");
  });
});

describe("reminder write-back", () => {
  it("lists overdue loans with minimal fields and records each reminder once", async () => {
    const { t, as } = setup();
    const alice = await signedUp(as, "alice@example.com");
    const bob = await signedUp(as, "bob@example.com");
    const toolId = await alice.user.mutation(api.tools.create, tool);
    const loanId = await t.run(async (ctx) =>
      ctx.db.insert("loans", {
        toolId, toolName: tool.name, ownerId: alice.id, borrowerId: bob.id,
        startDate: "2020-01-01", endDate: "2020-01-05", status: "approved",
      }),
    );

    const overdue = await t.query(internal.automation.overdueLoans, { today: "2020-01-10" });
    expect(overdue).toHaveLength(1);
    expect(Object.keys(overdue[0]).sort()).toEqual(["borrowerEmail", "borrowerName", "dueDate", "loanId", "reminderKey", "toolName"]);
    expect(await t.query(internal.automation.overdueLoans, { today: "2020-01-05" })).toHaveLength(0);

    const args = { loanId, reminderKey: overdue[0].reminderKey, status: "sent" as const };
    expect(await t.mutation(internal.automation.recordReminder, args)).toEqual({ ok: true, duplicate: false });
    expect(await t.mutation(internal.automation.recordReminder, args)).toEqual({ ok: true, duplicate: true });
    expect(await t.run((ctx) => ctx.db.query("reminders").take(10))).toHaveLength(1);

    const wrong = await t.mutation(internal.automation.recordReminder, { ...args, reminderKey: "other:2020-01-10" });
    expect(wrong.ok).toBe(false);
  });
});
