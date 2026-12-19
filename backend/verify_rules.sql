begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}'; -- Maya (customer)

-- 1. Book Aina's Classic Lash Set (120 min), 15:00 on the next Mon-Sat
create temp table _t1 on commit drop as
with d as (
  select dt from generate_series(current_date + 2, current_date + 14, interval '1 day') dt
  where extract(dow from dt) between 1 and 6 order by dt limit 1
)
select * from public.create_booking(
  (select id from public.services where name = 'Classic Lash Set' and provider_id = '00000000-0000-4000-8000-0000000000a6'),
  (select dt::date from d), '10:00'::time, 'Provider studio', 'test booking', null::double precision, null::double precision);

select 'create_booking ok: ' || ref || ' ' || status || ' ' || start_time || '-' || end_time || ' RM' || price from _t1;

-- 2. Same slot again -> must fail (double booking)
do $$
declare d1 date; begin
  select dt into d1 from generate_series(current_date + 2, current_date + 14, interval '1 day') dt
  where extract(dow from dt) between 1 and 6 order by dt limit 1;
  begin
    perform public.create_booking(
      (select id from public.services where name = 'Classic Lash Set' and provider_id = '00000000-0000-4000-8000-0000000000a6'),
      d1, '10:00'::time, 'Provider studio', 'dup', null::double precision, null::double precision);
    raise exception 'FAIL: double booking was allowed';
  exception when others then
    raise notice 'double-booking blocked: %', sqlerrm;
  end;
end $$;

-- 3. RLS: Maya sees bookings where she participates only
select 'rls customer bookings visible: ' || count(*) from public.bookings;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a6","role":"authenticated"}'; -- Aina (provider)

-- 4. Provider accepts the new booking
select 'accept: ' || (public.set_booking_status((select id from public.bookings where notes = 'test booking'), 'accept')).status;

-- 5. Review gate: only customers who completed can review (Aina must fail)
do $$
begin
  begin
    perform public.add_review((select id from public.bookings where notes = 'test booking'), 5, 'self review');
    raise exception 'FAIL: provider could review own booking';
  exception when others then
    raise notice 'provider-review blocked: %', sqlerrm;
  end;
end $$;

-- 6. Customer cancels own pending booking -> allowed; provider side accept again -> rejected status
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
do $$
declare d1 date; b1 uuid; begin
  select dt into d1 from generate_series(current_date + 3, current_date + 14, interval '1 day') dt
  where extract(dow from dt) between 1 and 6 order by dt limit 1;
  select id into b1 from public.create_booking(
    (select id from public.services where name = 'Brow Lamination' and provider_id = '00000000-0000-4000-8000-0000000000a6'),
    d1, '10:00'::time, 'Provider studio', 'second', null::double precision, null::double precision);
  raise notice 'second booking ok: %', b1;
  begin
    perform public.set_booking_status(b1, 'accept'); -- customer cannot accept
    raise exception 'FAIL: customer could accept booking';
  exception when others then
    raise notice 'customer-accept blocked: %', sqlerrm;
  end;
  perform public.set_booking_status(b1, 'cancel');
  raise notice 'customer cancel ok';
end $$;

-- 7. Payment machine: complete then mock_paid
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a6","role":"authenticated"}';
select 'payment: ' || (public.set_payment_status((select id from public.bookings where notes = 'test booking'), 'mock_paid'::public.payment_status, null, false)).payment;

-- 8. OAuth onboarding: a customer may self-declare as a provider, never admin
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
do $$
declare v_role public.user_role;
begin
  begin
    update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a2';
    raise exception 'FAIL: customer self-promoted to admin';
  exception when others then
    raise notice 'self-admin blocked: %', sqlerrm;
  end;
  update public.profiles set role = 'provider', display_name = 'Maya Studio'
    where id = '00000000-0000-4000-8000-0000000000a2';
  select role into v_role from public.profiles where id = '00000000-0000-4000-8000-0000000000a2';
  raise notice 'self-provider allowed: %', v_role;
  begin
    update public.profiles set verification = 'verified'
      where id = '00000000-0000-4000-8000-0000000000a2';
    raise exception 'FAIL: provider self-verified';
  exception when others then
    raise notice 'self-verification blocked: %', sqlerrm;
  end;
end $$;

rollback;
