-- ============================================================================
-- Glamoora marketplace rules â€” SECURITY DEFINER functions.
--
-- These are the write path for every rule that `localRepository` enforced
-- client-side. RLS (00003) locks the tables down to read-only for clients;
-- the only way to mutate rule-bearing data is through these functions, so
-- double booking, illegal status transitions, self-verification etc. are
-- impossible no matter which client calls.
--
-- Errors are raised with the same message strings the demo app shows.
-- ============================================================================

/* ============================= shared ============================= */

create function public.record_event(
  p_name text,
  p_actor text default 'system',
  p_provider uuid default null,
  p_booking uuid default null,
  p_meta jsonb default null
) returns void
language sql security definer set search_path = public, extensions as $$
  insert into public.analytics_events (name, actor_id, role, provider_id, booking_id, meta)
  select p_name, p_actor,
         coalesce((select u.role::text from public.profiles u where u.id::text = p_actor), 'system'),
         p_provider, p_booking, p_meta;
$$;

create function public.notify(
  p_user uuid,
  p_type text,
  p_title text,
  p_msg text
) returns void
language sql security definer set search_path = public, extensions as $$
  insert into public.notifs (user_id, type, title, msg)
  values (p_user, p_type, p_title, p_msg);
$$;

-- True when [p_start, p_end) overlaps any booking of the provider that still
-- holds its slot. At-home bookings hold their travel buffer (TDD Â§5).
create function public.holds_overlap(
  p_provider uuid,
  p_date date,
  p_start time,
  p_end time
) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.bookings b
    where b.provider_id = p_provider
      and b.booking_date = p_date
      and b.start_time is not null and b.end_time is not null
      and b.status not in ('cancelled', 'rejected')
      and (coalesce(b.hold_start, b.start_time), coalesce(b.hold_end, b.end_time))
          overlaps (p_start, p_end)
  );
$$;

-- True when [p_start, p_end) overlaps a one-off blocked range.
create function public.blocked_overlap(
  p_provider uuid,
  p_date date,
  p_start time,
  p_end time
) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.blocked_slots k
    where k.provider_id = p_provider
      and k.block_date = p_date
      and (k.start_time, k.end_time) overlaps (p_start, p_end)
  );
$$;

-- True when [p_start, p_end) overlaps a recurring break for that weekday.
create function public.break_overlap(
  p_provider uuid,
  p_dow integer,
  p_start time,
  p_end time
) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1 from public.breaks k
    where k.provider_id = p_provider
      and k.day = p_dow
      and (k.start_time, k.end_time) overlaps (p_start, p_end)
  );
$$;

-- Completeness gate shared by request_verification and submit_application.
create function public.profile_completeness_missing(p_provider uuid)
returns text[]
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  p public.profiles;
  v_doc public.id_docs;
  v_missing text[] := '{}';
begin
  select * into p from public.profiles where id = p_provider;
  select * into v_doc from public.id_docs where provider_id = p_provider;

  if coalesce(p.display_name, '') !~ '\S' then
    v_missing := v_missing || 'a display name';
  end if;
  if length(coalesce(p.bio, '')) < 20 then
    v_missing := v_missing || 'a bio (at least 20 characters)';
  end if;
  if coalesce(p.phone, '') !~ '\S' then
    v_missing := v_missing || 'a phone number';
  end if;
  if array_length(p.category_ids, 1) is null then
    v_missing := v_missing || 'at least one category';
  end if;
  if not exists (
    select 1 from public.services s
    where s.provider_id = p_provider and s.active
  ) then
    v_missing := v_missing || 'at least one active service';
  end if;
  if not exists (
    select 1 from public.availability a
    where a.provider_id = p_provider and a.active
  ) then
    v_missing := v_missing || 'your weekly hours';
  end if;
  if v_doc.provider_id is null then
    v_missing := v_missing || 'your identity document (MyKad front and back, or one passport page)';
  elsif v_doc.type = 'ic' and v_doc.back is null then
    v_missing := v_missing || 'the back of your IC';
  end if;
  return v_missing;
end $$;

