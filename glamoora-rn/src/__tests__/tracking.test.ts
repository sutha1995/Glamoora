/**
 * Customer live visit tracking (timeline + optional approximate provider position).
 * Window, privacy, provider-only sharing and one-row freshness rules.
 */
import { gmapsDirections, tujuDirections } from '../components/mapshare';
import { localRepository as repo } from '../db/local';
import {
  LOCATION_FRESH_MS,
  locationFresh,
  trackingOpen,
  trackingPhase,
  visitEndMs,
  visitStartMs,
} from '../domain/tracking';
import type { Booking } from '../types';
import { assert, assertEq, describe } from './harness';

const trk = describe('Live visit tracking (at-home visits)');

const CUSTOMER = 'umaya';
const OWNER = 'umei';
const PROVIDER = 'p6';
const OTHER_PROVIDER = 'uaina';
const STRANGER = 'ucindy';
const ADMIN = 'uadmin';

function moveVisit(booking: Booking, startOffsetMs: number): void {
  const d = new Date(Date.now() + startOffsetMs + 8 * 60 * 60 * 1000);
  booking.date = d.toISOString().slice(0, 10);
  booking.start = d.toISOString().slice(11, 16);
  booking.end = null;
}

async function setupVisit(): Promise<{ booking: Booking; id: string }> {
  await repo.reset();
  const visit = repo.snapshot().visits[0];
  const booking = repo.snapshot().bookings.find((b) => b.id === visit.bookingId)!;
  assertEq(booking.providerId, PROVIDER, 'seeded visit belongs to the mobile specialist');
  assertEq(booking.customerId, CUSTOMER, 'seeded visit belongs to the demo customer');
  assertEq(booking.locType, 'customer', 'seeded visit is at-home');
  assertEq(booking.status, 'confirmed', 'seeded visit is confirmed');
  moveVisit(booking, 30 * 60 * 1000);
  return { booking, id: booking.id };
}

