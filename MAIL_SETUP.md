# Mail Setup Guide

How email works in **Anwar Organic** (the Fresh Milk Ordering system), and how to configure it
step by step. This documents the code as it is — every behaviour described below lives in
`src/server/auth/mail.server.ts`, `src/server/mail/*.server.ts` and `src/lib/mail-delivery.ts`.

---

## 1. How mail works at a glance

The app has **three transport options**, tried in this order:

| # | Transport | When used | What you configure |
|---|-----------|-----------|--------------------|
| 1 | **Microsoft Graph** | All four `MS_*` variables are set | Entra ID app with `Mail.Send` permission |
| 2 | **SMTP** | `SMTP_HOST` is set (and Graph is not) | Any SMTP server (365, on-prem Exchange, SendGrid, …) |
| 3 | **Log only** | Nothing is configured | Links are printed to the server log instead of emailed |

There is also a **local test inbox (Mailpit)** that *captures* email instead of delivering it —
used for development so nothing reaches a real mailbox by accident.

Every message — however it is sent — is recorded in the `email_outbox` table with one of four
delivery statuses:

| Status | Meaning |
|--------|---------|
| `sent` | Delivered to the real mail provider |
| `captured` | Caught by the local test inbox (Mailpit), **not** delivered |
| `logged` | No transport configured; the link was printed to the server log |
| `failed` | The mail provider refused or was unreachable |

The app never claims "sent" unless the provider actually accepted the message
(`src/lib/mail-delivery.ts`).

---

## 2. Environment variables

All mail configuration is via environment variables (`.env.local` in development, the deploy
environment in production).

### Core

| Variable | Purpose | Default |
|----------|---------|---------|
| `MAIL_FROM` | The `From:` address on every email | `MS_SENDER_MAILBOX`, then `no-reply@anwargroup.net` |
| `APP_URL` | Base URL used to build links in emails (e.g. `https://agro.a1polymer.net`) | — |
| `MAIL_RATE_PER_MINUTE` | Messages/minute across the whole app | `240` for Graph, `25` for SMTP |
| `REDIS_URL` | Durable queue (`redis://…`). Omit for an in-process queue | — |

### Microsoft Graph (option 1)

| Variable | Purpose |
|----------|---------|
| `MS_TENANT_ID` | Azure AD / Entra tenant id |
| `MS_CLIENT_ID` | App registration client id |
| `MS_CLIENT_SECRET` | App registration client secret |
| `MS_SENDER_MAILBOX` | The mailbox Graph sends as (e.g. `no-reply@anwargroup.net`) |

### SMTP (option 2)

| Variable | Purpose |
|----------|---------|
| `SMTP_HOST` | Host, or a **comma-separated list** of hosts for failover |
| `SMTP_PORT` | Port (default `587`) |
| `SMTP_USER` | Username (leave blank for unauthenticated relay) |
| `SMTP_PASS` | Password |
| `SMTP_SECURE` | `true` = implicit TLS (port 465) |
| `SMTP_REQUIRE_TLS` | `true` = require TLS (STARTTLS on 587) |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `false` = accept a self-signed certificate (internal servers) |
| `SMTP_ANONYMOUS_FALLBACK` | `false` = never relay without credentials |
| `MAIL_CAPTURE` | `true` = the SMTP server is a test inbox (Mailpit), never real |

---

## 3. Step-by-step setup

### Option 0 — Local development (Mailpit, no real email)

Use this while developing. Emails are captured and viewable in a web inbox, and **nothing is
delivered**.

1. Start the test inbox and database:
   ```sh
   docker compose up -d db mailpit
   ```
2. In `.env.local`, set:
   ```env
   SMTP_HOST=localhost
   SMTP_PORT=1025
   MAIL_CAPTURE=true
   ```
3. Restart `npm run dev`.
4. Open the captured inbox at **http://localhost:8025**.

On boot the log will read:
```
[mail] ready: local test inbox at localhost:1025 (not delivered to real mailboxes)
```
Messages recorded in `email_outbox` get status `captured`, and the UI tells you the email was
caught locally rather than delivered.

### Option 1 — Microsoft 365 via Microsoft Graph (recommended for `@anwargroup.net`)

This is the recommended path for production. It is fast (240 messages/min by default) and does not
require SMTP AUTH on the mailbox.

1. In the **Azure portal (Entra ID)** → **App registrations** → **New registration**:
   - Name: `Anwar Organic Mail` (or similar).
   - Accounts in this organizational directory only (single tenant).
2. Note the **Application (client) ID** and the **Directory (tenant) ID**.
3. Under **Certificates & secrets** → **New client secret**, copy the secret value.
4. Under **API permissions** → **Add a permission** → **Microsoft Graph** → **Application
   permissions** → **Mail.Send**, then **Grant admin consent**.
