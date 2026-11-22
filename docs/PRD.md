# Glamoora Product Requirements Document

**Version:** 2.0 (design-aligned)  
**Status:** Approved product direction; implementation gap assessment pending  
**Source baseline:** `uploads/Glamoora_PRD.pdf` v1.0  
**Design reference:** `new_design/01` through `new_design/12`

## 1. Product direction

Glamoora is a Malaysian beauty-services marketplace for customers booking trusted independent beauty specialists. Version 2 concentrates the product around an **at-home and mobile-service experience**: customers discover a specialist, select an at-home treatment and arrival window, confirm a location-aware booking, and can follow appropriate visit progress. Specialists apply to the Pro network, set up their mobile studio, define services and travel coverage, and operate from a focused dashboard.

The core principle remains:

`Discover -> Evaluate -> Book -> Experience -> Review`

The mobile-visit layer extends, rather than replaces, salon/studio bookings. A service must always state whether it is offered at the provider location, customer location, or both.

## 2. Goals and non-goals

### Goals

- Make a customer confident to book an independent, mobile beauty specialist.
- Make specialist qualification and mobile-service readiness visible and auditable.
- Let a specialist manage travel radius, coverage area, buffer time and appointment readiness.
- Make at-home bookings transparent through a clear arrival window, preparation checklist and visit-status timeline.
- Retain the existing marketplace protections: genuine availability, no double booking, honest verification, review eligibility and role-based ownership.

### Non-goals for the next build

- Real-time GPS or turn-by-turn navigation before consent, retention policy and backend are implemented.
- Real payment capture, card storage, payouts or direct-deposit collection.
- Medical advice, treatment claims or diagnosis.
- A promise that all applicants are certified, insured or verified before an admin review.

## 3. Users

| User | Need | Product response |
|---|---|---|
| Customer | Find trustworthy at-home beauty services without messaging many providers | Marketplace home, category directory, specialist profile, service menu, booking and visit status |
| Mobile specialist | Create a credible storefront and manage travel-based work | Pro sign-in, application, approval, studio/profile, services, travel settings and dashboard |
| Admin | Keep the marketplace safe and truthful | Application review, evidence review, verification, moderation, suspension and audit trail |

## 4. Design-led user journeys

### Customer

1. Sign in or register with name, contact method, service address and optional beauty preferences.
2. Land on the at-home marketplace and choose an “On Wheels” category.
3. Browse a category directory; evaluate specialist rating, verification status, service area, price and portfolio.
4. Select an at-home treatment, date and arrival window; provide address and booking notes.
5. Follow booking state and, where both parties consent, a privacy-safe visit-progress tracker.
6. Complete the appointment and review the specialist once.

### Specialist

1. Sign in to Glamoora Pro or begin an application.
2. Provide professional details, specialities, identity document (Malaysian IC front and back, or a single passport page for non-Malaysians), licence/certificate evidence, insurance declaration, mobile-studio/sanitation readiness and travel coverage.
3. Await approval; do not appear as approved until an admin decision is recorded.
4. Configure profile, service menu, portfolio, travel radius, coverage area, availability and travel buffers.
5. Receive and manage bookings from the dashboard; publish only accurate appointment progress.

