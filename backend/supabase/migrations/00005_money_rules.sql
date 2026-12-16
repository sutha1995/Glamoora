-- 00005 — money rules: late-cancellation fee, customer refund requests,
-- weekly Friday-8pm payout runs.
--
-- Commission: the 10% platform split (00004) is unchanged — every payout line
-- (including a retained late-cancellation fee) passes through payoutSplit,
-- so Astra Martech Lab keeps 10% of everything that moves.

/* ---------- columns ---------- */

alter table public.bookings
  add column if not exists cancellation_fee numeric(10,2) not null default 0;

alter table public.bookings
  add column if not exists payment_ref text;

/* ---------- weekly payout batches ---------- */

create table if not exists public.payout_batches (
  id          uuid primary key default gen_random_uuid(),
  label       text not null,
  count       integer not null default 0,
  total_gross numeric(10,2) not null default 0,
  total_fee   numeric(10,2) not null default 0,
  total_net   numeric(10,2) not null default 0,
  status      text not null default 'open' check (status in ('open','paid')),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);

alter table public.payout_batches enable row level security;
create policy payout_batches_admin_read on public.payout_batches
  for select using (public.is_admin());

alter table public.payouts
  add column if not exists batch_id uuid references public.payout_batches(id);

/* ---------- customer refund requests ---------- */

