# Glamoora Build Status

**Updated:** 17 November 2026
**Scope:** Existing Expo implementation compared with the new at-home/mobile design direction

## Current verified baseline

### Latest checks - 17 November 2026

| Check | Result |
|---|---|
| `npm run verify` | Passed: 136/136 marketplace-rule, search, AI, booking, moderation, analytics, identity, travel and application assertions |
| `npx tsc --noEmit` | Passed: strict typecheck completed with exit code 0 |
| `npm run lint` | Passed: 0 problems |
| `npx expo export --platform web` | Passed: web bundle created and all static routes exported |

| Area | Status | Evidence |
|---|---|---|
| Expo / TypeScript / Expo Router foundation | Implemented | `glamoora-rn` project structure and existing route groups |
| Customer/provider/admin roles and route guard | Implemented | Current layouts and repository session model |
| Profiles, services, portfolio, search, filters, map-style view | Implemented | Existing customer and provider screens |
| Availability and double-booking protection | Implemented | `src/domain/slots.ts`, repository write checks and test suites |
| Booking lifecycle, reviews, favourites and notifications (chat removed; support is email-only) | Implemented | Existing repository/screen flows; `src/components/support.tsx` → info@astramartechlab.com |
| Mock payment, moderation and honest verification | Implemented | Existing local store states and admin flow |
| Offline deterministic AI tools | Implemented | `src/ai/*` and verification suite |
| Identity-document upload (IC front+back / passport single page) | Implemented | `src/db/local.ts` `saveIdentityDoc`/`identityDoc`, PRD-03 test suite |
| v2 domain model: applications, credentials, travel profiles, addresses, home visits, visit events | Implemented | `src/types.ts`, `src/db/local.ts` (TDD §3/§4), seed data |
| Travel-buffer-aware availability and home-visit booking | Implemented | `holdRange` in `src/domain/slots.ts`, `createHomeVisitBooking`, hold-aware `busyOn`/`heldRanges` (TDD §5) |
| Append-only visit timeline + prep checklist rules | Implemented | `appendVisitEvent`/`listVisitEvents`/`savePreparationItems`/`togglePreparationItem` (PRD-11/12) |
| Brand refresh (hot-magenta tokens, logo kit, shapes) | Implemented | `src/theme.ts`, `docs/DESIGN.md` v2.0 |

## Design-alignment status

| New design capability | Status | Next action |
|---|---|---|
| Customer/Pro visual entry refresh | Done (auth hero + brand kit) | Optional: dedicated Pro entry route per TDD §2. |
| Customer address + beauty routine registration | Backend done (`CustomerAddress` repository methods, seeded) | Add the registration UI route (`/register`). |
| Specialist application and evidence review | Backend done (`SpecialistApplication` state machine, `CredentialEvidence` restricted reads, admin review with reviewer/reason) | Add application + admin-review UI screens. |
| Approved-specialist launch checklist | Backend model in place | Add application-status screen. |
| Mobile studio profile/service-menu refresh | Partially represented | Add mobile-readiness fields to the studio UI. |
| Travel radius, coverage area and travel buffer | Backend done (`TravelProfile`, owner-only writes, search honours `mobileEnabled`) | Add the `/travel` settings UI. |
| Arrival-window booking | Backend done (`createHomeVisitBooking`, hold ranges, radius/lead-time gates) | Add booking UI: saved-address picker + arrival window display. |
| Customer preparation checklist | Backend done (`PrepItem` on `HomeVisit`, provider-defined / customer-ticked) | Add the visit UI (TDD §2 `/visit/[id]`). |
| Visit-progress tracker | Backend done (append-only, in-order `VisitEvent`, participant-restricted reads) | Add the tracker UI; provider posts, customer watches. |
| Real GPS, credentials storage, payouts/direct deposit | Deferred | Requires backend, consent/security review and approved external integrations. |

## Build gates

Before merging a feature that changes domain, repository, AI or booking flow:

1. Run `npm run verify` in `glamoora-rn`.
2. Run `npx tsc --noEmit` in `glamoora-rn`.
3. Run `npx expo export --platform web --output-dir /tmp/out` for route-tree/build verification.
4. Test customer, provider and admin role boundaries plus no-session rendering.
5. For booking/travel work, test conflicts, cancellation/rejection capacity release and address/location access.

## Recommended implementation order

1. Design tokens and entry/registration refresh.
2. Application state, mobile studio profile and travel settings.
3. Travel-aware availability and arrival-window booking.
4. Admin review, visit-status timeline and in-app notifications.
5. Production backend, private storage and consent-gated integrations.

## Known constraints

- The current app is intentionally an offline, local-store demonstration. It has no production backend, real file upload, real payments or live map/GPS integration.
- New UI must not imply that credentials, insurance, payments or live location are real until the corresponding backend and policy work is complete.
- Static HTML designs are a visual reference. They are not automatically implemented app screens.