## 5. Functional requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| PRD-01 | Separate customer and specialist entry paths | Customer and Pro sign-in routes preserve the selected role and route to the correct experience. |
| PRD-02 | Customer registration | Registration captures profile basics, a service address and optional beauty routine/preferences; sensitive address fields are editable and not exposed publicly. |
| PRD-03 | Specialist application | An applicant can save and submit professional details, selected categories, identity document, certificates/licences, insurance declaration, sanitation readiness and travel coverage. Identity upload: Malaysian applicants upload their **IC front and back (two images)**; non-Malaysian applicants upload their **passport data page (a single image only)**. Exactly one identity document type is accepted per application, both IC sides are required before submit, and a passport application must not ask for an IC back. |
| PRD-04 | Application state | `draft -> submitted -> under_review -> approved | changes_requested | rejected`; an approval screen appears only after an admin approval event. |
| PRD-05 | Mobile studio profile | A specialist can publish a bio, services, portfolio, capacity/readiness and location model without claiming verification they have not earned. |
| PRD-06 | Travel settings | A specialist controls travel radius, coverage areas, travel buffer and mobile-service availability; these settings influence discovery and bookable availability. |
| PRD-07 | At-home discovery | Home and category screens show only bookable, active specialists that match service type and area. Filter/sort behaviour remains grounded in actual data. |
| PRD-08 | Specialist profile and service selection | The profile exposes accurate services, price, duration, portfolio, reviews, coverage and eligibility badges. |
| PRD-09 | Arrival-window booking | A customer selects a valid service, address, date and arrival window. The system reserves a precise execution slot plus any required travel buffer; overlapping commitments are rejected. |
| PRD-10 | Booking lifecycle | Preserve `pending -> confirmed -> completed`, plus `rejected`, `cancelled` and `no_show`. Only legal actors can transition a booking. |
| PRD-11 | Visit-progress tracker | Show `confirmed -> kit_packed -> on_the_way -> in_service -> complete` only for confirmed at-home bookings. Progress is provider-authored, timestamped and audit logged. GPS sharing is opt-in and may be absent. |
| PRD-12 | Client preparation | A booking can present provider-defined, service-specific preparation items. Completion is customer-controlled and does not alter booking eligibility. |
| PRD-13 | Trust and moderation | Admins review applications/evidence, grant/revoke verification, handle reports and suspend accounts. Suspension removes a specialist from discovery, booking and messaging. |
| PRD-14 | Reviews | Only the customer attached to a completed booking may submit one review. Rating aggregates recompute after moderation. |

## 6. Information architecture

| Experience | Primary areas |
|---|---|
| Customer | Home, Discover/Category, Specialist profile, Book, Visit tracker, Bookings, Favourites, Messages, Profile |
| Specialist | Pro dashboard, Application, Studio/profile, Services, Calendar, Travel settings, Booking details, Settings |
| Admin | Application queue, verification, reports, provider controls, booking oversight, marketplace metrics |

## 7. Data and privacy requirements

- Store a customer service address separately from public specialist data. Show providers only the address necessary to fulfil a confirmed booking.
- Identity document uploads are restricted evidence: IC and passport images may be viewed only by the applicant and reviewing admins, never by customers or other specialists, and are retained only until the verification decision is recorded.
- Treat licences, certificates, insurance documents, identity documents and payout details as restricted evidence. They must never be visible to customers.
- Live location is optional. When introduced, require explicit consent, a booking-scoped share window, least-precision display, expiry and auditable access.
- Do not promise a credential, insurance status, identity confirmation or background check unless an administrator has verified the corresponding evidence.
- Payments remain mocked until a payment provider, security review and provider payout design are approved.

## 8. Success measures

- Customer: discovery-to-profile view, profile-to-booking, completed at-home bookings, repeat booking and review submission.
- Specialist: completed application, profile/service/travel setup completion, booking acceptance, on-time arrival, completion and cancellation rates.
- Trust: application review time, verification decision rate, reports per completed booking, address/location privacy incidents (target: zero).

## 9. Traceability to the supplied designs

| Design file | Product requirement coverage |
|---|---|
| `01_glamoora_client_sign_in.html` | Customer sign-in |
| `02_glamoora_pro_specialist_sign_in.html` | Specialist sign-in |
| `03_glamoora_client_registration.html` | Customer profile, address and preferences |
| `04_glamoora_pro_specialist_application_onboarding.html` | Application, evidence, sanitation and travel coverage |
| `05` / `06` approval screens | Approval outcome and launch checklist |
| `07` studio/profile setup | Mobile studio, services, portfolio and travel settings |
| `08` Pro dashboard | Booking operations and travel availability |
| `09` marketplace home | At-home category discovery |
| `10` category directory | Specialist comparison and mobile guarantee |
| `11` specialist/booking detail | Treatment, arrival-window selection and portfolio |
| `12` visit tracker | Visit progress, preparation and appointment details |

