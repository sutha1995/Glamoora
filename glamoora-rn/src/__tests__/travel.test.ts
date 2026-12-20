/**
 * Travel-aware at-home booking (TDD §5, ARD-TRAVEL/BOOK, PRD-09).
 * The hold range — execution window padded by the travel buffer — is the
 * conflict-prevention source of truth.
 */
import { localRepository as repo } from '../db/local';
import { EMPTY_FILTERS, bestAvailability, searchProviders } from '../domain/search';
import { AREAS } from '../data/seed';
import { approxCoords, gmapsDirections, tujuDirections, wazeDirections } from '../components/mapshare';
import { addDays, dISO } from '../utils';
import { assert, assertEq, describe } from './harness';

const trv = describe('Travel & at-home booking (TDD §5)');

const CUSTOMER = 'umaya';
const MOBILE = 'p6';      // Mei — mobile nails, radius 25 km, buffer 30
const OWNER = 'umei';
const STUDIO = 'p1';      // Aina — studio-based, travel disabled
const ADMIN = 'uadmin';
const HOME = { lat: AREAS[0].lat, lng: AREAS[0].lng, label: 'Bukit Bintang' };

function mobileServiceId(): string {
  return repo.snapshot().services.find((s) => s.providerId === MOBILE && s.locationType === 'customer')!.id;
}
function studioServiceId(): string {
  return repo.snapshot().services.find((s) => s.providerId === STUDIO && s.active)!.id;
}
/** The offset-th work date (from tomorrow) on which the mobile provider works. */
function workDate(offset: number): string {
  let seen = -1;
  for (let i = 1; i < 30; i++) {
    const d = dISO(addDays(new Date(), i));
    const day = new Date(d + 'T00:00:00').getDay();
    const av = repo.snapshot().availability.filter((a) => a.providerId === MOBILE && a.active && a.day === day);
    if (av.length) {
      seen++;
      if (seen === offset) return d;
    }
  }
  throw new Error('no work day');
}
function nextWorkDate(): string {
  return workDate(0);
}
function defaultAddressId(): string {
  return repo.listCustomerAddresses(CUSTOMER)[0].id;
}

