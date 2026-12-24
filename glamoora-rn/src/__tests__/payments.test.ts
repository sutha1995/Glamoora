/**
 * Payments both sides: travel cost on at-home bookings, customer mock
 * payment, provider payouts (platform fee) and restricted payout accounts.
 */
import { localRepository as repo } from '../db/local';
import { payoutSplit, travelFeeFor } from '../domain/metrics';
import { buildPayoutCsv } from '../domain/payoutCsv';
import { HITPAY_METHOD_ENUM, HITPAY_METHOD_LABEL, LIVE_HITPAY_METHODS, PAY_METHODS, isLiveMethod, methodsForCheckout } from '../payments/methods';
import { AREAS } from '../data/seed';
import { addDays, dISO } from '../utils';
import { assert, assertEq, describe } from './harness';

const pay = describe('Payments both sides (travel fee, payouts, payout account)');

const CUSTOMER = 'umaya';
const OWNER = 'umei';
const MOBILE = 'p6'; // Mei — mobile nails, PJ base, 25 km radius, 5 km free @ RM1.50/km
const DRAPE = 'p3'; // Priya — travels to customers, 8 km free @ RM2/km, 30 km radius
const ADMIN = 'uadmin';

// Friday 18 Dec 2026: 12:00 pm MYT cut-off (04:00 UTC) and 8:00 pm run (12:00 UTC).
const SWEEP_CUTOFF = Date.UTC(2026, 11, 18, 4, 0);
const SWEEP_AT = Date.UTC(2026, 11, 18, 12, 0);
function backdatePendingPayouts(createdAt: number): void {
  repo.snapshot().payouts.forEach((p) => {
    if (p.status === 'pending' && !p.batchId) p.createdAt = createdAt;
  });
}

function serviceIdOf(providerId: string): string {
  return repo.snapshot().services.find((s) => s.providerId === providerId && s.locationType === 'customer')!.id;
}
function workDate(providerId: string, offset = 0): string {
  let seen = -1;
  for (let i = 1; i < 30; i++) {
    const d = dISO(addDays(new Date(), i));
    const day = new Date(d + 'T00:00:00').getDay();
    if (repo.snapshot().availability.some((a) => a.providerId === providerId && a.active && a.day === day)) {
      seen++;
      if (seen === offset) return d;
    }
  }
  throw new Error('no work day');
}
function defaultAddressId(): string {
  return repo.listCustomerAddresses(CUSTOMER)[0].id;
}

