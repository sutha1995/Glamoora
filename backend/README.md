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
      hitpay-checkout/     Edge Function: creates HitPay payment requests
      hitpay-webhook/      Edge Function: HitPay confirms payment (HMAC-verified)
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

For a hosted project, run `supabase/seed.sql` in the Dashboard SQL Editor
(service role) if you want the demo accounts. For local dev, `supabase db reset`
runs it.

Verified locally with `supabase db reset` + `verify_rules.sql` (rule functions
run against the local stack, CLI v3 / Postgres 17).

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
| Prep checklist: provider authors, customer ticks | `save_preparation_items` / `toggle_preparation_item` |
| Report dedupe + moderation actions (remove/suspend/reinstate) | `file_report` / `resolve_report` |
| Addresses private to the customer | `customer_addresses` RLS |
| Google sign-up role choice: customer may self-declare provider, never admin; verification stays admin-only | `handle_new_user` + `prevent_profile_elevation` (00006) + `becomeProvider` |
| At-home bookings require parking instructions; providers can advertise a massage chair | `create_booking` (00008) + `profiles.has_massage_chair` |
| Payouts are held until the studio submits a bank account; missing providers are notified | `run_weekly_payout_batch` / `set_payout_status` / `confirm_payout_batch` (00009) |

## How clients call it

- **Reads** — plain `supabase.from('…').select()`; RLS returns only permitted rows.
- **Rule writes** — `supabase.rpc('create_booking', { p_service_id, p_date, p_start, … })`.
  Postgres errors surface with the same message strings the demo UI shows.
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
  `bookings`, `notifs`, `home_visits`, `visit_events` changes to keep the
  client cache fresh.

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
- `hitpay-webhook` has `verify_jwt: false` in `config.jsonc` (HitPay cannot
  send Supabase JWTs); it authenticates via `Hitpay-Signature` instead.
- Settlement is idempotent: a retried webhook on an already-paid booking
  answers 200 and does nothing; `set_payment_status` still guards the
  `unpaid → paid → refunded` machine, so payouts can never be double-created.
- Sandbox testing: HitPay's sandbox simulates the checkout and fires the
  webhook; use sandbox cards/bank list per their docs before going live.

## Notes

- Photos / ID scans are stored as text columns today to match the demo's
  data-URI shape. Before production, move them to Supabase Storage buckets
  (a `service-photos` public bucket and a private `evidence` bucket) and store
  object paths instead — the `MAX_DOC_CHARS`-style size guards already cap input.
- Analytics is client-insertable (`analytics_insert` policy) but readable only
  by admins — same contract as the demo's event log.
- The one visible seam for the app swap remains `glamoora-rn/src/db/index.ts`
  (`EXPO_PUBLIC_BACKEND=supabase`), as documented there.
