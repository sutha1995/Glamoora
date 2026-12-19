-- ============================================================================
-- Provider massage chair availability + compulsory at-home parking instructions.
--
-- 1. `profiles.has_massage_chair` lets a provider advertise whether their
--    studio has a massage chair.
-- 2. `bookings.parking_instructions` stores the customer's required parking
--    directions for at-home appointments. `create_booking` now requires it
--    whenever the booking happens at the customer's location.
-- ============================================================================

alter table public.profiles
  add column if not exists has_massage_chair boolean not null default false;

alter table public.bookings
  add column if not exists parking_instructions text not null default '';

-- Replace the 7-arg overload with an 8-arg version (the new arg defaults to ''
-- so existing 7-arg studio callers keep working).
drop function if exists public.create_booking(
  uuid, date, time, text, text, double precision, double precision
);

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
  v_win record;
  v_end time;
  v_dow integer;
  v_dist double precision;
  v_fee numeric(10,2);
  v_booking public.bookings;
  v_parking text;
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

  -- At-home bookings must tell the professional where to park.
  v_parking := left(btrim(coalesce(p_parking_instructions, '')), 300);
  if (
    v_svc.location_type = 'customer'
    or (v_svc.location_type = 'both' and p_visit_lat is not null and p_visit_lng is not null)
  ) and length(v_parking) < 3 then
    raise exception 'Please add parking instructions for your at-home appointment.';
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
    price, service_price, travel_fee, distance_km, location, loc_type, notes,
    parking_instructions
  ) values (
    auth.uid(), v_svc.provider_id, p_service_id, p_date, p_start, v_end,
    round(v_svc.price + v_fee, 2), v_svc.price, v_fee,
    case when v_dist is null then null else round(v_dist::numeric, 1)::double precision end,
    p_location, v_svc.location_type, p_notes,
    case when v_svc.location_type = 'provider' then '' else v_parking end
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
