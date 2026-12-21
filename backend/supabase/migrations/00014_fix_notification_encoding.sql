-- ============================================================================
-- Repair mojibake in user-facing function strings.
--
-- Early migrations stored UTF-8 punctuation as Windows-1252 mojibake (for
-- example "âœ“" instead of a check mark and "â€”" instead of an em dash).
-- Recreate the affected functions with Unicode escapes and repair any
-- notifications that were already written.
-- ============================================================================

create or replace function public.add_review(
  p_booking_id uuid,
  p_rating integer,
  p_comment text default ''
) returns public.reviews
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_review public.reviews;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.customer_id <> auth.uid() then
    raise exception 'You can only review your own completed booking.';
  end if;
  if b.status <> 'completed' then
    raise exception 'Only completed bookings can be reviewed';
  end if;
  if exists (select 1 from public.reviews where booking_id = b.id) then
    raise exception 'You already reviewed this booking';
  end if;
  if p_rating < 1 or p_rating > 5 then
    raise exception 'Pick a rating from 1 to 5 stars.';
  end if;

  insert into public.reviews (booking_id, customer_id, provider_id, rating, comment)
  values (b.id, b.customer_id, b.provider_id, p_rating, left(trim(p_comment), 600))
  returning * into v_review;

  -- profiles.avg / review_count updated by the recompute trigger.
  perform public.notify(b.provider_id, 'review', U&'New review \2605 ' || p_rating,
    coalesce((select u.name from public.profiles u where u.id = b.customer_id), 'A customer')
    || ' left you a ' || p_rating || '-star review.');
  perform public.record_event('review_submitted', b.customer_id::text, b.provider_id, b.id,
    jsonb_build_object('rating', p_rating));
  return v_review;
end $$;

create or replace function public.add_blocked_slot(
  p_block_date date,
  p_start time,
  p_end time,
  p_reason text default ''
) returns public.blocked_slots
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_row public.blocked_slots;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_end <= p_start then
    raise exception 'End time must be after the start time.';
  end if;
  if public.holds_overlap(auth.uid(), p_block_date, p_start, p_end) then
    raise exception 'That time overlaps an existing booking - it stays reserved.';
  end if;
  insert into public.blocked_slots (provider_id, block_date, start_time, end_time, reason)
    values (auth.uid(), p_block_date, p_start, p_end, coalesce(nullif(trim(p_reason), ''), 'Blocked'))
    returning * into v_row;
  return v_row;
end $$;

create or replace function public.set_verification(
  p_provider_id uuid,
  p_status public.verification_status
) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then
    raise exception 'Only a Glamoora admin can change verification.';
  end if;
  update public.profiles set verification = p_status where id = p_provider_id;
  perform public.notify(p_provider_id, 'verification',
    case p_status
      when 'verified'  then U&'You are verified \2713'
      when 'suspended' then 'Account suspended'
      else 'Verification update' end,
    case p_status
      when 'verified'  then U&'Glamoora reviewed your studio \2014 the verified badge is now live on your profile.'
      when 'suspended' then 'Your studio was suspended by the Glamoora team. Contact support to appeal.'
      else 'Your verification status was updated.' end);
end $$;

create or replace function public.save_travel_profile(
  p_mobile_enabled boolean default false,
  p_radius_km integer default 10,
  p_coverage_areas text[] default '{}',
  p_travel_buffer_minutes integer default 30,
  p_minimum_lead_minutes integer default 120,
  p_surcharge_free_km numeric default null,
  p_surcharge_per_km numeric default null
) returns public.travel_profiles
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_row public.travel_profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_mobile_enabled and p_radius_km <= 0 then
    raise exception 'Set a travel radius above 0 km.';
  end if;
  if p_travel_buffer_minutes < 0 or p_travel_buffer_minutes > 240 then
    raise exception 'Travel buffer must be 0-240 minutes.';
  end if;
  if p_minimum_lead_minutes < 0 then
    raise exception 'Minimum lead time cannot be negative.';
  end if;

  insert into public.travel_profiles (
    provider_id, mobile_enabled, radius_km, coverage_areas,
    travel_buffer_minutes, minimum_lead_minutes, surcharge_free_km, surcharge_per_km
  ) values (
    auth.uid(), p_mobile_enabled, p_radius_km, p_coverage_areas,
    p_travel_buffer_minutes, p_minimum_lead_minutes,
    case when p_mobile_enabled then p_surcharge_free_km else null end,
    case when p_mobile_enabled then p_surcharge_per_km else null end
  )
  on conflict (provider_id) do update
    set mobile_enabled = excluded.mobile_enabled,
        radius_km = excluded.radius_km,
        coverage_areas = excluded.coverage_areas,
        travel_buffer_minutes = excluded.travel_buffer_minutes,
        minimum_lead_minutes = excluded.minimum_lead_minutes,
        surcharge_free_km = excluded.surcharge_free_km,
        surcharge_per_km = excluded.surcharge_per_km
  returning * into v_row;

  perform public.record_event('travel_profile_updated', auth.uid()::text, auth.uid(), null,
    jsonb_build_object('mobileEnabled', p_mobile_enabled, 'radiusKm', p_radius_km));
  return v_row;
