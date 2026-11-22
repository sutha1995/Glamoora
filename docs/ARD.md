# Glamoora Application Requirements Document (ARD)

**Version:** 1.0  
**Companion:** `docs/PRD.md`

## Purpose

This ARD translates the design-aligned PRD into implementable application requirements. It defines what the app must do, what it must protect, and what is deliberately deferred.

## Requirement catalogue

### Identity and access

- **ARD-IDENT-01:** Support customer, specialist and admin roles. Route guards must redirect a signed-in user to role-authorised screens.
- **ARD-IDENT-02:** Support separate customer and Pro entry screens without creating separate authentication systems.
- **ARD-IDENT-03:** Signing out clears the active session and returns to public entry without crashing deep links or mounted screens.

### Customer profile and address

- **ARD-CUST-01:** Customer profile must store name, contact method, default service address and optional beauty preferences.
- **ARD-CUST-02:** Address selection must allow manual entry before map/geocoding services are connected.
- **ARD-CUST-03:** A customer address is private; it is revealed only to the booked specialist for an active, confirmed at-home appointment.

### Specialist application and trust

- **ARD-PRO-01:** A specialist application supports draft saving and submit-for-review.
- **ARD-PRO-02:** Evidence metadata includes document type, issuing state/authority, number where relevant, expiry date where relevant, upload reference and review decision. Raw evidence must be access-restricted.
- **ARD-PRO-03:** Mobile-studio readiness records hygiene/sanitation declarations and required equipment declarations without presenting them as independently verified until reviewed.
- **ARD-PRO-04:** Application approval must be performed by an authorised admin and recorded with timestamp, reviewer and decision reason.
- **ARD-PRO-05:** A specialist may publish only active services that pass profile/application gates configured by the product.

### Travel and availability

- **ARD-TRAVEL-01:** A mobile service stores delivery model (`provider_location`, `customer_location`, `both`), travel radius, coverage areas and optional travel surcharge policy.
- **ARD-TRAVEL-02:** Availability calculation must include working hours, blocked time, existing bookings, service duration, travel buffer and minimum booking lead time.
- **ARD-TRAVEL-03:** The booking engine must reject a booking when execution time or travel buffer overlaps another held booking.
- **ARD-TRAVEL-04:** A provider may turn mobile availability off without deleting their profile or studio-based services.

### Booking and home visit

- **ARD-BOOK-01:** A booking records customer, provider, service, address snapshot, arrival window, execution start/end, price, travel/surcharge amounts, notes, status and payment status.
- **ARD-BOOK-02:** Booking status transitions remain server/repository validated. Cancellation and rejection release held capacity.
- **ARD-BOOK-03:** A visit-progress event is append-only and scoped to an eligible confirmed at-home booking.
- **ARD-BOOK-04:** The customer can view preparation steps; preparation-step completion cannot change payment, verification, or booking state.
- **ARD-BOOK-05:** Live location requires specific consent, minimum-necessary precision and automatic expiry. Until implemented, UI must say “status updates” rather than imply live GPS.

### Discovery and communications

- **ARD-DISC-01:** Results must use actual service, eligibility, radius/area, availability and suspension data; no hard-coded “nearby” claims.
- **ARD-DISC-02:** Specialist cards expose a verified badge only when the admin-granted verification field is true.
- **ARD-COMMS-01:** Messaging remains limited to permitted participants. Booking-context access respects booking ownership.

### Quality attributes

| Area | Requirement |
|---|---|
| Accessibility | Controls have accessible labels, state is not conveyed by colour alone, touch targets are at least 44 pt, and text supports dynamic scaling. |
| Performance | Customer home and directory should render usable initial content from local cache/seed in under 2 seconds on a typical device. |
| Security | No secrets in client code. Restricted evidence, identities, precise address and live location require backend-enforced access policy before production. |
| Observability | Log state transitions, review/moderation decisions and visit events with actor, timestamp and entity ID. Never log raw identity documents or precise addresses. |
| Resilience | Screens handle no session, no network, empty results, expired location share, withdrawn application, and unavailable booking slots. |

## Out of scope

- Bank account/direct-deposit collection.
- Real payment, payout or commission settlement.
- Continuous background GPS tracking.
- Automatic credential validation or background checks.
- Medical assessment or clinical claims.
