-- ============================================================================
-- 00010 — security hardening
--
-- 1. Profiles are no longer world-readable. Customers and providers can read
--    their own row, admins can read every row, and booking counterparts can
--    read each other. Anonymous browsing uses two narrow views instead:
--    `provider_directory` (public provider card data, no phone/name) and
--    `review_authors` (only the display name of a customer who left a review).
-- 2. Function grants are reset so only intended RPCs are callable by signed-in
--    users; anon keeps only the three read helpers used by RLS policies.
--    `run_weekly_payout_batch` is admin/scheduler-only.
-- 3. `set_payment_status` only accepts `p_real = true` from the service role
--    (webhook) or an admin, so a provider can never fake a real card payment,
--    and cancelled/rejected/no-show bookings cannot be marked paid.
-- 4. At-home bookings resolve their visit area on the server from
--    `service_areas` (never from client coordinates), require the provider's
--    mobile travel profile, enforce the provider's radius, and take a
--    per-provider/day advisory lock so concurrent requests cannot double-book.
-- 5. Text columns and data-URL columns get length CHECK constraints; booking
--    refs use 6 random bytes (48 bits) instead of 3 (24 bits).
-- ============================================================================

set search_path = public, extensions;

/* ---------- booking counterpart helper (breaks profiles RLS recursion) ---------- */

create or replace function public.is_booking_counterpart(p_profile uuid)
returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select auth.uid() is not null and exists (
    select 1 from public.bookings b
    where (b.customer_id = auth.uid() and b.provider_id = p_profile)
       or (b.provider_id = auth.uid() and b.customer_id = p_profile)
  );
$$;

/* ---------- profiles: self, admin, booking counterpart, or via views ---------- */

drop policy if exists profiles_read on public.profiles;
drop policy if exists profiles_self_read on public.profiles;
drop policy if exists profiles_admin_read on public.profiles;
drop policy if exists profiles_counterpart_read on public.profiles;

create policy profiles_self_read on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy profiles_admin_read on public.profiles
  for select to authenticated
  using (public.is_admin());

create policy profiles_counterpart_read on public.profiles
  for select to authenticated
  using (public.is_booking_counterpart(id));

/* ---------- public directory views ---------- */

create or replace view public.provider_directory
with (security_barrier = true) as
select
  p.id,
  p.role,
  p.display_name,
  p.bio,
  p.addr,
  p.area,
  p.lat,
  p.lng,
  p.radius_km,
  p.verification,
  p.avg,
  p.review_count,
  p.category_ids,
  p.photo,
  p.has_massage_chair,
  ''::text as phone,
  ''::text as name,
  p.created_at
from public.profiles p
where p.role = 'provider';

create or replace view public.review_authors
with (security_barrier = true) as
select distinct p.id as customer_id, p.name
from public.reviews r
join public.profiles p on p.id = r.customer_id;

revoke all on public.provider_directory from public, anon, authenticated;
revoke all on public.review_authors from public, anon, authenticated;
grant select on public.provider_directory to anon, authenticated, service_role;
grant select on public.review_authors to anon, authenticated, service_role;

/* ---------- server-side service areas for at-home pricing ---------- */

create table if not exists public.service_areas (
  name text primary key check (char_length(btrim(name)) between 1 and 120),
  lat  double precision not null,
  lng  double precision not null
);

alter table public.service_areas enable row level security;

drop policy if exists service_areas_read on public.service_areas;
create policy service_areas_read on public.service_areas
  for select to anon, authenticated
  using (true);

revoke all on public.service_areas from public, anon, authenticated;
grant select on public.service_areas to anon, authenticated, service_role;

insert into public.service_areas (name, lat, lng) values
  ('Bukit Bintang, KL', 3.145, 101.71),
  ('KLCC, KL', 3.1579, 101.7117),
  ('Bangsar, KL', 3.136, 101.675),
  ('Mont Kiara, KL', 3.167, 101.652),
  ('Damansara, KL', 3.158, 101.613),
  ('Cheras, KL', 3.0987, 101.74),
  ('Petaling Jaya, SY', 3.125, 101.625),
  ('Subang Jaya, SY', 3.075, 101.587)
