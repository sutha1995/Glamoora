# Glamoora backend (Supabase)

Server-enforced port of the marketplace rules from `glamoora-rn/src/db/local.ts`.
The client keeps its synchronous `Repository` seam (`glamoora-rn/src/db/index.ts`)
— a future `supabaseRepository` implementation hydrates a local cache from these
tables and calls the rule functions below; no screen or domain changes.

```
backend/
  supabase/
    config.jsonc           Supabase CLI v3 project config (local DB port 54340)
    seed.sql               demo data (mirrors src/data/seed.ts, password demo123)
    functions/
      _shared/emails.ts    Shared transactional HTML/text templates for send-emails
      hitpay-checkout/     Edge Function: creates HitPay payment requests
      hitpay-webhook/      Edge Function: HitPay confirms payment (HMAC-verified)
      send-emails/         Edge Function: delivers queued email via Resend
    migrations/
      00001_schema.sql     enums, tables, indexes, triggers (auth→profile, rating recompute)
      00002_rules.sql      SECURITY DEFINER rule functions (the write path)
      00003_rls.sql        Row Level Security policies + grants
      00004_payments.sql   payouts, payout accounts, travel fee, gateway settlement
      00005_money_rules.sql  late-cancellation fee, refund requests, weekly payout batches
      00006_oauth_profiles.sql  Google signup defaults + self-declared provider onboarding
      00007_fix_identity_event.sql  fix save_identity_doc record_event arity
      00008_massage_chair_and_parking.sql  provider massage chair + compulsory at-home parking instructions
      00009_payout_bank_enforcement.sql  hold payouts until bank details are submitted; notify providers
      00010_security_hardening.sql  profile RLS, public directory views, input caps, money/function guards
      00011_visit_tracking.sql  live approximate visit location, window/freshness RLS, provider share/stop RPCs
      00012_email_outbox.sql  transactional email queue, reminders, payout statements, delivery RPCs, cron dispatch
      00013_fix_review_application.sql  review_application transition fix
      00014_fix_notification_encoding.sql  notification copy encoding fixes
      00015_payout_cutoff.sql  Friday 12:00 pm MYT payout cut-off
      00016_certification_updates.sql  editable certifications with admin re-check
      00017_account_deletion.sql  in-app account deletion, auth scrub, hidden deleted profiles
  verify_rules.sql         SQL checks: double-booking, ownership guards, payment machine
```

## Deploy

```bash
cd backend
npx supabase login
npx supabase link --project-ref <your-project-ref>      # from app.supabase.com
npx supabase db push                                    # applies migrations
npx supabase db reset                                   # local: migrations + seed
npx supabase start                                      # local stack (Studio on :54323)
```

### Local vs hosted

`supabase db reset` runs `seed.sql` automatically for local dev. **Never run
`seed.sql` against a hosted/production project**: it creates demo accounts with the
public password `demo123`, including an admin. For a hosted project, sign up your
real admin through the app, then promote that account once from Dashboard → SQL
Editor (service role):

```sql
update public.profiles
   set role = 'admin'
 where id = (select id from auth.users where email = 'you@your-domain');
```

Local sign-ups must confirm their email (see `config.jsonc`); open the confirmation
link from Inbucket at `http://127.0.0.1:54324`. Seeded demo logins are pre-confirmed.

### Hosted Auth settings (required before launch)

Dashboard → Authentication → Settings:

- **URL Configuration** — Site URL = production web origin. Redirect URLs must include
  the production origin, `https://glamoora.app/reset-password` (or `https://glamoora.app/**`),
  `glamoora://**` (mobile OAuth + password-reset deep links), and localhost only if you
  still test locally. Remove any stale/deployed preview URLs you do not control.
