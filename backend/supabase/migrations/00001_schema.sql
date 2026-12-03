-- ============================================================================
-- Glamoora schema â€” enums, tables, helpers, triggers.
-- Port of glamoora-rn/src/db/local.ts + src/types.ts to server-enforced SQL.
-- Every identity rule that lived client-side moves here (RLS + rule functions
-- in the later migrations) so it holds no matter which client calls.
-- ============================================================================

create extension if not exists pgcrypto;

-- Hosted Supabase installs pgcrypto (gen_random_bytes) into the `extensions`
-- schema; this session-wide path lets table defaults and function bodies
-- resolve it, and Postgres stores the qualified reference permanently.
set search_path = public, extensions;

/* ============================= enums ============================= */

create type public.user_role            as enum ('customer', 'provider', 'admin');
create type public.verification_status  as enum ('unverified', 'pending', 'verified', 'suspended');
create type public.booking_status       as enum ('pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show');
create type public.payment_status       as enum ('unpaid', 'mock_paid', 'refunded');
create type public.location_type        as enum ('provider', 'customer', 'both');
create type public.id_doc_type          as enum ('ic', 'passport');
create type public.application_status   as enum ('draft', 'submitted', 'under_review', 'approved', 'changes_requested', 'rejected');
create type public.credential_status    as enum ('pending', 'approved', 'rejected');
create type public.report_target        as enum ('provider', 'portfolio', 'review');
create type public.report_status        as enum ('open', 'resolved', 'dismissed');
create type public.visit_event_type     as enum ('kit_packed', 'on_the_way', 'arrived', 'in_service', 'complete');

/* ============================= helpers ============================= */

create function public.haversine_km(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) returns double precision
language sql immutable as $$
  select 6371 * acos(least(1, greatest(-1,
    cos(radians(lat1)) * cos(radians(lat2)) * cos(radians(lng2) - radians(lng1))
    + sin(radians(lat1)) * sin(radians(lat2))
  )));
$$;

-- Generic updated_at stamper.
create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

/* ============================= tables ============================= */

create table public.categories (
  id      text primary key,
  name    text not null,
  description    text not null default '',
  icon    text not null default '',
  active  boolean not null default true
);

-- One row per auth user. Provider columns live here too (1:1 with the user),
-- so a provider's profile id *is* their user id â€” ownership checks reduce to
-- `provider_id = auth.uid()`.
create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  role           public.user_role not null default 'customer',
  name           text not null default '',
  phone          text not null default '',
  area           text not null default '',
  lat            double precision not null default 0,
  lng            double precision not null default 0,
  /* provider-only columns */
  display_name   text not null default '',
  bio            text not null default '',
  addr           text not null default '',
  radius_km      integer not null default 10 check (radius_km > 0),
  verification   public.verification_status not null default 'unverified',
  avg            numeric(3,1) not null default 0,
  review_count   integer not null default 0,
  category_ids   text[] not null default '{}',
  photo          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.services (
  id             uuid primary key default gen_random_uuid(),
  provider_id    uuid not null references public.profiles(id) on delete cascade,
  category_id    text not null references public.categories(id),
  name           text not null default 'New service',
  description           text not null default '',
  price          numeric(10,2) not null default 0 check (price >= 0),
  duration       integer not null default 60 check (duration > 0),
  location_type  public.location_type not null default 'provider',
  active         boolean not null default true,
  photo          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on public.services (provider_id);
create index on public.services (category_id, active);

create table public.portfolio (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  service_id   uuid references public.services(id) on delete set null,
  art          text not null default '',
  grad         text not null default 'g1',
  caption      text not null default '',
  photo        text not null default '',
  created_at   timestamptz not null default now()
);
create index on public.portfolio (provider_id);

create table public.availability (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  day          integer not null check (day between 0 and 6),
  start_time   time not null default '10:00',
  end_time     time not null default '18:00',
  active       boolean not null default true,
  check (start_time < end_time),
  unique (provider_id, day)
);

create table public.breaks (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  day          integer not null check (day between 0 and 6),
  start_time   time not null,
  end_time     time not null,
  check (start_time < end_time)
);
create index on public.breaks (provider_id, day);

create table public.blocked_slots (
  id           uuid primary key default gen_random_uuid(),
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  block_date   date not null,
  start_time   time not null,
  end_time     time not null,
  reason       text not null default 'Blocked',
  check (start_time < end_time)
);
create index on public.blocked_slots (provider_id, block_date);

create table public.bookings (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default 'GLM-' || upper(encode(gen_random_bytes(3), 'hex')),
  customer_id     uuid not null references public.profiles(id) on delete cascade,
  provider_id     uuid not null references public.profiles(id) on delete cascade,
  service_id      uuid not null references public.services(id) on delete restrict,
  booking_date    date not null,
  start_time      time,
  end_time        time,
  /* Travel-buffer hold range for at-home bookings (TDD Â§5); null for studio
     bookings, where they mirror start/end. */
  hold_start      time,
  hold_end        time,
  price           numeric(10,2) not null default 0,
  location        text not null default '',
  loc_type        public.location_type not null default 'provider',
  notes           text not null default '',
  status          public.booking_status not null default 'pending',
  payment         text not null default 'Pay after service',
  payment_status  public.payment_status not null default 'unpaid',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_time is null or start_time is null or end_time > start_time)
);
create index on public.bookings (provider_id, booking_date);
create index on public.bookings (customer_id);

