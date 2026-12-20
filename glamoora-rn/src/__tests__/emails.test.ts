/**
 * Transactional email outbox: rendering, welcome dedupe, reminder scheduling
 * and cancellation, and one payout statement per provider when a run is paid.
 */
import { localRepository as repo } from '../db/local';
import {
  bookingReminders,
  formatFriendlyDate,
  formatMYDateTime,
  renderEmail,
  subjectForEmail,
} from '../domain/emails';
import { visitStartMs } from '../domain/tracking';
import type {
  Booking,
  PayoutStatementEmailPayload,
  ReminderEmailPayload,
} from '../types';
import { addDays, dISO } from '../utils';
import { assert, assertEq, assertIncludes, describe } from './harness';

const mail = describe('Transactional emails (outbox)');

const CUSTOMER = 'umaya';
const OWNER = 'umei';
const MOBILE = 'p6';
const ADMIN = 'uadmin';
const HOUR = 60 * 60 * 1000;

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

function addressId(): string {
  return repo.listCustomerAddresses(CUSTOMER)[0].id;
}

/** Set a booking to a Malaysia wall-clock time offset from now. */
function setTime(booking: Booking, offsetMs: number): void {
  const d = new Date(Date.now() + offsetMs + 8 * HOUR);
  booking.date = d.toISOString().slice(0, 10);
  booking.start = d.toISOString().slice(11, 16);
  booking.end = null;
}

async function pendingAt(offsetMs: number): Promise<Booking> {
  await repo.reset();
  repo.setSession(CUSTOMER);
  const res = await repo.createHomeVisitBooking({
    customerId: CUSTOMER,
    serviceId: serviceIdOf(MOBILE),
    date: workDate(MOBILE),
    start: '15:00',
    addressId: addressId(),
    notes: '',
  });
  assert(!res.err, `booking created: ${res.err}`);
  const booking = res.value!;
  setTime(booking, offsetMs);
  return booking;
}

async function paidBooking(dayOffset: number): Promise<Booking> {
  repo.setSession(CUSTOMER);
  const res = await repo.createHomeVisitBooking({
    customerId: CUSTOMER,
    serviceId: serviceIdOf(MOBILE),
    date: workDate(MOBILE, dayOffset),
    start: '15:00',
    addressId: addressId(),
    notes: '',
  });
  assert(!res.err, `paid booking created: ${res.err}`);
  const booking = res.value!;
  repo.setSession(OWNER);
  assertEq(repo.setBookingStatus(booking.id, false, 'accept'), true, 'provider accepts');
  assertEq(repo.setBookingStatus(booking.id, false, 'complete'), true, 'provider completes');
  repo.setSession(CUSTOMER);
  assertEq(repo.setPaymentStatus(booking.id, 'mock_paid'), true, 'customer pays');
  return booking;
}

