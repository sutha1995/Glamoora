-- ============================================================================
-- 00012 — transactional email outbox
--
-- Queues five transactional emails in the same database transaction as the
-- action that triggered them:
--   welcome_customer   auth signup (email or Google) as a customer
--   welcome_provider   provider signup, or customer -> provider upgrade
--   reminder_24h       confirmed booking, 24 hours before start
--   reminder_1h        confirmed booking, 1 hour before start
--   payout_statement   weekly payout batch confirmed as paid
--
-- The send-emails Edge Function claims due rows with the service role, renders
-- the payload, and delivers through Resend. No client role can read the table
-- (recipient addresses and payout details stay server-side). pg_cron invokes
-- the function every minute when the Vault secrets are configured; see
-- backend/README.md.
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

/* ---------- outbox ---------- */

create table public.email_outbox (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid references public.profiles(id) on delete set null,
  recipient_email     text not null,
  template            text not null,
  subject             text not null,
  payload             jsonb not null default '{}'::jsonb,
  status              text not null default 'queued',
  scheduled_at        timestamptz not null default now(),
  attempts            integer not null default 0,
  last_error          text,
  provider_message_id text,
  dedupe_key          text not null unique,
  booking_id          uuid references public.bookings(id) on delete set null,
  payout_batch_id     uuid references public.payout_batches(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  sent_at             timestamptz,
  constraint email_outbox_template_check check (
    template in ('welcome_customer', 'welcome_provider', 'reminder_24h', 'reminder_1h', 'payout_statement')
  ),
  constraint email_outbox_status_check check (
    status in ('queued', 'sending', 'sent', 'failed', 'cancelled')
  ),
  constraint email_outbox_recipient_check check (char_length(btrim(recipient_email)) between 3 and 320),
  constraint email_outbox_subject_check check (char_length(btrim(subject)) between 1 and 200),
  constraint email_outbox_dedupe_check check (char_length(dedupe_key) between 1 and 200),
  constraint email_outbox_attempts_check check (attempts between 0 and 100),
  constraint email_outbox_error_check check (last_error is null or char_length(last_error) <= 1000),
  constraint email_outbox_provider_message_check check (
    provider_message_id is null or char_length(provider_message_id) <= 200
  )
);

create index email_outbox_due_idx on public.email_outbox (status, scheduled_at)
  where status in ('queued', 'sending');
create index email_outbox_booking_idx on public.email_outbox (booking_id)
  where booking_id is not null;
create index email_outbox_batch_idx on public.email_outbox (payout_batch_id)
  where payout_batch_id is not null;
create index email_outbox_user_idx on public.email_outbox (user_id, created_at desc);

alter table public.email_outbox enable row level security;

-- Server-only table: Edge Functions use the service role; no client policies.
revoke all on table public.email_outbox from public, anon, authenticated;
grant all on table public.email_outbox to service_role;

/* ---------- internal queue helper ---------- */

-- Resolves the user's auth email at queue time and inserts once per dedupe key.
-- A cancelled row may be reactivated when the same reminder is scheduled again.
create function public.email_queue_for_user(
  p_user_id uuid,
  p_template text,
  p_subject text,
  p_payload jsonb,
  p_dedupe_key text,
  p_scheduled_at timestamptz default now(),
  p_booking_id uuid default null,
  p_payout_batch_id uuid default null
) returns public.email_outbox
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_email text;
  v_subject text;
  v_row public.email_outbox;
begin
  if p_template not in ('welcome_customer', 'welcome_provider', 'reminder_24h', 'reminder_1h', 'payout_statement') then
    raise exception 'Unknown email template: %', p_template;
  end if;
  if coalesce(btrim(p_dedupe_key), '') = '' then
    raise exception 'A dedupe key is required for transactional email.';
  end if;

  select nullif(btrim(u.email), '') into v_email
  from auth.users u
  where u.id = p_user_id;
  if v_email is null then
    return null;
  end if;

  -- Headers are single-line: collapse CR/LF and tabs before storing.
  v_subject := left(btrim(regexp_replace(coalesce(p_subject, ''), '[[:space:]]+', ' ', 'g')), 200);

  insert into public.email_outbox (
    user_id, recipient_email, template, subject, payload, dedupe_key,
    scheduled_at, booking_id, payout_batch_id
  ) values (
    p_user_id,
    left(v_email, 320),
    p_template,
    case when v_subject = '' then '(no subject)' else v_subject end,
    coalesce(p_payload, '{}'::jsonb),
    left(btrim(p_dedupe_key), 200),
    coalesce(p_scheduled_at, now()),
    p_booking_id,
    p_payout_batch_id
  )
  on conflict (dedupe_key) do update
    set user_id = excluded.user_id,
        recipient_email = excluded.recipient_email,
        subject = excluded.subject,
        payload = excluded.payload,
        status = 'queued',
        scheduled_at = excluded.scheduled_at,
        attempts = 0,
        last_error = null,
        provider_message_id = null,
        booking_id = excluded.booking_id,
        payout_batch_id = excluded.payout_batch_id,
        updated_at = now(),
        sent_at = null
    where email_outbox.status = 'cancelled'
  returning * into v_row;

  if not found then
    select * into v_row from public.email_outbox where dedupe_key = left(btrim(p_dedupe_key), 200);
  end if;
  return v_row;
end $$;

revoke all on function public.email_queue_for_user(uuid, text, text, jsonb, text, timestamptz, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.email_queue_for_user(uuid, text, text, jsonb, text, timestamptz, uuid, uuid)
  to service_role;

/* ---------- welcome emails ---------- */

-- Signup trigger (email + Google OAuth). The profile insert and welcome queue
-- share a subtransaction so a queued email can never prevent signup; the
-- nested exception also keeps a queue failure from rolling back the profile.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_role public.user_role;
  v_name text;
  v_area text;
  v_cats text[] := '{}';
  v_studio text;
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
  v_studio := left(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    v_name || ' Studio'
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
    case when v_role = 'provider' then v_studio else '' end,
    case when v_role = 'provider'
      then left(coalesce(new.raw_user_meta_data ->> 'bio', ''), 2000)
      else '' end,
    case when v_role = 'provider'
      then left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'addr'), ''), v_area || ' area, Kuala Lumpur'), 300)
      else '' end,
    case when v_role = 'provider' then v_cats else '{}'::text[] end
  );

  begin
    if v_role = 'provider' then
      perform public.email_queue_for_user(
        new.id,
        'welcome_provider',
        'Welcome to Glamoora Studio, ' || v_studio,
        jsonb_build_object('name', v_name, 'studioName', v_studio),
        'welcome_provider:' || new.id::text,
        now(),
        null,
        null
      );
    else
      perform public.email_queue_for_user(
        new.id,
        'welcome_customer',
        'Welcome to Glamoora, ' || v_name,
        jsonb_build_object('name', v_name),
        'welcome_customer:' || new.id::text,
        now(),
        null,
        null
      );
    end if;
  exception
    when others then null;
  end;

  return new;
