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
    migrations/
      00001_schema.sql     enums, tables, indexes, triggers (auth→profile, rating recompute)
      00002_rules.sql      SECURITY DEFINER rule functions (the write path)
      00003_rls.sql        Row Level Security policies + grants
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

## How clients call it

- **Reads** — plain `supabase.from('…').select()`; RLS returns only permitted rows.
- **Rule writes** — `supabase.rpc('create_booking', { p_service_id, p_date, p_start, … })`.
  Postgres errors surface with the same message strings the demo UI shows.
- **Auth** — `auth.sign_up({ email, password, options: { data: { role, name, phone, area, lat, lng } } })`;
  the `on_auth_user_created` trigger creates the profile row automatically.
- **Realtime** (optional, for the sync-cache strategy) — subscribe to
  `bookings`, `notifs`, `home_visits`, `visit_events` changes to keep the
  client cache fresh.

## Notes

- Photos / ID scans are stored as text columns today to match the demo's
  data-URI shape. Before production, move them to Supabase Storage buckets
  (a `service-photos` public bucket and a private `evidence` bucket) and store
  object paths instead — the `MAX_DOC_CHARS`-style size guards already cap input.
- Analytics is client-insertable (`analytics_insert` policy) but readable only
  by admins — same contract as the demo's event log.
- The one visible seam for the app swap remains `glamoora-rn/src/db/index.ts`
  (`EXPO_PUBLIC_BACKEND=supabase`), as documented there.