/* ============================= bookings ============================= */

-- PRD Phase 6/7: the slot list is re-derived at write time, which is what
-- makes double booking impossible even if two customers saw the same slot.
create function public.create_booking(
  p_service_id uuid,
  p_date date,
  p_start time,
  p_location text default '',
  p_notes text default ''
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_svc public.services;
  v_provider public.profiles;
  v_win record;
  v_end time;
  v_dow integer;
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

  -- 30-minute bookable grid (SLOT_GRID_MIN), inside the working window.
  if (extract(epoch from (p_start - v_win.ws)) / 60)::int % 30 <> 0
     or p_start < v_win.ws or v_end > v_win.we then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;

  -- Lead time: 15 minutes from now for same-day bookings (LEAD_TIME_MIN).
  if p_date = current_date
     and (extract(epoch from (p_start - localtime)) / 60)::int < 15 then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;

  -- Write-time conflict guard: breaks, blocked ranges, then held slots.
  if public.break_overlap(v_svc.provider_id, v_dow, p_start, v_end) then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;
  if public.blocked_overlap(v_svc.provider_id, p_date, p_start, v_end) then
    raise exception 'That time is no longer available. Please pick another slot.';
  end if;
  if public.holds_overlap(v_svc.provider_id, p_date, p_start, v_end) then
    raise exception 'This slot was just taken. Please pick another time.';
  end if;

  insert into public.bookings (
    customer_id, provider_id, service_id, booking_date, start_time, end_time,
    price, location, loc_type, notes
  ) values (
    auth.uid(), v_svc.provider_id, p_service_id, p_date, p_start, v_end,
    v_svc.price, p_location, v_svc.location_type, p_notes
  ) returning * into v_booking;

  perform public.notify(
    v_svc.provider_id, 'booking_new', 'New booking request',
    coalesce((select u.name from public.profiles u where u.id = auth.uid()), 'A customer')
    || ' requested ' || v_svc.name || ' on ' || to_char(p_date, 'YYYY-MM-DD') || ' at ' || to_char(p_start, 'HH24:MI') || '.'
  );
  perform public.record_event('booking_created', auth.uid()::text, v_svc.provider_id, v_booking.id,
    jsonb_build_object('price', v_svc.price));
  perform public.record_event('booking_received', v_svc.provider_id::text, v_svc.provider_id, v_booking.id);

  return v_booking;
end $$;

create function public.set_booking_status(
  p_booking_id uuid,
  p_action text
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_from public.booking_status;
  v_to public.booking_status;
  v_is_customer boolean;
  v_is_provider boolean;
  v_svc text;
  v_studio text;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;

  v_is_customer := b.customer_id = auth.uid();
  v_is_provider := b.provider_id = auth.uid();

  if not (v_is_customer or v_is_provider) then
    raise exception 'Not allowed.';
  end if;

  -- Customers may only cancel their own pending booking (PRD Â§14).
  if v_is_customer and p_action <> 'cancel' then
    raise exception 'Not allowed.';
  end if;

  v_from := case p_action
    when 'accept' then 'pending'  when 'reject' then 'pending'
    when 'cancel' then 'pending'  when 'complete' then 'confirmed'
    when 'noshow' then 'confirmed'
    else null end;
  v_to := case p_action
    when 'accept' then 'confirmed'  when 'reject' then 'rejected'
    when 'cancel' then 'cancelled'  when 'complete' then 'completed'
    when 'noshow' then 'no_show'
    else null end;
  if v_from is null then raise exception 'Unknown action.'; end if;
  if b.status <> v_from then raise exception 'This booking is already %s.', b.status; end if;

  select name into v_svc from public.services where id = b.service_id;
  select coalesce(display_name, 'Your professional') into v_studio
    from public.profiles where id = b.provider_id;

  update public.bookings set status = v_to where id = b.id returning * into b;

  if p_action = 'accept' then
    perform public.notify(b.customer_id, 'booking_confirmed', 'Booking confirmed',
      v_studio || ' confirmed your ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || ' at ' || b.start_time || '.');
    perform public.record_event('booking_accepted', b.provider_id::text, b.provider_id, b.id);
  elsif p_action = 'reject' then
    perform public.notify(b.customer_id, 'booking_rejected', 'Booking declined',
      v_studio || ' is unable to take your ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || '.');
    perform public.record_event('booking_rejected', b.provider_id::text, b.provider_id, b.id);
  elsif p_action = 'cancel' then
    perform public.notify(b.customer_id, 'booking_cancelled', 'Booking cancelled',
      'Your ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || ' was cancelled.');
    if not v_is_customer then
      perform public.notify(b.provider_id, 'booking_cancelled', 'Booking cancelled',
        coalesce((select u.name from public.profiles u where u.id = b.customer_id), 'A customer')
        || ' cancelled the ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || '.');
    end if;
    perform public.record_event('booking_cancelled', auth.uid()::text, b.provider_id, b.id);
  elsif p_action = 'complete' then
    perform public.notify(b.customer_id, 'booking_completed', 'Booking completed',
      coalesce(v_svc, 'Your appointment') || ' with ' || v_studio || ' is complete. We would love your review!');
    perform public.record_event('booking_completed', b.provider_id::text, b.provider_id, b.id,
      jsonb_build_object('price', b.price));
  elsif p_action = 'noshow' then
    perform public.notify(b.customer_id, 'booking_cancelled', 'Appointment missed',
      coalesce(v_svc, 'The appointment') || ' on ' || b.booking_date || ' was marked as no-show.');
  end if;

  return b;
end $$;

-- Admin override with a legal-transition guard (PRD Phase 15).
create function public.set_booking_status_admin(
  p_booking_id uuid,
  p_status public.booking_status
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
begin
  if not public.is_admin() then raise exception 'Only a Glamoora admin can do that.'; end if;
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;

  if not (p_status = any (case b.status
    when 'pending'   then array['confirmed','rejected','cancelled','completed','no_show']
    when 'confirmed' then array['rejected','cancelled','completed','no_show']
    when 'rejected'  then array['cancelled']
    when 'completed' then array['no_show','cancelled']
    when 'no_show'   then array['cancelled']
    else array[]::public.booking_status[] end)) then
    raise exception 'Cannot move a %s booking to %s.', b.status, p_status;
  end if;

  update public.bookings set status = p_status where id = b.id returning * into b;
  return b;
end $$;

-- Mock payment state machine (PRD Phase 14): unpaid -> mock_paid -> refunded.
create function public.set_payment_status(
  p_booking_id uuid,
  p_status public.payment_status
) returns public.bookings
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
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
          when 'mock_paid' then 'Paid (mock)'
          when 'refunded'  then 'Refunded (mock)'
          else 'Pay after service' end
    where id = b.id returning * into b;
  return b;
end $$;

/* ============================= reviews ============================= */

create function public.add_review(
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
  perform public.notify(b.provider_id, 'review', 'New review â˜… ' || p_rating,
    coalesce((select u.name from public.profiles u where u.id = b.customer_id), 'A customer')
    || ' left you a ' || p_rating || '-star review.');
  perform public.record_event('review_submitted', b.customer_id::text, b.provider_id, b.id,
    jsonb_build_object('rating', p_rating));
  return v_review;
end $$;

/* ============================= favourites ============================= */

create function public.toggle_favourite(p_provider_id uuid) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (
    select 1 from public.favourites
    where customer_id = auth.uid() and provider_id = p_provider_id
  ) then
    delete from public.favourites
      where customer_id = auth.uid() and provider_id = p_provider_id;
    return false;
  end if;
  insert into public.favourites (customer_id, provider_id)
    values (auth.uid(), p_provider_id);
  perform public.record_event('favourite_added', auth.uid()::text, p_provider_id);
  return true;
end $$;

/* ============================= availability ============================= */

create function public.add_blocked_slot(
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
    raise exception 'That time overlaps an existing booking â€” it stays reserved.';
  end if;
  insert into public.blocked_slots (provider_id, block_date, start_time, end_time, reason)
    values (auth.uid(), p_block_date, p_start, p_end, coalesce(nullif(trim(p_reason), ''), 'Blocked'))
    returning * into v_row;
  return v_row;
end $$;

/* ============================= trust & verification ============================= */

create function public.save_identity_doc(
  p_type public.id_doc_type,
  p_front text,
  p_back text default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_provider public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into v_provider from public.profiles where id = auth.uid();
  if not found or v_provider.role <> 'provider' then
    raise exception 'Only the studio owner can submit identity documents.';
  end if;
  if v_provider.verification = 'suspended' then
    raise exception 'Suspended studios must contact support.';
  end if;
  if v_provider.verification = 'verified' then
    raise exception 'Your identity was already verified.';
  end if;
  if p_front is null or length(p_front) = 0 or length(p_front) > 600000 then
    raise exception 'Upload a smaller image of the document front.';
  end if;
  if p_type = 'passport' and coalesce(p_back, '') !~ '^\s*$' then
    raise exception 'Passport upload is one page only â€” do not add a back image.';
  end if;
  if p_type = 'ic' and (p_back is null or length(p_back) = 0 or length(p_back) > 600000) then
    raise exception 'Upload both IC sides (front and back).';
  end if;

  insert into public.id_docs (provider_id, type, front, back, submitted_at)
  values (auth.uid(), p_type, p_front, case p_type when 'ic' then p_back else null end, now())
  on conflict (provider_id) do update
    set type = excluded.type, front = excluded.front,
        back = excluded.back, submitted_at = excluded.submitted_at;

  perform public.record_event('id_doc_saved', auth.uid()::text, auth.uid(), null,
    jsonb_build_object('docType', p_type));
end $$;

create function public.remove_identity_doc() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  -- Keep evidence in place once it is queued or decided.
  if exists (
    select 1 from public.profiles
    where id = auth.uid() and verification in ('pending', 'verified')
  ) then
    return;
  end if;
  delete from public.id_docs where provider_id = auth.uid();
end $$;

create function public.request_verification() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_missing text[];
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if (select verification from public.profiles where id = auth.uid()) = 'verified' then
    raise exception 'You are already verified.';
  end if;
  if (select verification from public.profiles where id = auth.uid()) = 'suspended' then
    raise exception 'Suspended studios cannot request verification. Contact support.';
  end if;
  if (select verification from public.profiles where id = auth.uid()) = 'pending' then
    raise exception 'Your request is already with the Glamoora team.';
  end if;

  v_missing := public.profile_completeness_missing(auth.uid());
  if array_length(v_missing, 1) is not null then
    raise exception 'Add % first.', array_to_string(v_missing, ', ');
  end if;

  update public.profiles set verification = 'pending' where id = auth.uid();

  insert into public.notifs (user_id, type, title, msg)
  select id, 'verification_request', 'Verification requested',
         coalesce(display_name, 'A studio') || ' asked to be verified.'
    from public.profiles where role = 'admin';
  perform public.notify(auth.uid(), 'verification', 'Request sent',
    'The Glamoora team will review your studio shortly.');
end $$;

create function public.set_verification(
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
      when 'verified'  then 'You are verified âœ“'
      when 'suspended' then 'Account suspended'
      else 'Verification update' end,
    case p_status
      when 'verified'  then 'Glamoora reviewed your studio â€” the verified badge is now live on your profile.'
      when 'suspended' then 'Your studio was suspended by the Glamoora team. Contact support to appeal.'
      else 'Your verification status was updated.' end);
end $$;

/* ============================= v2 at-home marketplace ============================= */

create function public.save_customer_address(
  p_label text,
  p_address_line text,
  p_lat double precision default 0,
  p_lng double precision default 0,
  p_instructions text default ''
) returns public.customer_addresses
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_row public.customer_addresses;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if coalesce(trim(p_label), '') = '' then
    raise exception 'Give the address a label (e.g. Home).';
  end if;
  if coalesce(trim(p_address_line), '') = '' then
    raise exception 'Enter the street address.';
  end if;

  insert into public.customer_addresses
    (customer_id, label, address_line, lat, lng, instructions)
  values
    (auth.uid(), trim(p_label), trim(p_address_line), p_lat, p_lng, left(trim(p_instructions), 300))
  returning * into v_row;

  perform public.record_event('address_saved', auth.uid()::text, null, null,
    jsonb_build_object('label', v_row.label));
  return v_row;
end $$;

create function public.save_application_draft() returns public.applications
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_app public.applications;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into v_app from public.applications
    where provider_id = auth.uid()
    order by updated_at desc limit 1;

  if found and v_app.status = 'approved' then
    raise exception 'Your application was approved.';
  end if;
  if found and v_app.status in ('submitted', 'under_review') then
    return v_app; -- frozen while in the queue
  end if;
  if found then
    update public.applications set status = 'draft', updated_at = now()
      where id = v_app.id returning * into v_app;
    return v_app;
  end if;

  insert into public.applications (provider_id) values (auth.uid())
    returning * into v_app;
  return v_app;
end $$;

create function public.submit_application() returns public.applications
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_app public.applications;
  v_missing text[];
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into v_app from public.applications
    where provider_id = auth.uid() order by updated_at desc limit 1;
  if not found then raise exception 'Start your application first.'; end if;
  if v_app.status in ('submitted', 'under_review') then
    raise exception 'Your application is already with the Glamoora team.';
  end if;
  if v_app.status = 'approved' then
    raise exception 'This application was approved.';
  end if;

  v_missing := public.profile_completeness_missing(auth.uid());
  if array_length(v_missing, 1) is not null then
    raise exception 'Add % first.', array_to_string(v_missing, ', ');
  end if;

  update public.applications
    set status = 'submitted', submitted_at = now(), updated_at = now()
    where id = v_app.id returning * into v_app;

  insert into public.notifs (user_id, type, title, msg)
  select id, 'verification_request', 'Application submitted',
         coalesce(display_name, 'A studio') || ' submitted a specialist application.'
    from public.profiles where role = 'admin';
  perform public.notify(auth.uid(), 'verification', 'Application sent',
    'The Glamoora team will review your application shortly.');
  perform public.record_event('application_submitted', auth.uid()::text, auth.uid(), null,
    jsonb_build_object('applicationId', v_app.id));
  return v_app;
end $$;

create function public.review_application(
  p_application_id uuid,
  p_decision public.application_status,
  p_reason text default ''
) returns public.applications
language plpgsql security definer set search_path = public, extensions as $$
declare
  a public.applications;
begin
  if not public.is_admin() then
    raise exception 'Only a Glamoora admin can review applications.';
  end if;
  select * into a from public.applications where id = p_application_id;
  if not found then raise exception 'Application not found'; end if;

  if not (p_decision = any (case a.status
    when 'submitted'    then array['under_review','approved','changes_requested','rejected']
    when 'under_review' then array['approved','changes_requested','rejected']
    else array[]::public.application_status[] end)) then
    raise exception 'Cannot move a % application to %.', replace(a.status::text, '_', ' '), replace(p_decision::text, '_', ' ');
  end if;

  update public.applications
    set status = p_decision,
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        decision_reason = case when p_decision = 'approved' then ''
                               else coalesce(nullif(trim(p_reason), ''), 'No reason recorded') end,
        updated_at = now()
    where id = a.id returning * into a;

  if p_decision = 'approved' then
    update public.profiles set verification = 'verified' where id = a.provider_id;
    perform public.notify(a.provider_id, 'verification', 'You are verified âœ“',
      'Your application was approved â€” the verified badge is live on your profile.');
  elsif p_decision = 'changes_requested' then
    perform public.notify(a.provider_id, 'verification', 'Changes requested', a.decision_reason);
  elsif p_decision = 'rejected' then
    perform public.notify(a.provider_id, 'verification', 'Application not approved', a.decision_reason);
  else
    perform public.notify(a.provider_id, 'verification', 'Application under review',
      'A Glamoora admin is reviewing your application.');
  end if;
  perform public.record_event('application_reviewed', auth.uid()::text, a.provider_id, null,
    jsonb_build_object('decision', p_decision, 'applicationId', a.id));
  return a;
end $$;

create function public.save_credential(
  p_application_id uuid,
  p_type text,
  p_issuing_authority text default '',
  p_reference_number text default '',
  p_expires_at date default null,
  p_files text[] default '{}'
) returns public.credentials
language plpgsql security definer set search_path = public, extensions as $$
declare
  ap public.applications;
  v_row public.credentials;
begin
  select * into ap from public.applications where id = p_application_id;
  if not found then raise exception 'Start your application first.'; end if;
  if ap.provider_id <> auth.uid() then
    raise exception 'Only the studio owner can attach evidence.';
  end if;
  if ap.status = 'approved' then
    raise exception 'This application was already approved.';
  end if;
  if coalesce(trim(p_type), '') = '' then
    raise exception 'Choose the document type.';
  end if;
  if coalesce(array_length(array(select x from unnest(p_files) x where btrim(x) <> ''), 1), 0) = 0 then
    raise exception 'Upload at least one document scan.';
  end if;
  if coalesce(array_length(array(select x from unnest(p_files) x where btrim(x) <> ''), 1), 0) > 4 then
    raise exception 'Attach up to 4 scans per certification.';
  end if;

  insert into public.credentials
    (application_id, type, issuing_authority, reference_number, expires_at, files)
  values
    (p_application_id, trim(p_type), trim(p_issuing_authority), trim(p_reference_number),
     p_expires_at, array(select btrim(x) from unnest(p_files) x where btrim(x) <> ''))
  returning * into v_row;
  return v_row;
end $$;

create function public.save_travel_profile(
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
    raise exception 'Travel buffer must be 0â€“240 minutes.';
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

-- Travel-buffer-aware at-home booking (TDD Â§5, ARD-BOOK-01/03).
create function public.create_home_visit_booking(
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
    raise exception 'This address is %s km away â€” outside the %s km service area.',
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

  insert into public.bookings (
    customer_id, provider_id, service_id, booking_date, start_time, end_time,
    hold_start, hold_end, price, location, loc_type, notes
  ) values (
    auth.uid(), v_svc.provider_id, p_service_id, p_date, p_start, v_end,
    p_start - v_tp.travel_buffer_minutes * interval '1 minute',
    v_end + v_tp.travel_buffer_minutes * interval '1 minute',
    v_svc.price, v_addr.label || ' (at-home visit)', 'customer', p_notes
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
    jsonb_build_object('price', v_svc.price, 'homeVisit', true));
  perform public.record_event('booking_received', v_svc.provider_id::text, v_svc.provider_id, v_booking.id);

  return v_booking;
end $$;

-- Provider-authored append-only visit events (PRD-11).
create function public.append_visit_event(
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
      raise exception 'Post visit updates in order â€” the next step is %s.',
        replace((case v_last
          when 'kit_packed' then 'on_the_way' when 'on_the_way' then 'arrived'
          when 'arrived' then 'in_service' when 'in_service' then 'complete'
          else 'complete' end), '_', ' ');
    end if;
  elsif p_type <> 'kit_packed' then
    raise exception 'Post visit updates in order â€” the next step is kit packed.';
  end if;

  insert into public.visit_events (booking_id, type, note, actor_id)
    values (b.id, p_type, left(trim(p_note), 200), auth.uid())
    returning * into v_row;

  perform public.notify(b.customer_id, 'visit_event', 'Visit update',
    coalesce((select display_name from public.profiles where id = b.provider_id), 'Your specialist')
    || ': ' || replace(p_type::text, '_', ' ') || (case when v_row.note <> '' then ' â€” ' || v_row.note else '' end));
  perform public.record_event('visit_event', auth.uid()::text, b.provider_id, b.id,
    jsonb_build_object('type', p_type));
  return v_row;
end $$;

-- Provider defines prep items on a confirmed at-home booking (PRD-12).
create function public.save_preparation_items(
  p_booking_id uuid,
  p_items jsonb
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_clean jsonb;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.provider_id <> auth.uid() then
    raise exception 'Only the assigned specialist can set preparation items.';
  end if;
  if b.loc_type <> 'customer' then
    raise exception 'Preparation items apply to at-home bookings.';
  end if;
  if not exists (select 1 from public.home_visits where booking_id = b.id) then
    raise exception 'Visit record not found';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', encode(gen_random_bytes(6), 'hex'),
      'label', trim(i->>'label'),
      'hint', left(trim(coalesce(i->>'hint','')), 160),
      'done', false
    ) order by ord
  ), '[]'::jsonb)
  into v_clean
  from jsonb_array_elements(p_items) with ordinality as t(i, ord)
  where coalesce(trim(coalesce(i->>'label','')), '') <> '';

  if coalesce(jsonb_array_length(v_clean), 0) = 0 then
    raise exception 'Add at least one preparation item.';
  end if;

  update public.home_visits set prep_items = v_clean where booking_id = b.id;
end $$;

-- Customer-controlled; never changes booking state (PRD-12).
create function public.toggle_preparation_item(
  p_booking_id uuid,
  p_item_id text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  v_item jsonb;
  v_items jsonb;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.customer_id <> auth.uid() then
    raise exception 'Only the customer can tick off preparation items.';
  end if;
  select prep_items into v_items from public.home_visits where booking_id = b.id;
  if not found then raise exception 'Visit record not found'; end if;

  select * into v_item from jsonb_array_elements(v_items) e
    where e->>'id' = p_item_id;
  if not found then raise exception 'Preparation item not found'; end if;

  update public.home_visits
    set prep_items = (
      select coalesce(jsonb_agg(
        case when e->>'id' = p_item_id
             then jsonb_set(e, '{done}', (not (e->>'done')::boolean)::jsonb)
             else e end
      ), '[]'::jsonb)
      from jsonb_array_elements(v_items) e
    )
    where booking_id = b.id;

  return jsonb_set(v_item, '{done}', (not (v_item->>'done')::boolean)::jsonb);
end $$;

/* ============================= moderation ============================= */

create function public.file_report(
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
         v_row.reason || ' â€” ' || coalesce(display_name, 'a studio')
    from public.profiles where role = 'admin';
  perform public.record_event('report_filed', auth.uid()::text, v_provider);
  return v_row;
end $$;

create function public.resolve_report(
  p_report_id uuid,
  p_resolution text default '',
  p_action text default 'none',
  p_status public.report_status default 'resolved'
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  r public.reports;
begin
  if not public.is_admin() then
    raise exception 'Only a Glamoora admin can resolve reports.';
  end if;
  select * into r from public.reports where id = p_report_id;
  if not found then raise exception 'Report not found'; end if;
  if r.status <> 'open' then raise exception 'That report is already closed.'; end if;

  if p_action = 'remove_content' then
    if r.target_type = 'portfolio' then
      delete from public.portfolio where id = r.target_id;
    elsif r.target_type = 'review' then
      delete from public.reviews where id = r.target_id; -- recompute trigger fixes the average
    end if;
  elsif p_action = 'suspend_provider' then
    update public.profiles set verification = 'suspended' where id = r.provider_id;
    perform public.notify(r.provider_id, 'suspended', 'Studio suspended',
      'Your studio was suspended following a moderation review.');
  elsif p_action = 'reinstate_provider' then
    update public.profiles set verification = 'unverified' where id = r.provider_id;
    perform public.notify(r.provider_id, 'verification', 'Studio reinstated',
      'Your studio is live on Glamoora again.');
  end if;

  update public.reports
    set status = p_status,
        resolution = coalesce(nullif(trim(p_resolution), ''),
                              case when p_action = 'none' then 'No action needed' else 'Action taken' end),
        resolved_at = now()
    where id = r.id;

  perform public.notify(r.provider_id, 'report', 'A report about your studio was closed',
    coalesce(nullif(trim(p_resolution), ''),
             case when p_action = 'none' then 'No action needed' else 'Action taken' end));
  perform public.record_event('report_resolved', auth.uid()::text, r.provider_id);
end $$;
