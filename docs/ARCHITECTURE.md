# Glamoora Architecture

**Version:** 1.0  
**Current state:** Offline Expo demonstration app with a repository seam  
**Target state:** Privacy-safe marketplace backend behind the same repository contract

## Current architecture

```text
Expo Router screens
        |
Reusable React Native components
        |
db/core.ts facade
        |
db/index.ts backend selector
        |
db/local.ts -> seeded in-memory store -> AsyncStorage/localStorage

domain/* (slots, search, metrics) and ai/* are pure modules
```

This structure is retained. UI components render state and call the facade; they do not contain booking, verification, availability or access-control decisions.

## Target production architecture

```text
Expo app
  |-- authentication/session client
  |-- repository facade
        |-- Supabase/Postgres adapter
              |-- Auth and Row Level Security
              |-- Postgres transaction/RPC for booking holds
              |-- Storage for evidence and portfolio media
              |-- Realtime or notifications for booking and visit updates
              |-- audit-event store
```

## Core bounded contexts

| Context | Owns | Key invariant |
|---|---|---|
| Identity | accounts, roles, sessions | A role determines permitted routes and actions. |
| Marketplace | provider profiles, services, portfolio, categories | Suspended/inactive providers are not bookable or discoverable. |
| Trust | applications, evidence, verification, moderation | Claims must match the recorded admin decision. |
| Scheduling | hours, blocks, bookings, travel buffers | One specialist cannot hold overlapping appointment/travel capacity. |
| Home visit | service addresses, checklists, visit events, consent | Address/location is shared only for the active booking and authorised participant. |
| Engagement | favourites, messages, notifications, reviews | Actors can access only records they own or participate in. |
| Analytics | event stream and aggregated metrics | Analytics uses redacted/minimised data. |

## Access-control model

| Resource | Customer | Specialist | Admin |
|---|---|---|---|
| Customer address | Own records; booked address only | Confirmed assigned booking only | Operationally justified access, audited |
| Application evidence | Own application metadata | Own application metadata | Review queue only |
| Booking | Own bookings | Own provider bookings | Moderation/operations |
| Visit events | Own booking | Own booking | Audited operational access |
| Provider profile | Public fields | Own profile | All profiles for moderation |

## Reliability and security decisions

- Use a database transaction or RPC to revalidate availability at booking write time.
- Store evidence in private storage; expose short-lived signed URLs only to authorised reviewers.
- Keep exact addresses, identity evidence and live location out of search indexing and generic event logs.
- Record actor, time, before/after state and reason for moderation, verification and visit-status changes.
- Design location tracking as an optional bounded feature; absence of location data must never break the booking lifecycle.

## Integration boundaries

| Integration | State | Boundary |
|---|---|---|
| Authentication | Demo local login now; production backend later | `Repository.init()` and session facade |
| Maps/geocoding | Deferred | Address normalisation and coverage eligibility service |
| Payments/payouts | Mock only | Payment service abstraction; no card/bank data in client store |
| File storage | Seeded local portfolio only | Private evidence storage and public portfolio-media service |
| Notifications | In-app today | Event-to-notification adapter |
| GPS | Deferred | Consent-gated location share service |