on conflict (name) do update set lat = excluded.lat, lng = excluded.lng;

/* ---------- bounded text / image columns ---------- */

alter table public.profiles drop constraint if exists profiles_name_len;
alter table public.profiles add constraint profiles_name_len
  check (char_length(name) <= 120);
alter table public.profiles drop constraint if exists profiles_phone_len;
alter table public.profiles add constraint profiles_phone_len
  check (char_length(phone) <= 40);
alter table public.profiles drop constraint if exists profiles_area_len;
alter table public.profiles add constraint profiles_area_len
  check (char_length(area) <= 120);
alter table public.profiles drop constraint if exists profiles_display_name_len;
alter table public.profiles add constraint profiles_display_name_len
  check (char_length(display_name) <= 120);
alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len
  check (char_length(bio) <= 2000);
alter table public.profiles drop constraint if exists profiles_addr_len;
alter table public.profiles add constraint profiles_addr_len
  check (char_length(addr) <= 300);
alter table public.profiles drop constraint if exists profiles_photo_len;
alter table public.profiles add constraint profiles_photo_len
  check (char_length(photo) <= 600000);
alter table public.profiles drop constraint if exists profiles_category_ids_len;
alter table public.profiles add constraint profiles_category_ids_len
  check (coalesce(cardinality(category_ids), 0) <= 24);

alter table public.services drop constraint if exists services_name_len;
alter table public.services add constraint services_name_len
  check (char_length(name) <= 120);
alter table public.services drop constraint if exists services_description_len;
alter table public.services add constraint services_description_len
  check (char_length(description) <= 2000);
alter table public.services drop constraint if exists services_photo_len;
alter table public.services add constraint services_photo_len
  check (char_length(photo) <= 600000);

alter table public.portfolio drop constraint if exists portfolio_art_len;
alter table public.portfolio add constraint portfolio_art_len
  check (char_length(art) <= 600000);
alter table public.portfolio drop constraint if exists portfolio_grad_len;
alter table public.portfolio add constraint portfolio_grad_len
  check (char_length(grad) <= 40);
alter table public.portfolio drop constraint if exists portfolio_caption_len;
alter table public.portfolio add constraint portfolio_caption_len
  check (char_length(caption) <= 500);
alter table public.portfolio drop constraint if exists portfolio_photo_len;
alter table public.portfolio add constraint portfolio_photo_len
  check (char_length(photo) <= 600000);

alter table public.reviews drop constraint if exists reviews_comment_len;
alter table public.reviews add constraint reviews_comment_len
  check (char_length(comment) <= 4000);

alter table public.id_docs drop constraint if exists id_docs_front_len;
alter table public.id_docs add constraint id_docs_front_len
  check (char_length(front) <= 600000);
alter table public.id_docs drop constraint if exists id_docs_back_len;
alter table public.id_docs add constraint id_docs_back_len
  check (back is null or char_length(back) <= 600000);

/* ---------- payment settlement: real flag is gateway/admin only ---------- */

