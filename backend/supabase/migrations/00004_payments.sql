-- ============================================================================
-- Glamoora payments (both sides): provider payout details, travel cost on
-- at-home bookings, and payout records opened when a booking is paid.
--
-- Mirrors src/db/local.ts + src/domain/metrics.ts:
--   * bookings carry service_price / travel_fee / distance_km
--   * payout_accounts  — restricted bank details (owner + admin only)
--   * payouts          — one earnings line per paid booking, 10% platform fee
--   * set_payment_status recreated: mock_paid opens a pending payout,
--     refunded cancels a payout that has not been disbursed
-- ============================================================================

set search_path = public, extensions;

/* ---------- booking price breakdown ---------- */

alter table public.bookings
  add column if not exists service_price numeric(10,2),
  add column if not exists travel_fee    numeric(10,2) not null default 0,
  add column if not exists distance_km   double precision;

/* ---------- enums & tables ---------- */

create type public.payout_status as enum ('pending', 'paid', 'cancelled');

-- Restricted bank details Glamoora pays provider earnings into.
create table public.payout_accounts (
  provider_id         uuid primary key references public.profiles(id) on delete cascade,
  bank_name           text not null check (length(btrim(bank_name)) between 1 and 60),
  account_number      text not null check (account_number ~ '^\d{6,20}$'),
  account_holder_name text not null check (length(btrim(account_holder_name)) between 1 and 80),
  updated_at          timestamptz not null default now()
);

