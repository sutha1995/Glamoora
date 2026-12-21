/**
 * Account deletion: guards (admin, active bookings, pending money), customer
 * anonymisation, provider archiving, and retention of financial records.
 */
import { localRepository as repo } from '../db/local';
import type { Booking, EmailMessage, HomeVisit, Payout, RefundRequest, VisitEvent } from '../types';
import { assert, assertEq, assertIncludes, describe } from './harness';

const acct = describe('Account deletion');

const ADMIN = 'uadmin';
const ACTIVE_CUSTOMER = 'umaya';
const CUSTOMER = 'ucindy';
const PROVIDER_USER = 'usarah';
const PROVIDER = 'p4';

export async function accountTests(): Promise<void> {
  acct.it('admin accounts cannot be deleted in the app', async () => {
    await repo.reset();
    repo.setSession(ADMIN);
    const err = await repo.deleteAccount();
    assertIncludes(err || '', 'Admin accounts', 'admin deletion is refused');
    assert(repo.me()?.id === ADMIN, 'admin stays signed in');
    assert(repo.snapshot().users.some((u) => u.id === ADMIN), 'admin user row remains');
  });

  acct.it('active bookings block deletion without removing anything', async () => {
    await repo.reset();
    repo.setSession(ACTIVE_CUSTOMER);
    const before = repo.snapshot().customerAddresses.filter((a) => a.customerId === ACTIVE_CUSTOMER).length;
    const err = await repo.deleteAccount();
    assertIncludes(err || '', 'active bookings', 'active booking guard explains the blocker');
    assert(repo.me()?.id === ACTIVE_CUSTOMER, 'customer stays signed in');
    assert(
      repo.snapshot().customerAddresses.filter((a) => a.customerId === ACTIVE_CUSTOMER).length === before,
      'private data is untouched when deletion is blocked'
    );
  });

  acct.it('pending payouts and refund requests block deletion', async () => {
    await repo.reset();
    repo.setSession(PROVIDER_USER);
    const pendingPayout: Payout = {
      id: 'po-delete-test',
      bookingId: 'seed-x4',
      providerId: PROVIDER,
      gross: 100,
      fee: 10,
      net: 90,
      status: 'pending',
      createdAt: Date.now(),
      paidAt: null,
    };
    repo.snapshot().payouts.push(pendingPayout);
    const payoutErr = await repo.deleteAccount();
    assertIncludes(payoutErr || '', 'pending payouts', 'pending payout guard explains the blocker');
    assert(repo.me()?.id === PROVIDER_USER, 'provider stays signed in with pending payout');

    await repo.reset();
    repo.setSession(CUSTOMER);
    const pendingRefund: RefundRequest = {
      id: 'rr-delete-test',
      bookingId: 'booking-delete-test',
      customerId: CUSTOMER,
      providerId: 'p1',
      reason: 'Test refund',
      status: 'requested',
      amount: 50,
      createdAt: Date.now(),
      handledAt: null,
    };
    repo.snapshot().refundRequests.push(pendingRefund);
    const refundErr = await repo.deleteAccount();
    assertIncludes(refundErr || '', 'refund request', 'pending refund guard explains the blocker');
    assert(repo.me()?.id === CUSTOMER, 'customer stays signed in with pending refund');
  });

  acct.it('customer deletion removes personal data and recomputes review stats', async () => {
    await repo.reset();
    const snap = repo.snapshot();
    repo.setSession(CUSTOMER);

    snap.customerAddresses.push({
      id: 'addr-delete-test',
      customerId: CUSTOMER,
      label: 'Home',
      addressLine: '12 Private Lane',
      lat: 3.1,
      lng: 101.7,
      instructions: 'Gate code 1234',
      isDefault: false,
      createdAt: Date.now(),
    });
    snap.notifs.push({
      id: 'n-delete-test',
      userId: CUSTOMER,
      type: 'test',
      title: 'Test',
      msg: 'Private notification',
      read: false,
      createdAt: Date.now(),
    });
    snap.favourites.push({ customerId: CUSTOMER, providerId: 'p5', createdAt: Date.now() });
    const targetReview = snap.reviews.find((r) => r.customerId === CUSTOMER && r.providerId === 'p1')!;
    snap.reports.push({
      id: 'rep-delete-test',
      reporterId: 'ulina',
      targetType: 'review',
      targetId: targetReview.id,
      providerId: 'p1',
      reason: 'Test',
      detail: 'Report on the deleted user review',
      status: 'open',
      resolution: '',
      createdAt: Date.now(),
      resolvedAt: null,
    });

    const before = {
      reviews: snap.reviews.filter((r) => r.customerId === CUSTOMER).length,
      events: snap.events.filter((e) => e.actorId === CUSTOMER).length,
      reports: snap.reports.filter((r) => r.reporterId === CUSTOMER).length,
    };
    assert(before.reviews > 0 && before.events > 0 && before.reports > 0, 'fixture has personal data to remove');

    const err = await repo.deleteAccount();
    assertEq(err, null, 'deletion succeeds');

    const after = repo.snapshot();
    assertEq(repo.me(), null, 'signed out');
    assertEq(after.session, null, 'session cleared');
    assert(!after.users.some((u) => u.id === CUSTOMER), 'user row removed');
    assertEq(after.customerAddresses.filter((a) => a.customerId === CUSTOMER).length, 0, 'addresses removed');
    assertEq(after.notifs.filter((n) => n.userId === CUSTOMER).length, 0, 'notifications removed');
    assertEq(after.favourites.filter((f) => f.customerId === CUSTOMER).length, 0, 'favourites removed');
    assertEq(after.reviews.filter((r) => r.customerId === CUSTOMER).length, 0, 'reviews written by user removed');
    assertEq(after.reviews.filter((r) => r.id === targetReview.id).length, 0, 'review targeted by a report removed');
    assertEq(after.reports.filter((r) => r.reporterId === CUSTOMER).length, 0, 'reports filed by user removed');
    assertEq(after.reports.filter((r) => r.reason === 'Test' && r.targetId === targetReview.id).length, 0, 'report on deleted review removed');
    assertEq(after.events.filter((e) => e.actorId === CUSTOMER).length, 0, 'analytics events tied to actor removed');

    const p1 = after.profiles.find((p) => p.id === 'p1')!;
    assertEq(p1.reviewCount, 2, 'provider review count recomputed after removing the user review');
    assertEq(p1.avg, 4.5, 'provider average recomputed after removing the user review');
  });

  acct.it('provider deletion archives the studio and retains paid financial records', async () => {
    await repo.reset();
    const snap = repo.snapshot();
    repo.setSession(PROVIDER_USER);

    const svc = snap.services.find((s) => s.providerId === PROVIDER)!;
    const serviceIdsBefore = snap.services.filter((s) => s.providerId === PROVIDER).map((s) => s.id);
    const booking: Booking = {
      id: 'bkg-delete-test',
      ref: 'GLM-DEL',
      customerId: CUSTOMER,
      providerId: PROVIDER,
      serviceId: svc.id,
      date: '2026-01-01',
      start: '10:00',
      end: '11:00',
      price: svc.price,
      location: '123 Private Lane, Kuala Lumpur',
      locType: svc.locationType,
      notes: 'Private booking note',
      parkingInstructions: 'Gate code 1234',
      status: 'completed',
      payment: 'Paid via HitPay',
      paymentStatus: 'mock_paid',
      createdAt: Date.now() - 3600_000,
      updatedAt: Date.now() - 3600_000,
    };
    const paidPayout: Payout = {
      id: 'po-delete-test-paid',
      bookingId: booking.id,
      providerId: PROVIDER,
      gross: 100,
      fee: 10,
      net: 90,
      status: 'paid',
      createdAt: Date.now(),
      paidAt: Date.now(),
    };
    const visit: HomeVisit = {
      bookingId: booking.id,
      addressSnapshot: {
        customerId: CUSTOMER,
        label: 'Home',
        addressLine: '123 Private Lane, Kuala Lumpur',
        lat: 3.1,
        lng: 101.7,
        instructions: 'Gate code 1234',
      },
      arrivalStart: null,
      arrivalEnd: null,
      preparationChecklist: [{ id: 'prep-delete-test', label: 'Clear a table', hint: 'Private prep', done: false }],
    };
    const visitEvent: VisitEvent = {
      id: 've-delete-test',
      bookingId: booking.id,
      type: 'complete',
      note: 'Private visit note',
      actorId: PROVIDER_USER,
      occurredAt: Date.now(),
    };
    const email: EmailMessage = {
      id: 'em-delete-test',
      userId: PROVIDER_USER,
      recipientEmail: 'sarah@glamoora.my',
      template: 'welcome_provider',
      subject: 'Welcome',
      payload: { name: 'Sarah Lim', studioName: 'Sarah Studio' },
      status: 'sent',
      scheduledAt: Date.now(),
      attempts: 0,
      lastError: null,
      providerMessageId: null,
      dedupeKey: 'welcome_provider:delete-test',
      bookingId: null,
      payoutBatchId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sentAt: Date.now(),
    };
    snap.bookings.push(booking);
    snap.payouts.push(paidPayout);
    snap.visits.push(visit);
    snap.visitEvents.push(visitEvent);
    snap.emails.push(email);

    assert(snap.applications.some((a) => a.providerId === PROVIDER), 'fixture has an application');
    assert(snap.credentials.some((c) => snap.applications.some((a) => a.providerId === PROVIDER && a.id === c.applicationId)), 'fixture has credential evidence');
    assert(snap.portfolio.some((x) => x.providerId === PROVIDER), 'fixture has portfolio items');

    const err = await repo.deleteAccount();
    assertEq(err, null, 'provider deletion succeeds');

    const after = repo.snapshot();
    assertEq(repo.me(), null, 'provider signed out');
    assert(!after.users.some((u) => u.id === PROVIDER_USER), 'provider user row removed');

    const p = after.profiles.find((x) => x.id === PROVIDER)!;
    assert(!!p, 'profile row retained for financial records');
    assertEq(p.verification, 'suspended', 'studio verification suspended');
    assertEq(p.displayName, 'Deleted professional', 'display name pseudonymised');
    assertEq(p.bio, '', 'bio cleared');
    assertEq(p.addr, '', 'studio address cleared');
    assertEq(p.phone, '', 'phone cleared');
    assertEq(p.lat, 0, 'latitude cleared');
    assertEq(p.lng, 0, 'longitude cleared');
    assertEq(p.categoryIds.length, 0, 'categories cleared');
    assertEq(p.avg, 0, 'rating cleared');
    assertEq(p.reviewCount, 0, 'review count cleared');

    assertEq(after.services.filter((s) => s.providerId === PROVIDER).length, serviceIdsBefore.length, 'service rows retained');
    assert(
      after.services
        .filter((s) => s.providerId === PROVIDER)
        .every((s) => !s.active && s.name === 'Archived service' && s.desc === '' && s.photo === ''),
      'services archived and scrubbed'
    );
    assertEq(after.portfolio.filter((x) => x.providerId === PROVIDER).length, 0, 'portfolio removed');
    assertEq(after.applications.filter((a) => a.providerId === PROVIDER).length, 0, 'applications removed');
    assert(
      !after.credentials.some((c) => snap.applications.some((a) => a.providerId === PROVIDER && a.id === c.applicationId)),
      'credential evidence removed'
    );
    assertEq(after.travelProfiles.filter((x) => x.providerId === PROVIDER).length, 0, 'travel profile removed');
    assertEq(after.reviews.filter((r) => r.providerId === PROVIDER).length, 0, 'reviews of the studio removed');
    assert(!after.idDocs[PROVIDER], 'identity evidence removed');
    assertEq(after.emails.filter((e) => e.id === email.id).length, 0, 'email outbox rows removed');

    const keptBooking = after.bookings.find((b) => b.id === booking.id)!;
    assert(!!keptBooking, 'financial booking record retained');
    assertEq(keptBooking.location, 'Removed', 'booking location scrubbed');
    assertEq(keptBooking.notes, '', 'booking notes scrubbed');
    assertEq(keptBooking.parkingInstructions, '', 'parking instructions scrubbed');

    const keptVisit = after.visits.find((v) => v.bookingId === booking.id)!;
    assert(!!keptVisit, 'visit snapshot retained');
    assertEq(keptVisit.addressSnapshot.label, 'Removed', 'visit label scrubbed');
    assertEq(keptVisit.addressSnapshot.addressLine, '', 'visit address scrubbed');
    assertEq(keptVisit.addressSnapshot.instructions, '', 'visit instructions scrubbed');
    assertEq(keptVisit.preparationChecklist.length, 0, 'prep checklist cleared');

    const keptEvent = after.visitEvents.find((e) => e.id === visitEvent.id)!;
    assert(!!keptEvent, 'visit progress row retained');
    assertEq(keptEvent.actorId, '', 'visit actor cleared');
    assertEq(keptEvent.note, '', 'visit note cleared');

    const keptPayout = after.payouts.find((x) => x.id === paidPayout.id)!;
    assert(!!keptPayout, 'paid payout retained');
    assertEq(keptPayout.net, 90, 'paid payout amount preserved');
  });
}