export async function paymentsTests(): Promise<void> {
  await repo.reset();

  pay.it('travelFeeFor is free inside the free radius and ceil-per-km beyond', async () => {
    assertEq(travelFeeFor(3, { freeKm: 5, perKmRate: 1.5 }), 0, 'inside free radius: no fee');
    assertEq(travelFeeFor(6.2, { freeKm: 5, perKmRate: 1.5 }), 3, 'ceil(6.2-5)=2 km × 1.5');
    assertEq(travelFeeFor(5, { freeKm: 5, perKmRate: 1.5 }), 0, 'exactly the free radius: no fee');
    assertEq(travelFeeFor(20, null), 0, 'no policy: no fee');
  });

  pay.it('payoutSplit keeps a 10% platform fee', async () => {
    const { fee, net } = payoutSplit(220);
    assertEq(fee, 22, '10% of gross');
    assertEq(net, 198, 'gross minus fee');
    assertEq(fee + net, 220, 'splits sum to gross');
  });

  pay.it('payout CSV exports one bank-ready row per provider and escapes text safely', async () => {
    const csv = buildPayoutCsv([
      {
        providerName: 'Mei Chen',
        bankName: 'Maybank',
        accountNumber: '514288123456',
        accountHolderName: 'Mei Chen',
        net: 198,
        count: 2,
        references: ['GLM-AAAA', 'GLM-BBBB'],
      },
    ], 'Fri 18 Dec · 8:00 pm payout run');
    assert(csv.startsWith('Provider,Bank,Account Number,Account Holder,Net Amount (MYR),Payout Count,Payout References,Payout Run\r\n'), 'header names the bulk payout fields');
    assert(csv.includes('Mei Chen,Maybank,514288123456,Mei Chen,198.00,2,GLM-AAAA; GLM-BBBB,Fri 18 Dec · 8:00 pm payout run'), 'row aggregates provider earnings and references');
    const risky = buildPayoutCsv([
      {
        providerName: '=SUM(A1:A2)',
        bankName: 'Bank, "Main"',
        accountNumber: '12345678',
        accountHolderName: 'Safe Name',
        net: 10,
        count: 1,
        references: ['GLM-CCCC'],
      },
    ], 'run');
    assert(risky.includes("'=SUM(A1:A2)"), 'formula-like text is neutralized');
    assert(risky.includes('"Bank, ""Main"""'), 'commas and quotes are escaped');
  });

  pay.it('an at-home booking carries the travel fee in its price', async () => {
    repo.setSession(CUSTOMER);
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE), start: '15:00', addressId: defaultAddressId(), notes: '' }));
    assert(!res.err, `created: ${res.err}`);
    const b = res.value!;
    assert(b.travelFee! > 0, 'PJ base to Bukit Bintang exceeds the 5 km free radius');
    assertEq(b.servicePrice!, repo.snapshot().services.find((s) => s.id === b.serviceId)!.price, 'service price recorded');
    assertEq(b.price, Math.round((b.servicePrice! + b.travelFee!) * 100) / 100, 'price = service + travel');
    assert(b.distanceKm! > 5, 'distance recorded and billable');
  });

  pay.it('a visit inside the free radius adds no fee', async () => {
    repo.setSession(CUSTOMER);
    const atBase = (await repo.saveCustomerAddress(CUSTOMER, { label: 'Next door', addressLine: 'Jalan Sama 1, PJ', lat: repo.snapshot().profiles.find((x) => x.id === MOBILE)!.lat, lng: repo.snapshot().profiles.find((x) => x.id === MOBILE)!.lng, instructions: '' })).value!;
    const res = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE), start: '17:00', addressId: atBase.id, notes: '' }));
    assert(!res.err, `created: ${res.err}`);
    assertEq(res.value!.travelFee, 0, 'no fee inside the free radius');
    assertEq(res.value!.price, res.value!.servicePrice, 'price equals the service price');
  });

  pay.it('studio-located bookings never charge travel', async () => {
    repo.setSession(CUSTOMER);
    const svc = repo.snapshot().services.find((s) => s.providerId === 'p1' && s.active)!;
    const area = AREAS[0];
    const res = (await repo.createBooking({ customerId: CUSTOMER, serviceId: svc.id, date: workDate('p1'), start: '16:00', location: area.name, notes: '', visitLat: area.lat, visitLng: area.lng }));
    assert(!res.err, `created: ${res.err}`);
    assertEq(res.value!.travelFee ?? 0, 0, 'studio service ignores the coordinates');
  });

  pay.it('paying a booking opens a pending payout with the platform fee', async () => {
    repo.setSession(CUSTOMER);
    const created = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 2), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    repo.setBookingStatus(created.id, false, 'accept');
    repo.setBookingStatus(created.id, false, 'complete');
    assertEq(repo.setPaymentStatus(created.id, 'mock_paid'), true, 'customer pays');
    // Restricted: another customer sees nothing; owner and admin do.
    repo.setSession('ulina');
    assertEq(repo.payoutsFor(MOBILE).length, 0, 'other customers see no payouts');
    repo.setSession(OWNER);
    const po = repo.payoutsFor(MOBILE).find((x) => x.bookingId === created.id)!;
    assert(!!po, 'payout line created');
    const { fee, net } = payoutSplit(created.price);
    assertEq(po.gross, created.price, 'gross = what the customer paid');
    assertEq(po.fee, fee, 'platform fee recorded');
    assertEq(po.net, net, 'net earnings recorded');
    assertEq(po.status, 'pending', 'awaiting disbursement');
    repo.setSession(ADMIN);
    assert(repo.payoutsFor(MOBILE).some((x) => x.id === po.id), 'admin sees payouts for operations');
  });

  pay.it('a refund cancels a payout that was not yet disbursed', async () => {
    repo.setSession(ADMIN);
    const po = repo.payoutsFor(MOBILE).find((x) => x.status === 'pending')!;
    assert(!!po, 'pending payout exists');
    const b = repo.snapshot().bookings.find((x) => x.id === po.bookingId)!;
    assertEq(repo.setPaymentStatus(b.id, 'refunded'), true, 'refund the paid booking');
    assertEq(repo.payoutsFor(MOBILE).find((x) => x.id === po.id)!.status, 'cancelled', 'pending payout cancelled');
  });

  pay.it('only an admin can disburse a payout, and only once', async () => {
    repo.setSession(CUSTOMER);
    const fresh = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(DRAPE), date: workDate(DRAPE), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    assert(!!fresh, `second booking created: ${fresh}`);
    assertEq(repo.setPaymentStatus(fresh.id, 'mock_paid', 'DuitNow QR'), true, 'second paid booking');
    assertEq(repo.snapshot().bookings.find((x) => x.id === fresh.id)!.payment, 'Paid via DuitNow QR (mock)', 'checkout method recorded on the label');
    repo.setSession('upriya');
    const po = repo.payoutsFor(DRAPE).find((x) => x.status === 'pending')!;
    assert(!!po, 'pending payout for the drape studio');
    assert(!!(await repo.setPayoutStatus(po.id, 'paid')).err, 'provider cannot mark their own payout paid');
    repo.setSession(ADMIN);
    const ok = (await repo.setPayoutStatus(po.id, 'paid'));
    assert(!ok.err, `admin disburse: ${ok.err}`);
    assertEq(ok.value!.status, 'paid', 'disbursed');
    assert(!!(await repo.setPayoutStatus(po.id, 'paid')).err, 'cannot disburse twice');
  });

  pay.it('every checkout method maps to a HitPay enum and back', async () => {
    for (const m of PAY_METHODS) {
      const e = HITPAY_METHOD_ENUM[m.key];
      assert(!!e, `enum for ${m.key}`);
      assert(!!HITPAY_METHOD_LABEL[e], `reverse label for ${e}`);
    }
    assertEq(HITPAY_METHOD_ENUM['TNG eWallet'], 'touch_n_go', 'TNG enum');
    assertEq(HITPAY_METHOD_ENUM['DuitNow QR'], 'duitnow', 'DuitNow enum');
    assertEq(HITPAY_METHOD_ENUM['ShopeePay'], 'shopee_pay', 'ShopeePay enum');
    assertEq(HITPAY_METHOD_ENUM['GrabPay'], 'grabpay_direct', 'GrabPay enum');
    assertEq(HITPAY_METHOD_ENUM['FPX'], 'fpx', 'FPX enum');
    assertEq(HITPAY_METHOD_ENUM['Apple Pay'], 'card', 'Apple Pay rides the card rail');
  });

  pay.it('the live-method gate offers only HitPay-approved methods in HitPay mode', async () => {
    assertEq(LIVE_HITPAY_METHODS.length, 4, 'four approved methods today');
    assert(
      isLiveMethod('Card') && isLiveMethod('FPX') && isLiveMethod('DuitNow QR') && isLiveMethod('TNG eWallet'),
      'Card + FPX + DuitNow + TNG approved',
    );
    assert(!isLiveMethod('ShopeePay') && !isLiveMethod('GrabPay'), 'pending methods are not live');
    assert(!isLiveMethod('Apple Pay') && !isLiveMethod('Google Pay'), 'wallets stay hidden until approved');
    for (const key of LIVE_HITPAY_METHODS) {
      assert(!!HITPAY_METHOD_ENUM[key], `every live method maps to an enum (${key})`);
    }
    assertEq(methodsForCheckout(false).length, PAY_METHODS.length, 'mock mode shows the full catalogue');
    assertEq(methodsForCheckout(true).length, 4, 'HitPay mode shows only approved methods');
    assert(methodsForCheckout(true).every((m) => isLiveMethod(m.key)), 'no dead ends at checkout');
  });

  pay.it('payout accounts are validated, owner-only and restricted to owner/admin', async () => {
    repo.setSession(OWNER);
    assert(!!(await repo.savePayoutAccount(MOBILE, { bankName: '', accountNumber: '12345678', accountHolderName: 'Mei Chen' })).err, 'bank required');
    assert(!!(await repo.savePayoutAccount(MOBILE, { bankName: 'Maybank', accountNumber: '12a34', accountHolderName: 'Mei Chen' })).err, 'digits only, 6–20');
    assert(!!(await repo.savePayoutAccount(MOBILE, { bankName: 'Maybank', accountNumber: '12345678', accountHolderName: '' })).err, 'holder required');
    const ok = (await repo.savePayoutAccount(MOBILE, { bankName: 'Maybank', accountNumber: '5142 8812 3456', accountHolderName: 'Mei Chen' }));
    assert(!ok.err, `saved: ${ok.err}`);
    assertEq(ok.value!.accountNumber, '514288123456', 'spaces stripped');
    repo.setSession(ADMIN);
    assertEq((await repo.savePayoutAccount(MOBILE, { bankName: 'X', accountNumber: '1234567890', accountHolderName: 'X' })).err, 'Only the studio owner can manage payout details.', 'non-owner refused');
    assertEq(repo.payoutAccountOf(MOBILE)!.bankName, 'Maybank', 'admin reads for operations');
    repo.setSession('ulina');
    assertEq(repo.payoutAccountOf(MOBILE), undefined, 'other customers cannot read bank details');
    repo.setSession(OWNER);
    assertEq(repo.payoutAccountOf(MOBILE)!.bankName, 'Maybank', 'owner reads their own');
  });

  /* ---------- late-cancellation fee, refund requests, weekly payouts ---------- */

  /** Malaysia wall-clock (UTC+8) parts for an epoch, matching the fee maths. */
  function mytParts(ms: number): { date: string; start: string } {
    const d = new Date(ms + 8 * 3600e3);
    return { date: d.toISOString().slice(0, 10), start: d.toISOString().slice(11, 16) };
  }

  pay.it('a late cancellation inside 1 hour keeps the studio a RM50 fee (minus the platform cut)', async () => {
    repo.setSession(CUSTOMER);
    const b = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 3), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(b.id, false, 'accept'), true, 'studio accepts');
    repo.setSession(CUSTOMER);
    assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'paid first');
    // Simulate an appointment 30 minutes out that was booked 3 hours ago.
    const live = repo.snapshot().bookings.find((x) => x.id === b.id)!;
    const appt = mytParts(Date.now() + 30 * 60e3);
    live.date = appt.date;
    live.start = appt.start;
    live.createdAt = Date.now() - 3 * 36e5;
    assertEq(repo.setBookingStatus(b.id, true, 'cancel', 'Change of plans'), true, 'customer may cancel a confirmed booking');
    const after = repo.snapshot().bookings.find((x) => x.id === b.id)!;
    assertEq(after.status, 'cancelled', 'cancelled');
    assertEq(after.cancellationFee, 50, 'fee recorded');
    assert(after.payment.includes('RM50 late fee retained'), 'refund label names the fee');
    assertEq(after.paymentStatus, 'refunded', 'customer refunded');
    repo.setSession(OWNER);
    const po = repo.payoutsFor(MOBILE).find((x) => x.bookingId === b.id)!;
    assert(!!po, 'fee payout exists');
    const split = payoutSplit(50);
    assertEq(po.gross, 50, 'the fee is the payout gross');
    assertEq(po.fee, split.fee, 'platform still takes its 10% of the fee');
    assertEq(po.net, split.net, 'studio keeps the net');
  });

  pay.it('an instant booking — created inside the hour — cancels free', async () => {
    repo.setSession(CUSTOMER);
    const b = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 4), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(b.id, false, 'accept'), true, 'studio accepts');
    repo.setSession(CUSTOMER);
    assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'paid');
    // Appointment 30 minutes out, booked just now: nothing was really held.
    const live = repo.snapshot().bookings.find((x) => x.id === b.id)!;
    const appt = mytParts(Date.now() + 30 * 60e3);
    live.date = appt.date;
    live.start = appt.start;
    assertEq(repo.setBookingStatus(b.id, true, 'cancel'), true, 'cancel allowed');
    const after = repo.snapshot().bookings.find((x) => x.id === b.id)!;
    assert(!after.cancellationFee, 'no fee for instant bookings');
    assertEq(after.payment, 'Refunded (mock)', 'full refund');
    repo.setSession(OWNER);
    assertEq(repo.payoutsFor(MOBILE).find((x) => x.bookingId === b.id)!.status, 'cancelled', 'payout cancelled in full');
  });

  pay.it('cancelling a paid pending booking refunds in full', async () => {
    repo.setSession(CUSTOMER);
    const b = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 5), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'paid while pending');
    assertEq(repo.setBookingStatus(b.id, true, 'cancel'), true, 'pending cancel');
    const after = repo.snapshot().bookings.find((x) => x.id === b.id)!;
    assert(!after.cancellationFee, 'no fee before confirmation');
    assertEq(after.paymentStatus, 'refunded', 'money returned');
  });

  pay.it('customer refund requests flow through admin review', async () => {
    repo.setSession(CUSTOMER);
    const b = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 6), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(b.id, false, 'accept'), true, 'studio accepts');
    repo.setSession(CUSTOMER);
    repo.setBookingStatus(b.id, true, 'complete');
    assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'paid');
    const r1 = await repo.requestRefund(b.id, 'Paid by mistake');
    assert(!r1.err, `requested: ${r1.err}`);
    assertEq(r1.value!.status, 'requested', 'awaiting review');
    assert(!!(await repo.requestRefund(b.id, 'Again')).err, 'one open request per booking');
    repo.setSession('ulina');
    assertEq(repo.refundRequests().length, 0, 'other customers see no queue');
    assert(!!(await repo.handleRefundRequest(r1.value!.id, true)).err, 'non-admin cannot handle requests');
    repo.setSession(ADMIN);
    assert(repo.refundRequests().some((x) => x.id === r1.value!.id), 'admin sees the queue');
    const done = await repo.handleRefundRequest(r1.value!.id, true);
    assert(!done.err, `approved: ${done.err}`);
    assertEq(done.value!.status, 'settled', 'settled');
    const after = repo.snapshot().bookings.find((x) => x.id === b.id)!;
    assertEq(after.paymentStatus, 'refunded', 'booking refunded on approval');
    // Refusal path: the booking stays paid.
    repo.setSession(CUSTOMER);
    const b2 = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 7), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(b2.id, false, 'accept'), true, 'studio accepts second');
    repo.setSession(CUSTOMER);
    repo.setBookingStatus(b2.id, true, 'complete');
    assertEq(repo.setPaymentStatus(b2.id, 'mock_paid'), true, 'second paid');
    const r2 = await repo.requestRefund(b2.id, 'Service not as described');
    assert(!r2.err, `second request: ${r2.err}`);
    repo.setSession(ADMIN);
    const refused = await repo.handleRefundRequest(r2.value!.id, false, 'Reviewed — service was delivered');
    assert(!refused.err, `refused: ${refused.err}`);
    assertEq(refused.value!.status, 'refused', 'refused');
    assertEq(repo.snapshot().bookings.find((x) => x.id === b2.id)!.paymentStatus, 'mock_paid', 'refusal leaves the payment');
  });

  pay.it('the Friday sweep batches pending payouts; the admin confirms the run', async () => {
    repo.setSession(CUSTOMER);
    const b = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, 8), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
    repo.setBookingStatus(b.id, false, 'accept');
    repo.setBookingStatus(b.id, false, 'complete');
    assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'fresh pending payout exists');
    repo.setSession(ADMIN);
    backdatePendingPayouts(SWEEP_CUTOFF);
    const first = await repo.runWeeklyPayoutBatch(SWEEP_AT);
    assert(!first.err, `sweep: ${first.err}`);
    const batch = first.value!;
    assertEq(batch.label, 'Fri 18 Dec · 8:00 pm payout run', 'run is labelled for the Friday');
    assert(batch.status === 'open', 'batch open');
    assert(batch.totalNet > 0, 'net totals recorded');
    const again = await repo.runWeeklyPayoutBatch(SWEEP_AT);
    assert(!again.err && again.value!.id === batch.id, 'idempotent while open');
    const mine = repo.payoutsFor(MOBILE).find((x) => x.batchId === batch.id);
    assert(!!mine, 'pending lines joined the batch');
    repo.setSession(OWNER);
    assertEq(repo.payoutBatches().length, 0, 'providers do not see runs');
    repo.setSession(ADMIN);
    const done = await repo.confirmPayoutBatch(batch.id);
    assert(!done.err, `confirm: ${done.err}`);
    assertEq(done.value!.status, 'paid', 'run confirmed');
    const after = repo.payoutsFor(MOBILE).find((x) => x.batchId === batch.id)!;
    assertEq(after.status, 'paid', 'line disbursed with the run');
    assert(!!(await repo.confirmPayoutBatch(batch.id)).err, 'cannot confirm twice');
  });

  pay.it('the Friday 12:00 pm MYT cut-off holds later earnings for the next run', async () => {
    repo.setSession(CUSTOMER);
    const paidBooking = async (offset: number) => {
      repo.setSession(CUSTOMER);
      const b = (await repo.createHomeVisitBooking({ customerId: CUSTOMER, serviceId: serviceIdOf(MOBILE), date: workDate(MOBILE, offset), start: '15:00', addressId: defaultAddressId(), notes: '' })).value!;
      repo.setSession(OWNER);
      assertEq(repo.setBookingStatus(b.id, false, 'accept'), true, 'studio accepts');
      assertEq(repo.setBookingStatus(b.id, false, 'complete'), true, 'studio completes');
      repo.setSession(CUSTOMER);
      assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'customer pays');
      repo.setSession(ADMIN);
      return repo.payoutsFor(MOBILE).find((x) => x.bookingId === b.id)!;
    };
    const early = await paidBooking(9);
    const late = await paidBooking(10);
    early.createdAt = SWEEP_CUTOFF;
    late.createdAt = SWEEP_CUTOFF + 60_000;

    const first = await repo.runWeeklyPayoutBatch(SWEEP_AT);
    assert(!first.err, `first run: ${first.err}`);
    assertEq(first.value!.label, 'Fri 18 Dec · 8:00 pm payout run', 'Friday label');
    assertEq(repo.payoutsFor(MOBILE).find((x) => x.id === early.id)!.batchId, first.value!.id, 'earning at the cut-off is included');
    assert(!repo.payoutsFor(MOBILE).find((x) => x.id === late.id)!.batchId, 'earning after the cut-off is held');
    const done = await repo.confirmPayoutBatch(first.value!.id);
    assert(!done.err, `confirm first run: ${done.err}`);

    const next = await repo.runWeeklyPayoutBatch(SWEEP_AT + 7 * 24 * 60 * 60 * 1000);
    assert(!next.err, `next run: ${next.err}`);
    assertEq(next.value!.label, 'Fri 25 Dec · 8:00 pm payout run', 'next Friday label');
    assertEq(repo.payoutsFor(MOBILE).find((x) => x.id === late.id)!.batchId, next.value!.id, 'held earning joins next week');
    const nextDone = await repo.confirmPayoutBatch(next.value!.id);
    assert(!nextDone.err, `confirm next run: ${nextDone.err}`);

    repo.setSession(ADMIN);
    const idle = await repo.runWeeklyPayoutBatch(SWEEP_AT + 14 * 24 * 60 * 60 * 1000);
    assert(!!idle.err, 'empty run is rejected');
  });

  pay.it('payouts are held and Friday sweep waits until bank details are submitted', async () => {
    repo.setSession(CUSTOMER);
    const svc = repo.snapshot().services.find((s) => s.providerId === 'p2' && s.active)!;
    const b = (await repo.createBooking({
      customerId: CUSTOMER, serviceId: svc.id, date: workDate('p2', 7), start: '16:00',
      location: 'Bangsar, KL', notes: '', visitLat: 3.136, visitLng: 101.675,
    })).value!;
    repo.setSession('umelissa');
    assertEq(repo.setBookingStatus(b.id, false, 'accept'), true, 'p2 accepts');
    assertEq(repo.setBookingStatus(b.id, false, 'complete'), true, 'p2 completes');
    repo.setSession(CUSTOMER);
    assertEq(repo.setPaymentStatus(b.id, 'mock_paid'), true, 'customer pays');

    repo.setSession(ADMIN);
    backdatePendingPayouts(SWEEP_CUTOFF);
    const held = await repo.runWeeklyPayoutBatch(SWEEP_AT);
    assert(!!held.err, 'sweep blocked without bank details');
    const po = repo.payoutsFor('p2').find((x) => x.bookingId === b.id)!;
    assertEq(po.status, 'pending', 'payout stays pending');
    assert(!po.batchId, 'payout did not join a batch');
    assert(!!(await repo.setPayoutStatus(po.id, 'paid')).err, 'cannot mark paid without bank details');

    repo.setSession('umelissa');
    const note = repo.snapshot().notifs.find((n) => n.userId === 'umelissa' && n.title === 'Bank details needed for Friday payout');
    assert(!!note, 'provider is prompted to add bank details');
    const saved = await repo.savePayoutAccount('p2', { bankName: 'Maybank', accountNumber: '1234567890', accountHolderName: 'Melissa Tan' });
    assert(!saved.err, `bank saved: ${saved.err}`);

    repo.setSession(ADMIN);
    const swept = await repo.runWeeklyPayoutBatch(SWEEP_AT);
    assert(!swept.err, `sweep after bank details: ${swept.err}`);
    assertEq(repo.payoutsFor('p2').find((x) => x.bookingId === b.id)!.batchId, swept.value!.id, 'held payout joins the run once bank details exist');
    const done = await repo.confirmPayoutBatch(swept.value!.id);
    assert(!done.err, `confirm after bank details: ${done.err}`);
    assertEq(repo.payoutsFor('p2').find((x) => x.bookingId === b.id)!.status, 'paid', 'payout disbursed with the run');
  });

  repo.setSession(null);
}