export async function emailTests(): Promise<void> {
  mail.it('all five templates render escaped HTML, text and subjects', async () => {
    const welcome = renderEmail('welcome_customer', { name: '<Maya>' });
    assertIncludes(welcome.html, '&lt;Maya&gt;', 'HTML escapes the customer name');
    assert(!welcome.html.includes('<Maya>'), 'raw HTML is never injected');
    assertIncludes(welcome.text, 'Welcome to Glamoora', 'welcome has a text alternative');
    assertEq(
      welcome.html.split('Hi &lt;Maya&gt;,').length - 1,
      1,
      'customer greeting is not duplicated'
    );

    const provider = renderEmail('welcome_provider', { name: 'Nadia', studioName: 'Nadia Studio' });
    assertIncludes(provider.html, 'Nadia Studio', 'studio name appears in the provider welcome');
    assertIncludes(provider.text, 'Next steps:', 'provider text has next steps');

    const reminder: ReminderEmailPayload = {
      bookingId: 'b1',
      ref: 'GLM-ABC123',
      serviceName: 'Gel manicure',
      providerName: 'Mei',
      customerName: 'Maya',
      date: '2026-12-20',
      start: '15:00',
      end: '16:00',
      location: 'Jalan Ampang 1, KL',
      locType: 'customer',
    };
    const soon = renderEmail('reminder_1h', reminder);
    assertIncludes(soon.html, 'starts in 1 hour', '1-hour heading');
    assertIncludes(soon.text, 'At-home visit', 'at-home reminder labels the visit');
    assertIncludes(soon.text, '15:00 – 16:00', 'time window included');

    const payout: PayoutStatementEmailPayload = {
      providerName: 'Mei',
      batchId: 'batch-1',
      batchLabel: 'Friday 19 Dec payout',
      paidAt: '2026-12-18T12:00:00.000Z',
      totalGross: 200,
      totalFee: 20,
      totalNet: 180,
      lines: [{
        bookingId: 'b1',
        ref: 'GLM-ABC123',
        serviceName: 'Gel manicure',
        date: '2026-12-20',
        start: '15:00',
        gross: 200,
        fee: 20,
        net: 180,
      }],
    };
    const statement = renderEmail('payout_statement', payout);
    assertIncludes(statement.html, 'RM 180.00', 'net total shown');
    assertIncludes(statement.html, 'RM 200.00', 'gross line shown');
    assertIncludes(statement.text, 'Platform fee (10%): RM 20.00', 'fee total shown');
    assertEq(formatFriendlyDate('2026-12-20'), '20 Dec 2026', 'friendly date');
    assertEq(formatMYDateTime('2026-12-18T12:00:00.000Z'), '18 Dec 2026, 8:00 pm MYT', 'paid time in MYT');

    assertEq(subjectForEmail('welcome_customer', { name: 'Maya' }), 'Welcome to Glamoora, Maya', 'customer subject');
    assertEq(subjectForEmail('welcome_provider', { name: 'Nadia', studioName: 'Nadia Studio' }), 'Welcome to Glamoora Studio, Nadia Studio', 'provider subject');
    assertEq(
      subjectForEmail('reminder_24h', reminder),
      'Appointment reminder: Gel manicure on 20 Dec 2026 at 15:00',
      '24-hour subject'
    );
    assertEq(subjectForEmail('reminder_1h', reminder), 'Starting soon: Gel manicure at 15:00', '1-hour subject');
    assertEq(subjectForEmail('payout_statement', payout), 'Your Glamoora payout statement · RM 180.00', 'statement subject');
  });

  mail.it('bookingReminders only schedules future confirmed slots', async () => {
    const start = visitStartMs('2026-12-20', '15:00');
    const booking = { date: '2026-12-20', start: '15:00', status: 'confirmed' as const };
    const both = bookingReminders(booking, start - 30 * HOUR);
    assertEq(both.length, 2, '30 hours out: both reminders');
    assertEq(both[0].scheduledAt, start - 24 * HOUR, '24-hour reminder at start - 24h');
    assertEq(both[1].scheduledAt, start - HOUR, '1-hour reminder at start - 1h');
    assertEq(bookingReminders(booking, start - 12 * HOUR).length, 1, '12 hours out: 1-hour only');
    assertEq(bookingReminders(booking, start - 30 * 60 * 1000).length, 0, 'inside the hour: none');
    assertEq(bookingReminders({ ...booking, status: 'pending' }, start - 30 * HOUR).length, 0, 'pending never queues');
  });

  mail.it('welcome emails queue once for customers and providers, including upgrades', async () => {
    await repo.reset();
    assertEq(repo.snapshot().emails.length, 0, 'demo seed starts with no queued email');

    const tag = Math.random().toString(36).slice(2, 8);
    const customerEmail = `welcome.${tag}@example.com`;
    assertEq(
      await repo.signUp({ role: 'customer', name: 'Maya', email: customerEmail, phone: '', pass: 'glam1234' }),
      null,
      'customer signup succeeds'
    );
    const customer = repo.me()!;
    let emails = repo.snapshot().emails.filter((e) => e.userId === customer.id);
    assertEq(emails.length, 1, 'one customer welcome');
    assertEq(emails[0].template, 'welcome_customer', 'customer template');
    assertEq(emails[0].recipientEmail, customerEmail, 'auth email is the recipient');
    assertEq(emails[0].dedupeKey, `welcome_customer:${customer.id}`, 'stable customer dedupe key');
    assertEq(emails[0].status, 'queued', 'queued locally');

    const providerEmail = `studio.${tag}@example.com`;
    assertEq(
      await repo.signUp({
        role: 'provider',
        name: 'Nadia',
        email: providerEmail,
        phone: '0123456789',
        pass: 'glam1234',
        biz: 'Nadia Studio',
        bio: '',
        area: 'Bangsar, KL',
        cats: ['c1'],
      }),
      null,
      'provider signup succeeds'
    );
    const provider = repo.me()!;
    emails = repo.snapshot().emails.filter((e) => e.userId === provider.id);
    assertEq(emails.length, 1, 'one provider welcome');
    assertEq(emails[0].template, 'welcome_provider', 'provider template');
    assertEq(emails[0].subject, 'Welcome to Glamoora Studio, Nadia Studio', 'studio name in subject');

    repo.setSession(customer.id);
    assertEq(
      await repo.becomeProvider({ biz: 'Maya Studio', bio: '', phone: '', area: 'Bukit Bintang, KL', cats: ['c1'] }),
      null,
      'customer upgrades to provider'
    );
    emails = repo.snapshot().emails.filter((e) => e.userId === customer.id);
    assertEq(emails.length, 2, 'upgrade adds a provider welcome');
    assert(emails.some((e) => e.template === 'welcome_provider'), 'provider welcome after upgrade');
    assertEq(
      await repo.becomeProvider({ biz: 'Maya Again', bio: '', phone: '', area: 'Bukit Bintang, KL', cats: ['c1'] }),
      'Your account is already set up as a professional.',
      'upgrade cannot run twice'
    );
    assertEq(repo.snapshot().emails.filter((e) => e.userId === customer.id).length, 2, 'no duplicate welcome');
    repo.setSession(null);
  });

  mail.it('confirming a booking queues both future reminders for the customer', async () => {
    const booking = await pendingAt(30 * HOUR);
    assertEq(repo.snapshot().emails.length, 0, 'pending booking queues nothing');
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(booking.id, false, 'accept'), true, 'provider confirms');
    const reminders = repo.snapshot().emails.filter((e) => e.bookingId === booking.id);
    assertEq(reminders.length, 2, '24-hour and 1-hour reminders queued');
    assert(reminders.every((e) => e.userId === CUSTOMER && e.status === 'queued'), 'customer-only queued rows');
    const keyTime = booking.date + 'T' + (booking.start ?? '').replace(':', '');
    assert(reminders.some((e) => e.dedupeKey === `reminder_24h:${booking.id}:${keyTime}`), '24h dedupe key');
    assert(reminders.some((e) => e.dedupeKey === `reminder_1h:${booking.id}:${keyTime}`), '1h dedupe key');
    assert(reminders.every((e) => e.scheduledAt > Date.now()), 'both sends are in the future');
  });

  mail.it('a booking inside 24 hours queues only the 1-hour reminder', async () => {
    const booking = await pendingAt(12 * HOUR);
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(booking.id, false, 'accept'), true, 'provider confirms');
    const reminders = repo.snapshot().emails.filter((e) => e.bookingId === booking.id);
    assertEq(reminders.length, 1, 'only one reminder');
    assertEq(reminders[0].template, 'reminder_1h', 'the 24-hour slot was already past');
  });

  mail.it('a booking inside the hour queues no reminder', async () => {
    const booking = await pendingAt(30 * 60 * 1000);
    repo.setSession(OWNER);
    assertEq(repo.setBookingStatus(booking.id, false, 'accept'), true, 'provider confirms');
    assertEq(repo.snapshot().emails.filter((e) => e.bookingId === booking.id).length, 0, 'no late reminder');
  });

  mail.it('cancelling a confirmed booking cancels reminders that have not sent', async () => {
    const booking = await pendingAt(30 * HOUR);
    repo.setSession(OWNER);
    repo.setBookingStatus(booking.id, false, 'accept');
    repo.setSession(CUSTOMER);
    assertEq(repo.setBookingStatus(booking.id, true, 'cancel', 'Change of plans'), true, 'customer cancels');
    const reminders = repo.snapshot().emails.filter((e) => e.bookingId === booking.id);
    assertEq(reminders.length, 2, 'rows are retained as history');
    assert(reminders.every((e) => e.status === 'cancelled'), 'queued reminders cancelled');
  });

  mail.it('only a confirmed payout batch sends one aggregated statement per provider', async () => {
    await repo.reset();
    const first = await paidBooking(0);
    const second = await paidBooking(1);
    assertEq(repo.snapshot().emails.filter((e) => e.template === 'payout_statement').length, 0, 'payment alone sends nothing');

    repo.setSession(OWNER);
    const saved = await repo.savePayoutAccount(MOBILE, {
      bankName: 'Maybank',
      accountNumber: '514288123456',
      accountHolderName: 'Mei Chen',
    });
    assert(!saved.err, `bank saved: ${saved.err}`);

    repo.setSession(ADMIN);
    const run = await repo.runWeeklyPayoutBatch();
    assert(!run.err, `batch: ${run.err}`);
    assertEq(repo.snapshot().emails.filter((e) => e.template === 'payout_statement').length, 0, 'sweep alone sends nothing');

    const done = await repo.confirmPayoutBatch(run.value!.id);
    assert(!done.err, `confirm: ${done.err}`);
    const statements = repo.snapshot().emails.filter((e) => e.template === 'payout_statement');
    assertEq(statements.length, 1, 'one statement for the provider, not one per booking');
    const statement = statements[0];
    assertEq(statement.userId, OWNER, 'sent to the provider account');
    assertEq(statement.payoutBatchId, run.value!.id, 'linked to the batch');
    assertEq(statement.dedupeKey, `payout_statement:${run.value!.id}:${MOBILE}`, 'stable statement dedupe key');
    const payload = statement.payload as PayoutStatementEmailPayload;
    assertEq(payload.lines.length, 2, 'both paid bookings are statement lines');
    assertEq(payload.lines.map((l) => l.bookingId).sort().join(','), [first.id, second.id].sort().join(','), 'lines match the batch');
    assertEq(payload.totalGross, payload.lines.reduce((sum, l) => sum + l.gross, 0), 'gross total is aggregated');
    assertEq(payload.totalNet, payload.lines.reduce((sum, l) => sum + l.net, 0), 'net total is aggregated');

    const third = await paidBooking(2);
    repo.setSession(ADMIN);
    const pending = repo.payoutsFor(MOBILE).find((p) => p.bookingId === third.id && p.status === 'pending')!;
    assert(!!pending, 'third payout is pending');
    const manual = await repo.setPayoutStatus(pending.id, 'paid');
    assert(!manual.err, `manual payout: ${manual.err}`);
    assertEq(repo.snapshot().emails.filter((e) => e.template === 'payout_statement').length, 1, 'manual payout status sends no statement');
    repo.setSession(null);
  });
}