create table public.reviews (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null unique references public.bookings(id) on delete cascade,
  customer_id  uuid not null references public.profiles(id) on delete cascade,
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  rating       integer not null check (rating between 1 and 5),
  comment      text not null default '',
  created_at   timestamptz not null default now()
);
create index on public.reviews (provider_id);

create table public.favourites (
  customer_id  uuid not null references public.profiles(id) on delete cascade,
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (customer_id, provider_id)
);

create table public.notifs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  type        text not null default '',
  title       text not null default '',
  msg         text not null default '',
  read        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index on public.notifs (user_id, created_at desc);

create table public.analytics_events (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  /* 'system' for events with no signed-in actor. */
  actor_id    text not null default 'system',
  role        text not null default 'system',
  provider_id uuid references public.profiles(id) on delete set null,
  booking_id  uuid references public.bookings(id) on delete set null,
  meta        jsonb,
  created_at  timestamptz not null default now()
);
create index on public.analytics_events (created_at desc);

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  uuid not null references public.profiles(id) on delete cascade,
  target_type  public.report_target not null,
  target_id    uuid not null,
  /* The provider that owns the reported content, so admins act in one place. */
  provider_id  uuid not null references public.profiles(id) on delete cascade,
  reason       text not null,
  detail       text not null default '',
  status       public.report_status not null default 'open',
  resolution   text not null default '',
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
/* One open report per reporter per target (mirrors the demo dedupe). */
create unique index on public.reports (reporter_id, target_type, target_id)
  where status = 'open';

/* Restricted identity evidence â€” outside `profiles` so public profile reads
   never carry identity images (PRD Â§7). */
create table public.id_docs (
  provider_id   uuid primary key references public.profiles(id) on delete cascade,
  type          public.id_doc_type not null,
  front         text not null,
  back          text,
  submitted_at  timestamptz not null default now(),
  /* IC carries both sides; passport is one page only. */
  check ((type = 'ic' and back is not null) or (type = 'passport' and back is null))
);