exception
  when others then
    -- Never block auth signup on profile creation; it can be patched later.
    return new;
end $$;

-- A customer promoting through becomeProvider (or any customer -> provider
-- role update) gets the studio welcome once; direct provider signups already
-- received it from handle_new_user and share the same dedupe key.
create function public.email_queue_provider_welcome() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_studio text;
begin
  if auth.uid() is null then
    return new; -- seed / service-role writes
  end if;
  v_studio := left(coalesce(nullif(btrim(new.display_name), ''), nullif(btrim(new.name), '') || ' Studio', 'your studio'), 120);
  begin
    perform public.email_queue_for_user(
      new.id,
      'welcome_provider',
      'Welcome to Glamoora Studio, ' || v_studio,
      jsonb_build_object(
        'name', coalesce(nullif(btrim(new.name), ''), 'there'),
        'studioName', v_studio
      ),
      'welcome_provider:' || new.id::text,
      now(),
      null,
      null
    );
  exception
    when others then null;
  end;
  return new;
end $$;

drop trigger if exists email_welcome_provider_upgrade on public.profiles;
create trigger email_welcome_provider_upgrade
  after update of role on public.profiles
  for each row
  when (old.role = 'customer'::public.user_role and new.role = 'provider'::public.user_role)
  execute function public.email_queue_provider_welcome();

/* ---------- confirmed-booking reminders ---------- */

-- Any transition into confirmed (or change to its date/time) re-derives the
-- two reminder rows; leaving confirmed cancels still-queued reminders. Sent
-- history stays untouched.
create function public.email_queue_booking_reminders() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_start timestamptz;
  v_rem24 timestamptz;
  v_rem1 timestamptz;
  v_service text;
  v_provider text;
  v_customer text;
  v_payload jsonb;
  v_time_key text;
