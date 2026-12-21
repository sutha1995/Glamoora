-- ============================================================================
-- Weekly payout cut-off: Friday 12:00 pm Malaysia time.
--
-- The Friday 8:00 pm (MYT) run may only sweep earnings that existed on or
-- before that Friday's 12:00 pm cut-off. Later earnings stay pending and roll
-- into the following Friday's run. The existing cron schedule (12:00 UTC every
-- Friday = 8:00 pm MYT) is unchanged.
-- ============================================================================

create or replace function public.run_weekly_payout_batch()
returns public.payout_batches
language plpgsql security definer set search_path = public, extensions as $$
declare
  open_batch public.payout_batches;
  v_pending integer;
  v_due integer;
  v_count integer;
  v_gross numeric(10,2);
  v_fee numeric(10,2);
  v_net numeric(10,2);
  v_myt timestamp;
  v_run_date date;
  v_cutoff timestamptz;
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

  v_myt := now() at time zone 'Asia/Kuala_Lumpur';
  v_run_date := v_myt::date + ((5 - extract(dow from v_myt)::int + 7) % 7);
  v_cutoff := (v_run_date + time '12:00') at time zone 'Asia/Kuala_Lumpur';

  select count(*) into v_due
  from public.payouts
  where status = 'pending' and batch_id is null and created_at <= v_cutoff;
  if v_due = 0 then
    -- Only earnings received after the cut-off exist; they belong to next week.
    return null;
  end if;

  -- Notify studios whose cleared earnings are held until bank details are added.
  perform public.notify(po.provider_id, 'payout', 'Bank details needed for Friday payout',
    'Add your bank account in Banking & payouts before Friday 12:00 pm (MYT) so your cleared earnings can join the 8:00 pm run.')
  from (
    select distinct p.provider_id
    from public.payouts p
    where p.status = 'pending' and p.batch_id is null
      and p.created_at <= v_cutoff
      and not exists (select 1 from public.payout_accounts pa where pa.provider_id = p.provider_id)
  ) po;

  select count(*), coalesce(sum(po.gross),0), coalesce(sum(po.fee),0), coalesce(sum(po.net),0)
    into v_count, v_gross, v_fee, v_net
  from public.payouts po
  where po.status = 'pending' and po.batch_id is null
    and po.created_at <= v_cutoff
    and exists (select 1 from public.payout_accounts pa where pa.provider_id = po.provider_id);
  if v_count = 0 then
    return null;
  end if;

  -- Label with the Friday of this run, Malaysia time.
  v_label := 'Fri ' || to_char(v_run_date, 'DD Mon') || U&' \00B7 8:00 pm payout run';

  insert into public.payout_batches (label, count, total_gross, total_fee, total_net)
  values (v_label, v_count, v_gross, v_fee, v_net)
  returning * into batch;

  update public.payouts po set batch_id = batch.id
  where po.status = 'pending' and po.batch_id is null
    and po.created_at <= v_cutoff
    and exists (select 1 from public.payout_accounts pa where pa.provider_id = po.provider_id);

  perform public.notify(po.provider_id, 'payout', 'Weekly payout scheduled',
    'RM ' || to_char(po.net, 'FM999990.00') || ' is in the ' || batch.label || U&' \2014 paid out after 8:00 pm Friday.')
  from public.payouts po where po.batch_id = batch.id;

  perform public.record_event('payout_batch_created', coalesce(auth.uid()::text, 'system'), null, null,
    jsonb_build_object('count', batch.count, 'total_net', batch.total_net));
  return batch;
end $$;
