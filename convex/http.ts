import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/signing";

const http = httpRouter();

const OVERDUE_PATH = "/n8n/overdue-loans";
const REMINDER_PATH = "/n8n/reminder-status";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function authorize(request: Request, payload: string): Promise<Response | null> {
  const result = await verify({
    secret: env.N8N_SIGNING_SECRET,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
    payload,
    now: Date.now(),
  });
  if (result.ok) return null;
  console.warn(`Rejected n8n request: ${result.reason}`);
  return json({ error: "unauthorized" }, 401);
}

// n8n's daily workflow reads overdue loans here. A GET has no body, so the
// signature covers the method and path.
http.route({
  path: OVERDUE_PATH,
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const denied = await authorize(request, `GET ${OVERDUE_PATH}`);
    if (denied) return denied;
    const today = new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json({ loans });
  }),
});

// n8n writes each reminder's result back. Idempotent on `reminderKey`.
http.route({
  path: REMINDER_PATH,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    const denied = await authorize(request, raw);
    if (denied) return denied;

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    const { loanId, reminderKey, status } = (body ?? {}) as Record<string, unknown>;
    if (
      typeof loanId !== "string" ||
      typeof reminderKey !== "string" ||
      (status !== "sent" && status !== "failed")
    ) {
      return json({ error: "expected loanId, reminderKey and status" }, 400);
    }
    const result = await ctx.runMutation(internal.automation.recordReminder, { loanId, reminderKey, status });
    return result.ok ? json(result) : json({ error: result.reason }, 404);
  }),
});

export default http;
