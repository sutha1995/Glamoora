-- ============================================================================
-- Public provider addresses are approximate only.
--
-- Providers keep their full base address for geocoding, travel distance and
-- their own studio settings, but customers (and anonymous browsers) should
-- only see a district/Taman + state. Unit numbers, building names, street
-- names and postcodes are stripped before the address leaves the public
-- provider_directory view.
-- ============================================================================

create or replace function public.public_provider_addr(p_addr text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  parts text[];
  n int;
  i int;
  raw text;
  clean text;
  low text;
  state text := '';
  district text := '';
  matched text;
begin
  if p_addr is null or btrim(p_addr) = '' then
    return '';
  end if;

  parts := string_to_array(p_addr, ',');
  n := coalesce(array_length(parts, 1), 0);

  -- Resolve the state/federal territory from any segment.
  for i in 1..n loop
    raw := btrim(parts[i]);
    low := lower(regexp_replace(raw, '\s+', ' ', 'g'));
    matched := case low
      when 'johor' then 'Johor'
      when 'kedah' then 'Kedah'
      when 'kelantan' then 'Kelantan'
      when 'melaka' then 'Melaka'
      when 'malacca' then 'Melaka'
      when 'negeri sembilan' then 'Negeri Sembilan'
      when 'pahang' then 'Pahang'
      when 'perak' then 'Perak'
      when 'perlis' then 'Perlis'
      when 'pulau pinang' then 'Pulau Pinang'
      when 'penang' then 'Pulau Pinang'
      when 'sabah' then 'Sabah'
      when 'sarawak' then 'Sarawak'
      when 'selangor' then 'Selangor'
      when 'terengganu' then 'Terengganu'
      when 'kuala lumpur' then 'Kuala Lumpur'
      when 'kl' then 'Kuala Lumpur'
      when 'wp kuala lumpur' then 'Kuala Lumpur'
      when 'w.p. kuala lumpur' then 'Kuala Lumpur'
      when 'wilayah persekutuan kuala lumpur' then 'Kuala Lumpur'
      when 'labuan' then 'Labuan'
      when 'wp labuan' then 'Labuan'
      when 'w.p. labuan' then 'Labuan'
      when 'wilayah persekutuan labuan' then 'Labuan'
      when 'putrajaya' then 'Putrajaya'
      when 'wp putrajaya' then 'Putrajaya'
      when 'w.p. putrajaya' then 'Putrajaya'
      when 'wilayah persekutuan putrajaya' then 'Putrajaya'
      else null
    end;
    if matched is not null then
      state := matched;
    end if;
  end loop;

  -- Pick the first locality-like segment, dropping unit/building/street/postcode.
  for i in 1..n loop
    clean := btrim(parts[i]);
    continue when clean = '';

    low := lower(regexp_replace(clean, '\s+', ' ', 'g'));
    matched := case low
      when 'johor' then 'Johor'
      when 'kedah' then 'Kedah'
      when 'kelantan' then 'Kelantan'
      when 'melaka' then 'Melaka'
      when 'malacca' then 'Melaka'
      when 'negeri sembilan' then 'Negeri Sembilan'
      when 'pahang' then 'Pahang'
      when 'perak' then 'Perak'
      when 'perlis' then 'Perlis'
      when 'pulau pinang' then 'Pulau Pinang'
      when 'penang' then 'Pulau Pinang'
      when 'sabah' then 'Sabah'
      when 'sarawak' then 'Sarawak'
      when 'selangor' then 'Selangor'
      when 'terengganu' then 'Terengganu'
      when 'kuala lumpur' then 'Kuala Lumpur'
      when 'kl' then 'Kuala Lumpur'
      when 'wp kuala lumpur' then 'Kuala Lumpur'
      when 'w.p. kuala lumpur' then 'Kuala Lumpur'
      when 'wilayah persekutuan kuala lumpur' then 'Kuala Lumpur'
      when 'labuan' then 'Labuan'
      when 'wp labuan' then 'Labuan'
      when 'w.p. labuan' then 'Labuan'
      when 'wilayah persekutuan labuan' then 'Labuan'
      when 'putrajaya' then 'Putrajaya'
      when 'wp putrajaya' then 'Putrajaya'
      when 'w.p. putrajaya' then 'Putrajaya'
      when 'wilayah persekutuan putrajaya' then 'Putrajaya'
      else null
    end;
    continue when matched is not null;

    clean := btrim(regexp_replace(clean, '^\d{5}\s+', ''));
    continue when clean = '' or clean ~ '^\d{5}$' or clean ~* '^[0-9]+[a-z]?$';
    continue when clean ~* '\m(jalan|jln|lorong|lor|persiaran|lebuh|lebuhraya|pintu|lintang|susur|off)\M';
    continue when clean ~* '\m(unit|apt|apartment|apartmen|residence|residences|condominium|condo|tower|menara|suite|suites|plaza|mall|block|blok|building|bangunan|hotel|kompleks|complex|wisma|level|tingkat|lot|no)\M';
    continue when clean ~* '^[a-z][-/]\d';

    clean := btrim(regexp_replace(clean, '\s+area$', '', 'i'));
    continue when clean = '';
    continue when state <> '' and lower(clean) = lower(state);
    district := clean;
    exit;
  end loop;

  if district <> '' and state <> '' then
    return district || ', ' || state;
  elsif district <> '' then
    return district;
  elsif state <> '' then
    return state;
  end if;
  return 'Malaysia';
end;
$$;

create or replace view public.provider_directory
with (security_barrier = true) as
select
  p.id,
  p.role,
  p.display_name,
  p.bio,
  public.public_provider_addr(p.addr) as addr,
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

revoke all on function public.public_provider_addr(text) from public;
grant execute on function public.public_provider_addr(text) to anon, authenticated, service_role;

revoke all on public.provider_directory from public, anon, authenticated;
grant select on public.provider_directory to anon, authenticated, service_role;
