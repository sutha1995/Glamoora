# Glamoora Design Specification

**Version:** 3.0 (modern-minimal-luxury refresh)
**Reference:** `new_design/01` through `new_design/12`
**Companion docs:** `PRD.md` (product requirements, traceability table in §9), `ARD.md`

## 1. Design intent

Glamour luxury at home. Glamoora feels premium, warm, feminine and trustworthy without becoming ornate or obscuring operational information. The wireframes are mobile-first (430 px max-width shell), treat at-home services as a distinctly different experience from salon appointments, and put trust signals (verification, sanitation, vetting) in fixed, scannable positions rather than marketing banners.

Two recurring brand devices carry the identity:

- The **"On Wheels"** program naming — categories, services and status states all speak the at-home language (`Lash On Wheels`, `PRO ON WHEELS IS EN ROUTE`).
- The **Glamour Standard guarantee** — vetted pros, background checks and sterile kits stated as promises wherever a customer decides whether to trust a stranger in their home.

## 2. Visual foundation

### 2.1 Colour tokens (product palette)

The app pairs a **warm-ivory base with a deep-berry primary accent and a champagne-gold highlight**, warmed by **blush and rose accents drawn from the logo mark**. Blush is reserved for decorative washes and icon wells; rose carries the signature primary-CTA gradient. Surfaces read calm and expensive rather than saturated.

| Token | Value | Use |
|---|---|---|
| Background / surface | `#F7F3EC` | Page base (warm ivory) |
| Surface lowest | `#FFFFFF` | Cards, inputs |
| Soft tint / wells | `#F6EDEF` (brand50) / `#EFE1E5` (brand100) | Quiet fills, chips, icon wells |
| Blush | `#F9BCDB` | Logo field; decorative accents only (never body text) |
| Blush soft | `#FBE7F0` | Hero washes, icon wells, quiet blush fills |
| Rose | `#B23A63` | Rose accent from the logo; gradient CTAs, large accents (clears 4.5:1 on ivory/white) |
| Hairline / strong border | `#ECE5DA` / `#DCD3C5` | Borders and dividers |
| Accent (primary) | `#7A1F42` | Brand text, icons, active nav, primary CTA |
| Accent deep | `#5E1732` / `#3A0F20` | Emphasis and dark accent fills |
| Ink | `#1C1815` | Main readable text |
| Ink secondary | `#5A524A` | Supporting copy |
| Ink muted | `#6F665C` | Meta labels (≥4:1 on ivory) |
| Gold | `#9C7B34` | Ratings, awards, premium highlights |
| Success / warning / error | `#2F6B4F` / `#8A651F` / `#A32B24` | Status states with matching tints |
| Inverse surface | `#241F1A` | High-emphasis dark fills (near-black) |

### 2.2 Typography

- **Headlines:** platform serif (Georgia on web, native serif on device) at 600, tight tracking (-0.2 to -0.5 px). Sentence case; scale roughly 16/22 section, 23/28, 29/34 hero, 36/41 auth. Italic is reserved for one brand phrase per screen (`at home`, `your door`).
- **Body & labels:** system sans, 400–700. Body 12–14.5/17–20; labels are small uppercase at 600 with +0.6–0.8 px tracking (never 800). Buttons use 600, not 800.
- Muted meta copy (`#6F665C`) must clear 4:1 on ivory; never light pink text on white.

### 2.3 Shape, spacing, elevation, icons

- Radii: `sm` 10, `md` 14 (inputs/wells), `lg` 18 (cards), `xl` 24 (sheets/hero tiles), `full` 999 (pills/CTAs/avatars).
- Spacing scale: 4, 8, 12 (gutter-sm), 16 (gutter), 20 (margin), 24 (space-lg), 40 (space-xl).
- Elevation is near-flat: flat white cards with a warm hairline and a soft neutral shadow `0 1px 2px rgba(28,24,21,0.04), 0 12px 28px -18px rgba(122,31,66,0.16)`. No pink glow, no blurred ambient orbs. The one primary CTA uses the signature rose→berry gradient `#C2416B → #7A1F42` with a soft rose lift.
- Icons: Ionicons, 14–22 px, outline by default / filled for active and verified states.
- One high-emphasis accent action per view; everything else is outline, quiet tint or inverse-dark.

## 3. Brand assets (updated)

The current logo kit lives in `Glamoora - new logo/` (installed into `glamoora-rn/assets/images/`):

- **Full lockup:** pop-art heroine applying lipstick + blackletter "Glamoora" wordmark + infinity swirl, on a `#F9BCDB` field. Used for the app icon, splash (field colour matches `app.json` exactly so it blends) and the auth hero (flat `#F9BCDB` hero so the artwork is seamless).
- **Wordmark:** blackletter lettering with hot-pink outline, alpha-extracted for light surfaces; rendered in the app top bar at ~30 px height. Do not recolour, rotate or restack the blackletter.
- **Category marks:** nine "On Wheels" tiles (Lash, Brows, Makeup, Nails, Hair, Massage, Henna, Wax, Slimming) in script + condensed caps on per-category pastel fields. The app's seven categories map onto these tiles on the marketplace home grid.
- The `#F9BCDB` field and hot-pink `#E6007A` family are retained inside the logo/splash/icon artwork. Product UI may echo them only through the derived tokens in §2 — `blush`/`blushSoft` washes and the `rose` → berry CTA gradient; never paint a full screen `#F9BCDB`, use `#E6007A` as a text or surface colour, or place light pink text on white.

Remote placeholder portraits/photos inside the static HTML are visual references only; production imagery needs the approved storage, consent and moderation workflow.

## 4. Layout patterns