end $$;

create or replace function public.append_visit_event(
  p_booking_id uuid,
  p_type public.visit_event_type,
  p_note text default ''
) returns public.visit_events
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_last public.visit_event_type;
  v_row public.visit_events;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.provider_id <> auth.uid() then
    raise exception 'Only the assigned specialist can post visit updates.';
  end if;
  if b.loc_type <> 'customer' then
    raise exception 'Visit updates apply to at-home bookings only.';
  end if;
  if b.status <> 'confirmed' then
    raise exception 'Visit updates start once the booking is confirmed.';
  end if;

  select type into v_last from public.visit_events
    where booking_id = b.id order by occurred_at desc limit 1;

  if v_last is not null then
    if v_last = p_type then raise exception 'This update was already posted.'; end if;
    if (case v_last
          when 'kit_packed' then 1 when 'on_the_way' then 2 when 'arrived' then 3
          when 'in_service' then 4 when 'complete' then 5 end)
       + 1 <>
       (case p_type
          when 'kit_packed' then 1 when 'on_the_way' then 2 when 'arrived' then 3
          when 'in_service' then 4 when 'complete' then 5 end) then
      raise exception 'Post visit updates in order - the next step is %s.',
        replace((case v_last
          when 'kit_packed' then 'on_the_way' when 'on_the_way' then 'arrived'
          when 'arrived' then 'in_service' when 'in_service' then 'complete'
          else 'complete' end), '_', ' ');
    end if;
  elsif p_type <> 'kit_packed' then
    raise exception 'Post visit updates in order - the next step is kit packed.';
  end if;

  insert into public.visit_events (booking_id, type, note, actor_id)
    values (b.id, p_type, left(trim(p_note), 200), auth.uid())
    returning * into v_row;

  perform public.notify(b.customer_id, 'visit_event', 'Visit update',
    coalesce((select display_name from public.profiles where id = b.provider_id), 'Your specialist')
    || ': ' || replace(p_type::text, '_', ' ') || (case when v_row.note <> '' then U&' \2014 ' || v_row.note else '' end));
  perform public.record_event('visit_event', auth.uid()::text, b.provider_id, b.id,
    jsonb_build_object('type', p_type));
  return v_row;
end $$;

create or replace function public.file_report(
  p_target_type public.report_target,
  p_target_id uuid,
  p_reason text,
  p_detail text default ''
) returns public.reports
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_provider uuid;
  v_row public.reports;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Choose a reason for the report.';
  end if;

  v_provider := case p_target_type
    when 'provider'  then p_target_id
    when 'portfolio' then (select provider_id from public.portfolio where id = p_target_id)
    else (select provider_id from public.reviews where id = p_target_id)
  end;
  if v_provider is null then raise exception 'That content no longer exists.'; end if;

  insert into public.reports (
    reporter_id, target_type, target_id, provider_id, reason, detail
  ) values (
    auth.uid(), p_target_type, p_target_id, v_provider, trim(p_reason), left(trim(p_detail), 500)
  ) returning * into v_row;

  insert into public.notifs (user_id, type, title, msg)
  select id, 'report', 'New report',
         v_row.reason || U&' \2014 ' || coalesce(display_name, 'a studio')
    from public.profiles where role = 'admin';
  perform public.record_event('report_filed', auth.uid()::text, v_provider);
  return v_row;
end $$;

update public.notifs
set title = replace(
      replace(title, U&'\00E2\0153\201C', U&'\2713'),
      U&'\00E2\02DC\2026', U&'\2605'
    ),
    msg = replace(msg, U&'\00E2\20AC\201D', U&'\2014')
where strpos(title, U&'\00E2\0153\201C') > 0
   or strpos(title, U&'\00E2\02DC\2026') > 0
   or strpos(msg, U&'\00E2\20AC\201D') > 0;
