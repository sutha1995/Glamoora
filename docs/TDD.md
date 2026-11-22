# Glamoora Technical Design Document (TDD)

**Version:** 1.0  
**Stack:** Expo SDK 57, React Native 0.86, Expo Router, TypeScript strict mode, local repository adapter

## 1. Implementation strategy

Preserve the existing dependency direction:

`app -> components -> db/core -> db/index -> db/local`

`domain` and `ai` stay pure: no React, navigation or storage imports. The design refresh must not move marketplace rules into screens.

## 2. Target route map

| Route | Role | Purpose |
|---|---|---|
| `/auth` | public | Customer entry |
| `/pro-auth` | public | Specialist entry |
| `/register` | customer | Customer profile/address/preferences |
| `/apply` | specialist | Application and evidence draft |
| `/application-status` | specialist | Submitted/approved/changes-requested state |
| `/home` | customer | At-home marketplace home |
| `/discover` | customer | Directory/filter/map experience |
| `/provider/[id]` | customer | Specialist profile and service selection |
| `/book/[id]` | customer | Arrival window and booking confirmation |
| `/visit/[id]` | customer/provider | Visit timeline and preparation items |
| `/dashboard` | specialist | Day plan, requests and travel overview |
| `/studio` | specialist | Profile, mobile studio and portfolio |
| `/services` | specialist | Service menu and delivery model |
| `/travel` | specialist | Coverage, radius, buffers and mobile availability |
| `/admin` | admin | Application/verification/moderation operations |

Existing compatible routes may remain during migration; route guards must map both old and new URLs to the correct roles.

## 3. Domain model additions

```text
SpecialistApplication
  id, providerId, status, submittedAt, reviewedAt, reviewerId, decisionReason

CredentialEvidence
  id, applicationId, type, issuingAuthority, referenceNumber, expiresAt,
  storageRef, reviewStatus, reviewedAt

TravelProfile
  providerId, mobileEnabled, radiusKm, coverageAreas, travelBufferMinutes,
  minimumLeadMinutes, surchargePolicy

CustomerAddress
  id, customerId, label, addressLine, latitude, longitude, instructions, isDefault

HomeVisit
  bookingId, addressSnapshot, arrivalStart, arrivalEnd, preparationChecklist

VisitEvent
  id, bookingId, type, occurredAt, actorId, locationShareId?
```

`VisitEvent.type` is one of `kit_packed`, `on_the_way`, `arrived`, `in_service`, `complete`. It supplements, but does not replace, the booking status machine.

## 4. Repository contract additions

Add methods to `Repository` before an implementation:

```ts
saveCustomerAddress(input): Promise<CustomerAddress>
listCustomerAddresses(customerId): Promise<CustomerAddress[]>
saveApplicationDraft(input): Promise<SpecialistApplication>
submitApplication(applicationId): Promise<SpecialistApplication>
reviewApplication(input): Promise<SpecialistApplication>
saveCredentialEvidence(input): Promise<CredentialEvidence>
saveTravelProfile(input): Promise<TravelProfile>
getTravelProfile(providerId): Promise<TravelProfile | null>
createHomeVisitBooking(input): Promise<Booking>
appendVisitEvent(input): Promise<VisitEvent>
listVisitEvents(bookingId): Promise<VisitEvent[]>
```

`local.ts` may simulate these records for the demo. A production adapter must enforce the same rules server-side.

## 5. Booking algorithm change

1. Validate customer, provider, service and location mode.
2. Validate that the customer address is inside the provider’s selected coverage/radius.
3. Calculate `holdStart = executionStart - travelBufferMinutes` and `holdEnd = executionEnd + travelBufferMinutes`.
4. Derive availability using the existing slot engine with hold range, blocked ranges and held booking statuses.
5. Persist the booking only if the exact hold range remains free at write time.

The displayable arrival window is customer-facing; the exact execution and hold range is the conflict-prevention source of truth.

## 6. Live-status and privacy design

- The first version implements timestamped status events, not live GPS.
- A future location share requires a separate `LocationShareConsent` record with opt-in, booking ID, start/end time, precision and revocation timestamp.
- The UI must tolerate missing location data and never derive an arrival time from stale data.
- Address snapshots are immutable for an accepted booking, but redacted from non-participants and analytics logs.

## 7. Testing plan

| Layer | Tests |
|---|---|
| `domain/slots.ts` | Travel buffer, arrival-window validity, conflicts across buffers, cancellations releasing capacity |
| `db/local.ts` | Application transitions, evidence access, travel eligibility, booking ownership, visit-event actor/status guards |
| `domain/search.ts` | Mobile-only filtering, coverage/radius matching, suspension exclusion |
| Routes/components | Null session, pending application, rejected application, no address, unavailable travel coverage, no GPS consent |
| Manual QA | Mobile text scaling, keyboard/form accessibility, approval claims, address redaction, customer/provider visit views |

## 8. Migration sequence

1. Add types and repository methods; seed draft/submitted/approved examples; bump local DB/seed versions together.
2. Build application, profile and travel screens behind existing route guards.
3. Extend slot calculation and booking write validation with travel buffers.
4. Implement visit-status events and notifications.
5. Introduce a backend adapter, storage and server-side policy before enabling evidence uploads or live location in production.
