-- Enforce that provider earnings are only batched and marked paid once the
-- studio has submitted a payout bank account. Providers without bank details
-- are notified and their pending payouts stay held until they add one.
-- The Friday 8:00 pm (MYT) run and the 10% platform fee are unchanged.

create or replace function public.set_payout_status(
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
  if not exists (select 1 from public.payout_accounts where provider_id = po.provider_id) then
    raise exception 'Add the studio bank details before marking this payout paid.';
  end if;

  update public.payouts set status = 'paid', paid_at = now()
  where id = po.id returning * into po;

  perform public.notify(po.provider_id, 'payout', 'Payout sent',
    'RM ' || to_char(po.net, 'FM999990.00') || ' was transferred to your bank account.');
  perform public.record_event('payout_paid', auth.uid()::text, po.provider_id, po.booking_id,
    jsonb_build_object('net', po.net));
  return po;
end $$;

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
  batch public.payout_batches;
begin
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

  if exists (
    select 1 from public.payouts po
    where po.batch_id = p_batch_id and po.status = 'pending'
      and not exists (select 1 from public.payout_accounts pa where pa.provider_id = po.provider_id)
  ) then
    raise exception 'Some payouts in this run are missing bank details.';
  end if;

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