create or replace function public.set_payment_status(
  p_booking_id uuid,
  p_status public.payment_status,
  p_method text default null,
  p_real boolean default false
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_fee numeric(10,2);
  v_role text;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if not (auth.uid() = b.provider_id or public.is_admin()) then
    raise exception 'Not allowed.';
  end if;

  if p_real then
    v_role := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
    if auth.uid() is not null then
      if not public.is_admin() then
        raise exception 'Only the payment gateway can record a real payment.';
      end if;
    elsif v_role not in ('', 'service_role') then
      raise exception 'Only the payment gateway can record a real payment.';
    end if;
  end if;

  if p_status = 'mock_paid' and b.status in ('cancelled', 'rejected', 'no_show') then
    raise exception 'A % booking cannot be marked as paid.', b.status;
  end if;

  if not (p_status = any (case b.payment_status
    when 'unpaid'    then array['mock_paid'::public.payment_status]
    when 'mock_paid' then array['refunded'::public.payment_status]
    else array[]::public.payment_status[] end)) then
    raise exception 'Cannot move a %s payment to %s.', b.payment_status, p_status;
  end if;

  update public.bookings
    set payment_status = p_status,
        payment = case p_status
          when 'mock_paid' then 'Paid via ' || coalesce(p_method, 'card') || (case when p_real then '' else ' (mock)' end)
          when 'refunded'  then (case when p_real then 'Refunded via HitPay' else 'Refunded (mock)' end)
          else 'Pay after service' end
    where id = b.id returning * into b;

  if p_status = 'mock_paid' and not exists (
    select 1 from public.payouts where booking_id = b.id
  ) then
    v_fee := round(b.price * 0.10, 2);
    insert into public.payouts (booking_id, provider_id, gross, fee, net)
    values (b.id, b.provider_id, b.price, v_fee, round(b.price - v_fee, 2));
    perform public.record_event('payout_created',
      case when p_real then b.provider_id::text else coalesce(auth.uid()::text, 'system') end,
      b.provider_id, b.id,
      jsonb_build_object('method', coalesce(p_method, 'card'), 'net', round(b.price - v_fee, 2)));
  end if;

  if p_status = 'refunded' then
    update public.payouts set status = 'cancelled'
    where booking_id = b.id and status = 'pending';
    perform public.record_event('payout_cancelled', auth.uid()::text, b.provider_id, b.id);
  end if;

  return b;
end $$;

/* ---------- weekly payout batch: admin or scheduler only ---------- */

create or replace function public.run_weekly_payout_batch()
returns public.payout_batches
language plpgsql security definer set search_path = public, extensions as $$
declare
  open_batch public.payout_batches;
  v_pending integer;
  v_count integer;
  v_gross numeric(10,2);
  v_fee numeric(10,2);
  v_net numeric(10,2);
  v_label text;
  v_role text;
  batch public.payout_batches;
begin
  v_role := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
  if not public.is_admin()
     and not (auth.uid() is null and v_role in ('', 'service_role')) then
    raise exception 'Only the Glamoora scheduler or an admin can run payout batches.';
  end if;

  select * into open_batch from public.payout_batches where status = 'open' limit 1;
  if found then return open_batch; end if;

  select count(*) into v_pending
  from public.payouts where status = 'pending' and batch_id is null;
  if v_pending = 0 then
    raise exception 'No pending payouts to sweep.';
  end if;

  -- Notify studios whose pending earnings are held until bank details are added.
  perform public.notify(po.provider_id, 'payout', 'Bank details needed for Friday payout',
    'Add your bank account in Banking & payouts so Glamoora can send your pending earnings.')
  from (
    select distinct p.provider_id
    from public.payouts p
    where p.status = 'pending' and p.batch_id is null
      and not exists (select 1 from public.payout_accounts pa where pa.provider_id = p.provider_id)
  ) po;

  select count(*), coalesce(sum(po.gross),0), coalesce(sum(po.fee),0), coalesce(sum(po.net),0)
    into v_count, v_gross, v_fee, v_net
  from public.payouts po
  where po.status = 'pending' and po.batch_id is null
    and exists (select 1 from public.payout_accounts pa where pa.provider_id = po.provider_id);
  if v_count = 0 then
    return null;
  end if;

  -- Label with the Friday of the current week, Malaysia time.
  v_label := 'Fri ' || to_char((now() at time zone 'Asia/Kuala_Lumpur')::date
              + ((5 - extract(dow from (now() at time zone 'Asia/Kuala_Lumpur'))::int + 7) % 7),
              'DD Mon') || ' · 8:00 pm payout run';

  insert into public.payout_batches (label, count, total_gross, total_fee, total_net)
  values (v_label, v_count, v_gross, v_fee, v_net)
  returning * into batch;

  update public.payouts po set batch_id = batch.id
  where po.status = 'pending' and po.batch_id is null
    and exists (select 1 from public.payout_accounts pa where pa.provider_id = po.provider_id);

  perform public.notify(po.provider_id, 'payout', 'Weekly payout scheduled',
    'RM ' || to_char(po.net, 'FM999990.00') || ' is in the ' || batch.label || ' — paid out after 8:00 pm Friday.')
  from public.payouts po where po.batch_id = batch.id;

  perform public.record_event('payout_batch_created', coalesce(auth.uid()::text, 'system'), null, null,
    jsonb_build_object('count', batch.count, 'total_net', batch.total_net));
  return batch;
end $$;

/* ---------- at-home visit booking: serialise writers for a provider/day ---------- */

create or replace function public.create_home_visit_booking(
  p_service_id uuid,
  p_date date,
  p_start time,
  p_address_id uuid,
  p_notes text default ''
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_svc public.services;
  v_provider public.profiles;
  v_tp public.travel_profiles;
  v_addr public.customer_addresses;
  v_win record;
  v_dow integer;
  v_end time;
  v_dist double precision;
  v_fee numeric(10,2);
  v_booking public.bookings;
begin
  if auth.uid() is null then raise exception 'Sign in to book.'; end if;

  select * into v_svc from public.services where id = p_service_id;
  if not found then raise exception 'Service not found'; end if;
  if not v_svc.active then raise exception 'This service is no longer offered.'; end if;
  if v_svc.location_type = 'provider' then
    raise exception 'This service is only offered at the studio.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_svc.provider_id::text || ':' || p_date::text, 0));

  select * into v_provider from public.profiles where id = v_svc.provider_id;
  if v_provider.verification = 'suspended' then
    raise exception 'This professional is suspended and cannot take bookings.';
  end if;

  select * into v_tp from public.travel_profiles where provider_id = v_svc.provider_id;
  if not found or not v_tp.mobile_enabled then
    raise exception 'This studio does not offer mobile visits.';
  end if;

  select * into v_addr from public.customer_addresses where id = p_address_id;
  if not found or v_addr.customer_id <> auth.uid() then
    raise exception 'Pick one of your saved addresses.';
  end if;

  v_dist := public.haversine_km(v_addr.lat, v_addr.lng, v_provider.lat, v_provider.lng);
  if v_dist > v_tp.radius_km then
    raise exception 'This address is %s km away — outside the %s km service area.',
      round(v_dist::numeric, 1), v_tp.radius_km;
  end if;

  v_dow := extract(dow from p_date)::int;
  select start_time as ws, end_time as we into v_win
    from public.availability
    where provider_id = v_svc.provider_id and day = v_dow and active;
  if not found then raise exception 'That day is closed. Please pick another date.'; end if;

  v_end := p_start + (v_svc.duration || ' minutes')::interval;

  if (extract(epoch from (p_start - v_win.ws)) / 60)::int % 30 <> 0
     or p_start < v_win.ws or v_end > v_win.we then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;

  -- Minimum lead time applies to the hold start, not the arrival (ARD-TRAVEL-02).
  if p_date = current_date then
    if (extract(epoch from (p_start - v_tp.travel_buffer_minutes * interval '1 minute' - localtime)) / 60)::int
       < v_tp.minimum_lead_minutes then
      raise exception 'Book at least %s minutes ahead for at-home visits.', v_tp.minimum_lead_minutes;
    end if;
  end if;

  -- Write-time hold check: the travel buffer is the conflict source of truth.
  if public.break_overlap(v_svc.provider_id, v_dow, p_start, v_end)
     or public.blocked_overlap(v_svc.provider_id, p_date, p_start - v_tp.travel_buffer_minutes * interval '1 minute', v_end + v_tp.travel_buffer_minutes * interval '1 minute')
     or public.holds_overlap(v_svc.provider_id, p_date,
         p_start - v_tp.travel_buffer_minutes * interval '1 minute',
         v_end + v_tp.travel_buffer_minutes * interval '1 minute') then
    raise exception 'The travel window overlaps another appointment or blocked time. Pick an earlier or later slot.';
  end if;

  -- Distance-based travel cost (ARD-TRAVEL-01).
  v_fee := public.travel_fee_for(v_dist, v_tp.surcharge_free_km, v_tp.surcharge_per_km);

  insert into public.bookings (
    customer_id, provider_id, service_id, booking_date, start_time, end_time,
    hold_start, hold_end, price, service_price, travel_fee, distance_km,
    location, loc_type, notes
  ) values (
    auth.uid(), v_svc.provider_id, p_service_id, p_date, p_start, v_end,
    p_start - v_tp.travel_buffer_minutes * interval '1 minute',
    v_end + v_tp.travel_buffer_minutes * interval '1 minute',
    round(v_svc.price + v_fee, 2), v_svc.price, v_fee, round(v_dist::numeric, 1)::double precision,
    v_addr.label || ' (at-home visit)', 'customer', left(coalesce(p_notes, ''), 2000)
  ) returning * into v_booking;

  insert into public.home_visits (
    booking_id, addr_customer, addr_label, addr_line, addr_lat, addr_lng, addr_notes,
    arrival_start, arrival_end
  ) values (
    v_booking.id, auth.uid(), v_addr.label, v_addr.address_line, v_addr.lat, v_addr.lng, v_addr.instructions,
    v_booking.hold_start, p_start
  );

  perform public.notify(v_svc.provider_id, 'booking_new', 'New at-home booking request',
    coalesce((select u.name from public.profiles u where u.id = auth.uid()), 'A customer')
    || ' requested ' || v_svc.name || ' on ' || to_char(p_date, 'YYYY-MM-DD')
    || ', arriving between ' || to_char(v_booking.hold_start, 'HH24:MI') || ' and ' || to_char(p_start, 'HH24:MI') || '.');
  perform public.record_event('booking_created', auth.uid()::text, v_svc.provider_id, v_booking.id,
    jsonb_build_object('price', v_booking.price, 'travelFee', v_fee, 'homeVisit', true));
  perform public.record_event('booking_received', v_svc.provider_id::text, v_svc.provider_id, v_booking.id);

  return v_booking;
end $$;

/* ---------- studio-flow booking: server-priced at-home + serialised writers ---------- */

create or replace function public.create_booking(
  p_service_id uuid,
  p_date date,
  p_start time,
  p_location text default '',
  p_notes text default '',
  p_visit_lat double precision default null,
  p_visit_lng double precision default null,
  p_parking_instructions text default ''
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_svc public.services;
  v_provider public.profiles;
  v_tp public.travel_profiles;
  v_area public.service_areas;
  v_win record;
  v_end time;
  v_dow integer;
  v_dist double precision;
  v_fee numeric(10,2);
  v_booking public.bookings;
  v_parking text;
  v_location text;
  v_at_home boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in to book.';
  end if;

  select * into v_svc from public.services where id = p_service_id;
  if not found then raise exception 'Service not found'; end if;
  if not v_svc.active then raise exception 'This service is no longer offered.'; end if;

  -- One booking writer per provider and day, so two concurrent requests cannot
  -- both pass the overlap check below.
  perform pg_advisory_xact_lock(hashtextextended(v_svc.provider_id::text || ':' || p_date::text, 0));

  select * into v_provider from public.profiles where id = v_svc.provider_id;
  if v_provider.verification = 'suspended' then
    raise exception 'This professional is suspended and cannot take bookings.';
  end if;

  v_dow := extract(dow from p_date)::int;
  select start_time as ws, end_time as we into v_win
    from public.availability
    where provider_id = v_svc.provider_id and day = v_dow and active;
  if not found then
    raise exception 'That day is closed. Please pick another date.';
  end if;

  v_end := p_start + (v_svc.duration || ' minutes')::interval;

  if (extract(epoch from (p_start - v_win.ws)) / 60)::int % 30 <> 0
     or p_start < v_win.ws or v_end > v_win.we then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;

  -- Lead time: 15 minutes from now for same-day bookings (LEAD_TIME_MIN).
  if p_date = current_date
     and (extract(epoch from (p_start - localtime)) / 60)::int < 15 then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;

  if public.break_overlap(v_svc.provider_id, v_dow, p_start, v_end) then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;
  if public.blocked_overlap(v_svc.provider_id, p_date, p_start, v_end) then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;
  if public.holds_overlap(v_svc.provider_id, p_date, p_start, v_end) then
    raise exception 'This slot was just taken. Please pick another time.';
  end if;

  v_location := left(btrim(coalesce(p_location, '')), 300);
  v_at_home := v_svc.location_type = 'customer'
    or (v_svc.location_type = 'both' and (
      (p_visit_lat is not null and p_visit_lng is not null)
      or exists (select 1 from public.service_areas sa where sa.name = v_location)
    ));

  -- Travel cost applies to at-home services only; studio services ignore it.
  v_fee := 0;
  v_dist := null;
  v_parking := '';

  if v_at_home then
    -- At-home bookings must tell the professional where to park.
    v_parking := left(btrim(coalesce(p_parking_instructions, '')), 300);
    if char_length(v_parking) < 3 then
      raise exception 'Please add parking instructions for your at-home appointment.';
    end if;

    -- Resolve the visit area on the server; client-supplied coordinates are
    -- only used to detect the at-home choice for "both" services.
    select * into v_area from public.service_areas where name = v_location;
    if not found then
      raise exception 'Choose a service area for your at-home appointment.';
    end if;
    v_location := v_area.name;

    select * into v_tp from public.travel_profiles where provider_id = v_svc.provider_id;
    if not found or not v_tp.mobile_enabled then
      raise exception 'This studio does not offer mobile visits.';
    end if;

    v_dist := public.haversine_km(v_area.lat, v_area.lng, v_provider.lat, v_provider.lng);
    if v_dist > v_tp.radius_km then
      raise exception 'This area is %s km away — outside the %s km service area.',
        round(v_dist::numeric, 1), v_tp.radius_km;
    end if;
    v_fee := coalesce(public.travel_fee_for(v_dist, v_tp.surcharge_free_km, v_tp.surcharge_per_km), 0);
  end if;

  insert into public.bookings (
    customer_id, provider_id, service_id, booking_date, start_time, end_time,
    price, service_price, travel_fee, distance_km, location, loc_type, notes,
    parking_instructions
  ) values (
    auth.uid(), v_svc.provider_id, p_service_id, p_date, p_start, v_end,
    round(v_svc.price + v_fee, 2), v_svc.price, v_fee,
    case when v_dist is null then null else round(v_dist::numeric, 1)::double precision end,
    v_location, v_svc.location_type, left(coalesce(p_notes, ''), 2000),
    v_parking
  ) returning * into v_booking;

  perform public.notify(
    v_svc.provider_id, 'booking_new', 'New booking request',
    coalesce((select u.name from public.profiles u where u.id = auth.uid()), 'A customer')
    || ' requested ' || v_svc.name || ' on ' || to_char(p_date, 'YYYY-MM-DD') || ' at ' || to_char(p_start, 'HH24:MI') || '.'
  );
  perform public.record_event('booking_created', auth.uid()::text, v_svc.provider_id, v_booking.id,
    jsonb_build_object('price', v_booking.price, 'travelFee', v_fee));
  perform public.record_event('booking_received', v_svc.provider_id::text, v_svc.provider_id, v_booking.id);

  return v_booking;
end $$;

/* ---------- harder-to-guess booking references ---------- */

alter table public.bookings
  alter column ref set default ('GLM-' || upper(encode(gen_random_bytes(6), 'hex')));

/* ---------- signup profile defaults (works even before email confirmation) ---------- */

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_role public.user_role;
  v_name text;
  v_area text;
  v_cats text[] := '{}';
begin
  v_role := case
    when new.raw_user_meta_data ->> 'role' = 'provider' then 'provider'::public.user_role
    else 'customer'::public.user_role
  end;
  v_name := left(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, ''), '@', 1),
    'Glamoora user'
  ), 120);
  v_area := left(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'area'), ''),
    'Bukit Bintang, KL'
  ), 120);

  if jsonb_typeof(new.raw_user_meta_data -> 'category_ids') = 'array' then
    select coalesce(array_agg(x.id order by x.id), '{}') into v_cats
    from (
      select distinct c.id
      from jsonb_array_elements_text(new.raw_user_meta_data -> 'category_ids') as e(id)
      join public.categories c on c.id = e.id
      limit 24
    ) x;
  end if;

  insert into public.profiles (
    id, role, name, phone, area, lat, lng,
    display_name, bio, addr, category_ids
  ) values (
    new.id,
    v_role,
    v_name,
    left(coalesce(new.raw_user_meta_data ->> 'phone', ''), 40),
    v_area,
    coalesce(
      case when new.raw_user_meta_data ->> 'lat' ~ '^-?[0-9]+(\.[0-9]+)?$'
           then (new.raw_user_meta_data ->> 'lat')::double precision end,
      3.145
    ),
    coalesce(
      case when new.raw_user_meta_data ->> 'lng' ~ '^-?[0-9]+(\.[0-9]+)?$'
           then (new.raw_user_meta_data ->> 'lng')::double precision end,
      101.71
    ),
    case when v_role = 'provider'
      then left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), v_name || ' Studio'), 120)
      else '' end,
    case when v_role = 'provider'
      then left(coalesce(new.raw_user_meta_data ->> 'bio', ''), 2000)
      else '' end,
    case when v_role = 'provider'
      then left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'addr'), ''), v_area || ' area, Kuala Lumpur'), 300)
      else '' end,
    case when v_role = 'provider' then v_cats else '{}'::text[] end
  );
  return new;