begin
  if tg_op = 'UPDATE'
     and old.status = new.status
     and old.booking_date = new.booking_date
     and old.start_time is not distinct from new.start_time
     and old.end_time is not distinct from new.end_time then
    return new;
  end if;

  update public.email_outbox
  set status = 'cancelled', updated_at = now()
  where booking_id = new.id
    and template in ('reminder_24h', 'reminder_1h')
    and status = 'queued';

  if new.status <> 'confirmed' or new.start_time is null then
    return new;
  end if;

  v_start := (new.booking_date + new.start_time) at time zone 'Asia/Kuala_Lumpur';
  if v_start <= now() then
    return new;
  end if;

  select coalesce(nullif(btrim(s.name), ''), 'your appointment')
    into v_service
  from public.services s where s.id = new.service_id;

  select coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.name), ''), 'Your professional')
    into v_provider
  from public.profiles p where p.id = new.provider_id;

  select coalesce(nullif(btrim(u.name), ''), 'there')
    into v_customer
  from public.profiles u where u.id = new.customer_id;

  v_service := coalesce(v_service, 'your appointment');
  v_provider := coalesce(v_provider, 'Your professional');
  v_customer := coalesce(v_customer, 'there');

  v_payload := jsonb_build_object(
    'bookingId', new.id,
    'ref', coalesce(new.ref, ''),
    'serviceName', v_service,
    'providerName', v_provider,
    'customerName', v_customer,
    'date', to_char(new.booking_date, 'YYYY-MM-DD'),
    'start', to_char(new.start_time, 'HH24:MI'),
    'end', case when new.end_time is null then null else to_char(new.end_time, 'HH24:MI') end,
    'location', coalesce(new.location, ''),
    'locType', new.loc_type::text
  );
  v_time_key := to_char(new.booking_date, 'YYYY-MM-DD') || 'T' || to_char(new.start_time, 'HH24MI');

  v_rem24 := v_start - interval '24 hours';
  if v_rem24 > now() then
    begin
      perform public.email_queue_for_user(
        new.customer_id,
        'reminder_24h',
        'Appointment reminder: ' || v_service || ' on '
          || to_char(new.booking_date, 'FMDD Mon YYYY') || ' at ' || to_char(new.start_time, 'HH24:MI'),
        v_payload,
        'reminder_24h:' || new.id::text || ':' || v_time_key,
        v_rem24,
        new.id,
        null
      );
    exception
      when others then null;
    end;
  end if;

  v_rem1 := v_start - interval '1 hour';
  if v_rem1 > now() then
    begin
      perform public.email_queue_for_user(
        new.customer_id,
        'reminder_1h',
        'Starting soon: ' || v_service || ' at ' || to_char(new.start_time, 'HH24:MI'),
        v_payload,
        'reminder_1h:' || new.id::text || ':' || v_time_key,
        v_rem1,
        new.id,
        null
      );
    exception
      when others then null;
    end;
  end if;

  return new;
end $$;

drop trigger if exists email_booking_reminders on public.bookings;
create trigger email_booking_reminders
  after insert or update on public.bookings
  for each row
  execute function public.email_queue_booking_reminders();

/* ---------- payout statements (only when a batch is confirmed paid) ---------- */

-- Same payout confirmation as 00005, plus one income statement per provider
-- with paid lines in the batch. Manual per-payout status changes do not send.
create or replace function public.confirm_payout_batch(p_batch_id uuid)
returns public.payout_batches
language plpgsql security definer set search_path = public, extensions as $$
declare
  batch public.payout_batches;
  v_provider record;
  v_name text;
  v_lines jsonb;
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

  for v_provider in
    select po.provider_id,
           coalesce(sum(po.gross), 0)::numeric(10,2) as total_gross,
           coalesce(sum(po.fee), 0)::numeric(10,2) as total_fee,
           coalesce(sum(po.net), 0)::numeric(10,2) as total_net
    from public.payouts po
    where po.batch_id = p_batch_id and po.status = 'paid'
    group by po.provider_id
  loop
    select coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.name), ''), 'there')
      into v_name
    from public.profiles p where p.id = v_provider.provider_id;

    select jsonb_agg(
      jsonb_build_object(
        'bookingId', po.booking_id,
        'ref', coalesce(b.ref, ''),
        'serviceName', coalesce(nullif(btrim(s.name), ''), 'Appointment'),
        'date', coalesce(to_char(b.booking_date, 'YYYY-MM-DD'), ''),
        'start', coalesce(to_char(b.start_time, 'HH24:MI'), ''),
        'gross', po.gross,
        'fee', po.fee,
        'net', po.net
      )
      order by b.booking_date, b.start_time, b.ref
    ) into v_lines
    from public.payouts po
    left join public.bookings b on b.id = po.booking_id
    left join public.services s on s.id = b.service_id
    where po.batch_id = p_batch_id
      and po.provider_id = v_provider.provider_id
      and po.status = 'paid';

    begin
      perform public.email_queue_for_user(
        v_provider.provider_id,
        'payout_statement',
        'Your Glamoora payout statement · RM ' || to_char(v_provider.total_net, 'FM999999990.00'),
        jsonb_build_object(
          'providerName', coalesce(v_name, 'there'),
          'batchId', batch.id,
          'batchLabel', batch.label,
          'paidAt', batch.paid_at,
          'totalGross', v_provider.total_gross,
          'totalFee', v_provider.total_fee,
          'totalNet', v_provider.total_net,
          'lines', coalesce(v_lines, '[]'::jsonb)
        ),
        'payout_statement:' || p_batch_id::text || ':' || v_provider.provider_id::text,
        batch.paid_at,
        null,
        p_batch_id
      );
    exception
      when others then null;
    end;
  end loop;

  perform public.record_event('payout_batch_paid', auth.uid()::text, null, null,
    jsonb_build_object('count', batch.count, 'total_net', batch.total_net));
  return batch;