create table if not exists public.refund_requests (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references public.bookings(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  provider_id uuid not null references public.profiles(id) on delete cascade,
  reason      text not null,
  status      text not null default 'requested' check (status in ('requested','settled','refused')),
  amount      numeric(10,2) not null,
  note        text,
  created_at  timestamptz not null default now(),
  handled_at  timestamptz
);

alter table public.refund_requests enable row level security;
create policy refund_requests_read on public.refund_requests
  for select using (
    public.is_admin()
    or customer_id = auth.uid()
    or provider_id = auth.uid()
  );

/* ---------- late-cancellation-aware booking cancellation ---------- */

-- SQL mirror of domain/metrics.ts payoutSplit (10% platform fee), so every
-- payout line — booking earnings or a retained late fee — splits the same way.
create or replace function public.payout_split(p_gross numeric)
returns table (fee numeric, net numeric)
language sql immutable as $$
  select round(p_gross * 0.10, 2), round(p_gross - round(p_gross * 0.10, 2), 2);
$$;

-- Recreated: customers may now cancel their own *pending* booking freely and
-- their own *confirmed* booking under the late-cancellation fee rule — RM50
-- inside the last hour before the start, unless the booking itself was
-- created inside that same hour (instant booking: nothing was really held).
-- Cancelling more than an hour ahead stays free. Everything that moves keeps
-- the 10% platform split.
create or replace function public.set_booking_status(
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
  v_appt timestamp;
  v_now_myt timestamp;
  v_mins_to_start double precision;
  v_mins_held double precision;
  v_fee numeric(10,2);
  v_refund numeric(10,2);
  v_po public.payouts;
  v_split record;
begin
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;

  v_is_customer := b.customer_id = auth.uid();
  v_is_provider := b.provider_id = auth.uid();

  if not (v_is_customer or v_is_provider) then
    raise exception 'Not allowed.';
  end if;

  -- Customers may only cancel.
  if v_is_customer and p_action <> 'cancel' then
    raise exception 'Not allowed.';
  end if;

  if v_is_customer then
    if b.status not in ('pending','confirmed') then
      raise exception 'This booking is already %s.', b.status;
    end if;
    v_to := 'cancelled';
  else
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
  end if;

  -- Late-cancellation fee (mirrors domain/metrics.ts lateCancellationFee):
  -- naive booking date/time are Malaysia wall-clock, compare in MYT.
  v_fee := 0;
  if v_is_customer and b.status = 'confirmed' and b.start_time is not null then
    v_appt := b.booking_date + b.start_time;
    v_now_myt := now() at time zone 'Asia/Kuala_Lumpur';
    v_mins_to_start := extract(epoch from (v_appt - v_now_myt)) / 60.0;
    v_mins_held := extract(epoch from (v_appt - (b.created_at at time zone 'Asia/Kuala_Lumpur'))) / 60.0;
    if v_mins_to_start <= 60 and v_mins_to_start > 0 and v_mins_held > 60 then
      v_fee := 50;
    end if;
  end if;

  select name into v_svc from public.services where id = b.service_id;
  select coalesce(display_name, 'Your professional') into v_studio
    from public.profiles where id = b.provider_id;

  update public.bookings
    set status = v_to,
        cancellation_fee = v_fee,
        updated_at = now()
  where id = b.id returning * into b;

  if p_action = 'cancel' then
    -- Money: a paid booking is refunded — fully when free, price minus the
    -- fee when the late fee applies (the studio keeps the fee as
    -- compensation, still split 10/90). Unpaid bookings only record the fee.
    if b.payment_status = 'mock_paid' then
      v_refund := round(b.price - v_fee, 2);
      update public.bookings
        set payment_status = 'refunded',
            payment = case when v_fee > 0
              then 'Refunded (mock) · RM ' || to_char(v_refund, 'FM99990.00') || ' back, RM 50 late fee retained'
              else 'Refunded (mock)' end
      where id = b.id returning * into b;
      select * into v_po from public.payouts
        where booking_id = b.id and status = 'pending'
        order by created_at desc limit 1;
      if v_fee > 0 then
        v_split := public.payout_split(v_fee);
        if found then
          update public.payouts
            set gross = v_fee, fee = v_split.fee, net = v_split.net
          where id = v_po.id;
        else
          insert into public.payouts (booking_id, provider_id, gross, fee, net)
          values (b.id, b.provider_id, v_fee, v_split.fee, v_split.net);
        end if;
        perform public.record_event('payout_created', b.provider_id::text, b.provider_id, b.id,
          jsonb_build_object('late_fee', true, 'net', v_split.net));
      elsif found then
        update public.payouts set status = 'cancelled' where id = v_po.id;
        perform public.record_event('payout_cancelled', auth.uid()::text, b.provider_id, b.id);
      end if;
      perform public.record_event('payment_refunded', auth.uid()::text, b.provider_id, b.id,
        jsonb_build_object('refund', v_refund, 'late_fee', v_fee));
    end if;

    perform public.notify(b.customer_id, 'booking_cancelled', 'Booking cancelled',
      'Your ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || ' was cancelled.');
    if v_is_provider then
      perform public.notify(b.provider_id, 'booking_cancelled', 'Booking cancelled',
        coalesce((select u.name from public.profiles u where u.id = b.customer_id), 'A customer')
        || ' cancelled the ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || '.');
    end if;
    if v_fee > 0 then
      perform public.notify(b.customer_id, 'booking_cancelled', 'Late-cancellation fee',
        'Cancelled inside 1 hour — a RM 50 fee applies. '
        || case when b.payment_status = 'refunded' then 'Your refund is the price minus the fee.' else 'The fee will be collected separately.' end);
      perform public.notify(b.provider_id, 'booking_cancelled', 'Late-cancellation fee retained',
        'The customer cancelled inside 1 hour — RM 50 is retained as compensation (payout after the platform fee).');
    end if;
    perform public.record_event('booking_cancelled', auth.uid()::text, b.provider_id, b.id,
      case when v_fee > 0 then jsonb_build_object('late_fee', 50) else null end);
  elsif p_action = 'accept' then
    perform public.notify(b.customer_id, 'booking_confirmed', 'Booking confirmed',
      v_studio || ' confirmed your ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || ' at ' || b.start_time || '.');
    perform public.record_event('booking_accepted', b.provider_id::text, b.provider_id, b.id);
  elsif p_action = 'reject' then
    perform public.notify(b.customer_id, 'booking_rejected', 'Booking declined',
      v_studio || ' is unable to take your ' || coalesce(v_svc, 'appointment') || ' on ' || b.booking_date || '.');
    perform public.record_event('booking_rejected', b.provider_id::text, b.provider_id, b.id);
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

/* ---------- real-refund label on gateway settlements ---------- */

-- Recreated: refunding a *real* gateway payment must not be labelled "(mock)".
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

/* ---------- customer refund requests ---------- */

-- Customer files a refund request on their own paid booking. One open request
-- per booking (the table has a unique booking_id and the RPC refuses re-asks
-- while one is still requested).
create function public.request_refund(
  p_booking_id uuid,
  p_reason text
) returns public.refund_requests
language plpgsql security definer set search_path = public, extensions as $$
declare
  b public.bookings;
  r public.refund_requests;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into b from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found'; end if;
  if b.customer_id <> auth.uid() then raise exception 'Only the customer on this booking can request a refund.'; end if;
  if b.payment_status <> 'mock_paid' then raise exception 'Only paid bookings can be refunded.'; end if;
  if exists (select 1 from public.refund_requests where booking_id = p_booking_id and status = 'requested') then
    raise exception 'A refund request for this booking is already being reviewed.';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please choose a reason for the refund.'; end if;

  insert into public.refund_requests (booking_id, customer_id, provider_id, reason, amount)
  values (b.id, b.customer_id, b.provider_id, left(trim(p_reason), 140), round(b.price - b.cancellation_fee, 2))
  returning * into r;

  perform public.notify(r.provider_id, 'refund_requested', 'Refund requested',
    'The customer asked to refund ' || b.ref || ' — RM ' || to_char(r.amount, 'FM99990.00') || '.');
  perform public.record_event('refund_requested', auth.uid()::text, b.provider_id, b.id,
    jsonb_build_object('amount', r.amount));
  return r;
end $$;

-- Admin settles or refuses. Settling runs the same payment machine as a
-- direct refund (label, pending-payout cancellation, studio notification).
create function public.handle_refund_request(
  p_request_id uuid,
  p_approve boolean,
  p_note text default null
) returns public.refund_requests
language plpgsql security definer set search_path = public, extensions as $$
declare
  r public.refund_requests;
  b public.bookings;
begin
  if not public.is_admin() then raise exception 'Only a Glamoora admin can handle refund requests.'; end if;
  select * into r from public.refund_requests where id = p_request_id;
  if not found then raise exception 'Refund request not found'; end if;
  if r.status <> 'requested' then raise exception 'This request was already handled.'; end if;
  select * into b from public.bookings where id = r.booking_id;
  if not found then raise exception 'Booking not found'; end if;

  update public.refund_requests
    set handled_at = now(),
        note = nullif(trim(coalesce(p_note, '')), '')
  where id = r.id returning * into r;

  if not p_approve then
    update public.refund_requests set status = 'refused' where id = r.id returning * into r;
    perform public.notify(b.customer_id, 'refund_requested', 'Refund refused',
      'Your refund request for ' || b.ref || ' was refused' ||
      case when coalesce(trim(coalesce(p_note,'')), '') <> '' then ': ' || p_note else '.' end);
    perform public.record_event('refund_handled', auth.uid()::text, b.provider_id, b.id,
      jsonb_build_object('approved', false));
    return r;
  end if;

  if b.payment_status <> 'mock_paid' then
    raise exception 'This payment can no longer be refunded.';
  end if;
  perform public.set_payment_status(b.id, 'refunded', null, true);
  update public.refund_requests set status = 'settled' where id = r.id returning * into r;
  perform public.notify(b.customer_id, 'refund_requested', 'Refund approved',
    'RM ' || to_char(r.amount, 'FM99990.00') || ' for ' || b.ref || ' is on its way back to your payment method.');
  perform public.record_event('refund_handled', auth.uid()::text, b.provider_id, b.id,
    jsonb_build_object('approved', true, 'amount', r.amount));
  return r;
end $$;

/* ---------- weekly Friday-8pm payout runs ---------- */

-- Sweeps every pending payout line into one batch. Idempotent: an open batch
-- is returned unchanged. Scheduled by pg_cron at 20:00 Malaysia time every
-- Friday (12:00 UTC); admins can also run it by hand.
create or replace function public.run_weekly_payout_batch()
returns public.payout_batches
language plpgsql security definer set search_path = public, extensions as $$
declare
  open_batch public.payout_batches;
  v_count integer;
  v_gross numeric(10,2);
  v_fee numeric(10,2);
  v_net numeric(10,2);
  v_label text;
  batch public.payout_batches;
begin
  select * into open_batch from public.payout_batches where status = 'open' limit 1;
  if found then return open_batch; end if;

  select count(*), coalesce(sum(gross),0), coalesce(sum(fee),0), coalesce(sum(net),0)
    into v_count, v_gross, v_fee, v_net
  from public.payouts where status = 'pending' and batch_id is null;
  if v_count = 0 then
    raise exception 'No pending payouts to sweep.';
  end if;

  -- Label with the Friday of the current week, Malaysia time.
  v_label := 'Fri ' || to_char((now() at time zone 'Asia/Kuala_Lumpur')::date
              + ((5 - extract(dow from (now() at time zone 'Asia/Kuala_Lumpur'))::int + 7) % 7),
              'DD Mon') || ' · 8:00 pm payout run';

  insert into public.payout_batches (label, count, total_gross, total_fee, total_net)
  values (v_label, v_count, v_gross, v_fee, v_net)
  returning * into batch;

  update public.payouts set batch_id = batch.id
  where status = 'pending' and batch_id is null;

  perform public.notify(po.provider_id, 'payout', 'Weekly payout scheduled',
    'RM ' || to_char(po.net, 'FM999990.00') || ' is in the ' || batch.label || ' — paid out after 8:00 pm Friday.')
  from public.payouts po where po.batch_id = batch.id;

  perform public.record_event('payout_batch_created', coalesce(auth.uid()::text, 'system'), null, null,
    jsonb_build_object('count', batch.count, 'total_net', batch.total_net));
  return batch;
end $$;

-- Admin confirms the run after doing the bank transfers: every line in the
-- batch turns paid and both sides are notified.
create or replace function public.confirm_payout_batch(p_batch_id uuid)
returns public.payout_batches
language plpgsql security definer set search_path = public, extensions as $$
declare
  batch public.payout_batches;
begin
  if not public.is_admin() then raise exception 'Only a Glamoora admin can confirm payout runs.'; end if;
  select * into batch from public.payout_batches where id = p_batch_id;
  if not found then raise exception 'Payout run not found'; end if;
  if batch.status <> 'open' then raise exception 'This payout run was already confirmed.'; end if;

  update public.payouts set status = 'paid', paid_at = now()
  where batch_id = p_batch_id and status = 'pending';

  update public.payout_batches set status = 'paid', paid_at = now()
  where id = p_batch_id returning * into batch;

  perform public.notify(po.provider_id, 'payout', 'Payout sent',
    'RM ' || to_char(sum(po.net), 'FM999990.00') || ' was transferred in the ' || batch.label || '.')
  from public.payouts po where po.batch_id = p_batch_id group by po.provider_id;

  perform public.record_event('payout_batch_paid', auth.uid()::text, null, null,
    jsonb_build_object('count', batch.count, 'total_net', batch.total_net));
  return batch;
end $$;

/* ---------- schedule: every Friday 20:00 Malaysia time ---------- */

create extension if not exists pg_cron;
select cron.unschedule('glamoora-weekly-payouts')
where exists (select 1 from cron.job where jobname = 'glamoora-weekly-payouts');
select cron.schedule('glamoora-weekly-payouts', '0 12 * * 5', 'select public.run_weekly_payout_batch()');
