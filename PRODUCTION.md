# What I would change for production

**Auth and roles**
- Move the admin role to Clerk (organization roles or `publicMetadata`) and read it from the JWT, so granting admin is an audited action in one place instead of an environment variable.
- Sync users with a Clerk webhook instead of an on-load `ensure` action that calls Clerk's API, so profile changes and deletions reach Convex.
- Add account deletion that removes or anonymizes the person's rows, and a retention period for old loans, outbox rows and reminders.

**Automations**
- Replace the mock nodes with a real channel and keep retries on them. Report a failed send back to Convex as `failed` so it shows on the loan.
- Send admins a real alert from the error workflow, and add a scheduled Convex check that alerts on outbox rows stuck in `failed`.
- Rotate the signing secret with an overlap window: accept two secrets on both sides for a short time, carry a key id header.
- Verify the signature in an n8n Code node with `crypto.timingSafeEqual`, or put the webhook behind a gateway that verifies it.
- Store n8n's dedupe keys in a durable store shared across workers if n8n runs in queue mode.
- Send reminders in the borrower's time zone and stop after a set number, then notify the owner.

**n8n hosting**
- Run n8n on Postgres with queue mode and a separate worker, behind HTTPS, with the editor not reachable from the internet. Only `/webhook/*` should be public.
- Restrict webhook callers by IP where the host allows it, and rate-limit the endpoint.
- Keep workflows in version control and deploy them through the n8n API or CLI in CI, not by hand.

**Convex**
- Paginate the lists and add a search index for tool names.
- Rate-limit mutations per user (the Convex rate-limiter component).
- Model availability as bookings with date-overlap checks so a tool can be reserved ahead.
- Add a moderation audit log for admin removals and trust changes.

**App**
- Content Security Policy and the standard security headers in `next.config.ts`.
- Error monitoring (Sentry) on the client and for Convex function failures.
- End-to-end tests through a real sign-in using Clerk's testing tokens, and CI running lint, typecheck, tests and build on every pull request.
- Photos for listings, with upload size and type limits.
