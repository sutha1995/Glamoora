-- ============================================================================
-- Glamoora demo seed â€” mirrors glamoora-rn/src/data/seed.ts.
--
-- Run automatically by `supabase db reset` (local) ONLY.
-- WARNING: never run this against a hosted/production project — every demo
-- account (including the admin) uses the public password `demo123`.
-- For hosted projects create the admin from your own signup; see ../README.md.
--
-- Demo accounts, password `demo123` (see ../README.md).
-- IDs are fixed so migrations/seed stay deterministic. Provider profile id
-- == auth user id (1:1), so `provider_id = user id` everywhere.
-- ============================================================================

begin;

/* ============================= auth users ============================= */

-- (email, uuid-suffix, role, name, phone, area)
create temp table _demo_users (
  uid uuid primary key,
  email text unique,
  role text,
  name text,
  phone text,
  area text,
  lat double precision,
  lng double precision
) on commit drop;

insert into _demo_users values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@glamoora.my',   'admin',    'Glamoora Admin', '+60 3-2181 8000',  'Bukit Bintang, KL', 3.145, 101.71),
  ('00000000-0000-4000-8000-0000000000a2', 'maya@glamoora.my',   'customer', 'Maya Wong',      '+60 12-345 6789',  'Bukit Bintang, KL', 3.145, 101.71),
  ('00000000-0000-4000-8000-0000000000a3', 'lina@glamoora.my',   'customer', 'Lina Ahmad',     '+60 17-882 4410',  'KLCC, KL',          3.1579, 101.7117),
  ('00000000-0000-4000-8000-0000000000a4', 'cindy@glamoora.my',  'customer', 'Cindy Teo',      '+60 16-990 2231',  'Bangsar, KL',       3.136, 101.675),
  ('00000000-0000-4000-8000-0000000000a5', 'nadia@glamoora.my',  'customer', 'Nadia Ibrahim',  '+60 19-220 7714',  'Cheras, KL',        3.0987, 101.74),
  ('00000000-0000-4000-8000-0000000000a6', 'aina@glamoora.my',   'provider', 'Aina Faridah',   '+60 11-2345 8890', 'Bukit Bintang, KL', 3.145, 101.71),
  ('00000000-0000-4000-8000-0000000000a7', 'melissa@glamoora.my','provider', 'Melissa Tan',    '+60 12-778 9034',  'Bangsar, KL',       3.136, 101.675),
  ('00000000-0000-4000-8000-0000000000a8', 'priya@glamoora.my',  'provider', 'Priya Nair',     '+60 18-334 6621',  'Damansara, KL',     3.158, 101.613),
  ('00000000-0000-4000-8000-0000000000a9', 'sarah@glamoora.my',  'provider', 'Sarah Lim',      '+60 17-660 1123',  'KLCC, KL',          3.1579, 101.7117),
  ('00000000-0000-4000-8000-0000000000aa', 'nurul@glamoora.my',  'provider', 'Nurul Huda',     '+60 19-445 8872',  'Cheras, KL',        3.0987, 101.74),
  ('00000000-0000-4000-8000-0000000000ab', 'mei@glamoora.my',    'provider', 'Mei Chen',       '+60 16-221 9905',  'Petaling Jaya, SY', 3.125, 101.625),
  ('00000000-0000-4000-8000-0000000000ac', 'farah@glamoora.my',  'provider', 'Farah Aziz',     '+60 12-887 3345',  'Mont Kiara, KL',    3.167, 101.652),
  ('00000000-0000-4000-8000-0000000000ad', 'zul@glamoora.my',    'provider', 'Zulaikha Omar',  '+60 11-556 7789',  'Subang Jaya, SY',   3.075, 101.587);