-- One earnings line per paid booking. `booking_id` is unique so a booking can
-- never be paid out twice.
create table public.payouts (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references public.bookings(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  gross       numeric(10,2) not null check (gross >= 0),
  fee         numeric(10,2) not null check (fee >= 0),
  net         numeric(10,2) not null check (net >= 0),
  status      public.payout_status not null default 'pending',
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);

create trigger payouts_touch_updated_at before update on public.payout_accounts
  for each row execute function public.touch_updated_at();

/* ---------- row level security ---------- */

alter table public.payout_accounts enable row level security;
alter table public.payouts         enable row level security;

create policy payout_accounts_read on public.payout_accounts
  for select to authenticated
  using (provider_id = auth.uid() or public.is_admin());

create policy payouts_read on public.payouts
  for select to authenticated
  using (provider_id = auth.uid() or public.is_admin());

-- Writes go through the SECURITY DEFINER functions below only.

/* ---------- payout account management ---------- */

create function public.save_payout_account(
  p_bank_name text,
  p_account_number text,
  p_account_holder_name text
) returns public.payout_accounts
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_digits text;
  v_row public.payout_accounts;
begin
  if public.app_role() <> 'provider' then
    raise exception 'Only the studio owner can manage payout details.';
  end if;

  v_digits := regexp_replace(p_account_number, '[\s-]', '', 'g');
  if length(btrim(p_bank_name)) = 0 or length(btrim(p_bank_name)) > 60 then
    raise exception 'Choose or enter your bank.';
  end if;
  if v_digits !~ '^\d{6,20}$' then
    raise exception 'Enter a valid bank account number (6–20 digits).';
  end if;
  if length(btrim(p_account_holder_name)) = 0 or length(btrim(p_account_holder_name)) > 80 then
    raise exception 'Enter the account holder''s full name.';
  end if;

  insert into public.payout_accounts (provider_id, bank_name, account_number, account_holder_name)
  values (auth.uid(), btrim(p_bank_name), v_digits, btrim(p_account_holder_name))
  on conflict (provider_id) do update
    set bank_name = excluded.bank_name,
        account_number = excluded.account_number,
        account_holder_name = excluded.account_holder_name,
        updated_at = now()
  returning * into v_row;

  perform public.record_event('payout_account_saved', auth.uid()::text, auth.uid());
  return v_row;
end $$;

/* ---------- payout disbursement (admin) ---------- */

create function public.set_payout_status(
  p_payout_id uuid,
  p_status public.payout_status
) returns public.payouts
language plpgsql security definer set search_path = public, extensions as $$
declare
  po public.payouts;
begin
  if not public.is_admin() then
    raise exception 'Only a Glamoora admin can update payouts.';
  end if;
  select * into po from public.payouts where id = p_payout_id;
  if not found then raise exception 'Payout not found'; end if;
  if po.status = 'paid' then raise exception 'This payout was already disbursed.'; end if;
  if po.status = 'cancelled' then raise exception 'This payout was cancelled by a refund.'; end if;
  if p_status <> 'paid' then
    raise exception 'Pending payouts can only be marked as paid.';
  end if;

  update public.payouts set status = 'paid', paid_at = now()
  where id = po.id returning * into po;

  perform public.notify(po.provider_id, 'payout', 'Payout sent',
    'RM ' || to_char(po.net, 'FM999990.00') || ' was transferred to your bank account.');
  perform public.record_event('payout_paid', auth.uid()::text, po.provider_id, po.booking_id,
    jsonb_build_object('net', po.net));
  return po;
end $$;

/* ---------- payment settlement opens payouts ---------- */

-- Recreated with payout handling: paying a booking opens a pending payout
-- (gross minus the 10% platform fee); refunding cancels an undisbursed one.
-- `p_method` is the customer-chosen checkout method (Card, Apple Pay, Google
-- Pay, FPX, DuitNow QR, TNG eWallet, ShopeePay, GrabPay) shown on the booking
-- label. `p_real` is set by the hitpay-webhook function for gateway
-- settlements — a real charge must never be labelled "(mock)".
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
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if not (auth.uid() = b.provider_id or public.is_admin()) then
    raise exception 'Not allowed.';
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
          when 'refunded'  then 'Refunded (mock)'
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

/* ---------- travel cost on at-home bookings ---------- */

-- Shared travel-fee maths (mirrors domain/metrics.ts travelFeeFor):
-- the first surcharge_free_km is free, then every started km is charged.
create function public.travel_fee_for(
  p_dist_km double precision,
  p_free_km numeric,
  p_per_km numeric
) returns numeric
language sql immutable as $$
  select case
    when p_per_km is null or p_per_km <= 0 then 0::numeric
    when p_dist_km <= coalesce(p_free_km, 0) then 0::numeric
    else round(ceil((p_dist_km - coalesce(p_free_km, 0))::numeric) * p_per_km, 2)
  end;
$$;

-- Recreated so at-home bookings price the specialist's travel into the total.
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
    v_addr.label || ' (at-home visit)', 'customer', p_notes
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

-- Recreated with optional visit coordinates so studio-flow at-home services
-- (create_booking with a 'customer'/'both' service) also price travel in.
create or replace function public.create_booking(
  p_service_id uuid,
  p_date date,
  p_start time,
  p_location text default '',
  p_notes text default '',
  p_visit_lat double precision default null,
  p_visit_lng double precision default null
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_svc public.services;
  v_provider public.profiles;
  v_tp public.travel_profiles;
  v_win record;
  v_end time;
  v_dow integer;
  v_dist double precision;
  v_fee numeric(10,2);
  v_booking public.bookings;
begin
  if auth.uid() is null then
    raise exception 'Sign in to book.';
  end if;

  select * into v_svc from public.services where id = p_service_id;
  if not found then raise exception 'Service not found'; end if;
  if not v_svc.active then raise exception 'This service is no longer offered.'; end if;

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

  -- Travel cost applies to at-home services only; studio services ignore it.
  v_fee := 0;
  v_dist := null;
  if v_svc.location_type <> 'provider'
     and p_visit_lat is not null and p_visit_lng is not null then
    select * into v_tp from public.travel_profiles where provider_id = v_svc.provider_id;
    v_dist := public.haversine_km(p_visit_lat, p_visit_lng, v_provider.lat, v_provider.lng);
    v_fee := coalesce(public.travel_fee_for(v_dist, v_tp.surcharge_free_km, v_tp.surcharge_per_km), 0);
  end if;

  insert into public.bookings (
    customer_id, provider_id, service_id, booking_date, start_time, end_time,
    price, service_price, travel_fee, distance_km, location, loc_type, notes
  ) values (
    auth.uid(), v_svc.provider_id, p_service_id, p_date, p_start, v_end,
    round(v_svc.price + v_fee, 2), v_svc.price, v_fee,
    case when v_dist is null then null else round(v_dist::numeric, 1)::double precision end,
    p_location, v_svc.location_type, p_notes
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