5. Set the environment:
   ```env
   MS_TENANT_ID=<tenant id>
   MS_CLIENT_ID=<client id>
   MS_CLIENT_SECRET=<client secret>
   MS_SENDER_MAILBOX=no-reply@anwargroup.net
   MAIL_FROM=no-reply@anwargroup.net
   ```
6. Restart and check the boot log:
   ```
   [mail] ready: Microsoft Graph as no-reply@anwargroup.net
   ```

> If you see `Graph sendMail failed: 403`, the app lacks the `Mail.Send` **application**
> permission with admin consent, or `MS_SENDER_MAILBOX` is a mailbox the app cannot send as.

### Option 2 — Microsoft 365 SMTP (authenticated SMTP)

Use this when Graph isn't available. It is slower (25/min) because Microsoft throttles SMTP client
submissions to 30/minute per mailbox.

1. On the sending mailbox, enable **Authenticated SMTP** (in the Microsoft 365 admin center,
   mailbox → Mail → Manage email apps → **Authenticated SMTP: ON**).
2. Set:
   ```env
   SMTP_HOST=smtp.office365.com
   SMTP_PORT=587
   SMTP_REQUIRE_TLS=true
   SMTP_USER=no-reply@anwargroup.net
   SMTP_PASS=<app password or mailbox password>
   MAIL_FROM=no-reply@anwargroup.net
   ```
3. Restart and confirm:
   ```
   [mail] ready: SMTP smtp.office365.com:587 from no-reply@anwargroup.net
   ```

### Option 3 — On-premises Exchange / internal SMTP

For an internal relay, including servers with a self-signed certificate.

```env
SMTP_HOST=exchange02.example.internal,exchange01.example.internal
SMTP_PORT=25
SMTP_REQUIRE_TLS=true
SMTP_TLS_REJECT_UNAUTHORIZED=false
SMTP_USER='DOMAIN\user'
SMTP_PASS='password'
MAIL_FROM=mailbox@anwargroup.net
MAIL_CAPTURE=false
```

- `SMTP_HOST` may be a comma-separated list; each message goes out through the **first** server
  that accepts it, so a server that refuses is skipped instead of losing the email.
- Each host is tried **with** `SMTP_USER` first, then **without** (an internal relay connector
  usually wants no credentials and answers `535` to the client-connector ones). Set
  `SMTP_ANONYMOUS_FALLBACK=false` to require authentication and never relay anonymously.
- `SMTP_TLS_REJECT_UNAUTHORIZED=false` accepts a self-signed certificate.
- To discover what a server offers, run:
  ```sh
  node scripts/mail-probe.mjs --hosts exchange02.example.internal --ports 25
  ```

### Option 4 — Any other SMTP provider

Google Workspace (`smtp.gmail.com` + app password), SendGrid, Brevo, etc. — same variables as
option 2, pointing at the provider's host.

---

## 4. How the system automates sending

There are two ways mail goes out, and they are intentionally different.

### A. Transactional email (sent immediately, in the request)

Small, one-off messages use `sendMail(...)` directly and are sent synchronously:

- Super Admin **invitation** (and the bootstrap invitation on first boot)
- **Password reset / setup** links (employee and staff)
- **Order cancellation** receipts
- **Guest order** confirmations

These are recorded in `email_outbox` and sent right away through the configured transport. A mail
outage never undoes the action that triggered the email — `sendMailDetailed` catches failures and
returns a `failed` result instead of throwing.

### B. Bulk email (queued and paced)

Bulk mail — **publishing a batch** to the whole Employee Database, or a **System Admin mailbox
campaign** — is paced and queued, because Microsoft 365 only accepts ~30 SMTP submissions a
minute per mailbox.

The queue lives in `src/server/mail/mail-queue.server.ts`:

- **Queue**: BullMQ on Redis, named `batch-mail`.
- **Pacing**: one message every `MAIL_INTERVAL_MS` (= `ceil(60000 / MAIL_RATE_PER_MINUTE)`), so a
  full directory goes out as a steady trickle, not a burst that trips Exchange's throttle.
- **Shared rate limit**: batch emails and mailbox campaigns use the *same* queue, because the 30/min
  allowance belongs to the mailbox, not to either feature.
- **Retries**: each message gets `MAX_ATTEMPTS` (5) attempts, with exponential backoff (30s → 1m →
  2m), so a temporarily throttled or downed server recovers on its own.
- **Idempotent**: the job id is the database row id, so re-enqueuing the same message is a no-op.
- **Durable**: jobs outlive the process. On boot the app calls `startMailWorker()` and
  `resumePendingPublications()` / `resumePendingCampaigns()`, so a queue left part-sent by a
  restart carries on without anyone opening a page.

#### In-process fallback (no Redis)

If `REDIS_URL` is not set, the same work runs **in-process** at the same pace and with the same
attempt ceiling. It is correct, but a restart stops the send; the next publish (or the next look at
the Publish Records page) resumes it from whatever is still `queued` in the database.