end $$;

/* ---------- delivery worker RPCs (service role only) ---------- */

-- Requeues abandoned 'sending' rows (e.g. an Edge Function crash) and claims up
-- to p_limit due rows atomically. Attempts increment at claim time.
create function public.claim_email_outbox(p_limit integer default 10)
returns setof public.email_outbox
language plpgsql security definer set search_path = public, extensions as $$
begin
  update public.email_outbox
  set status = case when attempts >= 5 then 'failed' else 'queued' end,
      last_error = coalesce(last_error, 'Delivery timed out'),
      updated_at = now()
  where status = 'sending'
    and updated_at < now() - interval '10 minutes';

  return query
  with due as (
    select e.id
    from public.email_outbox e
    where e.status = 'queued'
      and e.scheduled_at <= now()
    order by e.scheduled_at, e.created_at
    limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update skip locked
  )
  update public.email_outbox e
  set status = 'sending',
      attempts = e.attempts + 1,
      updated_at = now()
  from due
  where e.id = due.id
  returning e.*;
end $$;

create function public.complete_email_outbox(
  p_id uuid,
  p_provider_message_id text default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update public.email_outbox
  set status = 'sent',
      provider_message_id = left(nullif(btrim(coalesce(p_provider_message_id, '')), ''), 200),
      last_error = null,
      sent_at = now(),
      updated_at = now()
  where id = p_id and status = 'sending';
end $$;

create function public.fail_email_outbox(
  p_id uuid,
  p_error text,
  p_retry_after_seconds integer default null,
  p_permanent boolean default false
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_attempts integer;
  v_delay integer;
begin
  select attempts into v_attempts
  from public.email_outbox
  where id = p_id and status = 'sending'
  for update;
  if not found then return; end if;

  if p_permanent or v_attempts >= 5 then
    update public.email_outbox
    set status = 'failed',
        last_error = left(coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'Email delivery failed'), 1000),
        updated_at = now()
    where id = p_id;
  else
    v_delay := case v_attempts when 1 then 30 when 2 then 60 when 3 then 120 else 240 end;
    if p_retry_after_seconds is not null then
      v_delay := greatest(v_delay, least(p_retry_after_seconds, 3600));
    end if;
    update public.email_outbox
    set status = 'queued',
        scheduled_at = now() + make_interval(secs => v_delay),
        last_error = left(coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'Email delivery failed'), 1000),
        updated_at = now()
    where id = p_id;
  end if;
end $$;

revoke all on function public.claim_email_outbox(integer) from public, anon, authenticated;
revoke all on function public.complete_email_outbox(uuid, text) from public, anon, authenticated;
revoke all on function public.fail_email_outbox(uuid, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.claim_email_outbox(integer) to service_role;
grant execute on function public.complete_email_outbox(uuid, text) to service_role;
grant execute on function public.fail_email_outbox(uuid, text, integer, boolean) to service_role;

/* ---------- trigger function privileges ---------- */

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.email_queue_provider_welcome() from public, anon, authenticated;
revoke all on function public.email_queue_booking_reminders() from public, anon, authenticated;

/* ---------- every-minute dispatch trigger via Vault ---------- */

-- Reads the project URL and service-role key from Vault; returns null until
-- both secrets are created, so the schedule can ship safely in migrations.
-- The Edge Function has verify_jwt = false and validates the service-role
-- bearer token itself.
create function public.dispatch_email_outbox()
returns bigint
language plpgsql security definer set search_path = public, extensions, vault as $$
declare
  v_url text;
  v_key text;
  v_request bigint;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'glamoora_project_url'
  limit 1;
  select decrypted_secret into v_key
  from vault.decrypted_secrets
  where name = 'glamoora_service_role_key'
  limit 1;

  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_key), '') = '' then
    return null;
  end if;

  select net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/send-emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) into v_request;
  return v_request;
end $$;

revoke all on function public.dispatch_email_outbox() from public, anon, authenticated;
grant execute on function public.dispatch_email_outbox() to service_role;

select cron.unschedule('glamoora-email-outbox')
where exists (select 1 from cron.job where jobname = 'glamoora-email-outbox');
select cron.schedule('glamoora-email-outbox', '* * * * *', 'select public.dispatch_email_outbox()');
