# SubWatch — Every subscription. Zero surprises.

Built by [VisionQuantech](https://visionquantech.com) — AI agents, apps & tools for small businesses.

See every subscription, total monthly burn, and renewal reminders — **without handing any app your bank credentials.**

## Why it wins
- **Rocket Money** is distrusted (failed cancellations, phantom charges, demands for carrier PINs).
- **Spreadsheets** have no renewal reminders and go stale.
- The trust-first, manual-entry lane is **unowned**. That's SubWatch.

## Features
1. Manual subscription CRUD (name, cost, cycle, renewal date, category, cancel URL, trial flag)
2. Dashboard: monthly/yearly burn, spending-by-category donut, upcoming renewals
3. Renewal timeline with countdown badges (tap a row → cancel page)
4. Reminders: browser notifications (built-in) + daily email digest via worker cron
5. Cancel-link directory: 33 verified direct cancel URLs (Netflix, Spotify, Prime…)
6. "What if I cancel?" simulator — tick boxes, watch burn shrink
7. Price-increase flagging with history

**Currency note:** the display-currency setting only changes the symbol/locale used
to render amounts you entered — SubWatch performs **no currency conversion**
(there are no exchange rates, real or hardcoded, anywhere in the app).

## Run it (zero cost)

**Option A — static only (works right now, no backend):**
```bash
cd ~/workspace/subwatch
python3 -m http.server 8080
# open http://localhost:8080
```
Data stays in the browser (localStorage). Browser reminders work via the Notification API.

**Option B — full backend (Cloudflare Pages + Workers + Supabase + Resend, all free tiers):**
1. Create a Supabase project → run `supabase/schema.sql` in the SQL editor.
2. Create a Resend account → get an API key (free: 3,000 emails/mo).
3. `cd worker && npx wrangler login`
4. `npx wrangler secret put SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `RESEND_API_KEY`, `CRON_SECRET`
5. Optional: set `RESEND_FROM` (wrangler `[vars]` or secret) to a sender identity
   verified in your Resend account, e.g. `SubWatch <reminders@yourdomain.com>`.
   Without it, emails send from `onboarding@resend.dev`, which on Resend's free
   tier only delivers to your own account email.
6. `npx wrangler deploy`
7. Deploy this folder to Cloudflare Pages (project `subwatch`) — or serve statically.
8. Set the reminder email in Settings → the worker cron emails you daily at 09:30 IST.

Email honesty: the worker only counts an email as sent when Resend's API accepts
it (`2xx`). A missing `RESEND_API_KEY`, a Resend rejection, or a network failure
is logged as an error and reported in the cron response
(`{reminded, failed, email_configured}`) — it never pretends an email went out.

## Monetization (built-in tiers)
- **Free:** unlimited tracking, browser reminders, ads slot in footer.
- **Premium ($9/yr):** email reminders, WhatsApp reminders, price-increase alerts.
- **Enterprise:** white-label for accountants / family offices.

## Privacy
No bank login is ever requested — that's the entire point. Static mode uploads nothing. Backend mode stores only what you type, under Supabase Row Level Security (users see only their own rows).

## Legal
SubWatch gives triage-style guidance ("this renews in 3 days"), never financial advice. Cancel URLs are convenience links to the services' own pages.