#### Latecomers

When someone is added to the Employee Database *after* a batch is published — by an invitation, a
self-registration, or being switched back on — `mailLatecomers()` queues their booking email for any
still-open batch, so they aren't silently left out. It runs in the background after those events.

#### Resending what finally failed

A message that uses up all 5 attempts stops being picked up. From **Publish Records** (or the
mailbox), a "resend" clears the attempt count and status and queues it again
(`resendFailedPublication` / `resendFailedCampaign`).

#### What triggers the queue

| Action | Code path |
|--------|-----------|
| Publish a batch (status → `Active`) | `setBatchStatus` → `recordPublication` → `enqueuePublication` |
| System Admin sends a mailbox campaign | `mailbox.server.ts` → `enqueueCampaign` |
| New employee added while a batch is open | `mailLatecomers` (called from `app-data.server.ts`, `auth.server.ts`, `registration.server.ts`, `invitations.server.ts`) |
| App restart with pending mail | `resumePendingPublications` / `resumePendingCampaigns` (from `client.server.ts` boot) |

---

## 5. Rate limits (the numbers)

Defined in `src/server/mail/rate.server.ts`.

| Constant | Value | Notes |
|----------|-------|-------|
| `MAIL_RATE_PER_MINUTE` | `240` (Graph) / `25` (SMTP) | Override with `MAIL_RATE_PER_MINUTE` |
| `MAIL_INTERVAL_MS` | `ceil(60000 / rate)` | The gap between messages |
| `SMTP_CEILING_PER_MINUTE` | `min(30, rate)` | Nodemailer's own inner guard |
| `MAX_ATTEMPTS` | `5` | Attempts before an address is given up on |

A refusal matching `421`, `4.4.2`, "submission rate … exceeded", "too many", "rate limit", or
"throttl" is treated as **"not yet"** rather than a failure — the queue waits and retries rather
than trying a different host.

---

## 6. Verifying the setup

1. **On boot**, the app checks the transport and logs one of:
   - `[mail] ready: Microsoft Graph as no-reply@anwargroup.net`
   - `[mail] ready: SMTP smtp.office365.com:587 from no-reply@anwargroup.net`
   - `[mail] ready: local test inbox at localhost:1025 (not delivered to real mailboxes)`
   - `[mail] NOT READY — <reason>` (see troubleshooting below)
2. The **Settings** screen has a "test" action that calls `verifyMailTransport()` and reports the
   live route plus any routes standing by or broken.
3. In development, open the **Mailpit** inbox at http://localhost:8025 to see captured mail.
4. The **Email records** admin screen (and the `email_outbox` table) shows every message with its
   `sent` / `captured` / `logged` / `failed` status.

---

## 7. Troubleshooting

The app translates common failures into short, actionable messages (`friendlyMailError` in
`mail.server.ts`):

| Symptom | Cause | Fix |
|---------|-------|-----|
| `The mail server's TLS certificate isn't trusted (self-signed)` | Internal server cert | `SMTP_TLS_REJECT_UNAUTHORIZED=false` |
| `535` / `EAUTH` / `authentication` | Bad credentials or SMTP AUTH off | Check `SMTP_USER`/`SMTP_PASS`; enable **Authenticated SMTP** on the 365 mailbox |
| `ECONNREFUSED` / `ETIMEDOUT` | Host/port/firewall | Check `SMTP_HOST`, `SMTP_PORT`, firewall |
| `not allowed to send as MAIL_FROM` / `SendAsDenied` | From ≠ auth user | Make `MAIL_FROM` equal `SMTP_USER`, or grant Send As |
| `Graph sendMail failed: 403` | Missing Graph permission | Add **Mail.Send (application)** and grant admin consent |
| `Graph token request failed` | Bad `MS_*` values | Check `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` |
| `421` / `4.4.2` / `submission rate … exceeded` | Too fast | This is auto-handled (queue waits and retries); lower `MAIL_RATE_PER_MINUTE` if it persists |
| `[mail] REDIS_URL is not set — sending in-process` | No durable queue | Optional. Set `REDIS_URL` for a queue that survives restarts |

---

## 8. Quick reference — recommended production config

```env
# Microsoft Graph (recommended)
MS_TENANT_ID=…
MS_CLIENT_ID=…
MS_CLIENT_SECRET=…
MS_SENDER_MAILBOX=no-reply@anwargroup.net

MAIL_FROM=no-reply@anwargroup.net
APP_URL=https://agro.a1polymer.net
REDIS_URL=redis://redis:6379
MAIL_RATE_PER_MINUTE=25
```

With this, batch publishes and mailbox campaigns are queued on Redis and paced, transactional
emails (invitations, resets, receipts) send immediately, and every message is recorded in
`email_outbox`.
