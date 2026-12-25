# LendLoop

A neighborhood tool-lending board. Borrow what you need. Lend what you don't.

- **Next.js 16** (App Router) for the UI
- **Clerk** for sign-in
- **Convex** for data, business rules and access control
- **n8n** for notifications and overdue reminders

## Live demo

https://lendloop-lake.vercel.app

Sign in with Google or email. The demo uses a Clerk development instance, so the sign-in page is labelled "Development mode". See [Deployment](#deployment) for what runs where.

## What it does

| Who | Can |
| --- | --- |
| Visitor | See the public page: available tools, name and category only |
| Member | List a tool, edit or delete their own listings, request a tool for a date range, cancel their own pending request, approve or decline requests on their tools, mark a loan returned. Views: All tools (with a category filter and availability), My listings, My requests, Incoming requests |
| Admin | Everything a member can, plus: remove any listing, see all loans, mark a lender as "Trusted Lender" |

Each loan shows its recent automation activity, for example "Overdue reminder sent 2 days ago".

## Architecture

```
Browser ── Clerk session ──▶ Next.js (UI only, no business logic)
   │
   └── Convex client (Clerk JWT) ──▶ Convex queries / mutations
                                        │  every function checks the caller
                                        ▼
                                   outbox table ── scheduled action ──▶ n8n webhook   (signed)
                                                                          │ verify, dedupe, notify
   n8n daily schedule ── GET /n8n/overdue-loans (signed) ──▶ Convex HTTP action
                      ── POST /n8n/reminder-status (signed) ─▶ Convex HTTP action (idempotent)
```

| Path | What lives there |
| --- | --- |
| `convex/schema.ts` | Tables: `users`, `tools`, `loans`, `outbox`, `reminders` |
| `convex/lib/access.ts` | `requireUser`, `requireAdmin` |
| `convex/lib/clerk.ts` | Reads a user's name and verified primary email from Clerk's API |
| `convex/lib/signing.ts` | HMAC sign and verify (Web Crypto, constant-time compare) |
| `convex/users.ts`, `tools.ts`, `loans.ts` | Queries and mutations, with the role rules |
| `convex/automation.ts` | Outbox delivery to n8n with retries; overdue query; reminder write-back |
| `convex/http.ts` | The two signed endpoints n8n calls |
| `src/proxy.ts` | Runs `clerkMiddleware()` so every request has a Clerk session (Next.js 16 name for middleware) |
| `src/app/page.tsx` | Public page |
| `src/app/app/page.tsx` | Signed-in route; calls `auth.protect()`, then renders `src/components/Board.tsx` |
| `n8n/workflows/*.json` | Exported workflows |

## Local setup

Needs Node 22+, pnpm and Docker.

### 1. Install and start Convex

```bash
pnpm install
npx convex dev
```

The first run asks whether to log in or run locally without an account; both work. It writes `NEXT_PUBLIC_CONVEX_URL` to `.env.local`. It will stop with an error until `CLERK_JWT_ISSUER_DOMAIN` is set (next step).

### 2. Clerk

1. Create a Clerk application.
2. In the Clerk dashboard, enable the **Convex** integration (or create a JWT template named `convex`). Copy the **Frontend API URL**.
3. Copy `.env.local.example` to `.env.local` and add `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`.
4. Set the Convex variables (`CLERK_SECRET_KEY` is the same value as in `.env.local`):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com
npx convex env set CLERK_SECRET_KEY sk_test_...
npx convex env set N8N_SIGNING_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop/loan-event
```

### 3. n8n

```bash
cp .env.example .env        # then set N8N_ENCRYPTION_KEY (openssl rand -hex 32)
docker compose up -d
pnpm n8n:setup
```

`pnpm n8n:setup` copies the signing secret from Convex into an n8n credential over stdin, imports the three workflows and publishes them. Open http://localhost:5678 to see them (n8n asks you to create a local owner account on first visit).

To import by hand instead: create a **Crypto** credential named "LendLoop signing secret" with the same value as `N8N_SIGNING_SECRET` in its *Hmac Secret* field, import the files in `n8n/workflows/`, select that credential in each Crypto node, set "LendLoop - Error handler" as the error workflow of the other two, and publish.

### 4. Run

```bash
pnpm dev
```

Open http://localhost:3000. Sign in with an email listed in `ADMIN_EMAILS` to get the admin view.

### Checks

```bash
pnpm test        # Convex role rules, signing, idempotent write-back
pnpm typecheck
pnpm lint
pnpm build
```

## Deployment

| Part | Where | How |
| --- | --- | --- |
| Next.js app | Vercel | `vercel deploy --prod`, with `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` set as project environment variables |
| Convex | Convex cloud, production deployment | `npx convex deploy`, with the Convex variables below set on the production deployment |
| n8n | Fly.io, one always-on machine with a volume | `fly deploy` from `n8n/` (`n8n/fly.toml`, `n8n/Dockerfile`); `N8N_ENCRYPTION_KEY` is a Fly secret |

The hosted n8n uses the same image version and the same exported workflows as local. `n8n/fly-entrypoint.sh` only hands the mounted volume to the unprivileged `node` user before starting n8n. Production has its own `N8N_SIGNING_SECRET`, different from the local one; it is loaded into the hosted n8n credential over stdin, the same way `n8n/setup.sh` does locally.

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex deployment URL (written by `convex dev`) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk public key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server key, used by `src/proxy.ts` and `auth.protect()` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Clerk Frontend API URL; Convex validates JWTs against it |
| `ADMIN_EMAILS` | Convex | Comma-separated emails that get the admin role |
| `CLERK_SECRET_KEY` | Convex | Lets `users.ensure` read the signed-in user's verified email from Clerk's API |
| `N8N_WEBHOOK_URL` | Convex | The n8n webhook Convex posts loan events to |
| `N8N_SIGNING_SECRET` | Convex + n8n credential | Shared HMAC secret |
| `N8N_ENCRYPTION_KEY` | `.env` (compose) | Encrypts n8n's stored credentials |
| `CONVEX_SITE_URL` | `.env` (compose) | Where n8n reaches Convex HTTP actions |

Convex variables are declared and typed in `convex/convex.config.ts`.

## Roles and access control

All rules are enforced inside Convex functions. The UI hides buttons a user cannot use, but hiding is only for clarity; calling a function directly gets the same refusal.

- Identity comes from the Clerk JWT that Convex verifies. No function accepts a user id from the client to decide who the caller is.
- The role is stored on the Convex `users` row and set on the server: a user is an admin only if their **verified** email is in `ADMIN_EMAILS`. The client cannot write the role.
- Clerk's session token carries no email by default, so `users.ensure` (an action) takes the user id from the verified token and asks Clerk's API for that user's primary email and its verification status, then writes the row through an internal mutation. If the token does carry `email` and `email_verified` claims they are used and no call is made. If the lookup fails the person is still signed up, as a member without an email.
- Ownership is checked on every write: `tools.update` is owner only (admins moderate by removing, not by editing other people's text), `tools.remove` is owner or admin, `loans.decide` is the tool owner only, `loans.cancel` is the borrower only, `loans.markReturned` is the owner or an admin.
- `loans.listAll`, `users.listLenders` and `users.setTrustedLender` call `requireAdmin`.
- Borrowing your own tool, approving a tool that is already on loan, date ranges that end before they start or run over 30 days, and duplicate open requests are refused on the server.

`convex/access.test.ts` covers these rules.

## Automations

### Request notification (`n8n/workflows/request-notification.json`)

1. A mutation that creates a request or changes its status inserts an `outbox` row **in the same transaction** and schedules a delivery action. An event cannot be lost between the write and the send, and no event is sent for a write that rolled back.
2. The action signs the payload and posts it to the n8n webhook.
3. n8n recomputes the HMAC with its credential, checks the timestamp is within 5 minutes, and answers 401 otherwise.
4. n8n acknowledges, drops events whose `eventId` it has already handled, and sends the notification (a logged mock node; swap it for email, Slack or Discord).

### Overdue reminders (`n8n/workflows/overdue-reminders.json`)

1. Runs every day at 09:00.
2. `GET /n8n/overdue-loans`, signed. Convex returns approved loans whose end date has passed.
3. One reminder per borrower (logged mock).
4. `POST /n8n/reminder-status`, signed, writes the result back to Convex.

### Error handling

- **Convex to n8n:** up to 5 attempts with backoff (immediately, 30 s, 2 min, 10 min, 30 min). The attempt count and last error are stored on the outbox row. After the last attempt the row is marked `failed`, logged with `console.error`, and shown in red on the loan.
- **Inside n8n:** HTTP and notification nodes retry 3 times. Both workflows name "LendLoop - Error handler" as their error workflow, which builds an alert with the workflow, the failed node, the message and a link to the execution. Failed executions are saved.
- **n8n to Convex:** the write-back is idempotent, so retries are safe.

## Security decisions

- **Signed both ways.** Every request between Convex and n8n carries `x-lendloop-timestamp` and `x-lendloop-signature`, an HMAC-SHA256 over `timestamp.payload`. For the GET the payload is `GET /n8n/overdue-loans`, so a signature for one endpoint is not valid on another. Requests older or newer than 5 minutes are refused, which bounds replay. Comparison is constant-time on the Convex side.
- **What is signed is what is parsed.** Convex sends `{"data":"<json string>"}` and signs that exact string, so n8n never has to re-serialize JSON to check a signature. The write-back signs the exact raw body it sends.
- **Secrets stay out of the repo.** The signing secret lives in Convex environment variables and in an n8n credential (encrypted at rest with `N8N_ENCRYPTION_KEY`). The exported workflow JSON holds only a credential name and id. `.env` files are git-ignored. `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` exists only so workflows can read the non-secret `CONVEX_SITE_URL`.
- **Idempotent write-backs.** Each reminder has a key, `loanId:date`. Convex stores one row per key and answers `duplicate: true` on a repeat, so a retried or re-run workflow cannot double-record. A key that does not match its loan is refused.
- **Fails closed.** If the secret is missing, verification fails and delivery is recorded as an error; nothing is sent unsigned.
- **Uniform errors.** The HTTP endpoints answer `401 unauthorized` without saying which check failed.
- **Input limits.** Arguments are validated with Convex validators; text length, date format and range are checked; every read is bounded.

## Data minimization

- The public query returns `_id`, `name` and `category` only. Descriptions, condition and owners need a sign-in. A test asserts the exact field list.
- Members see an owner's display name and Trusted Lender badge, never their email. Emails appear only in the admin lender list.
- A loan event carries: event id, type, loan id, tool name, the two dates, and the recipient's name and email. Nothing about the other party.
- The overdue endpoint returns: loan id, reminder key, tool name, due date, borrower name and email. No owner data.
- Convex stores name and email from Clerk and nothing else about a person.

## Trade-offs made for the exercise

- Notifications and reminders are logged mock nodes, as the brief allows.
- One tool has one active loan at a time; there is no calendar of future bookings.
- Dates are plain `YYYY-MM-DD` strings compared in UTC.
- Lists are capped (60 to 200 rows) instead of paginated.
- The n8n timestamp-and-signature comparison uses n8n's built-in string comparison, which is not constant-time.

See [PRODUCTION.md](PRODUCTION.md) for what I would change before real users.