insert into auth.users (
  instance_id, id, aud, role, email,
  encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
)
select
  '00000000-0000-0000-0000-000000000000', u.uid, 'authenticated', 'authenticated', u.email,
  crypt('demo123', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object(
    'role', u.role, 'name', u.name, 'phone', u.phone,
    'area', u.area, 'lat', u.lat, 'lng', u.lng
  ),
  now() - interval '90 days', now()
from _demo_users u
on conflict (id) do nothing;

insert into auth.identities (provider_id, provider, user_id, identity_data, last_sign_in_at, created_at, updated_at)
select u.uid::text, 'email', u.uid,
       jsonb_build_object('sub', u.uid::text, 'email', u.email),
       now(), now(), now()
from _demo_users u
on conflict (provider_id, provider) do nothing;

-- handle_new_user() created the profile rows from signup metadata; now fill
-- the provider-only columns (id == user id, so profile id == provider id).
update public.profiles p set
  display_name = d.name,
  bio = case d.uid
    when '00000000-0000-4000-8000-0000000000a6' then 'Senior lash & brow artist with 8+ years of experience. Soft, expressive, made-for-you designs â€” never cookie-cutter. Certified in Russian volume and ombrÃ© powder brows.'
    when '00000000-0000-4000-8000-0000000000a7' then 'Hygiene-obsessed nail studio in Bangsar. Gel, acrylic, spa pedicure and massage. Walk-ins welcome, bookings prioritised.'
    when '00000000-0000-4000-8000-0000000000a8' then 'Second-generation drape artist. I bring the drape, the pins and the patience â€” weddings, engagement days, office styling and everything in between.'
    when '00000000-0000-4000-8000-0000000000a9' then 'Gentle, precise hair removal with premium hard wax. Skin-first approach: prep, wax, soothe. Private studio, one client at a time.'
    when '00000000-0000-4000-8000-0000000000aa' then 'Ladies salon specialising in low-porosity hair, balayage and blowouts that survive KL humidity. Walk in messy, leave polished.'
    when '00000000-0000-4000-8000-0000000000ab' then 'Mobile nail artist â€” I come to you. Hand-painted art, clean cuts, no chips. Serving PJ, Damansara & surrounding areas.'
    when '00000000-0000-4000-8000-0000000000ac' then 'Registered massage therapist. Aromatherapy, deep tissue and reflexology in a quiet one-room studio.'
    when '00000000-0000-4000-8000-0000000000ad' then 'Brow specialist focused on symmetry and soft, feathered results. Also doing classic lashes for a complete look.'
    else '' end,
  addr = d.area || ' area, Kuala Lumpur',
  radius_km = case d.uid
    when '00000000-0000-4000-8000-0000000000a6' then 15
    when '00000000-0000-4000-8000-0000000000a7' then 10
    when '00000000-0000-4000-8000-0000000000a8' then 30
    when '00000000-0000-4000-8000-0000000000a9' then 8
    when '00000000-0000-4000-8000-0000000000aa' then 12
    when '00000000-0000-4000-8000-0000000000ab' then 25
    when '00000000-0000-4000-8000-0000000000ac' then 20
    when '00000000-0000-4000-8000-0000000000ad' then 10
    else 10 end,
  verification = case
    when d.uid = '00000000-0000-4000-8000-0000000000a9' then 'pending'
    when d.uid = '00000000-0000-4000-8000-0000000000ab' then 'unverified'
    when d.uid = '00000000-0000-4000-8000-0000000000ad' then 'unverified'
    when d.role = 'provider' then 'verified'
    else 'unverified' end::public.verification_status,
  category_ids = case d.uid
    when '00000000-0000-4000-8000-0000000000a6' then '{c1,c2}'
    when '00000000-0000-4000-8000-0000000000a7' then '{c4,c3}'
    when '00000000-0000-4000-8000-0000000000a8' then '{c5,c7}'
    when '00000000-0000-4000-8000-0000000000a9' then '{c6,c2}'
    when '00000000-0000-4000-8000-0000000000aa' then '{c7,c3}'
    when '00000000-0000-4000-8000-0000000000ab' then '{c4}'
    when '00000000-0000-4000-8000-0000000000ac' then '{c3}'
    when '00000000-0000-4000-8000-0000000000ad' then '{c2,c1}'
    else '{}' end::text[]
from _demo_users d
where p.id = d.uid;

/* ============================= categories ============================= */

insert into public.categories (id, name, description, icon, active) values
  ('c1', 'Lash Extensions', 'Classic, volume & hybrid lash sets', 'eye', true),
  ('c2', 'Brow Embroidery', 'Powder, microblading & ombrÃ© brows', 'brush', true),
  ('c3', 'Massage', 'Relaxation, deep tissue & spa therapies', 'hand-left', true),
  ('c4', 'Nail Services', 'Manicure, pedicure & hand-painted art', 'color-palette', true),
  ('c5', 'Saree Draping', 'Traditional & contemporary styling', 'ribbon', true),
  ('c6', 'Waxing / Hair Removal', 'Precision waxing & smooth skin care', 'leaf', true),
  ('c7', 'Hair Styling', 'Cuts, colour, events & everyday looks', 'cut', true)
on conflict (id) do nothing;

/* ============================= services ============================= */

create temp table _demo_services (
  sid integer primary key,
  provider uuid,
  category text,
  name text,
  price numeric,
  duration integer,
  loc_type public.location_type
) on commit drop;

insert into _demo_services values
  (1,  '00000000-0000-4000-8000-0000000000a6', 'c1', 'Russian Volume Lash Set',   220, 120, 'provider'),
  (2,  '00000000-0000-4000-8000-0000000000a6', 'c1', 'Classic Lash Set',          180,  90, 'provider'),
  (3,  '00000000-0000-4000-8000-0000000000a6', 'c1', 'Lash Fill (2â€“3 weeks)',     120,  60, 'provider'),
  (4,  '00000000-0000-4000-8000-0000000000a6', 'c2', 'Powder Brow Embroidery',    350, 120, 'provider'),
  (5,  '00000000-0000-4000-8000-0000000000a6', 'c2', 'Brow Lamination',           150,  60, 'provider'),
  (6,  '00000000-0000-4000-8000-0000000000a7', 'c4', 'Gel Manicure',               85,  60, 'provider'),
  (7,  '00000000-0000-4000-8000-0000000000a7', 'c4', 'Spa Pedicure',              120,  90, 'provider'),
  (8,  '00000000-0000-4000-8000-0000000000a7', 'c4', 'Hand-painted Nail Art',      45,  30, 'provider'),
  (9,  '00000000-0000-4000-8000-0000000000a7', 'c3', 'Deep Tissue Massage (studio)',180, 60, 'provider'),
  (10, '00000000-0000-4000-8000-0000000000a8', 'c5', 'Saree Draping â€” Ceremony',  150,  45, 'customer'),
  (11, '00000000-0000-4000-8000-0000000000a8', 'c5', 'Saree Draping â€” Everyday',  100,  30, 'customer'),
  (12, '00000000-0000-4000-8000-0000000000a8', 'c5', 'Bridal Hair & Saree',       450, 150, 'customer'),
  (13, '00000000-0000-4000-8000-0000000000a8', 'c7', 'Event Hairstyling',         180,  60, 'both'),
  (14, '00000000-0000-4000-8000-0000000000a9', 'c6', 'Full Body Wax',             220,  90, 'provider'),
  (15, '00000000-0000-4000-8000-0000000000a9', 'c6', 'Leg Wax',                    95,  45, 'provider'),
  (16, '00000000-0000-4000-8000-0000000000a9', 'c2', 'Brow Shaping & Tint',        85,  30, 'provider'),
  (17, '00000000-0000-4000-8000-0000000000a9', 'c6', 'Facial Wax (lip / chin)',    45,  15, 'provider'),
  (18, '00000000-0000-4000-8000-0000000000aa', 'c7', 'Ladies Haircut & Blowdry',  120,  60, 'provider'),
  (19, '00000000-0000-4000-8000-0000000000aa', 'c7', 'Root Touch-up Colour',      300, 150, 'provider'),
  (20, '00000000-0000-4000-8000-0000000000aa', 'c3', 'Hair Spa & Scalp Massage',  150,  60, 'provider'),
  (21, '00000000-0000-4000-8000-0000000000aa', 'c3', 'Traditional Malay Massage', 140,  60, 'provider'),
  (22, '00000000-0000-4000-8000-0000000000ab', 'c4', 'Mobile Manicure',            90,  60, 'customer'),
  (23, '00000000-0000-4000-8000-0000000000ab', 'c4', 'Mobile Spa Pedicure',       130,  75, 'customer'),
  (24, '00000000-0000-4000-8000-0000000000ab', 'c4', 'Hand-painted Nail Art',      60,  45, 'customer'),
  (25, '00000000-0000-4000-8000-0000000000ac', 'c3', 'Aromatherapy Massage',      160,  60, 'provider'),
  (26, '00000000-0000-4000-8000-0000000000ac', 'c3', 'Deep Tissue Massage',       200,  60, 'provider'),
  (27, '00000000-0000-4000-8000-0000000000ac', 'c3', 'Full Body Massage (90 min)',240,  90, 'provider'),
  (28, '00000000-0000-4000-8000-0000000000ac', 'c3', 'Foot Reflexology',          120,  45, 'provider'),
  (29, '00000000-0000-4000-8000-0000000000ad', 'c2', 'Microblading',              450, 150, 'provider'),
  (30, '00000000-0000-4000-8000-0000000000ad', 'c2', 'OmbrÃ© Powder Brows',        380, 120, 'provider'),
  (31, '00000000-0000-4000-8000-0000000000ad', 'c1', 'Classic Lash Set',          170,  90, 'provider');

insert into public.services (id, provider_id, category_id, name, description, price, duration, location_type)
select
  ('00000000-0000-4000-8000-' || '0200' || lpad(to_hex(s.sid), 8, '0'))::uuid,
  s.provider, s.category, s.name,
  case s.sid
    when 1 then 'Feather-light custom volume fans, 120â€“150 lashes. Full set with aftercare kit.'
    when 2 then 'Natural lengthening, one-extension per lash. Perfect first set.'
    when 3 then 'Refill within 3 weeks of your set to keep volume fresh.'
    when 4 then 'OmbrÃ© powder brows, 6â€“8 month retention. Patch test included.'
    when 5 then 'Fluffy, brushed-up brows for 4â€“6 weeks. No needles.'
    when 6 then 'Cuticle care, shape, gel polish in 40+ shades.'
    when 7 then 'Soak, scrub, mask, massage and polish. Towel provided.'
    when 8 then 'Per-set custom art. Bring a reference or let me design it.'
    when 9 then '60 minutes of targeted pressure on knots and tension.'
    when 10 then 'Classic/Nivi drape with dupatta styling, jewellery arrangement and hair pinning. I travel to you.'
    when 11 then 'Effortless office or brunch drape. Quick, neat, all-day secure.'
    when 12 then 'Full bridal package: drape, hair, bindi and dupatta. Includes one trial consultation.'
    when 13 then 'Updos, loose waves or braids for gatherings and shoots.'
    when 14 then 'Legs, arms, underarms & bikini line with hard wax and aftercare balm.'
    when 15 then 'Full leg wax with soothing aloe finish.'
    when 16 then 'Wax shape matched to your bone structure + semi-permanent tint.'
    when 17 then 'Quick, gentle precision waxing for the face.'
    when 18 then 'Consultation, wash, cut and humidity-proof blowout.'
    when 19 then 'Ammonia-free colour to roots with gloss finish.'
    when 20 then 'Steam, oil treatment and 15-minute scalp massage.'
    when 21 then 'Ubat tradisional massage for deep relaxation.'
    when 22 then 'I come to you: cuticle care, shape and polish or gel.'
    when 23 then 'Portable spa setup, exfoliation, massage and polish at your place.'
    when 24 then 'Detailed hand-painted designs, 1â€“3 nails or full set.'
    when 25 then '60 minutes with your choice of essential oil blend.'
    when 26 then 'Slow, firm pressure to release chronic tension.'
    when 27 then 'Extended session combining aromatherapy and deep tissue.'
    when 28 then '45 minutes of targeted foot and lower-leg pressure work.'
    when 29 then 'Hair-like strokes for a natural, feathered brow. 8â€“12 month retention.'
    when 30 then 'Soft shaded brows, low-maintenance. Touch-up at 4 weeks included.'
    else 'Natural classic lashes, one per natural lash.' end,
  s.price, s.duration, s.loc_type
from _demo_services s;

/* ============================= availability & breaks ============================= */

insert into public.availability (provider_id, day, start_time, end_time, active)
select p.provider::uuid, d, s::time, e::time, true
from (values
  ('00000000-0000-4000-8000-0000000000a6', '10:00', '19:00', array[1,2,3,4,5,6]),
  ('00000000-0000-4000-8000-0000000000a7', '11:00', '20:00', array[2,3,4,5,6,0]),
  ('00000000-0000-4000-8000-0000000000a8', '09:00', '17:00', array[3,4,5,6,0]),
  ('00000000-0000-4000-8000-0000000000a9', '10:00', '18:00', array[1,2,3,4,5,6]),
  ('00000000-0000-4000-8000-0000000000aa', '10:00', '20:00', array[1,2,3,4,5,6]),
  ('00000000-0000-4000-8000-0000000000ab', '10:00', '18:00', array[4,5,6,0,1]),
  ('00000000-0000-4000-8000-0000000000ac', '09:00', '21:00', array[0,1,2,3,4,5,6]),
  ('00000000-0000-4000-8000-0000000000ad', '11:00', '18:00', array[2,3,4,5,6])
) as p(provider, s, e, days)
cross join unnest(p.days) as d;

insert into public.breaks (provider_id, day, start_time, end_time) values
  ('00000000-0000-4000-8000-0000000000a6', 1, '13:00', '14:00'),
  ('00000000-0000-4000-8000-0000000000a6', 3, '13:00', '14:00'),
  ('00000000-0000-4000-8000-0000000000a6', 5, '13:00', '14:00'),
  ('00000000-0000-4000-8000-0000000000a7', 3, '14:00', '15:00'),
  ('00000000-0000-4000-8000-0000000000a8', 5, '12:30', '13:30'),
  ('00000000-0000-4000-8000-0000000000a9', 2, '13:00', '14:00'),
  ('00000000-0000-4000-8000-0000000000ab', 5, '13:00', '14:00'),
  ('00000000-0000-4000-8000-0000000000ac', 0, '13:30', '14:30'),
  ('00000000-0000-4000-8000-0000000000ac', 3, '13:30', '14:30'),
  ('00000000-0000-4000-8000-0000000000ac', 6, '13:30', '14:30');

-- One-off block for Aina: 15:00â€“17:00 on the next workday (Monâ€“Sat) >= today+2.
insert into public.blocked_slots (provider_id, block_date, start_time, end_time, reason)
select '00000000-0000-4000-8000-0000000000a6', dt, '15:00', '17:00', 'Personal appointment'
from generate_series(current_date + 2, current_date + 14, interval '1 day') dt
where extract(dow from dt) between 1 and 6
order by dt limit 1;

/* ============================= portfolio ============================= */

insert into public.portfolio (provider_id, service_id, art, grad, caption)
select s.provider::uuid, svc.id, art, 'g' || ((variant % 6) + 1)::text, caption
from (values
  ('00000000-0000-4000-8000-0000000000a6', 'Russian Volume Lash Set', 'lash', 0, 'Volume set â€” soft wing'),
  ('00000000-0000-4000-8000-0000000000a6', 'Classic Lash Set', 'lash', 1, 'Classic set, natural day look'),
  ('00000000-0000-4000-8000-0000000000a6', 'Powder Brow Embroidery', 'brow', 2, 'OmbrÃ© powder brows, 2 weeks post-heal'),
  ('00000000-0000-4000-8000-0000000000a6', 'Russian Volume Lash Set', 'lash', 3, 'Hybrid set with brow lamination'),
  ('00000000-0000-4000-8000-0000000000a6', 'Brow Lamination', 'brow', 4, 'Lamination + tint'),
  ('00000000-0000-4000-8000-0000000000a6', 'Classic Lash Set', 'lash', 5, 'Cat-eye mapping'),
  ('00000000-0000-4000-8000-0000000000a7', 'Gel Manicure', 'nail', 0, 'Nude almond gel set'),
  ('00000000-0000-4000-8000-0000000000a7', 'Hand-painted Nail Art', 'nail', 1, 'Cherry hand-painted art'),
  ('00000000-0000-4000-8000-0000000000a7', 'Spa Pedicure', 'nail', 2, 'French tips, hand-painted'),
  ('00000000-0000-4000-8000-0000000000a7', 'Gel Manicure', 'nail', 3, 'Soft pink chrome'),
  ('00000000-0000-4000-8000-0000000000a7', 'Deep Tissue Massage (studio)', 'massage', 4, 'Studio setup'),
  ('00000000-0000-4000-8000-0000000000a8', 'Saree Draping â€” Ceremony', 'saree', 0, 'Banarasi Nivi drape, wedding'),
  ('00000000-0000-4000-8000-0000000000a8', 'Bridal Hair & Saree', 'saree', 1, 'Bridal drape + side bun'),
  ('00000000-0000-4000-8000-0000000000a8', 'Saree Draping â€” Everyday', 'saree', 2, 'Office-friendly drape'),
  ('00000000-0000-4000-8000-0000000000a8', 'Event Hairstyling', 'hair', 3, 'Loose waves for sangeet'),
  ('00000000-0000-4000-8000-0000000000a8', 'Saree Draping â€” Ceremony', 'saree', 4, 'Preeta drape, engagement'),
  ('00000000-0000-4000-8000-0000000000a9', 'Full Body Wax', 'wax', 0, 'Studio, private one-on-one'),
  ('00000000-0000-4000-8000-0000000000a9', 'Brow Shaping & Tint', 'brow', 1, 'Soft arch + tint'),
  ('00000000-0000-4000-8000-0000000000a9', 'Leg Wax', 'wax', 2, 'Smooth leg finish'),
  ('00000000-0000-4000-8000-0000000000a9', 'Facial Wax (lip / chin)', 'wax', 3, 'Precision facial wax'),
  ('00000000-0000-4000-8000-0000000000aa', 'Ladies Haircut & Blowdry', 'hair', 0, 'Blowout that beats humidity'),
  ('00000000-0000-4000-8000-0000000000aa', 'Root Touch-up Colour', 'hair', 1, 'Balayage, root melt'),
  ('00000000-0000-4000-8000-0000000000aa', 'Hair Spa & Scalp Massage', 'massage', 2, 'Oil treatment + spa'),
  ('00000000-0000-4000-8000-0000000000aa', 'Ladies Haircut & Blowdry', 'hair', 3, 'New bob, glass finish'),
  ('00000000-0000-4000-8000-0000000000ab', 'Mobile Manicure', 'nail', 0, 'At-home gel set, Damansara'),
  ('00000000-0000-4000-8000-0000000000ab', 'Hand-painted Nail Art', 'nail', 1, 'Mini florals, hand-painted'),
  ('00000000-0000-4000-8000-0000000000ab', 'Mobile Spa Pedicure', 'nail', 2, 'Home spa pedicure setup'),
  ('00000000-0000-4000-8000-0000000000ab', 'Mobile Manicure', 'nail', 3, 'Chrome accents at your place'),
  ('00000000-0000-4000-8000-0000000000ac', 'Aromatherapy Massage', 'massage', 0, 'Calm one-room studio'),
  ('00000000-0000-4000-8000-0000000000ac', 'Full Body Massage (90 min)', 'massage', 1, 'Deep tissue, 90 min'),
  ('00000000-0000-4000-8000-0000000000ac', 'Foot Reflexology', 'massage', 2, 'Reflexology corner'),
  ('00000000-0000-4000-8000-0000000000ac', 'Deep Tissue Massage', 'massage', 3, 'Warm oil prep'),
  ('00000000-0000-4000-8000-0000000000ad', 'Microblading', 'brow', 0, 'Feathered microblades, 3 weeks'),
  ('00000000-0000-4000-8000-0000000000ad', 'OmbrÃ© Powder Brows', 'brow', 1, 'OmbrÃ© soft powder'),
  ('00000000-0000-4000-8000-0000000000ad', 'Classic Lash Set', 'lash', 2, 'Complete look â€” brows + lashes'),
  ('00000000-0000-4000-8000-0000000000ad', 'Microblading', 'brow', 3, 'Symmetry mapping session')
) as s(provider, svc_name, art, variant, caption)
left join public.services svc on svc.provider_id = s.provider::uuid and svc.name = s.svc_name;

/* ============================= bookings ============================= */

create temp table _demo_bookings (
  ref text primary key,
  customer uuid,
  provider uuid,
  sid integer,
  day_offset integer,
  start_time text,
  status public.booking_status
) on commit drop;

insert into _demo_bookings values
  ('GLM-S01', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a6', 1,   0, '15:00', 'confirmed'),
  ('GLM-S02', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a6', 2,   1, '11:00', 'pending'),
  ('GLM-S03', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a6', 3,  -6, '10:00', 'completed'),
  ('GLM-S04', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000a6', 1, -12, '14:00', 'completed'),
  ('GLM-S05', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000a6', 4, -20, '11:00', 'completed'),
  ('GLM-S06', '00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000a6', 3,  -2, '16:00', 'completed'),
  ('GLM-S07', '00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000a6', 2,  -9, '10:00', 'rejected'),
  ('GLM-S08', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000a7', 6,   2, '12:00', 'confirmed'),
  ('GLM-S09', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a8', 10, -4, '10:00', 'completed'),
  -- Supporting completed bookings so the seeded extra reviews have real rows.
  ('GLM-X1',  '00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000a7', 7,  -6, '11:00', 'completed'),
  ('GLM-X2',  '00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000aa', 18, -8, '14:00', 'completed'),
  ('GLM-X3',  '00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000ac', 26, -5, '10:00', 'completed'),
  ('GLM-X4',  '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a9', 15, -4, '11:00', 'completed'),
  ('GLM-X5',  '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000ab', 22, -3, '10:00', 'completed'),
  ('GLM-X6',  '00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000ad', 31, -7, '13:00', 'completed');

insert into public.bookings (
  ref, customer_id, provider_id, service_id, booking_date, start_time, end_time,
  price, location, loc_type, notes, status, payment, payment_status, created_at, updated_at
)
select
  b.ref, b.customer, b.provider, s.id,
  current_date + b.day_offset,
  b.start_time::time,
  (b.start_time::time + (s.duration || ' minutes')::interval),
  s.price,
  case ds.loc_type when 'customer' then coalesce((select u.area from public.profiles u where u.id = b.customer), 'Customer location') else 'Provider studio' end,
  ds.loc_type,
  case b.ref
    when 'GLM-S01' then 'Sensitive eyes â€” please use hypoallergenic adhesive.'
    when 'GLM-S02' then 'First set, prefer natural length.'
    when 'GLM-S09' then 'Engagement day.'
    else '' end,
  b.status::public.booking_status,
  case when b.status = 'completed' then 'Paid (mock)' else 'Pay after service' end,
  case when b.status = 'completed' then 'mock_paid' else 'unpaid' end::public.payment_status,
  now() + (b.day_offset || ' days')::interval - interval '1 hour',
  now() + (b.day_offset || ' days')::interval
from _demo_bookings b
join _demo_services ds on ds.sid = b.sid
join public.services s on s.provider_id = b.provider and s.name = ds.name;

/* ============================= reviews ============================= */

insert into public.reviews (booking_id, customer_id, provider_id, rating, comment, created_at)
select bk.id, bk.customer_id, bk.provider_id, r.rating, r.comment, now() + (r.day_offset || ' days')::interval
from (values
  ('GLM-S04', 5, 'Aina is a gem. My volume set is so light I forget I have them. Worth every ringgit.', -11),
  ('GLM-S05', 4, 'Powder brows turned out beautifully soft. Healing was easy with her aftercare.', -19),
  ('GLM-S06', 5, 'Fill was quick and painless, my set looks brand new.', -1),
  ('GLM-X1',  5, 'Cleanest nail studio I have been to. Gel lasted 3 full weeks.', -2),
  ('GLM-S09', 5, 'Priya made my mum look stunning for the engagement. The drape held all night!', -3),
  ('GLM-X2',  5, 'Blowout survived a full day of KL rain. Magic.', -8),
  ('GLM-X3',  5, 'Best deep tissue in Mont Kiara, hands down.', -5),
  ('GLM-X4',  4, 'Gentle and professional, no redness after my leg wax.', -4),
  ('GLM-X5',  5, 'The nail art is SO cute. Came to my house with a full setup.', -3),
  ('GLM-X6',  4, 'Brows look natural, touch-up booking was smooth.', -7)
) as r(ref, rating, comment, day_offset)
join public.bookings bk on bk.ref = r.ref;

/* ============================= favourites & notifications ============================= */

insert into public.favourites (customer_id, provider_id, created_at) values
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a6', now() - interval '30 days'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a8', now() - interval '20 days');

insert into public.notifs (user_id, type, title, msg, read, created_at) values
  ('00000000-0000-4000-8000-0000000000a6', 'booking_new', 'New booking request', 'Maya Wong requested a Classic Lash Set tomorrow at 11:00.', false, now() + interval '1 hour'),
  ('00000000-0000-4000-8000-0000000000a6', 'booking_new', 'New booking request', 'Lina Ahmad requested a Gel Manicure.', false, now() - interval '2 hours'),
  ('00000000-0000-4000-8000-0000000000a6', 'review', 'New review â˜… 5', 'Cindy Teo left you a 5-star review.', true, now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000000a2', 'booking_confirmed', 'Booking confirmed', 'Aina Faridah confirmed your Russian Volume Lash Set today at 15:00.', false, now() - interval '3 hours'),
  ('00000000-0000-4000-8000-0000000000a2', 'review_reminder', 'Share your experience', 'Enjoyed your Lash Fill? Leave a quick review for Aina Faridah.', false, now() - interval '5 hours'),
  ('00000000-0000-4000-8000-0000000000a2', 'booking_completed', 'Booking completed', 'Your Saree Draping â€” Ceremony with Priya was marked completed.', true, now() - interval '4 hours');

/* ============================= v2 at-home marketplace ============================= */

-- Identity document for Sarah (in the verification queue).
insert into public.id_docs (provider_id, type, front, back, submitted_at)
values ('00000000-0000-4000-8000-0000000000a9', 'ic', 'demo-id-p4-front', 'demo-id-p4-back', now() - interval '2 days');

insert into public.applications (provider_id, status, submitted_at, reviewed_at, reviewer_id, decision_reason, created_at, updated_at)
select provider::uuid, status::public.application_status,
       case when status = 'draft' then null else now() - (days || ' days')::interval end,
       case when status = 'approved' then now() - ((days - 2) || ' days')::interval else null end,
       case when status = 'approved' then '00000000-0000-4000-8000-0000000000a1'::uuid else null end,
       '',
       now() - ((days + 1) || ' days')::interval,
       coalesce(case when status = 'approved' then now() - ((days - 2) || ' days')::interval end,
                case when status = 'draft' then null else now() - (days || ' days')::interval end,
                now())
from (values
  ('00000000-0000-4000-8000-0000000000a6', 'approved', 60),
  ('00000000-0000-4000-8000-0000000000a7', 'approved', 55),
  ('00000000-0000-4000-8000-0000000000a8', 'approved', 50),
  ('00000000-0000-4000-8000-0000000000a9', 'under_review', 2),
  ('00000000-0000-4000-8000-0000000000aa', 'approved', 45),
  ('00000000-0000-4000-8000-0000000000ac', 'approved', 40),
  ('00000000-0000-4000-8000-0000000000ab', 'draft', 1)
) as a(provider, status, days);

insert into public.credentials (application_id, type, issuing_authority, reference_number, expires_at, files, review_status, reviewed_at, created_at)
select a.id, 'Lash technician certificate', 'JKM Malaysia', 'LASH-2018-4471',
       current_date + 300, array['evidence://demo/p1/certificate.pdf'], 'approved',
       now() - interval '58 days', now() - interval '60 days'
from public.applications a where a.provider_id = '00000000-0000-4000-8000-0000000000a6';

insert into public.credentials (application_id, type, issuing_authority, reference_number, expires_at, files, review_status, reviewed_at, created_at)
select a.id, 'Salon licence', 'Kementerian Kesihatan', 'SAL-KL-9920',
       current_date + 540, array['evidence://demo/p4/licence.pdf', 'evidence://demo/p4/hygiene-cert.pdf'], 'pending',
       null, now() - interval '2 days'
from public.applications a where a.provider_id = '00000000-0000-4000-8000-0000000000a9';

insert into public.travel_profiles (
  provider_id, mobile_enabled, radius_km, coverage_areas,
  travel_buffer_minutes, minimum_lead_minutes, surcharge_free_km, surcharge_per_km
) values
  ('00000000-0000-4000-8000-0000000000a6', false, 15, '{}', 30, 120, null, null),
  ('00000000-0000-4000-8000-0000000000a7', false, 10, '{}', 30, 120, null, null),
  ('00000000-0000-4000-8000-0000000000a8', true,  30, '{Damansara,Mont Kiara,Bangsar,KLCC}', 45, 120, 8, 2),
  ('00000000-0000-4000-8000-0000000000a9', false, 8,  '{}', 30, 120, null, null),
  ('00000000-0000-4000-8000-0000000000aa', false, 12, '{}', 30, 120, null, null),
  ('00000000-0000-4000-8000-0000000000ab', true,  25, '{Petaling Jaya,Damansara,Bangsar}', 30, 120, 5, 1.5),
  ('00000000-0000-4000-8000-0000000000ac', true,  20, '{Mont Kiara,KLCC,Bukit Tunku}', 45, 120, 6, 2.5),
  ('00000000-0000-4000-8000-0000000000ad', false, 10, '{}', 30, 120, null, null);

insert into public.customer_addresses (id, customer_id, label, address_line, lat, lng, instructions, is_default, created_at) values
  ('00000000-0000-4000-8000-000000009001', '00000000-0000-4000-8000-0000000000a2', 'Home',   'Jalan Berangan 12, Bukit Bintang, 50200 Kuala Lumpur', 3.1468, 101.7098, 'Gate code 4412. Visitor parking at Block B.', true,  now() - interval '30 days'),
  ('00000000-0000-4000-8000-000000009002', '00000000-0000-4000-8000-0000000000a2', 'Office', 'Level 21, Menara 3, Jalan Ampang, KLCC',               3.1565, 101.7130, '', false, now() - interval '30 days'),
  ('00000000-0000-4000-8000-000000009003', '00000000-0000-4000-8000-0000000000a3', 'Home',   'Jalan Kia Peng 3, KLCC, 50450 Kuala Lumpur',           3.1560, 101.7155, '', true,  now() - interval '30 days');

-- One live at-home visit for the demo: Mei (mobile nails) on her next work day.
insert into public.bookings (
  ref, customer_id, provider_id, service_id, booking_date, start_time, end_time,
  hold_start, hold_end, price, location, loc_type, notes, status, payment, payment_status,
  created_at, updated_at
)
select
  'GLM-DEMO1', '00000000-0000-4000-8000-0000000000a2', s.provider_id, s.id, dt,
  '11:00'::time, '12:00'::time, '10:30'::time, '12:30'::time,
  s.price, 'Home Â· Jalan Berangan 12', 'customer',
  'Please text when you are nearby â€” guardhouse needs your plate number.',
  'confirmed', 'Pay after service', 'unpaid', now() - interval '1 hour', now() - interval '30 minutes'
from public.services s
cross join lateral (
  select dt from generate_series(current_date + 1, current_date + 14, interval '1 day') dt
  where extract(dow from dt) in (4, 5, 6, 0, 1) order by dt limit 1
) w
where s.provider_id = '00000000-0000-4000-8000-0000000000ab' and s.name = 'Mobile Manicure';

insert into public.home_visits (
  booking_id, addr_customer, addr_label, addr_line, addr_lat, addr_lng, addr_notes,
  arrival_start, arrival_end, prep_items
)
select b.id, '00000000-0000-4000-8000-0000000000a2', 'Home',
       'Jalan Berangan 12, Bukit Bintang, 50200 Kuala Lumpur', 3.1468, 101.7098,
       'Gate code 4412. Visitor parking at Block B.',
       '10:30'::time, '11:00'::time,
       '[{"id":"prep0001","label":"Clear a table near a power outlet","hint":"For the portable lamp and e-file.","done":true},
         {"id":"prep0002","label":"Secure pets in another room","hint":"Keeps delicate gel work safe.","done":false}]'::jsonb
from public.bookings b where b.ref = 'GLM-DEMO1';

insert into public.visit_events (booking_id, type, note, actor_id, occurred_at)
select b.id, 'kit_packed', 'Gel kit and lamp packed.', '00000000-0000-4000-8000-0000000000ab', now() - interval '15 minutes'
from public.bookings b where b.ref = 'GLM-DEMO1';

/* ============================= moderation ============================= */

insert into public.reports (reporter_id, target_type, target_id, provider_id, reason, detail, status, resolution, created_at, resolved_at)
values
  ('00000000-0000-4000-8000-0000000000a4', 'portfolio',
   (select pf.id from public.portfolio pf where pf.provider_id = '00000000-0000-4000-8000-0000000000ab' limit 1),
   '00000000-0000-4000-8000-0000000000ab',
   'Photos do not match the actual work',
   'The portfolio shows chrome art but the artist delivered a plain gel set.',
   'open', '', now() - interval '26 hours', null),
  ('00000000-0000-4000-8000-0000000000a5', 'provider',
   '00000000-0000-4000-8000-0000000000ad', '00000000-0000-4000-8000-0000000000ad',
   'Price changed after booking',
   'Quoted RM170 for classic lashes, then asked for RM220 on arrival.',
   'open', '', now() - interval '9 hours', null),
  ('00000000-0000-4000-8000-0000000000a3', 'review',
   (select rv.id from public.reviews rv join public.bookings bk on bk.id = rv.booking_id where bk.ref = 'GLM-S04'),
   '00000000-0000-4000-8000-0000000000a6',
   'Suspected fake review', 'Same wording as another review on the same profile.',
   'dismissed', 'Checked â€” two different customers, no action needed.',
   now() - interval '60 hours', now() - interval '55 hours');

/* ============================= analytics ============================= */

-- A believable funnel over the seeded bookings so marketplace metrics are
-- non-trivial on day one (mirrors the synthesised events in seed.ts).
insert into public.analytics_events (name, actor_id, role, provider_id, booking_id, meta, created_at)
select e.name,
       b.customer_id::text,
       (select u.role::text from public.profiles u where u.id = b.customer_id),
       b.provider_id, b.id,
       case when e.name in ('service_view', 'booking_created')
            then jsonb_build_object('price', b.price) else e.meta end,
       now() + (d.day_offset || ' days')::interval - ((90 + e.hr) || ' hours')::interval
from public.bookings b
join _demo_bookings d on d.ref = b.ref
cross join (values
  ('category_view', 6, null::jsonb),
  ('search',        5, '{"q":"lash"}'::jsonb),
  ('provider_view', 4, null::jsonb),
  ('service_view',  3, null::jsonb),
  ('booking_started', 2, null::jsonb),
  ('booking_created', 1, null::jsonb),
  ('booking_accepted', 0, null::jsonb)
) as e(name, hr, meta)
where b.status not in ('pending', 'rejected')
on conflict do nothing;

insert into public.analytics_events (name, actor_id, role, provider_id, booking_id, meta, created_at) values
  ('booking_received', '00000000-0000-4000-8000-0000000000a6', 'provider', '00000000-0000-4000-8000-0000000000a6', null, null, now() - interval '89 hours'),
  ('provider_signup', '00000000-0000-4000-8000-0000000000ad', 'provider', null, null, null, now() - interval '260 hours'),
  ('profile_completed', '00000000-0000-4000-8000-0000000000ad', 'provider', '00000000-0000-4000-8000-0000000000ad', null, null, now() - interval '258 hours'),
  ('service_created', '00000000-0000-4000-8000-0000000000ad', 'provider', '00000000-0000-4000-8000-0000000000ad', null, null, now() - interval '256 hours'),
  ('availability_created', '00000000-0000-4000-8000-0000000000ad', 'provider', '00000000-0000-4000-8000-0000000000ad', null, null, now() - interval '255 hours'),
  ('signup', '00000000-0000-4000-8000-0000000000a5', 'customer', null, null, null, now() - interval '200 hours');

/* ============================= demo rating numbers =============================
   The recompute trigger derives averages from real reviews; the demo shows
   larger historical counts. Stamp the demo numbers last so they win. */

update public.profiles p set
  avg = case p.id
    when '00000000-0000-4000-8000-0000000000a6' then 4.9
    when '00000000-0000-4000-8000-0000000000a7' then 4.8
    when '00000000-0000-4000-8000-0000000000a8' then 5.0
    when '00000000-0000-4000-8000-0000000000a9' then 4.7
    when '00000000-0000-4000-8000-0000000000aa' then 4.6
    when '00000000-0000-4000-8000-0000000000ab' then 4.9
    when '00000000-0000-4000-8000-0000000000ac' then 4.8
    when '00000000-0000-4000-8000-0000000000ad' then 4.5
    else 0 end,
  review_count = case p.id
    when '00000000-0000-4000-8000-0000000000a6' then 128
    when '00000000-0000-4000-8000-0000000000a7' then 96
    when '00000000-0000-4000-8000-0000000000a8' then 61
    when '00000000-0000-4000-8000-0000000000a9' then 43
    when '00000000-0000-4000-8000-0000000000aa' then 88
    when '00000000-0000-4000-8000-0000000000ab' then 21
    when '00000000-0000-4000-8000-0000000000ac' then 112
    when '00000000-0000-4000-8000-0000000000ad' then 30
    else 0 end;

-- Demo accounts/bookings are fixtures, not real signups or confirmed bookings:
-- clear the welcome/reminder emails their insert triggers just queued so a
-- local reset or manual seed never sends mail through the outbox.
delete from public.email_outbox;

commit;