export async function trackingTests(): Promise<void> {
  await repo.reset();

  trk.it('window runs from 60 minutes before start until visit end', async () => {
    const startMs = visitStartMs('2026-12-20', '15:00');
    const endMs = visitEndMs('2026-12-20', '15:00', '16:00');
    const b = {
      date: '2026-12-20', start: '15:00', end: '16:00', locType: 'customer' as const, status: 'confirmed' as const,
    };
    assertEq(trackingPhase(b, startMs - 60 * 60 * 1000 - 1), 'waiting', 'one ms before opens: waiting');
    assertEq(trackingPhase(b, startMs - 60 * 60 * 1000), 'open', 'opens exactly 60 minutes before');
    assertEq(trackingOpen(b, startMs), true, 'open at service start');
    assertEq(trackingPhase(b, endMs - 1), 'open', 'open until the last ms');
    assertEq(trackingPhase(b, endMs), 'closed', 'closed exactly at end');
    assertEq(trackingPhase({ ...b, locType: 'provider' }, startMs), 'closed', 'studio bookings never track');
    assertEq(trackingPhase({ ...b, status: 'pending' }, startMs), 'closed', 'pending bookings never track');
    assertEq(trackingPhase({ ...b, status: 'completed' }, startMs), 'closed', 'completed bookings never track');
    assertEq(visitEndMs('2026-12-20', '15:00', null), visitStartMs('2026-12-20', '15:00') + 60 * 60 * 1000, 'no end time defaults to one hour');
  });

  trk.it('an update is fresh for 3 minutes and then expires', async () => {
    const now = 1_800_000_000_000;
    assertEq(locationFresh(now, now), true, 'just updated is fresh');
    assertEq(locationFresh(now - LOCATION_FRESH_MS, now), true, '3 minutes is still fresh');
    assertEq(locationFresh(now - LOCATION_FRESH_MS - 1, now), false, 'past 3 minutes is stale');
  });

  trk.it('only the assigned specialist can share, rounded, one row, notified once', async () => {
    const { id } = await setupVisit();
    const share = (lat: number, lng: number) => repo.shareVisitLocation(id, lat, lng);

    repo.setSession(CUSTOMER);
    assert(!!(await share(3.1456789, 101.7123456)).err, 'customer cannot share a location');
    repo.setSession(OTHER_PROVIDER);
    assert(!!(await share(3.1456789, 101.7123456)).err, 'a different studio cannot share');
    repo.setSession(ADMIN);
    assert(!!(await share(3.1456789, 101.7123456)).err, 'admin cannot impersonate the provider');
    repo.setSession(OWNER);
    assert(!!(await share(0, 0)).err, '0,0 is rejected');
    assert(!!(await share(Number.NaN, 101.7)).err, 'NaN is rejected');
    assert(!!(await share(95, 101.7)).err, 'out-of-range latitude is rejected');

    const first = await share(3.1456789, 101.7123456);
    assert(!first.err, `provider shares: ${first.err}`);
    assertEq(first.value!.lat, 3.146, 'latitude rounded to ~110 m');
    assertEq(first.value!.lng, 101.712, 'longitude rounded to ~110 m');
    assertEq(repo.snapshot().visitLocations.length, 1, 'one stored position');

    const second = await share(3.1461, 101.7129);
    assert(!second.err, `provider updates: ${second.err}`);
    assertEq(repo.snapshot().visitLocations.length, 1, 'updates replace rather than append');
    const notices = repo.snapshot().notifs.filter((n) => n.userId === CUSTOMER && n.type === 'visit_tracking');
    assertEq(notices.length, 1, 'customer notified once when sharing starts');

    repo.setSession(CUSTOMER);
    const visible = repo.visitLocation(id);
    assert(visible?.lat === 3.146 && visible?.lng === 101.713, 'customer sees only the rounded latest position');
    repo.setSession(STRANGER);
    assertEq(repo.visitLocation(id), undefined, 'strangers see no live position');
    repo.setSession(OWNER);
    assert(!!repo.visitLocation(id), 'provider can read their own live row while in the window');
    repo.setSession(ADMIN);
    assert(!!repo.visitLocation(id), 'admin can read for operations');
  });

  trk.it('sharing is refused before the window and after the visit ends', async () => {
    const { booking, id } = await setupVisit();
    repo.setSession(OWNER);

    moveVisit(booking, 2 * 60 * 60 * 1000);
    assert(!!(await repo.shareVisitLocation(id, 3.146, 101.712)).err, 'too early is refused');
    repo.setSession(CUSTOMER);
    assertEq(repo.visitLocation(id), undefined, 'customer sees nothing before the window');

    moveVisit(booking, -2 * 60 * 60 * 1000);
    repo.setSession(OWNER);
    assert(!!(await repo.shareVisitLocation(id, 3.146, 101.712)).err, 'after end is refused');
    repo.setSession(CUSTOMER);
    assertEq(repo.visitLocation(id), undefined, 'customer sees nothing after the visit');
  });

  trk.it('a stale update is hidden until the provider shares again', async () => {
    const { id } = await setupVisit();
    repo.setSession(OWNER);
    assert(!(await repo.shareVisitLocation(id, 3.146, 101.712)).err, 'shared');
    repo.snapshot().visitLocations[0].updatedAt = Date.now() - LOCATION_FRESH_MS - 1000;

    repo.setSession(CUSTOMER);
    assertEq(repo.visitLocation(id), undefined, 'stale position is not shown');
    repo.setSession(OWNER);
    assertEq(repo.visitLocation(id), undefined, 'stale position is hidden from the provider too');
    assert(!(await repo.shareVisitLocation(id, 3.1461, 101.7121)).err, 'provider refreshes');
    repo.setSession(CUSTOMER);
    assert(!!repo.visitLocation(id), 'fresh position is visible again');
  });

  trk.it('only the assigned specialist can stop sharing, and stopping removes the row', async () => {
    const { id } = await setupVisit();
    repo.setSession(OWNER);
    assert(!(await repo.shareVisitLocation(id, 3.146, 101.712)).err, 'shared');
    repo.setSession(OTHER_PROVIDER);
    assert(!!(await repo.stopVisitLocation(id)).err, 'another studio cannot stop sharing');
    repo.setSession(OWNER);
    assert(!(await repo.stopVisitLocation(id)).err, 'assigned specialist stops sharing');
    assertEq(repo.snapshot().visitLocations.length, 0, 'row removed, no history kept');
    repo.setSession(CUSTOMER);
    assertEq(repo.visitLocation(id), undefined, 'customer no longer sees a position');
    repo.setSession(null);
  });

  trk.it('TuJu handoff uses the same coordinate-only Google Maps URL', async () => {
    const tuju = tujuDirections(3.1456, 101.7124);
    assertEq(tuju, gmapsDirections(3.1456, 101.7124), 'same safe coordinate URL');
    assert(tuju.includes('3.146') && tuju.includes('101.712'), 'rounded coordinates only');
  });
}
