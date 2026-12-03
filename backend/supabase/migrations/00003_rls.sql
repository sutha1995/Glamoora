-- ============================================================================
-- Row Level Security — mirrors the RLS policies of PRD §14.
--
-- Clients get exactly the reads the demo allows; every rule-bearing write
-- goes through the SECURITY DEFINER functions in 00002_rules.sql.
-- ============================================================================

alter table public.categories          enable row level security;
alter table public.profiles            enable row level security;
alter table public.services            enable row level security;
alter table public.portfolio           enable row level security;
alter table public.availability        enable row level security;
alter table public.breaks              enable row level security;
alter table public.blocked_slots       enable row level security;
alter table public.bookings            enable row level security;
alter table public.reviews             enable row level security;
alter table public.favourites          enable row level security;
alter table public.notifs              enable row level security;
alter table public.analytics_events    enable row level security;
alter table public.reports             enable row level security;
alter table public.id_docs             enable row level security;
alter table public.applications        enable row level security;
alter table public.credentials         enable row level security;
alter table public.travel_profiles     enable row level security;
alter table public.customer_addresses  enable row level security;
alter table public.home_visits         enable row level security;
alter table public.visit_events        enable row level security;

/* ---------- public catalogue: readable by everyone ---------- */

create policy categories_read on public.categories
  for select using (true);

create policy categories_admin on public.categories
  for update to authenticated using (public.is_admin());

-- Public marketplace data: everyone can browse profiles (identity documents
-- are a separate restricted table, and auth emails never live here).
create policy profiles_read on public.profiles
  for select using (true);

create policy profiles_self on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create policy services_read on public.services
  for select using (true);

create policy services_owner on public.services
  for all to authenticated
  using ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin())
  with check ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin());

create policy portfolio_read on public.portfolio
  for select using (true);

create policy portfolio_owner on public.portfolio
  for all to authenticated
  using ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin())
  with check ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin());

create policy availability_read on public.availability
  for select using (true);

create policy availability_owner on public.availability
  for all to authenticated
  using ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin())
  with check ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin());

create policy breaks_read on public.breaks
  for select using (true);

create policy breaks_owner on public.breaks
  for all to authenticated
  using ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin())
  with check ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin());

create policy blocked_read on public.blocked_slots
  for select using (true);

create policy blocked_owner on public.blocked_slots
  for delete to authenticated
  using ((provider_id = auth.uid() and public.app_role() = 'provider') or public.is_admin());

/* ---------- bookings: participants + admin read only ----------
   All writes go through the rule functions; no insert/update/delete
   policies means no client can bypass the write-time guards. */

create policy bookings_read on public.bookings
  for select to authenticated
  using (customer_id = auth.uid() or provider_id = auth.uid() or public.is_admin());

create policy reviews_read on public.reviews
  for select using (true);

/* ---------- favourites / notifications: own rows ---------- */

create policy favourites_read on public.favourites
  for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());

create policy notifs_read on public.notifs
  for select to authenticated
  using (user_id = auth.uid());

create policy notifs_update on public.notifs
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

/* ---------- analytics: insert own events, admin reads ---------- */

create policy analytics_insert on public.analytics_events
  for insert to authenticated
  with check (actor_id = auth.uid()::text);

create policy analytics_read on public.analytics_events
  for select to authenticated
  using (public.is_admin());

/* ---------- moderation ---------- */

create policy reports_read on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() or provider_id = auth.uid() or public.is_admin());

/* ---------- restricted evidence: owner + reviewing admins (PRD §7) ---------- */

create policy id_docs_read on public.id_docs
  for select to authenticated
  using (provider_id = auth.uid() or public.is_admin());

create policy applications_read on public.applications
  for select to authenticated
  using (provider_id = auth.uid() or public.is_admin());

create policy credentials_read on public.credentials
  for select to authenticated
  using (
    exists (
      select 1 from public.applications ap
      where ap.id = credentials.application_id
        and (ap.provider_id = auth.uid() or public.is_admin())
    )
  );

/* ---------- travel profile: public read (provider card), function writes ---------- */

create policy travel_read on public.travel_profiles
  for select using (true);

/* ---------- customer addresses: strictly private (ARD-CUST-03) ---------- */

create policy addresses_read on public.customer_addresses
  for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());

create policy addresses_owner on public.customer_addresses
  for all to authenticated
  using (customer_id = auth.uid() and public.app_role() = 'customer')
  with check (customer_id = auth.uid() and public.app_role() = 'customer');

/* ---------- home visits & visit events: participants + admin ---------- */

create policy visits_read on public.home_visits
  for select to authenticated
  using (
    addr_customer = auth.uid()
    or exists (
      select 1 from public.bookings b
      where b.id = home_visits.booking_id
        and (b.provider_id = auth.uid() or public.is_admin())
    )
  );

create policy visit_events_read on public.visit_events
  for select to authenticated
  using (
    exists (
      select 1 from public.bookings b
      where b.id = visit_events.booking_id
        and (b.customer_id = auth.uid() or b.provider_id = auth.uid() or public.is_admin())
    )
  );

/* ============================= grants ============================= */

-- Rule functions are for authenticated callers only; the read helpers are
-- usable by policies for every role.
grant execute on function public.app_role() to public;
grant execute on function public.is_admin() to public;
grant execute on function public.haversine_km(double precision, double precision, double precision, double precision) to public;
grant execute on all functions in schema public to authenticated;
revoke execute on all functions in schema public from anon;
-- Internal helpers used by other definer functions — never callable directly.
revoke execute on function public.record_event(text, text, uuid, uuid, jsonb) from authenticated, anon;
revoke execute on function public.notify(uuid, text, text, text) from authenticated, anon;
grant execute on function public.app_role() to anon;
grant execute on function public.is_admin() to anon;
grant execute on function public.haversine_km(double precision, double precision, double precision, double precision) to anon;