export async function travelTests(): Promise<void> {
  await repo.reset();

  trv.it('customer addresses are private to the owner', async () => {
    repo.setSession(CUSTOMER);
    const mine = repo.listCustomerAddresses(CUSTOMER);
    assert(mine.length >= 1, 'owner sees their addresses');
    repo.setSession('ulina');
    assertEq(repo.listCustomerAddresses(CUSTOMER).length, 0, 'another customer sees nothing');
    repo.setSession(ADMIN);
    assert(repo.listCustomerAddresses(CUSTOMER).length >= 1, 'admin sees for operations');
  });

  trv.it('saves an address with validation and a default', async () => {
    repo.setSession(CUSTOMER);
    const bad = (await repo.saveCustomerAddress(CUSTOMER, { label: '', addressLine: 'x', lat: 3.1, lng: 101.7, instructions: '' }));
    assert(!!bad.err, 'label required');
    const other = (await repo.saveCustomerAddress('ulina', { label: 'Home', addressLine: 'x', lat: 3.1, lng: 101.7, instructions: '' }));
    assert(!!other.err, 'cannot manage someone else’s addresses');
    const ok = (await repo.saveCustomerAddress(CUSTOMER, { label: 'Studio flat', addressLine: 'Jalan Test 1, Bangsar', lat: AREAS[2].lat, lng: AREAS[2].lng, instructions: 'Level 3' }));
    assert(!ok.err, `saved: ${ok.err}`);
    assertEq(ok.value!.isDefault, false, 'existing default kept');
  });

  trv.it('studio-based studios refuse at-home bookings', async () => {
    repo.setSession(CUSTOMER);
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: studioServiceId(), date: nextWorkDate(), start: '15:00', addressId: defaultAddressId(), notes: '' }));
    assert(!!res.err, 'travel-disabled studio refused');
    assert(/studio|mobile/i.test(res.err!), 'explains why');
  });

  trv.it('rejects an address outside the travel radius', async () => {
    repo.setSession(CUSTOMER);
    // KLIA-area coordinates: well beyond the 25 km radius from Petaling Jaya.
    const far = (await repo.saveCustomerAddress(CUSTOMER, { label: 'Far away', addressLine: 'Jauh 99, KLIA', lat: 2.75, lng: 101.55, instructions: '' })).value!;
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: mobileServiceId(), date: nextWorkDate(), start: '15:00', addressId: far.id, notes: '' }));
    assert(!!res.err, 'outside 25 km refused');
    assert(/service area/i.test(res.err!), 'states the radius');
  });

  trv.it('creates a home visit with a hold range and immutable snapshot', async () => {
    repo.setSession(CUSTOMER);
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: mobileServiceId(), date: nextWorkDate(), start: '15:00', addressId: defaultAddressId(), notes: 'Gate code 99' }));
    assert(!res.err, `home visit created: ${res.err}`);
    const b = res.value!;
    // 30-minute buffer on both sides of the 15:00–16:00 execution window.
    assertEq(b.holdStart, '14:30', 'buffer reserved before arrival');
    assertEq(b.holdEnd, '16:30', 'buffer reserved after service');
    assertEq(b.locType, 'customer', 'at-home booking');
    assert(!b.location.includes('Jalan'), 'exact address not copied onto the booking row');

    const visit = repo.homeVisit(b.id)!;
    assert(!!visit, 'home visit record created');
    assertEq(visit.addressSnapshot.addressLine.includes('Berangan'), true, 'snapshot captured');
    assertEq(visit.arrivalStart, '14:30', 'arrival window start');
    assertEq(visit.arrivalEnd, '15:00', 'arrival window end');
  });

  trv.it('the travel buffer blocks adjacent bookings', async () => {
    repo.setSession(CUSTOMER);
    // 14:30 execution would hold 14:00–16:00, overlapping the 14:30–16:30 hold above.
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: mobileServiceId(), date: nextWorkDate(), start: '14:30', addressId: defaultAddressId(), notes: '' }));
    assert(!!res.err, 'slot whose buffer overlaps the previous hold refused');
    assert(/overlaps/i.test(res.err!), 'explains the buffer conflict');
    // 17:00–18:00 with hold 16:30–18:30 clears the earlier hold.
    const ok = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: mobileServiceId(), date: nextWorkDate(), start: '17:00', addressId: defaultAddressId(), notes: '' }));
    assert(!ok.err, `slot after the hold accepted: ${ok.err}`);
  });

  trv.it('slot counts honour hold ranges in search', async () => {
    repo.setSession(null);
    const booked = nextWorkDate();
    const date = workDate(1); // a later work day with no hold-carrying bookings
    const n = repo.snapshot();
    const hits = searchProviders(n, { ...EMPTY_FILTERS, date, type: 'customer' }, HOME);
    assert(hits.some((h) => h.p.id === MOBILE), 'mobile studio discoverable on a work day without holds');
    const busy = n.bookings.filter((b) => b.providerId === MOBILE && b.date === booked && b.holdStart);
    assert(busy.length >= 1, 'hold-carrying bookings exist on the booked day');
    // Date-filtered discovery must match the real slot count: on a day where
    // holds plus breaks leave no gap, the studio is honestly hidden.
    const slots = bestAvailability(n, MOBILE, booked).slots;
    const shown = searchProviders(n, { ...EMPTY_FILTERS, date: booked, type: 'customer' }, HOME).some((h) => h.p.id === MOBILE);
    assertEq(shown, slots > 0, 'discovery on the held day matches real availability');
  });

  trv.it('owner-only travel profile updates are validated', async () => {
    repo.setSession(OWNER);
    const off = (await repo.saveTravelProfile(MOBILE, { mobileEnabled: false }));
    assert(!off.err, `toggle off saved: ${off.err}`);
    repo.setSession(CUSTOMER);
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: mobileServiceId(), date: nextWorkDate(), start: '11:00', addressId: defaultAddressId(), notes: '' }));
    assert(!!res.err, 'mobile-off studio cannot take home visits');
    repo.setSession(OWNER);
    assert(searchProviders(repo.snapshot(), { ...EMPTY_FILTERS, type: 'customer' }, HOME).every((h) => h.p.id !== MOBILE), 'disappears from mobile discovery (ARD-DISC-01)');
    (await repo.saveTravelProfile(MOBILE, { mobileEnabled: true }));
    const badRadius = (await repo.saveTravelProfile(MOBILE, { radiusKm: 0 }));
    assert(!!badRadius.err, 'zero radius refused while mobile');
    (await repo.saveTravelProfile(MOBILE, { radiusKm: 25 }));
    repo.setSession('ulina');
    assert(!!(await repo.saveTravelProfile(MOBILE, { radiusKm: 99 })).err, 'non-owner cannot edit travel settings');
  });

  repo.setSession(null);
}

export function mapshareTests(): void {
  trv.it('navigation handoff approximates coordinates to ~110 m', async () => {
    const a = approxCoords(HOME.lat, HOME.lng);
    assertEq(a.lat, Math.round(HOME.lat * 1000) / 1000, '3-decimal grid');
    assertEq(a.lng, Math.round(HOME.lng * 1000) / 1000, '3-decimal grid');
  });

  trv.it('never embeds the street address or access codes in the map URLs', async () => {
    const urls = [
      gmapsDirections(HOME.lat, HOME.lng),
      wazeDirections(HOME.lat, HOME.lng),
      tujuDirections(HOME.lat, HOME.lng),
    ];
    for (const u of urls) {
      assert(!u.includes('Jalan') && !u.includes('4412'), 'personal details stay in-app');
    }
  });
}

