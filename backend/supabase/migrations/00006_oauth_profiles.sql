-- ============================================================================
-- Google OAuth sign-ups + self-declared provider onboarding.
--
-- 1. `handle_new_user` now reads Google's profile metadata (`name` /
--    `full_name`) and gives OAuth users the same default area/coords as email
--    sign-up, so Discover's "near me" works from the first session. It also
--    clamps the signup role to customer/provider — admin can never be
--    self-assigned through auth metadata.
-- 2. `prevent_profile_elevation` keeps admin role and verification changes
--    admin-only, but allows a signed-in customer to self-declare as a provider
--    once (the same capability provider email sign-up already has). The
--    Supabase backend's `becomeProvider` uses this to finish Google onboarding.
-- ============================================================================

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.profiles (id, role, name, phone, area, lat, lng)
  values (
    new.id,
    case
      when new.raw_user_meta_data ->> 'role' = 'provider' then 'provider'::public.user_role
      else 'customer'::public.user_role
    end,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(new.email, '@', 1)
    ),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'area'), ''), 'Bukit Bintang, KL'),
    coalesce((new.raw_user_meta_data ->> 'lat')::double precision, 3.145),
    coalesce((new.raw_user_meta_data ->> 'lng')::double precision, 101.71)
  );
  return new;
exception
  when others then
    -- Never block auth signup on profile creation; it can be patched later.
    return new;
end $$;

create or replace function public.prevent_profile_elevation() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then
    return new; -- seed / service-role writes
  end if;
  if not public.is_admin() then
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