- **Email branding** — Default Supabase auth emails show "Supabase" as the sender. Under
  Authentication → Emails → SMTP Settings, enable custom SMTP (Resend: host
  `smtp.resend.com`, port `465`, user `resend`, password = `RESEND_API_KEY`, sender email
  = your verified `EMAIL_FROM`, sender name **Glamoora**). Apply the branded reset template
  in `config.jsonc` / `supabase/templates/recovery.html` with `npx supabase config push`
  (or paste it into Authentication → Emails → Templates → Reset Password). Keep
  `{{ .ConfirmationURL }}` so the app's `/reset-password` redirect and
  `glamoora://reset-password` deep link work.
- **Email** — Confirm email **on**; secure password change **on**; minimum password
  length **8** with `letters_digits` (matches the app's `passwordProblem`).
- **Bot protection** — enable Turnstile or hCaptcha and wire the site key into the
  app before exposing public sign-up (local `config.jsonc` leaves captcha unset so
  `supabase start` works without a provider secret).
- **Leaked password protection** — enable if your plan includes it; optional MFA is
  recommended for admin accounts.
- Apply the same settings locally with `npx supabase config push` if you link the
  CLI config to the hosted project.

Migrations through `00011` were verified locally with `supabase db reset` +
`verify_rules.sql` (CLI v3 / Postgres 17). Migration `00012` adds Vault, `pg_net`
and the every-minute Resend dispatcher; smoke-test it after enabling the Vault
secrets and deploying `send-emails`.

## What is enforced where

| Rule (from the demo) | Enforcement |
| --- | --- |
| No double booking, slot re-derived at write time | `create_booking` / `create_home_visit_booking` |
| Booking status machine + ownership (customer cancel-only, provider own bookings) | `set_booking_status`, `set_booking_status_admin` |
| Mock payment machine `unpaid → mock_paid → refunded` | `set_payment_status` |
| Review only own completed booking, once; averages recomputed from full set | `add_review` + `recompute_profile_rating` trigger |
| Honest verification (badge granted by admin only, never self-set) | `set_verification` / `review_application` + `guard_profile` trigger |
| Identity documents restricted to owner + admins (PRD §7) | `id_docs` RLS + `save_identity_doc` |
| Application lifecycle draft → submitted → decision | `save_application_draft` / `submit_application` / `review_application` |
| Travel radius / buffer / lead time for at-home visits | `create_home_visit_booking` + `save_travel_profile` |
| Append-only ordered visit timeline | `append_visit_event` + unique `(booking_id, type)` |
| Live visit tracking: one approximate provider position, visible only from 60 min before to visit end and fresh for 3 min | `visit_locations` RLS + `share_visit_location` / `stop_visit_location` (00011) |
| Prep checklist: provider authors, customer ticks | `save_preparation_items` / `toggle_preparation_item` |
| Report dedupe + moderation actions (remove/suspend/reinstate) | `file_report` / `resolve_report` |
| Addresses private to the customer | `customer_addresses` RLS |
| Google sign-up role choice: customer may self-declare provider, never admin; verification stays admin-only | `handle_new_user` + `prevent_profile_elevation` (00006) + `becomeProvider` |
| At-home bookings require parking instructions; providers can advertise a massage chair | `create_booking` (00008) + `profiles.has_massage_chair` |
| Payouts are held until the studio submits a bank account; missing providers are notified | `run_weekly_payout_batch` / `set_payout_status` / `confirm_payout_batch` (00009) |
| Profile PII is private: users read self, admins, and booking counterparts only; discovery uses the `provider_directory` / `review_authors` views | profiles RLS + views (00010) |
| Input size caps, random hex booking refs, server-side travel area/radius/mobile checks | CHECK constraints + `create_booking` / `create_home_visit_booking` (00010) |
| Real payment/refund flags, payout batches and internal trigger helpers are not callable by clients | `set_payment_status` / `run_weekly_payout_batch` guards + function privilege revokes (00010) |
| Transactional email: one welcome per account, confirmed-booking reminders, one statement per provider per paid batch | `email_outbox` + signup/booking/payout triggers + `send-emails` (00012) |
| In-app account deletion: blocks admins/active bookings/pending payouts or refunds; removes personal data, disables sign-in and keeps pseudonymous financial records | `delete_my_account()` + `profiles.deleted_at` (00017) |

## How clients call it

- **Reads** — plain `supabase.from('…').select()`; RLS returns only permitted rows.
  Public provider discovery reads `provider_directory` (providers only, phone hidden);
  customer names on reviews come from `review_authors`; `profiles` itself is limited to
  the signed-in user, admins, and booking counterparts.
- **Rule writes** — `supabase.rpc('create_booking', { p_service_id, p_date, p_start, … })`.
  Postgres errors surface with the same message strings the demo UI shows.
- **Account deletion** — `delete_my_account()` is callable by an authenticated
  user only, blocks admin accounts and unresolved bookings/payouts/refunds, scrubs
  private rows and the profile, disables the auth user, and hides deleted providers
  from `provider_directory`/`review_authors`. `supabaseRepository.deleteAccount()`
  calls the RPC, clears the local session, and refreshes the cache.
- **Password reset** — `auth.resetPasswordForEmail()` sends the Glamoora-branded recovery
  email with `redirectTo` set to `/reset-password` on web and `glamoora://reset-password`
  on native. The dedicated reset page exchanges the PKCE code, shows the new-password
  form, then calls `auth.updateUser({ password })` while the recovery session is active.
  On success it signs the recovery session out and tells the user to refresh and log in
  again. The local backend returns a hosted-only message.
- **Auth** — `auth.sign_up({ email, password, options: { data: { role, name, phone, area, lat, lng } } })`;
  the `on_auth_user_created` trigger creates the profile row automatically.
  Google OAuth: `auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })`
  with PKCE (web: full redirect, `detectSessionInUrl` exchanges `?code=`; native:
  `expo-web-browser` + `exchangeCodeForSession`). New OAuth profiles get name/area/coords
  defaults from `handle_new_user`. After their first Google sign-in the user picks
  customer or professional; `becomeProvider` updates their own `profiles` row from
  `customer` to `provider`. Migration `00006` clamps signup roles to customer/provider
  and lets `prevent_profile_elevation` allow only that self-upgrade — admin and
  verification stay admin-only. The Supabase provider needs a Google Cloud Web OAuth
  client (redirect URI `<project>.supabase.co/auth/v1/callback`) configured under
  Authentication → Providers → Google, with `http://localhost:8081/**`, `glamoora://**`
  and the deployed web origin allowlisted in URL Configuration.
- **Realtime** (optional, for the sync-cache strategy) — subscribe to
  `bookings`, `notifs`, `home_visits`, `visit_events`, `visit_locations` changes
  to keep the client cache fresh.

## HitPay payments (real gateway)

Collects cards, Apple Pay, Google Pay, FPX, DuitNow QR, TNG eWallet, ShopeePay
and GrabPay through HitPay (docs: https://docs.hitpayapp.com). The secret API
key never ships in the app — the app talks only to the Edge Functions, which
talk to HitPay.

```
App ──POST {bookingId, method}──▶ hitpay-checkout (Edge Function)
        reads the booking price server-side, never trusts the client
      ◀──checkoutUrl / direct_link / qr_code
App ──opens the HitPay checkout (browser / GrabPay, ShopeePay deep link)
HitPay ──POST payment_request.completed──▶ hitpay-webhook (Edge Function)
        verifies Hitpay-Signature (HMAC-SHA256 with the dashboard salt),
        then calls set_payment_status(..., p_real := true), which opens the
        provider payout exactly like the demo's mock payment does
```

### Setup

```bash
cd backend
npx supabase functions deploy hitpay-checkout
npx supabase functions deploy hitpay-webhook

# Secrets (sandbox first):
npx supabase secrets set HITPAY_API_KEY=<key from Dashboard > Settings > API Keys>
npx supabase secrets set HITPAY_SALT=<salt from Dashboard > Developers > API Keys>
npx supabase secrets set HITPAY_ENV=sandbox          # or: production
npx supabase secrets set HITPAY_REDIRECT_URL=https://<your-app-url>/bookings
```

Dashboard side (once): **Developers > Webhook Endpoints > New Webhook** —
point it at `https://<ref>.supabase.co/functions/v1/hitpay-webhook` and
subscribe to the `payment_request.completed` event. Enable the payment
methods you want under Settings > Payment Methods.

App side: set `EXPO_PUBLIC_HITPAY_CHECKOUT_URL=https://<ref>.supabase.co/functions/v1/hitpay-checkout`
(`.env` in `glamoora-rn`). Without it the app stays in honest mock-checkout
mode — the demo runs that way.

### Method mapping

| Glamoora method | HitPay enum (`payment_methods[]`, MY) |
| --- | --- |
| Card / Apple Pay / Google Pay | `card` |
| FPX | `fpx` |
| DuitNow QR | `duitnow` |
| TNG eWallet | `touch_n_go` |
| ShopeePay | `shopee_pay` |
| GrabPay | `grabpay_direct` |

Source of truth: `glamoora-rn/src/payments/methods.ts`; the Edge Functions
mirror it (keep them in sync — a test pins the mapping).

### Rules

- The booking is marked paid **only** by the verified webhook, never by the
  client redirect (HitPay's own guidance).
- `hitpay-checkout` has `verify_jwt: true` and additionally validates the caller's
  GoTrue user token (401 when missing/invalid), then checks booking ownership and
  payable status before creating a HitPay request.
- `hitpay-webhook` has `verify_jwt: false` in `config.jsonc` (HitPay cannot
  send Supabase JWTs); it authenticates via `Hitpay-Signature` (constant-time
  comparison), requires `event_type = payment_request.completed`, `currency = MYR`,
  an amount matching the booking price, and a payable booking status.
- The app sends the user's bearer token and only opens `https` checkout URLs
  (plus the approved `directLinkAppUrl` custom scheme), rejecting other schemes.
- Settlement is idempotent: a retried webhook on an already-paid booking
  answers 200 and does nothing; `set_payment_status` still guards the
  `unpaid → paid → refunded` machine, so payouts can never be double-created.
- Sandbox testing: HitPay's sandbox simulates the checkout and fires the
  webhook; use sandbox cards/bank list per their docs before going live.

## Transactional emails (Resend)

Five server-side transactional emails are queued in `public.email_outbox` in the
same database transaction as the event that triggered them:

| Template | Trigger | Recipient |
| --- | --- | --- |
| `welcome_customer` | Auth signup as customer, or profile created by `handle_new_user` | Account email |
| `welcome_provider` | Provider signup, or a customer upgrading to provider (`profiles.role` change) | Account email |
| `reminder_24h` | Confirmed booking, 24 hours before start (only if still in the future) | Customer |
| `reminder_1h` | Confirmed booking, 1 hour before start (only if still in the future) | Customer |
| `payout_statement` | `confirm_payout_batch()` marks a payout run paid — one per provider, aggregating all their paid lines | Provider |

- `dedupe_key` makes each send idempotent (`welcome_customer:<uid>`,
  `welcome_provider:<uid>`, `reminder_24h:<booking>:<date>T<HHMM>`,
  `reminder_1h:<booking>:<date>T<HHMM>`,
  `payout_statement:<batch>:<provider>`). Re-confirming a booking reschedules
  future reminders; leaving `confirmed` cancels queued reminders. Sent history
  is kept. Manual `set_payout_status` / per-payout status changes never send a
  statement.
- `email_outbox` is service-role-only: RLS is enabled, no client policies,
  table/function privileges are revoked from `public`, `anon`, and
  `authenticated`. Payloads include auth email and payout details.
- `send-emails` is deployed with `verify_jwt: false` because `pg_net` has no
  Supabase user JWT; the function requires and constant-time checks
  `Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}`. It validates
  `RESEND_API_KEY` and `EMAIL_FROM` before claiming rows, claims up to 10 due
  rows atomically, renders HTML + plain text from `_shared/emails.ts`, sends
  sequentially with a stable Resend `Idempotency-Key`, and records
  sent/failed/retry state.
- Retry policy: transient failures requeue with 30s / 60s / 120s / 240s
  backoff (max 5 attempts; `Retry-After` is honoured up to an hour); permanent
  HTTP 4xx errors fail immediately. Abandoned `sending` rows are recovered
  after 10 minutes by `claim_email_outbox()`.
- Styling lives in both `glamoora-rn/src/domain/emails.ts` (local/demo outbox
  and tests) and `functions/_shared/emails.ts` (Edge delivery). Keep the two
  template copies in sync.

### Setup

```bash
cd backend
npx supabase functions deploy send-emails
npx supabase secrets set RESEND_API_KEY=<Resend API key>
npx supabase secrets set EMAIL_FROM="Glamoora <hello@your-verified-domain>"
```

Verify the sending domain in Resend before sending to real users. The free
tier is 3,000 emails/month (100/day); reminder volume will need a paid plan
once the daily cap is reached.

`dispatch_email_outbox()` runs every minute via `pg_cron` and posts to
`<project-url>/functions/v1/send-emails` through `pg_net`. Store the project
URL and service-role key in Supabase Vault (SQL Editor as postgres; never put
the key in the app or SQL files):

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'glamoora_project_url');
select vault.create_secret('<service-role-key>', 'glamoora_service_role_key');
```

Use the same key your Edge Functions receive as `SUPABASE_SERVICE_ROLE_KEY`. On
projects using the newer API keys that is the `sb_secret_…` secret key, not the
legacy `service_role` JWT; a mismatch makes `dispatch_email_outbox()` calls
return `401 Unauthorized`.

Until both secrets exist the dispatcher returns `null` and makes no network
request, so applying the migration without Resend configured is safe.

Local demo mode keeps the same emails as rows in the AsyncStorage/local cache
(`db.emails`, inspectable in tests/snapshots) and never sends real mail. On the
Supabase local stack `seed.sql` clears the outbox at the end of seeding so
fixture accounts and bookings do not generate demo welcome/reminder sends.
To exercise live delivery end-to-end, configure the Vault secrets and use a
real confirmed booking/signup rather than seeded fixtures.

## Notes

- Migration `00010_security_hardening.sql` is the security baseline: tighten
  `profiles` RLS, expose only `provider_directory` and `review_authors` for
  discovery, cap text/photo columns, replace guessable booking refs, lock money
  RPCs to the intended roles, and revoke internal trigger functions from clients.
  Apply it before exposing a hosted project to real users.
- The static site (`website/`) ships `_headers` with CSP (no inline scripts/styles,
  no `unsafe-inline`), HSTS, clickjacking, MIME-sniffing, referrer, permissions and
  COOP/CORP headers; its FormSubmit forms enable `_captcha` and hide the honey pot
  with a CSS class instead of inline styles. Keep inline styles/scripts out of
  `website/*.html` or update the CSP deliberately.
- Native auth tokens are stored with `expo-secure-store` (chunked adapter in
  `glamoora-rn/src/db/secureStore.ts`); web uses the Supabase client default
  (localStorage/PKCE). Both platforms require 8+ character letters+digits passwords
  at sign-up (`passwordProblem`), matching `config.jsonc`.
- Photos / ID scans are stored as text columns today to match the demo's
  data-URI shape. Before production, move them to Supabase Storage buckets
  (a `service-photos` public bucket and a private `evidence` bucket) and store
  object paths instead — the `MAX_DOC_CHARS`-style size guards already cap input.
- Analytics is client-insertable (`analytics_insert` policy) but readable only
  by admins — same contract as the demo's event log.
- The one visible seam for the app swap remains `glamoora-rn/src/db/index.ts`
  (`EXPO_PUBLIC_BACKEND=supabase`), as documented there.