create table public.applications (
  id               uuid primary key default gen_random_uuid(),
  provider_id      uuid not null references public.profiles(id) on delete cascade,
  status           public.application_status not null default 'draft',
  submitted_at     timestamptz,
  reviewed_at      timestamptz,
  reviewer_id      uuid references public.profiles(id) on delete set null,
  decision_reason  text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index on public.applications (provider_id, updated_at desc);

create table public.credentials (
  id                 uuid primary key default gen_random_uuid(),
  application_id     uuid not null references public.applications(id) on delete cascade,
  type               text not null,
  issuing_authority  text not null default '',
  reference_number   text not null default '',
  expires_at         date,
  files              text[] not null default '{}',
  review_status      public.credential_status not null default 'pending',
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  check (array_length(files, 1) between 1 and 4)
);

create table public.travel_profiles (
  provider_id            uuid primary key references public.profiles(id) on delete cascade,
  mobile_enabled         boolean not null default false,
  radius_km              integer not null default 10 check (radius_km > 0),
  coverage_areas         text[] not null default '{}',
  travel_buffer_minutes  integer not null default 30 check (travel_buffer_minutes between 0 and 240),
  minimum_lead_minutes   integer not null default 120 check (minimum_lead_minutes >= 0),
  /* SurchargePolicy flattened: both null when no surcharge applies. */
  surcharge_free_km      numeric(6,2),
  surcharge_per_km       numeric(6,2)
);

create table public.customer_addresses (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references public.profiles(id) on delete cascade,
  label          text not null,
  address_line   text not null,
  lat            double precision not null default 0,
  lng            double precision not null default 0,
  instructions   text not null default '',
  is_default     boolean not null default false,
  created_at     timestamptz not null default now()
);
create index on public.customer_addresses (customer_id);

/* Immutable per-booking record for an at-home appointment. The exact address
   snapshot lives here â€” the booking row only carries the label (ARD-CUST-03). */
create table public.home_visits (
  booking_id      uuid primary key references public.bookings(id) on delete cascade,
  addr_customer   uuid not null references public.profiles(id) on delete cascade,
  addr_label      text not null,
  addr_line       text not null,
  addr_lat        double precision not null default 0,
  addr_lng        double precision not null default 0,
  addr_notes      text not null default '',
  arrival_start   time,
  arrival_end     time,
  /* [{ id, label, hint, done }] â€” provider-authored, customer-ticked. */
  prep_items      jsonb not null default '[]'
);

create table public.visit_events (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null references public.bookings(id) on delete cascade,
  type         public.visit_event_type not null,
  note         text not null default '',
  actor_id     uuid references public.profiles(id) on delete set null,
  occurred_at  timestamptz not null default now(),
  /* Append-only: one event of each type per booking. */
  unique (booking_id, type)
);
create index on public.visit_events (booking_id, occurred_at);

/* ============================= role helpers ============================= */

-- The caller's role. SECURITY DEFINER so RLS policies on `profiles` cannot
-- recurse while it is being read. Defined after the tables because SQL
-- functions are body-checked at creation time.
create function public.app_role() returns public.user_role
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(
    (select p.role from public.profiles p where p.id = auth.uid()),
    'customer'::public.user_role
  );
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select public.app_role() = 'admin';
$$;

/* ============================= triggers ============================= */

create trigger touch_updated_at before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger touch_updated_at before update on public.services
  for each row execute function public.touch_updated_at();
create trigger touch_updated_at before update on public.bookings
  for each row execute function public.touch_updated_at();
create trigger touch_updated_at before update on public.applications
  for each row execute function public.touch_updated_at();

-- Create a profile row for every new auth user. Signup metadata carries the
-- role / name / phone / area; the app passes these through auth.sign_up().
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.profiles (id, role, name, phone, area, lat, lng)
  values (
    new.id,
    coalesce((new.raw_user_meta_data ->> 'role')::public.user_role, 'customer'),
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'area', ''),
    coalesce((new.raw_user_meta_data ->> 'lat')::double precision, 0),
    coalesce((new.raw_user_meta_data ->> 'lng')::double precision, 0)
  );
  return new;
exception
  when others then
    -- Never block auth signup on profile creation; it can be patched later.
    return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Averages are recomputed from the full review set (PRD): insert/delete on
-- reviews refreshes the owning profile so the numbers can never drift.
create function public.recompute_profile_rating() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_provider uuid := coalesce(new.provider_id, old.provider_id);
  v_avg numeric(3,1);
  v_count integer;
begin
  select round(avg(rating)::numeric, 1), count(*)
    into v_avg, v_count
    from public.reviews where provider_id = v_provider;
  update public.profiles
    set avg = coalesce(v_avg, 0), review_count = coalesce(v_count, 0)
    where id = v_provider;
  return coalesce(new, old);
end $$;

create trigger reviews_recompute_rating after insert or delete on public.reviews
  for each row execute function public.recompute_profile_rating();

-- The first saved address becomes the default automatically (demo parity).
create function public.set_default_address() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (
    select 1 from public.customer_addresses
    where customer_id = new.customer_id and id <> new.id and is_default
  ) then
    new.is_default := true;
  end if;
  return new;
end $$;

create trigger default_address before insert on public.customer_addresses
  for each row execute function public.set_default_address();

-- Clients may edit their own profile columns, but never their own role or
-- verification badge (honest verification, PRD Â§15) â€” admins only.
create function public.prevent_profile_elevation() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then
    return new; -- seed / service-role writes
  end if;
  if not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Role changes are managed by Glamoora admins.';
    end if;
    if new.verification is distinct from old.verification then
      raise exception 'Verification changes are managed by Glamoora admins.';
    end if;
  end if;
  new.avg := old.avg;
  new.review_count := old.review_count;
  return new;
end $$;

create trigger guard_profile before update on public.profiles
  for each row execute function public.prevent_profile_elevation();