## 10. Release scope

Releases are delivered in order **A -> B -> C**. Each release closes only when the definition of done (§11) is met for its scope.

### Release A: foundation for the new design

**Goal:** role-preserving entry, trusted evidence capture and a serviceable application + studio setup, all matching the approved design direction.

Ordered work items:

1. Role-split customer/Pro entry paths (PRD-01).
2. Customer registration with service address and preferences (PRD-02).
3. Specialist application in `draft` state, including identity-document upload — Malaysian IC front and back (two images) or non-Malaysian passport data page (single image) (PRD-03, PRD-04).
4. Studio profile, services and travel settings (PRD-05, PRD-06).
5. Design-system adoption and accurate “pending approval” presentation.

**Exit gate:** §11 met for this scope; the application state machine (PRD-04) is consumable by Release C admin review.

### Release B: mobile booking

**Goal:** a customer can complete an at-home booking end to end with no double booking.

Ordered work items:

1. At-home discovery and category directory grounded in actual data (PRD-07).
2. Specialist profile and service selection (PRD-08).
3. Arrival-window booking with travel buffers and service-area eligibility (PRD-09).
4. Booking lifecycle transitions with role/ownership guards (PRD-10).
5. Client preparation checklist (PRD-12).

**Exit gate:** §11 met; overlapping commitments and non-eligible service areas are demonstrably rejected.

### Release C: trust and visit status

**Goal:** marketplace safety is enforced and visit progress is surfaced honestly.

Ordered work items:

1. Admin application/evidence review (PRD-13).
2. Evidence access controls, including IC/passport images from PRD-03 (§7).
3. Provider-authored visit-status timeline with audit logging (PRD-11).
4. Reviews and rating recompute after moderation (PRD-14).
5. Booking/visit-status notifications only; the general notification centre stays deferred.

**Exit gate:** §11 met; a suspension demonstrably removes a specialist from discovery, booking and messaging. GPS remains deferred until backend and privacy requirements are complete (§2).

### Traceability to the v1.0 build phases

Consolidates the ordered build plan (PHASE 0–16) in `uploads/Glamoora_PRD.pdf` v1.0 into the three v2 releases:

| v1.0 phase | v2 release |
|---|---|
| Phase 0 — Foundation | A |
| Phase 1 — Authentication | A |
| Phase 2 — Service Categories | A (application selection) / B (discovery) |
| Phase 3 — Provider Profiles | A (PRD-05) / B (PRD-08) |
| Phase 4 — Services & Pricing | B |
| Phase 5 — Search, Filters & Location | B |
| Phase 6 — Availability | B |
| Phase 7 — Booking | B |
| Phase 8 — Provider Dashboard | C |
| Phase 9 — Customer Booking Management | B |
| Phase 10 — Reviews & Ratings | C |
| Phase 11 — Favourites | Deferred |
| Phase 12 — Notifications | C (booking/visit-status only) |
| Phase 13 — Messaging | Deferred |
| Phase 14 — Payment Architecture | Deferred (mocked state machine only, §2/§7) |
| Phase 15 — Admin Dashboard | C |
| Phase 16 — AI Features | Deferred |

### Deferred beyond Release C

- Favourites.
- General notification centre.
- Messaging/chat.
- Real payment capture, card storage and payouts (mocked state machine only, per §2 and §7).
- GPS live location, until backend and privacy requirements are complete.
- AI features, only after the core marketplace loop works end to end.

## 11. Definition of done

A release is done only when its UI matches the approved design direction, role/ownership rules are enforced in the repository layer, all new states have empty/loading/error handling, accessibility labels are present, and typecheck plus behavioural verification pass.
