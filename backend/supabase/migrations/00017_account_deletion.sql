-- ============================================================================
-- In-app account deletion (App Store guideline 5.1.1(v) / Google Play).
--
-- Account owners can permanently close their account from Profile/Settings.
-- Financial records (completed/cancelled bookings, paid payouts, settled
-- refunds) are retained under a pseudonymous profile id for accounting and
-- legal obligations; personal details, media, bank details, addresses,
-- reviews, reports, notifications and analytics are removed or scrubbed.
-- Sign-in is disabled and all auth sessions/identities are removed.
-- ============================================================================

alter table public.profiles add column if not exists deleted_at timestamptz;

/* ---------- allow only delete_my_account() to bypass the elevation guard ---------- */

create or replace function public.prevent_profile_elevation() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then
    return new; -- seed / service-role writes
  end if;

  -- delete_my_account() sets this transaction-local flag before it scrubs the
  -- profile and recomputes ratings for providers who lost the user's reviews.
  if current_setting('glamoora.account_deletion', true) = 'on' then
    return new;
  end if;

  if not public.is_admin() then
    if old.deleted_at is not null then
      raise exception 'This account has been deleted.';
    end if;
    if new.deleted_at is distinct from old.deleted_at then
      raise exception 'Account deletion is managed by Glamoora.';
    end if;
    if new.role is distinct from old.role then
      -- A customer may self-declare as a provider (matches provider signup).
      -- Any other role change — including to admin — stays admin-only.
      if not (
        old.role = 'customer'
        and new.role = 'provider'
        and auth.uid() = old.id
      ) then
        raise exception 'Role changes are managed by Glamoora admins.';
      end if;
    end if;
    if new.verification is distinct from old.verification then
      raise exception 'Verification changes are managed by Glamoora admins.';
    end if;
  end if;

  new.avg := old.avg;
  new.review_count := old.review_count;
  return new;
end $$;

/* ---------- self-service account deletion ---------- */