exception
  when others then
    -- Never block auth signup on profile creation; it can be patched later.
    return new;
end $$;

/* ---------- function privilege hygiene ---------- */

-- Reset every function in public to the default: callable by signed-in users
-- and the service role only. Anon keeps the read helpers used by RLS policies.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;

grant execute on function public.app_role() to anon;
grant execute on function public.is_admin() to anon;
grant execute on function public.haversine_km(double precision, double precision, double precision, double precision) to anon;

-- Internal helpers and trigger functions are never called directly by clients.
revoke execute on function public.record_event(text, text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.recompute_profile_rating() from public, anon, authenticated;
revoke execute on function public.set_default_address() from public, anon, authenticated;
revoke execute on function public.prevent_profile_elevation() from public, anon, authenticated;

-- Definition helpers only called from security-definer RPCs/triggers: clients
-- never need direct access (the overlap helpers would otherwise let a signed-in
-- user probe any studio's booked/blocked times).
revoke execute on function public.holds_overlap(uuid, date, time, time) from public, anon, authenticated;
revoke execute on function public.blocked_overlap(uuid, date, time, time) from public, anon, authenticated;
revoke execute on function public.break_overlap(uuid, integer, time, time) from public, anon, authenticated;
revoke execute on function public.profile_completeness_missing(uuid) from public, anon, authenticated;
revoke execute on function public.travel_fee_for(double precision, numeric, numeric) from public, anon, authenticated;
revoke execute on function public.payout_split(numeric) from public, anon, authenticated;