- **Mobile shell:** `max-w-[430px]` centred column, side borders on tablet, full-bleed on phones.
- **Top bar:** sticky, `surface/90` with backdrop blur; 40 px circular icon buttons left/right, centred brand or title block.
- **Bottom navigation (customer):** fixed 4-destination bar — Home, Bookings, Messages, Profile — label + icon, active in primary with FILL 1.
- **Forms:** single column, 48 px inputs, floating inline icon affordances, visibility toggles on secrets.
- **Primary action:** full-width pill CTA pinned to the end of the content flow (not floating over content).
- **Sheets/modals** (report, filters) must keep an accessible escape and never cover required information.

## 5. Screen standards (per wireframe)

### 01 — Client sign-in
Brand mark + tagline ("Salon luxury delivered straight to your doorstep."), role segmented control (Book Glam / Glamoora Pro), Apple + Google auth buttons, divider ("or sign in with email"), email-or-phone + password with visibility toggle, remember-me + forgot-password row, primary CTA, **The Glamoora Standard** trust card (vetted travelling pros · background checked · 100% sterile kit guarantee), footer link to create account + legal. Client entry must never present pro-only claims.

### 02 — Pro sign-in
Same system with the Pro tab active and pro-facing copy; the route must preserve the selected role (PRD-01).

### 03 — Client registration
Three progressive sections — **Client Profile**, **Service Address**, **Beauty Routine** — with progress indication and save/continue; sensitive address fields are editable and never exposed publicly (PRD-02).

### 04 — Pro application
Seven labelled sections: 1 value proposition + multi-step indicator, 2 professional details & specialties, 3 licensing/certifications/insurance, 4 mobile studio & sanitation readiness, 5 travel radius & coverage area, 6 direct deposit & identity verification (identity upload: MyKad front + back, or one passport page — PRD-03), 7 submit with fast-track review promise. Evidence must never look pre-approved; the pending state is shown honestly (PRD-04).

### 05 / 06 — Application approved
Celebration state after an admin decision: welcome by name, **Pro Network Privileges** (85% retained, mobile insurance, dispatch concierge) and a numbered **Launch Checklist** (working hours & travel buffers, mobile sanitation kit audit, switch on live dispatch radar). Never reachable before the admin event.

### 07 — Studio & profile setup
Program banner (e.g. "Lash On Wheels™ In-Home Program"), master specialist profile editor, the **On-Wheels Service Menu** (each service states delivery model and duration/price) and a high-resolution transformation portfolio grid.

### 08 — Pro dashboard & travel settings
Provider identity header, today's next-client action card, **Accepting On-Demand Visits** availability toggle, the **Travel & Coverage Zone** widget (interactive radius/territory), travel fee and vehicle logistics meta, plus management shortcuts.

### 09 — Marketplace home
Search, **Services on Wheels** category row (Lash, Brows, Makeup, Nails, Hair, Massage…), nearby specialist cards with service type, rating, price and trust indicators; personalised recommendation strip.

### 10 — Category & artists directory
Category header with count, filter/sort controls, specialist cards (rating, travel reach, "Mobile kit sanitized" hygiene signal), and the closing **Glamoora Mobile Guarantee** card: *"All artists arrive fully equipped with portable luxury treatment beds, medical-grade sanitization, and premium adhesives."*

### 11 — Specialist & booking details
Pro header with verification badge, **Select At-Home Treatments** service list (with setup/travel line), **Choose Date & Arrival Window** with available arrival slots (displayed as an estimated range with timezone, never a guaranteed exact time), **Safety & House Preparation Rules**, and the recent-work portfolio strip.

### 12 — Live visit tracker
Status hero: live pulse pill ("PRO ON WHEELS IS EN ROUTE"), ETA countdown ("Arriving in 14 mins (2:56 PM)"), 5-step stepper `Confirmed → Kit Packed → On The Way → In-Service → Complete` (completed = filled + check, active = ring-highlighted icon, future = dimmed number) with a progress bar. Map simulation with dashed route, "Your Suite" destination pin, glowing vehicle pin and a vehicle ribbon (model + plate). Specialist mini card (Top Pro badge, rating, appointments) with Call / Message / Share ETA. **Client Prep Checklist** with "N of M Ready" counter. Appointment details bento (service + duration, scheduled window + arrival-by, total paid). Concierge CTA and Cancel/Reschedule text action. GPS is opt-in — the tracker must render completely without the live-feed pill or map data (PRD-11).

## 6. Component rules

- Cards show one primary intent; destructive and primary actions never share equal visual weight.
- Badges distinguish **verified**, **application pending**, **unverified** and **suspended**. Never substitute marketing labels ("Top Pro") for verification state; earned claims only.
- Status timelines pair icon and colour with a text label and timestamp/state description.
- Arrival windows state timezone and clarify they are estimated ranges.
- Rating aggregates show both the number and the evidence count ("4.98 (312 appointments)").
- Money uses the marketplace currency formatting; totals name the (mock) payment method honestly.

## 7. Accessibility

- Minimum 4.5:1 contrast for body copy; do not use light pink text on white for small sizes.
- Interactive controls have accessible names and 44 pt minimum targets; icon-only buttons carry `aria-label`s.
- Respect text scaling; long Malay/English labels wrap rather than truncate.
- Semantic status labels ("Application under review", "Specialist is on the way") — icons reinforce, never replace, text.
- Never expose a customer's exact address in cards, screenshots or shared views.

## 8. Definition of done (design)

A screen matches this spec when: tokens come from §2 (no ad-hoc colours except the brand kit's `#F9BCDB` field), the primary-action rule holds, trust/verification badges are honest, empty/loading/error states exist, and the layout holds from 320 px to the 430 px shell without horizontal scroll.