create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
  v_deleted timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in to delete your account.';
  end if;

  select role, deleted_at
    into v_role, v_deleted
    from public.profiles
   where id = v_uid
   for update;

  if not found then
    raise exception 'Account profile not found.';
  end if;
  if v_role = 'admin' then
    raise exception 'Admin accounts cannot be deleted in the app.';
  end if;
  if v_deleted is not null then
    raise exception 'This account has already been deleted.';
  end if;

  if exists (
    select 1 from public.bookings
     where (customer_id = v_uid or provider_id = v_uid)
       and status in ('pending'::public.booking_status, 'confirmed'::public.booking_status)
  ) then
    raise exception 'You still have active bookings. Complete or cancel them before deleting your account.';
  end if;

  if exists (
    select 1 from public.payouts
     where provider_id = v_uid
       and status = 'pending'::public.payout_status
  ) then
    raise exception 'You still have pending payouts. Wait for them to be paid before deleting your account.';
  end if;

  if exists (
    select 1 from public.refund_requests
     where (customer_id = v_uid or provider_id = v_uid)
       and status = 'requested'
  ) then
    raise exception 'You still have a refund request under review. Wait for it to be resolved before deleting your account.';
  end if;

  perform set_config('glamoora.account_deletion', 'on', true);

  -- Moderation reports that reference this user, their provider, or their reviews.
  delete from public.reports
   where reporter_id = v_uid
      or provider_id = v_uid
      or (target_type = 'review' and target_id in (
            select id from public.reviews where customer_id = v_uid
          ));

  -- Reviews written by the user, and reviews of a deleted provider.
  delete from public.reviews
   where customer_id = v_uid or provider_id = v_uid;

  -- Private customer data.
  delete from public.customer_addresses where customer_id = v_uid;
  delete from public.notifs where user_id = v_uid;
  delete from public.favourites where customer_id = v_uid or provider_id = v_uid;

  -- Provider catalogue and restricted verification material.
  delete from public.portfolio where provider_id = v_uid;
  delete from public.id_docs where provider_id = v_uid;
  delete from public.credentials
   where application_id in (select id from public.applications where provider_id = v_uid);
  delete from public.applications where provider_id = v_uid;
  delete from public.availability where provider_id = v_uid;
  delete from public.breaks where provider_id = v_uid;
  delete from public.blocked_slots where provider_id = v_uid;
  delete from public.travel_profiles where provider_id = v_uid;
  delete from public.payout_accounts where provider_id = v_uid;

  -- Email outbox rows belonging to the user or their bookings.
  delete from public.email_outbox where user_id = v_uid;
  delete from public.email_outbox
   where booking_id in (
     select id from public.bookings where customer_id = v_uid or provider_id = v_uid
   );

  -- Booking/visit history is kept for accounting, with personal details scrubbed.
  update public.home_visits
     set addr_label = 'Removed',
         addr_line = '',
         addr_lat = 0,
         addr_lng = 0,
         addr_notes = '',
         prep_items = '[]'::jsonb
   where booking_id in (
     select id from public.bookings where customer_id = v_uid or provider_id = v_uid
   );

  update public.bookings
     set location = 'Removed',
         notes = '',
         parking_instructions = ''
   where customer_id = v_uid or provider_id = v_uid;

  update public.visit_events
     set actor_id = null,
         note = ''
   where actor_id = v_uid
      or booking_id in (
        select id from public.bookings where customer_id = v_uid or provider_id = v_uid
      );

  delete from public.visit_locations
   where provider_id = v_uid
      or booking_id in (
        select id from public.bookings where customer_id = v_uid or provider_id = v_uid
      );

  update public.refund_requests
     set reason = 'Account deleted',
         note = null
   where customer_id = v_uid or provider_id = v_uid;

  delete from public.analytics_events
   where actor_id = v_uid::text
      or provider_id = v_uid
      or booking_id in (
        select id from public.bookings where customer_id = v_uid or provider_id = v_uid
      );

  -- Archive services but keep the rows so historical bookings still resolve.
  update public.services
     set active = false,
         name = 'Archived service',
         description = '',
         photo = ''
   where provider_id = v_uid;

  -- Pseudonymise the profile that financial records point at.
  update public.profiles
     set name = 'Deleted user',
         phone = '',
         area = '',
         lat = 0,
         lng = 0,
         display_name = case when v_role = 'provider' then 'Deleted professional' else '' end,
         bio = '',
         addr = '',
         radius_km = 10,
         verification = 'suspended'::public.verification_status,
         avg = 0,
         review_count = 0,
         category_ids = '{}'::text[],
         photo = '',
         has_massage_chair = false,
         deleted_at = now()
   where id = v_uid;

  -- Disable sign-in and erase auth identifiers/sessions. The auth row itself
  -- stays because public.profiles references it and booking records keep the
  -- pseudonymous profile id.
  delete from auth.refresh_tokens
   where user_id = v_uid::text
      or session_id in (select id from auth.sessions where user_id = v_uid);
  delete from auth.sessions where user_id = v_uid;
  delete from auth.mfa_recovery_code_sets where user_id = v_uid;
  delete from auth.mfa_factors where user_id = v_uid;
  delete from auth.webauthn_challenges where user_id = v_uid;
  delete from auth.webauthn_credentials where user_id = v_uid;
  delete from auth.oauth_consents where user_id = v_uid;
  delete from auth.oauth_authorizations where user_id = v_uid;
  delete from auth.one_time_tokens where user_id = v_uid;
  delete from auth.identities where user_id = v_uid;

  update auth.users
     set email = 'deleted+' || v_uid::text || '@deleted.glamoora.invalid',
         phone = null,
         encrypted_password = null,
         email_confirmed_at = null,
         phone_confirmed_at = null,
         invited_at = null,
         confirmation_token = null,
         confirmation_sent_at = null,
         recovery_token = null,
         recovery_sent_at = null,
         email_change_token_new = null,
         email_change = null,
         email_change_sent_at = null,
         email_change_token_current = null,
         email_change_confirm_status = 0,
         phone_change = null,
         phone_change_token = null,
         phone_change_sent_at = null,
         reauthentication_token = null,
         reauthentication_sent_at = null,
         raw_app_meta_data = '{"deleted": true}'::jsonb,
         raw_user_meta_data = '{}'::jsonb,
         banned_until = '2999-12-31T23:59:59+00'::timestamptz,
         deleted_at = now(),
         updated_at = now()
   where id = v_uid;

  perform set_config('glamoora.account_deletion', '', true);
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated, service_role;

/* ---------- hide deleted profiles from public directory/reviewer names ---------- */

create or replace view public.provider_directory
with (security_barrier = true) as
select
  p.id,
  p.role,
  p.display_name,
  p.bio,
  p.addr,
  p.area,
  p.lat,
  p.lng,
  p.radius_km,
  p.verification,
  p.avg,
  p.review_count,
  p.category_ids,
  p.photo,
  p.has_massage_chair,
  ''::text as phone,
  ''::text as name,
  p.created_at
from public.profiles p
where p.role = 'provider'
  and p.deleted_at is null;

create or replace view public.review_authors
with (security_barrier = true) as
select distinct p.id as customer_id, p.name
from public.reviews r
join public.profiles p on p.id = r.customer_id
where p.deleted_at is null;

revoke all on public.provider_directory from public, anon, authenticated;
revoke all on public.review_authors from public, anon, authenticated;
grant select on public.provider_directory to anon, authenticated, service_role;
grant select on public.review_authors to anon, authenticated, service_role;
