/* Customer live visit tracking: one approximate provider position per booking,
   visible only during the 60-minute-before-to-visit-end window. No history. */

create table public.visit_locations (
  booking_id  uuid primary key references public.bookings(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  updated_at  timestamptz not null default now(),
  check (not (lat = 0 and lng = 0))
);

alter table public.visit_locations enable row level security;

create policy visit_locations_read on public.visit_locations
  for select to authenticated
  using (
    updated_at > now() - interval '3 minutes'
    and exists (
      select 1
      from public.bookings b
      where b.id = visit_locations.booking_id
        and b.loc_type = 'customer'
        and b.status = 'confirmed'
        and b.start_time is not null
        and now() >= ((b.booking_date + b.start_time) at time zone 'Asia/Kuala_Lumpur') - interval '60 minutes'
        and now() < (
          case
            when b.end_time is null then
              ((b.booking_date + b.start_time) at time zone 'Asia/Kuala_Lumpur') + interval '1 hour'
            else
              (b.booking_date + b.end_time) at time zone 'Asia/Kuala_Lumpur'
          end
        )
        and (b.customer_id = auth.uid() or b.provider_id = auth.uid() or public.is_admin())
    )
  );

revoke all on table public.visit_locations from public, anon, authenticated;
grant select on table public.visit_locations to authenticated;
grant all on table public.visit_locations to service_role;

create function public.share_visit_location(
  p_booking_id uuid,
  p_lat double precision,
  p_lng double precision
) returns public.visit_locations
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_lat double precision;
  v_lng double precision;
  v_first boolean;
  v_row public.visit_locations;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.provider_id <> auth.uid() then
    raise exception 'Only the assigned specialist can share their location.';
  end if;
  if b.loc_type <> 'customer' then
    raise exception 'Live location applies to at-home bookings only.';
  end if;
  if b.status <> 'confirmed' then
    raise exception 'Live location sharing starts once the booking is confirmed.';
  end if;
  if b.start_time is null
     or now() < ((b.booking_date + b.start_time) at time zone 'Asia/Kuala_Lumpur') - interval '60 minutes'
     or now() >= (
       case
         when b.end_time is null then
           ((b.booking_date + b.start_time) at time zone 'Asia/Kuala_Lumpur') + interval '1 hour'
         else
           (b.booking_date + b.end_time) at time zone 'Asia/Kuala_Lumpur'
       end
     )
  then
    raise exception 'Live location sharing opens one hour before the visit and ends when it finishes.';
  end if;
  if p_lat is null or p_lng is null or p_lat <> p_lat or p_lng <> p_lng
     or abs(p_lat) > 90 or abs(p_lng) > 180 or (p_lat = 0 and p_lng = 0)
  then
    raise exception 'A valid location is required.';
  end if;

  v_lat := round(p_lat::numeric, 3)::double precision;
  v_lng := round(p_lng::numeric, 3)::double precision;
  if v_lat = 0 and v_lng = 0 then
    raise exception 'A valid location is required.';
  end if;

  v_first := not exists (
    select 1 from public.visit_locations where booking_id = p_booking_id
  );

  insert into public.visit_locations (booking_id, provider_id, lat, lng, updated_at)
  values (p_booking_id, b.provider_id, v_lat, v_lng, now())
  on conflict (booking_id) do update
    set provider_id = excluded.provider_id,
        lat = excluded.lat,
        lng = excluded.lng,
        updated_at = now()
  returning * into v_row;

  if v_first then
    perform public.notify(
      b.customer_id,
      'visit_tracking',
      'Live location shared',
      coalesce(nullif((select p.display_name from public.profiles p where p.id = auth.uid()), ''), 'Your specialist')
        || ' is sharing their approximate location for your visit.'
    );
  end if;

  return v_row;
end $$;

create function public.stop_visit_location(p_booking_id uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.provider_id <> auth.uid() then
    raise exception 'Only the assigned specialist can stop sharing their location.';
  end if;
  delete from public.visit_locations where booking_id = p_booking_id;
end $$;

revoke all on function public.share_visit_location(uuid, double precision, double precision) from public, anon, authenticated;
revoke all on function public.stop_visit_location(uuid) from public, anon, authenticated;
grant execute on function public.share_visit_location(uuid, double precision, double precision) to authenticated, service_role;
grant execute on function public.stop_visit_location(uuid) to authenticated, service_role;

do $$
begin
  if exists (
    select 1 from pg_publication
    where pubname = 'supabase_realtime' and not puballtables
  ) then
    alter publication supabase_realtime add table public.visit_locations;
  end if;
exception
  when duplicate_object then null;
end $$;
