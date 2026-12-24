/**
 * localRepository — the offline, seeded implementation of `Repository`.
 *
 * Data lives in memory and is persisted as one JSON blob through
 * `src/db/storage.ts` (AsyncStorage on native, localStorage on web).
 * All marketplace rules (slot generation, double-booking prevention, review
 * gating, honest verification) are enforced here so they hold no matter which
 * screen triggers them.
 */
import { seed } from '../data/seed';
import {
  conflictsWith,
  holdsSlot,
  holdRange,
  slotsForDate,
  type BusyRange,
  type TimeRange,
  type Window,
} from '../domain/slots';
import { LATE_CANCEL_FEE, lateCancellationFee, payoutSplit, travelFeeFor } from '../domain/metrics';
import { isPayoutDue, payoutRunWindow } from '../domain/payoutSchedule';
import { approxCoords, locationFresh, trackingOpen } from '../domain/tracking';
import { bookingReminders, roundMoney, subjectForEmail } from '../domain/emails';
import { passwordProblem } from './password';
import type {
  AnalyticsEvent,
  Booking,
  BookingStatus,
  Category,
  CustomerAddress,
  CredentialEvidence,
  DB,
  EmailMessage,
  EmailPayload,
  EmailTemplate,
  HomeVisit,
  IdDoc,
  IdDocType,
  PaymentStatus,
  Payout,
  PayoutAccount,
  PayoutBatch,
  PayoutStatementEmailPayload,
  PortfolioItem,
  PrepItem,
  ProviderProfile,
  RefundRequest,
  ReminderEmailPayload,
  Report,
  ReportStatus,
  Review,
  Service,
  SpecialistApplication,
  ApplicationStatus,
  TravelProfile,
  User,
  Verification,
  VisitEvent,
  VisitEventType,
  VisitLocation,
} from '../types';
import { addMin, haversine, newRef, parseISO, timeToMin, todayISO, uid } from '../utils';
import { clearRaw, loadRaw, saveRaw } from './storage';
import type {
  BookingAction,
  NewAddressInput,
  NewBookingInput,
  NewCredentialInput,
  NewHomeVisitInput,
  NewPayoutAccountInput,
  NewPrepItemInput,
  NewReportInput,
  NewTravelInput,
  NewVisitEventInput,
  Ok,
  ReportAction,
  Repository,
  TrackInput,
  ApplicationReviewInput,
} from './repository';

/** Bump when the persisted shape changes so old caches reseed cleanly. */
export const DB_VERSION = 18;

/** Each identity image is capped so the single-JSON-blob store stays small. */
const MAX_DOC_CHARS = 600_000;

/* ================= state ================= */
let db: DB = seed();
let ready = false;

/* ================= internal helpers ================= */
function notify(userId: string, type: string, title: string, msg: string): void {
  db.notifs.unshift({ id: uid('n'), userId, type, title, msg, read: false, createdAt: Date.now() });
}

function queueEmail(
  userId: string,
  template: EmailTemplate,
  payload: EmailPayload,
  opts: { dedupeKey: string; scheduledAt?: number; bookingId?: string; payoutBatchId?: string }
): EmailMessage | undefined {
  const user = db.users.find((u) => u.id === userId);
  const recipientEmail = user?.email.trim();
  if (!user || !recipientEmail) return undefined;
  const now = Date.now();
  const scheduledAt = opts.scheduledAt ?? now;
  const subject = subjectForEmail(template, payload);
  const existing = db.emails.find((e) => e.dedupeKey === opts.dedupeKey);
  if (existing) {
    if (existing.status === 'cancelled') {
      Object.assign(existing, {
        userId,
        recipientEmail,
        subject,
        payload,
        status: 'queued',
        scheduledAt,
        attempts: 0,
        lastError: null,
        providerMessageId: null,
        bookingId: opts.bookingId ?? null,
        payoutBatchId: opts.payoutBatchId ?? null,
        updatedAt: now,
        sentAt: null,
      });
    }
    return existing;
  }
  const email: EmailMessage = {
    id: uid('eml'),
    userId,
    recipientEmail,
    template,
    subject,
    payload,
    status: 'queued',
    scheduledAt,
    attempts: 0,
    lastError: null,
    providerMessageId: null,
    dedupeKey: opts.dedupeKey,
    bookingId: opts.bookingId ?? null,
    payoutBatchId: opts.payoutBatchId ?? null,
    createdAt: now,
    updatedAt: now,
    sentAt: null,
  };
  db.emails.unshift(email);
  return email;
}

function cancelQueuedReminders(bookingId: string): void {
  const now = Date.now();
  db.emails.forEach((email) => {
    if (
      email.bookingId === bookingId
      && (email.template === 'reminder_24h' || email.template === 'reminder_1h')
      && email.status === 'queued'
    ) {
      email.status = 'cancelled';
      email.updatedAt = now;
    }
  });
}

function syncBookingReminders(booking: Booking): void {
  cancelQueuedReminders(booking.id);
  if (booking.status !== 'confirmed' || !booking.start) return;
  const customer = db.users.find((u) => u.id === booking.customerId);
  const provider = db.profiles.find((p) => p.id === booking.providerId);
  const service = db.services.find((s) => s.id === booking.serviceId);
  const payload: ReminderEmailPayload = {
    bookingId: booking.id,
    ref: booking.ref,
    serviceName: service?.name || 'your appointment',
    providerName: provider?.displayName || 'Your professional',
    customerName: customer?.name || 'there',
    date: booking.date,
    start: booking.start,
    end: booking.end ?? null,
    location: booking.location,
    locType: booking.locType,
  };
  const timeKey = booking.date + 'T' + booking.start.replace(':', '');
  bookingReminders(booking).forEach((slot) => {
    queueEmail(booking.customerId, slot.template, payload, {
      dedupeKey: `${slot.template}:${booking.id}:${timeKey}`,
      scheduledAt: slot.scheduledAt,
      bookingId: booking.id,
    });
  });
}

function persist(): void {
  void saveRaw(JSON.stringify(db));
}

/** Append an analytics event without recursing through `repo.track`. */
function record(
  name: AnalyticsEvent['name'],
  actorId: string,
  extra: { providerId?: string; bookingId?: string; meta?: Record<string, string | number | boolean> } = {}
): void {
  const actor = db.users.find((u) => u.id === actorId);
  db.events.unshift({
    id: uid('ev'),
    name,
    actorId,
    role: actor ? actor.role : 'system',
    providerId: extra.providerId,
    bookingId: extra.bookingId,
    meta: extra.meta,
    createdAt: Date.now(),
  });
  // Keep the event log bounded; it is demo telemetry, not an audit archive.
  if (db.events.length > 2000) db.events.length = 2000;
}

function availWindow(providerId: string, day: number): Window | undefined {
  const list = db.availability.filter((a) => a.providerId === providerId && a.active && a.day === day);
  if (!list.length) return undefined;
  list.sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
  return { start: list[0].start, end: list[0].end };
}

function breaksOf(providerId: string, day: number): TimeRange[] {
  return db.breaks.filter((b) => b.providerId === providerId && b.day === day);
}

function blockedOn(providerId: string, date: string): TimeRange[] {
  return db.blocked
    .filter((b) => b.providerId === providerId && b.start.slice(0, 10) === date)
    .map((b) => ({ start: b.start.slice(11, 16), end: b.end.slice(11, 16) }));
}

function busyOn(providerId: string, date: string): BusyRange[] {
  return db.bookings
    .filter((b) => b.providerId === providerId && b.date === date && holdsSlot(b.status) && b.start && b.end)
    .map((b) => ({
      // At-home bookings hold their travel buffer too (TDD §5).
      s: timeToMin(b.holdStart || b.start!),
      e: timeToMin(b.holdEnd || b.end!),
    }));
}

/** Ranges that still hold their slot, as HH:MM strings (write-time guard).
 *  At-home bookings report their full hold range, not just execution time. */
function heldRanges(providerId: string, date: string): TimeRange[] {
  return db.bookings
    .filter((b) => b.providerId === providerId && b.date === date && holdsSlot(b.status) && b.start && b.end)
    .map((b) => ({ start: b.holdStart || b.start!, end: b.holdEnd || b.end! }));
}

function isAdminSession(): boolean {
  return db.users.find((u) => u.id === db.session)?.role === 'admin';
}

const TRANSITIONS: Record<BookingAction, [BookingStatus, BookingStatus]> = {
  accept: ['pending', 'confirmed'],
  reject: ['pending', 'rejected'],
  cancel: ['pending', 'cancelled'],
  complete: ['confirmed', 'completed'],
  noshow: ['confirmed', 'no_show'],
};

/** Legal admin overrides, from current status -> allowed next statuses. */
const ADMIN_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  pending: ['confirmed', 'rejected', 'cancelled', 'completed', 'no_show'],
  confirmed: ['rejected', 'cancelled', 'completed', 'no_show'],
  rejected: ['cancelled'],
  cancelled: [],
  completed: ['no_show', 'cancelled'],
  no_show: ['cancelled'],
};

/** Mock payment transitions (PRD Phase 14). */
const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  unpaid: ['mock_paid'],
  mock_paid: ['refunded'],
  refunded: [],
};

function resolveProviderId(targetType: Report['targetType'], targetId: string): string {
  if (targetType === 'provider') return targetId;
  if (targetType === 'portfolio') return db.portfolio.find((x) => x.id === targetId)?.providerId || '';
  return db.reviews.find((x) => x.id === targetId)?.providerId || '';
}

/** Latest application row for a provider, any status. */
function currentApplication(providerId: string): SpecialistApplication | undefined {
  return db.applications
    .filter((a) => a.providerId === providerId)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/* ================= the repository ================= */

/** Distance-based travel charge for an at-home visit from the provider's base. */
function travelCharge(provider: ProviderProfile, visitLat: number, visitLng: number): { fee: number; dist: number } {
  const dist = haversine(visitLat, visitLng, provider.lat, provider.lng);
  const tp = db.travelProfiles.find((t) => t.providerId === provider.id);
  return { fee: travelFeeFor(dist, tp?.surchargePolicy ?? null), dist };
}

/** Fee-bearing booking price fields, from the service price plus travel charge. */
function pricedFields(price: number, fee: number, dist: number) {
  return { servicePrice: price, travelFee: fee, distanceKm: Math.round(dist * 10) / 10, price: Math.round((price + fee) * 100) / 100 };
}

export const localRepository: Repository = {
  /* ---------------- lifecycle ---------------- */
  async init() {
    const raw = await loadRaw();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as DB;
        if (parsed && parsed.v === DB_VERSION) {
          db = parsed;
          ready = true;
          return;
        }
      } catch {
        /* fall through and reseed */
      }
    }
    db = seed();
    await saveRaw(JSON.stringify(db));
    ready = true;
  },
  async save() {
    await saveRaw(JSON.stringify(db));
  },
  async reset() {
    await clearRaw();
    db = seed();
    await saveRaw(JSON.stringify(db));
  },
  isReady() {
    return ready;
  },
  snapshot() {
    return db;
  },

  /* ---------------- session ---------------- */
  me() {
    return db.users.find((u) => u.id === db.session) || null;
  },
  updateUserLocation(userId, area, lat, lng) {
    if (db.session !== userId) return;
    const u = db.users.find((x) => x.id === userId);
    if (!u) return;
    u.area = area;
    u.lat = lat;
    u.lng = lng;
    persist();
  },
  setSession(userId) {
    db.session = userId;
    persist();
  },
  async deleteAccount() {
    const u = db.users.find((x) => x.id === db.session);
    if (!u) return 'Sign in to delete your account.';
    if (u.role === 'admin') return 'Admin accounts cannot be deleted in the app.';

    const p = db.profiles.find((x) => x.userId === u.id);
    const pid = p?.id ?? null;
    const isMyBooking = (b: Booking) => b.customerId === u.id || (pid !== null && b.providerId === pid);

    if (db.bookings.some((b) => isMyBooking(b) && (b.status === 'pending' || b.status === 'confirmed'))) {
      return 'You still have active bookings. Complete or cancel them before deleting your account.';
    }
    if (pid !== null && db.payouts.some((x) => x.providerId === pid && x.status === 'pending')) {
      return 'You still have pending payouts. Wait for them to be paid before deleting your account.';
    }
    if (db.refundRequests.some((r) => (r.customerId === u.id || (pid !== null && r.providerId === pid)) && r.status === 'requested')) {
      return 'You still have a refund request under review. Wait for it to be resolved before deleting your account.';
    }

    const bookingIds = new Set(db.bookings.filter(isMyBooking).map((b) => b.id));
    const reviewIds = new Set(
      db.reviews.filter((r) => r.customerId === u.id || (pid !== null && r.providerId === pid)).map((r) => r.id)
    );
    const affectedProviders = new Set<string>();
    db.reviews.forEach((r) => {
      if (r.customerId === u.id || (pid !== null && r.providerId === pid)) affectedProviders.add(r.providerId);
    });

    db.reports = db.reports.filter(
      (r) =>
        r.reporterId !== u.id &&
        (pid === null || r.providerId !== pid) &&
        !(r.targetType === 'review' && reviewIds.has(r.targetId))
    );
    db.reviews = db.reviews.filter(
      (r) => r.customerId !== u.id && (pid === null || r.providerId !== pid)
    );
    affectedProviders.forEach((providerId) => {
      const pr = db.profiles.find((x) => x.id === providerId);
      if (!pr) return;
      const all = db.reviews.filter((r) => r.providerId === providerId);
      pr.avg = all.length ? Math.round((all.reduce((s, r) => s + r.rating, 0) / all.length) * 10) / 10 : 0;
      pr.reviewCount = all.length;
    });

    db.customerAddresses = db.customerAddresses.filter((a) => a.customerId !== u.id);
    db.notifs = db.notifs.filter((n) => n.userId !== u.id);
    db.favourites = db.favourites.filter(
      (f) => f.customerId !== u.id && (pid === null || f.providerId !== pid)
    );
    db.portfolio = db.portfolio.filter((x) => pid === null || x.providerId !== pid);
    db.availability = db.availability.filter((x) => pid === null || x.providerId !== pid);
    db.breaks = db.breaks.filter((x) => pid === null || x.providerId !== pid);
    db.blocked = db.blocked.filter((x) => pid === null || x.providerId !== pid);
    db.travelProfiles = db.travelProfiles.filter((x) => pid === null || x.providerId !== pid);
    db.payoutAccounts = db.payoutAccounts.filter((x) => pid === null || x.providerId !== pid);
    db.visitLocations = db.visitLocations.filter(
      (x) => (pid === null || x.providerId !== pid) && !bookingIds.has(x.bookingId)
    );
    db.emails = db.emails.filter((e) => e.userId !== u.id && !(e.bookingId && bookingIds.has(e.bookingId)));
    db.events = db.events.filter(
      (e) =>
        e.actorId !== u.id &&
        (pid === null || e.providerId !== pid) &&
        !(e.bookingId && bookingIds.has(e.bookingId))
    );

    if (pid !== null) {
      delete db.idDocs[pid];
      const applicationIds = new Set(
        db.applications.filter((a) => a.providerId === pid).map((a) => a.id)
      );
      db.credentials = db.credentials.filter((c) => !applicationIds.has(c.applicationId));
      db.applications = db.applications.filter((a) => a.providerId !== pid);
    }

    for (const b of db.bookings) {
      if (!isMyBooking(b)) continue;
      b.location = 'Removed';
      b.notes = '';
      b.parkingInstructions = '';
      b.cancelReason = undefined;
      b.refundReason = undefined;
    }
    for (const v of db.visits) {
      if (!bookingIds.has(v.bookingId)) continue;
      v.addressSnapshot = {
        ...v.addressSnapshot,
        label: 'Removed',
        addressLine: '',
        lat: 0,
        lng: 0,
        instructions: '',
      };
      v.preparationChecklist = [];
    }
    for (const ev of db.visitEvents) {
      if (ev.actorId === u.id || bookingIds.has(ev.bookingId)) {
        ev.actorId = '';
        ev.note = '';
      }
    }
    for (const r of db.refundRequests) {
      if (r.customerId === u.id || (pid !== null && r.providerId === pid)) {
        r.reason = 'Account deleted';
        delete r.note;
      }
    }
    for (const s of db.services) {
      if (pid === null || s.providerId !== pid) continue;
      s.active = false;
      s.name = 'Archived service';
      s.desc = '';
      s.photo = '';
    }
    if (p) {
      p.displayName = 'Deleted professional';
      p.bio = '';
      p.addr = '';
      p.lat = 0;
      p.lng = 0;
      p.radiusKm = 10;
      p.verification = 'suspended';
      p.avg = 0;
      p.reviewCount = 0;
      p.categoryIds = [];
      p.phone = '';
      p.photo = '';
      p.hasMassageChair = false;
    }

    db.users = db.users.filter((x) => x.id !== u.id);
    db.session = null;
    persist();
    return null;
  },
  async signIn(email, pass) {
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase() && x.password === pass);
    if (!u) return 'Invalid email or password.';
    db.session = u.id;
    persist();
    return null;
  },
  async requestPasswordReset(email) {
    const clean = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return 'Please enter a valid email.';
    return 'Password reset is only available on the hosted backend.';
  },
  async preparePasswordReset() {
    return 'Password reset is only available on the hosted backend.';
  },
  async updatePassword() {
    return 'Password reset is only available on the hosted backend.';
  },
  async getAuthToken() {
    return null;
  },
  async signUp(args): Promise<string | null> {
    const name = args.name.trim();
    const email = args.email.trim().toLowerCase();
    if (name.length < 2) return 'Please enter your name.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Please enter a valid email.';
    const pwProblem = passwordProblem(args.pass);
    if (pwProblem) return pwProblem;
    if (db.users.some((u) => u.email.toLowerCase() === email)) return 'An account with this email already exists.';
    const areaName = args.area || 'Bukit Bintang, KL';
    const areas: Record<string, { lat: number; lng: number }> = {
      'Bukit Bintang, KL': { lat: 3.145, lng: 101.71 },
      'KLCC, KL': { lat: 3.1579, lng: 101.7117 },
      'Bangsar, KL': { lat: 3.136, lng: 101.675 },
      'Mont Kiara, KL': { lat: 3.167, lng: 101.652 },
      'Damansara, KL': { lat: 3.158, lng: 101.613 },
      'Cheras, KL': { lat: 3.0987, lng: 101.74 },
      'Petaling Jaya, SY': { lat: 3.125, lng: 101.625 },
      'Subang Jaya, SY': { lat: 3.075, lng: 101.587 },
    };
    const coords = areas[areaName] || { lat: 3.145, lng: 101.71 };
    const id = 'u_' + Math.random().toString(36).slice(2, 10);
    db.users.push({ id, role: args.role, email, password: args.pass, name, phone: args.phone, area: areaName, lat: coords.lat, lng: coords.lng, createdAt: Date.now() });
    if (args.role === 'provider') {
      const pid = 'p_' + Math.random().toString(36).slice(2, 10);
      db.profiles.push({
        id: pid,
        userId: id,
        displayName: (args.biz || '').trim() || name + ' Studio',
        bio: (args.bio || '').trim() || 'New on Glamoora — check out my work!',
        addr: areaName + ' area, Kuala Lumpur',
        lat: coords.lat,
        lng: coords.lng,
        radiusKm: 10,
        verification: 'unverified',
        avg: 0,
        reviewCount: 0,
        categoryIds: args.cats?.length ? args.cats : ['c1'],
        phone: args.phone,
        photo: '',
        hasMassageChair: false,
      });
    }
    db.session = id;
    record(args.role === 'provider' ? 'provider_signup' : 'signup', id);
    if (args.role === 'provider') {
      const created = db.profiles.find((p) => p.userId === id);
      if (created) record('profile_completed', id, { providerId: created.id });
      queueEmail(id, 'welcome_provider', { name, studioName: created?.displayName || name + ' Studio' }, { dedupeKey: `welcome_provider:${id}` });
    } else {
      queueEmail(id, 'welcome_customer', { name }, { dedupeKey: `welcome_customer:${id}` });
    }
    persist();
    return null;
  },
  async signInWithGoogle() {
    return 'Google sign-in is only available on the hosted backend.';
  },
  async becomeProvider(args) {
    const u = db.users.find((x) => x.id === db.session);
    if (!u) return 'Sign in first.';
    if (u.role !== 'customer') return 'Your account is already set up as a professional.';
    const biz = args.biz.trim();
    if (biz.length < 2) return 'Please enter your business name.';
    if (!args.cats?.length) return 'Pick at least one category.';
    const areaName = args.area || u.area || 'Bukit Bintang, KL';
    const id = 'p_' + Math.random().toString(36).slice(2, 10);
    db.profiles.push({
      id,
      userId: u.id,
      displayName: biz,
      bio: args.bio.trim() || 'New on Glamoora — check out my work!',
      addr: areaName + ' area, Kuala Lumpur',
      lat: u.lat,
      lng: u.lng,
      radiusKm: 10,
      verification: 'unverified',
      avg: 0,
      reviewCount: 0,
      categoryIds: args.cats,
      phone: args.phone.trim() || u.phone,
      photo: '',
      hasMassageChair: false,
    });
    u.role = 'provider';
    record('provider_signup', u.id, { providerId: id });
    record('profile_completed', u.id, { providerId: id });
    queueEmail(u.id, 'welcome_provider', { name: u.name, studioName: biz }, { dedupeKey: `welcome_provider:${u.id}` });
    persist();
    return null;
  },

  /* ---------------- lookups ---------------- */
  userById: (id) => db.users.find((u) => u.id === id),
  profileOf: (id) => db.profiles.find((p) => p.id === id),
  myProfile: () => db.profiles.find((p) => p.userId === db.session),
  servicesOf: (providerId) => db.services.filter((s) => s.providerId === providerId),
  activeServicesOf: (providerId) => db.services.filter((s) => s.providerId === providerId && s.active),
  serviceOf: (id) => (id ? db.services.find((s) => s.id === id) : undefined),
  catOf: (id) => db.categories.find((c) => c.id === id),
  reviewsOf: (providerId) =>
    db.reviews.filter((r) => r.providerId === providerId).sort((a, b) => b.createdAt - a.createdAt),
  portfolioOf: (providerId) => db.portfolio.filter((x) => x.providerId === providerId),
  isFav: (customerId, providerId) =>
    db.favourites.some((f) => f.customerId === customerId && f.providerId === providerId),
  unreadCount: (userId) => db.notifs.filter((n) => n.userId === userId && !n.read).length,
  async markNotifRead(notifId) {
    const n = db.notifs.find((x) => x.id === notifId);
    if (!n) return { err: 'Notification not found' };
    if (!n.read) {
      n.read = true;
      await saveRaw(JSON.stringify(db));
    }
    return {};
  },
  async markAllNotifsRead(userId) {
    let changed = false;
    db.notifs.forEach((n) => {
      if (n.userId === userId && !n.read) {
        n.read = true;
        changed = true;
      }
    });
    if (changed) await saveRaw(JSON.stringify(db));
    return {};
  },
  customerName(id) {
    const u = db.users.find((x) => x.id === id);
    return u ? u.name.split(' ')[0] : 'Guest';
  },
  minPrice(providerId) {
    const s = db.services.filter((x) => x.providerId === providerId && x.active);
    return s.length ? Math.min(...s.map((x) => x.price)) : 0;
  },

  /* ---------------- availability ---------------- */
  availMap(providerId) {
    const m: Record<number, Window> = {};
    for (let d = 0; d < 7; d++) {
      const w = availWindow(providerId, d);
      if (w) m[d] = w;
    }
    return m;
  },
  providerSlots(providerId, serviceId, date) {
    const svc = db.services.find((s) => s.id === serviceId);
    if (!svc) return [];
    const dow = parseISO(date).getDay();
    const win = availWindow(providerId, dow);
    if (!win) return [];
    return slotsForDate(win, breaksOf(providerId, dow), blockedOn(providerId, date), busyOn(providerId, date), svc.duration, date);
  },

  /* ---------------- bookings ---------------- */
  async createBooking(input: NewBookingInput): Promise<Ok<Booking>> {
    const s = db.services.find((x) => x.id === input.serviceId);
    if (!s) return { err: 'Service not found' };
    if (!s.active) return { err: 'This service is no longer offered.' };
    if (!input.start) return { err: 'Pick a date and time first' };

    const provider = db.profiles.find((p) => p.id === s.providerId);
    if (!provider) return { err: 'Professional not found' };
    if (provider.verification === 'suspended') return { err: 'This professional is suspended and cannot take bookings.' };

    const end = addMin(input.start, s.duration);
    const dow = parseISO(input.date).getDay();
    const win = availWindow(s.providerId, dow);
    if (!win) return { err: 'That day is closed. Please pick another date.' };

    // Re-derive the slot list at write time: this is what makes double booking
    // impossible even if two customers were looking at the same slot.
    const offered = slotsForDate(win, breaksOf(s.providerId, dow), blockedOn(s.providerId, input.date), busyOn(s.providerId, input.date), s.duration, input.date);
    if (!offered.includes(input.start)) {
      return { err: conflictsWith(heldRanges(s.providerId, input.date), input.start, end)
        ? 'This slot was just taken. Please pick another time.'
        : 'That time is no longer available. Please pick another slot.' };
    }

    // At-home visits carry a distance-based travel fee on top of the service
    // price. Studio services never charge travel, whatever was passed in.
    const atHome = s.locationType === 'customer'
      || (s.locationType === 'both' && input.visitLat !== undefined && input.visitLng !== undefined);
    const parkingInstructions = (input.parkingInstructions || '').trim().slice(0, 300);
    if (atHome && parkingInstructions.length < 3) {
      return { err: 'Please add parking instructions for your at-home appointment.' };
    }
    let priced = { servicePrice: s.price, travelFee: 0, distanceKm: 0, price: s.price };
    if (s.locationType !== 'provider' && input.visitLat !== undefined && input.visitLng !== undefined) {
      const tc = travelCharge(provider, input.visitLat, input.visitLng);
      priced = pricedFields(s.price, tc.fee, tc.dist);
    }

    const booking: Booking = {
      id: uid('bkg'),
      ref: newRef(),
      customerId: input.customerId,
      providerId: s.providerId,
      serviceId: input.serviceId,
      date: input.date,
      start: input.start,
      end,
      price: priced.price,
      servicePrice: priced.servicePrice,
      travelFee: priced.travelFee,
      distanceKm: priced.distanceKm || undefined,
      location: input.location,
      locType: s.locationType,
      notes: input.notes,
      ...(atHome ? { parkingInstructions } : {}),
      status: 'pending',
      payment: 'Pay after service',
      paymentStatus: 'unpaid',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    db.bookings.push(booking);

    const customer = db.users.find((u) => u.id === input.customerId);
    const who = customer ? customer.name : 'A customer';
    notify(provider.userId, 'booking_new', 'New booking request', `${who} requested ${s.name} on ${input.date} at ${input.start}.`);
    record('booking_created', input.customerId, { providerId: s.providerId, bookingId: booking.id, meta: { price: priced.price, travelFee: priced.travelFee } });
    record('booking_received', provider.userId, { providerId: s.providerId, bookingId: booking.id });
    persist();
    return { value: booking };
  },

  setBookingStatus(bookingId, byCustomer, action, reason) {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return false;

    // Ownership guard (PRD A14): customers may only cancel their own booking —
    // pending freely, confirmed under the late-cancellation fee rule. Providers
    // act on their own bookings only.
    if (byCustomer) {
      if (b.customerId !== db.session) return false;
      if (action !== 'cancel') return false;
      if (b.status !== 'pending' && b.status !== 'confirmed') return false;
    } else {
      const [from, to] = TRANSITIONS[action];
      if (b.status !== from) return false;
      if (b.providerId !== db.profiles.find((p) => p.userId === db.session)?.id) {
        // `db.session` is null in seed flows, so fall back to allowing the
        // explicit provider-side call.
        const ownsIt = db.profiles.some((p) => p.id === b.providerId && p.userId === db.session);
        if (db.session && !ownsIt) return false;
      }
    }

    // Late-cancellation fee: RM50 inside the last hour before the start, but
    // instant bookings (created within that hour) are exempt. Only a customer
    // cancelling a confirmed booking can incur it.
    const lateFee = byCustomer && b.status === 'confirmed'
      ? lateCancellationFee(Date.now(), b)
      : 0;

    b.status = byCustomer ? 'cancelled' : TRANSITIONS[action][1];
    b.updatedAt = Date.now();
    if (reason) b.cancelReason = reason;
    b.cancellationFee = lateFee || undefined;

    // Money on cancellation: a paid booking is refunded — in full when there
    // is no fee, otherwise the fee is retained by the studio (minus the
    // platform's 10%) as compensation. Unpaid bookings record the fee for
    // manual collection; no money has moved yet.
    const paidNow = b.paymentStatus === 'mock_paid';
    if (paidNow) {
      const refund = Math.round((b.price - lateFee) * 100) / 100;
      b.paymentStatus = 'refunded';
      b.refundReason = lateFee > 0
        ? `Late cancellation (within 1 hour) — RM${LATE_CANCEL_FEE.toFixed(0)} fee retained`
        : reason || 'Cancelled by customer';
      b.payment = lateFee > 0
        ? `Refunded (mock) · RM${refund.toFixed(2)} back, RM${LATE_CANCEL_FEE.toFixed(0)} late fee retained`
        : 'Refunded (mock)';
      const ex = db.payouts.find((x) => x.bookingId === b.id && x.status === 'pending');
      if (lateFee > 0) {
        const { fee, net } = payoutSplit(lateFee);
        if (ex) {
          ex.gross = lateFee;
          ex.fee = fee;
          ex.net = net;
        } else {
          db.payouts.push({
            id: uid('po'),
            bookingId: b.id,
            providerId: b.providerId,
            gross: lateFee,
            fee,
            net,
            status: 'pending',
            createdAt: Date.now(),
            paidAt: null,
          });
        }
      } else if (ex) {
        ex.status = 'cancelled';
        record('payout_cancelled', db.session || 'system', { providerId: b.providerId, bookingId: b.id });
      }
      record('payment_refunded', db.session || 'system', { providerId: b.providerId, bookingId: b.id, meta: { refund, lateFee } });
    }

    const p = db.profiles.find((x) => x.id === b.providerId);
    const cu = db.users.find((x) => x.id === b.customerId);
    const svc = db.services.find((x) => x.id === b.serviceId);
    const what = svc ? svc.name : 'your appointment';
    const studio = p?.displayName || 'Your professional';

    if (action === 'accept') {
      notify(b.customerId, 'booking_confirmed', 'Booking confirmed', `${studio} confirmed your ${what} on ${b.date} at ${b.start}.`);
      record('booking_accepted', p?.userId || 'system', { providerId: b.providerId, bookingId: b.id });
    }
    if (action === 'reject') {
      notify(b.customerId, 'booking_rejected', 'Booking declined', `${studio} is unable to take your ${what} on ${b.date}.`);
      record('booking_rejected', p?.userId || 'system', { providerId: b.providerId, bookingId: b.id });
    }
    if (action === 'cancel') {
      notify(b.customerId, 'booking_cancelled', 'Booking cancelled', `Your ${what} on ${b.date} was cancelled.`);
      if (!byCustomer && p) notify(p.userId, 'booking_cancelled', 'Booking cancelled', `${cu ? cu.name : 'A customer'} cancelled the ${what} on ${b.date}.`);
      if (byCustomer && p) notify(p.userId, 'booking_cancelled', 'Booking cancelled', `${cu ? cu.name : 'A customer'} cancelled the ${what} on ${b.date}${reason ? ` — ${reason}` : ''}.`);
      if (byCustomer && lateFee > 0) {
        notify(b.customerId, 'booking_cancelled', 'Late-cancellation fee', `Cancelled inside 1 hour — a RM${LATE_CANCEL_FEE.toFixed(0)} fee applies. ${paidNow ? 'Your refund is the price minus the fee.' : 'The fee will be collected separately.'}`);
        if (p) notify(p.userId, 'booking_cancelled', 'Late-cancellation fee retained', `The customer cancelled inside 1 hour — RM${LATE_CANCEL_FEE.toFixed(0)} is retained as compensation (payout after the platform fee).`);
      }
      record('booking_cancelled', byCustomer ? b.customerId : p?.userId || 'system', { providerId: b.providerId, bookingId: b.id, meta: lateFee ? { lateFee } : undefined });
    }
    if (action === 'complete') {
      notify(b.customerId, 'booking_completed', 'Booking completed', `${what} with ${studio} is complete. We would love your review!`);
      notify(b.customerId, 'review_reminder', 'Share your experience', `Enjoyed your ${what}? A quick review helps ${studio}.`);
      record('booking_completed', p?.userId || 'system', { providerId: b.providerId, bookingId: b.id, meta: { price: b.price } });
    }
    if (action === 'noshow') {
      notify(b.customerId, 'booking_cancelled', 'Appointment missed', `${what} on ${b.date} was marked as no-show.`);
    }
    syncBookingReminders(b);
    persist();
    return true;
  },

  setBookingStatusAdmin(bookingId, status) {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return false;
    if (!ADMIN_TRANSITIONS[b.status]?.includes(status)) return false;
    b.status = status;
    b.updatedAt = Date.now();
    syncBookingReminders(b);
    persist();
    return true;
  },

  setPaymentStatus(bookingId, status, method, reason) {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return false;
    if (!PAYMENT_TRANSITIONS[b.paymentStatus]?.includes(status)) return false;
    b.paymentStatus = status;
    b.payment =
      status === 'mock_paid'
        ? `Paid via ${method || 'card'} (mock)`
        : status === 'refunded'
        ? 'Refunded (mock)'
        : 'Pay after service';
    b.updatedAt = Date.now();

    // Payments both sides: a settled booking opens a payout line for the
    // provider's earnings (gross minus the platform fee). A refund cancels a
    // payout that has not been disbursed yet.
    const ex = db.payouts.find((x) => x.bookingId === bookingId);
    if (status === 'mock_paid' && !ex) {
      const { fee, net } = payoutSplit(b.price);
      db.payouts.push({
        id: uid('po'),
        bookingId: b.id,
        providerId: b.providerId,
        gross: b.price,
        fee,
        net,
        status: 'pending',
        createdAt: Date.now(),
        paidAt: null,
      });
      record('payout_created', db.session || 'system', { providerId: b.providerId, bookingId: b.id, meta: { method: method || 'card', net } });
    }
    if (status === 'refunded' && ex && ex.status === 'pending') {
      ex.status = 'cancelled';
      record('payout_cancelled', db.session || 'system', { providerId: b.providerId, bookingId: b.id });
    }
    if (status === 'refunded') {
      if (reason) b.refundReason = reason;
      const owner = db.profiles.find((x) => x.id === b.providerId);
      if (owner) notify(owner.userId, 'payout_cancelled', 'Payment refunded', `${b.payment} — the payout for ${b.date} was cancelled${reason ? `: ${reason}` : ''}.`);
      record('payment_refunded', db.session || 'system', { providerId: b.providerId, bookingId: b.id, meta: reason ? { reason } : undefined });
    }
    persist();
    return true;
  },

  /* ---------------- payouts (payments both sides) ---------------- */
  async savePayoutAccount(providerId, input: NewPayoutAccountInput): Promise<Ok<PayoutAccount>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== db.session) return { err: 'Only the studio owner can manage payout details.' };
    const bankName = input.bankName.trim().slice(0, 60);
    const digits = input.accountNumber.replace(/[\s-]/g, '');
    const holder = input.accountHolderName.trim().slice(0, 80);
    if (!bankName) return { err: 'Choose or enter your bank.' };
    if (!/^\d{6,20}$/.test(digits)) return { err: 'Enter a valid bank account number (6–20 digits).' };
    if (!holder) return { err: "Enter the account holder's full name." };

    const ex = db.payoutAccounts.find((x) => x.providerId === providerId);
    const next: PayoutAccount = { providerId, bankName, accountNumber: digits, accountHolderName: holder, updatedAt: Date.now() };
    if (ex) Object.assign(ex, next);
    else db.payoutAccounts.push(next);
    record('payout_account_saved', db.session || 'system', { providerId });
    persist();
    return { value: next };
  },
  payoutAccountOf(providerId) {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return undefined;
    // Restricted read: the owner and admins only.
    if (db.session !== p.userId && db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return undefined;
    }
    return db.payoutAccounts.find((x) => x.providerId === providerId);
  },
  payoutsFor(providerId) {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return [];
    const isOwner = p.userId === db.session;
    const isAdmin = db.users.find((u) => u.id === db.session)?.role === 'admin';
    if (!isOwner && !isAdmin) return [];
    return db.payouts
      .filter((x) => x.providerId === providerId)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
  async setPayoutStatus(payoutId, status): Promise<Ok<Payout>> {
    if (db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return { err: 'Only a Glamoora admin can update payouts.' };
    }
    const po = db.payouts.find((x) => x.id === payoutId);
    if (!po) return { err: 'Payout not found' };
    if (po.status === 'paid') return { err: 'This payout was already disbursed.' };
    if (po.status === 'cancelled') return { err: 'This payout was cancelled by a refund.' };
    if (status !== 'paid') return { err: 'Pending payouts can only be marked as paid.' };
    if (!db.payoutAccounts.some((a) => a.providerId === po.providerId)) {
      return { err: 'Add the studio bank details before marking this payout paid.' };
    }
    po.status = 'paid';
    po.paidAt = Date.now();
    const b = db.bookings.find((x) => x.id === po.bookingId);
    if (b) {
      notify(b.customerId, 'payout', 'Payment received', 'Your payment has been settled and paid out.');
    }
    const p = db.profiles.find((x) => x.id === po.providerId);
    if (p) {
      notify(p.userId, 'payout', 'Payout sent', `RM ${po.net.toFixed(2)} was transferred to your ${db.payoutAccounts.find((a) => a.providerId === po.providerId)?.bankName || 'bank'} account.`);
    }
    record('payout_paid', db.session || 'system', { providerId: po.providerId, bookingId: po.bookingId, meta: { net: po.net } });
    persist();
    return { value: po };
  },

  /* ---------------- refunds & weekly payout runs ---------------- */
  async requestRefund(bookingId, reason): Promise<Ok<RefundRequest>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    if (b.customerId !== db.session) return { err: 'Only the customer on this booking can request a refund.' };
    if (b.paymentStatus !== 'mock_paid') return { err: 'Only paid bookings can be refunded.' };
    if (db.refundRequests.some((r) => r.bookingId === bookingId && r.status === 'requested')) {
      return { err: 'A refund request for this booking is already being reviewed.' };
    }
    const clean = reason.trim().slice(0, 140);
    if (!clean) return { err: 'Please choose a reason for the refund.' };
    const req: RefundRequest = {
      id: uid('rf'),
      bookingId: b.id,
      customerId: b.customerId,
      providerId: b.providerId,
      reason: clean,
      status: 'requested',
      amount: Math.round((b.price - (b.cancellationFee || 0)) * 100) / 100,
      createdAt: Date.now(),
      handledAt: null,
    };
    db.refundRequests.unshift(req);
    for (const a of db.users.filter((u) => u.role === 'admin')) {
      notify(a.id, 'refund_requested', 'Refund request', `${b.ref}: ${req.reason} — RM ${req.amount.toFixed(2)}.`);
    }
    record('refund_requested', db.session || 'system', { providerId: b.providerId, bookingId: b.id, meta: { amount: req.amount } });
    persist();
    return { value: req };
  },
  async handleRefundRequest(requestId, approve, note): Promise<Ok<RefundRequest>> {
    if (!isAdminSession()) return { err: 'Only a Glamoora admin can handle refund requests.' };
    const r = db.refundRequests.find((x) => x.id === requestId);
    if (!r) return { err: 'Refund request not found' };
    if (r.status !== 'requested') return { err: 'This request was already handled.' };
    const b = db.bookings.find((x) => x.id === r.bookingId);
    if (!b) return { err: 'Booking not found' };
    r.handledAt = Date.now();
    if (note) r.note = note.trim().slice(0, 200);
    if (!approve) {
      r.status = 'refused';
      const cu = db.users.find((u) => u.id === b.customerId);
      if (cu) notify(cu.id, 'refund_requested', 'Refund refused', `Your refund request for ${b.ref} was refused${r.note ? `: ${r.note}` : '.'}`);
      record('refund_handled', db.session || 'system', { providerId: b.providerId, bookingId: b.id, meta: { approved: false } });
      persist();
      return { value: r };
    }
    if (b.paymentStatus !== 'mock_paid') {
      return { err: 'This payment can no longer be refunded.' };
    }
    // Same settlement path as a direct refund: label flips, pending payout
    // cancels, the studio is notified.
    if (!this.setPaymentStatus(b.id, 'refunded', undefined, r.reason)) {
      r.status = 'requested';
      r.handledAt = null;
      return { err: 'The payment can no longer be refunded in its current state.' };
    }
    r.status = 'settled';
    const cu = db.users.find((u) => u.id === b.customerId);
    if (cu) notify(cu.id, 'refund_requested', 'Refund approved', `RM ${r.amount.toFixed(2)} for ${b.ref} is on its way back to your payment method.`);
    record('refund_handled', db.session || 'system', { providerId: b.providerId, bookingId: b.id, meta: { approved: true, amount: r.amount } });
    persist();
    return { value: r };
  },
  refundRequestOf(bookingId) {
    const r = db.refundRequests.find((x) => x.bookingId === bookingId);
    if (!r) return undefined;
    const b = db.bookings.find((x) => x.id === bookingId);
    if (b && b.customerId === db.session) return r;
    if (isAdminSession()) return r;
    return undefined;
  },
  refundRequests() {
    if (!isAdminSession()) return [];
    return [...db.refundRequests].sort((a, b) => b.createdAt - a.createdAt);
  },
  async runWeeklyPayoutBatch(at?: number): Promise<Ok<PayoutBatch>> {
    const open = db.payoutBatches.find((x) => x.status === 'open');
    if (open) return { value: open };
    const pending = db.payouts.filter((x) => x.status === 'pending' && !x.batchId);
    if (!pending.length) return { err: 'No pending payouts to sweep.' };
    const { label, cutoffAt } = payoutRunWindow(at ?? Date.now());
    const due = pending.filter((x) => isPayoutDue(x.createdAt, cutoffAt));
    if (!due.length) return { err: "Payouts after the Friday 12:00 pm cut-off will join next week's run." };
    const hasBank = (providerId: string) => db.payoutAccounts.some((a) => a.providerId === providerId);
    const eligible = due.filter((x) => hasBank(x.providerId));
    const blockedProviders = [...new Set(due.filter((x) => !hasBank(x.providerId)).map((x) => x.providerId))];
    blockedProviders.forEach((providerId) => {
      const p = db.profiles.find((pr) => pr.id === providerId);
      if (p) notify(p.userId, 'payout', 'Bank details needed for Friday payout', 'Add your bank account in Banking & payouts before Friday 12:00 pm (MYT) so your cleared earnings can join the 8:00 pm run.');
    });
    if (!eligible.length) {
      persist();
      return { err: 'Pending payouts need bank details before the Friday run.' };
    }
    const batch: PayoutBatch = {
      id: uid('pb'),
      label,
      count: eligible.length,
      totalGross: Math.round(eligible.reduce((a, x) => a + x.gross, 0) * 100) / 100,
      totalFee: Math.round(eligible.reduce((a, x) => a + x.fee, 0) * 100) / 100,
      totalNet: Math.round(eligible.reduce((a, x) => a + x.net, 0) * 100) / 100,
      status: 'open',
      createdAt: Date.now(),
      paidAt: null,
    };
    db.payoutBatches.unshift(batch);
    eligible.forEach((x) => {
      x.batchId = batch.id;
      const p = db.profiles.find((pr) => pr.id === x.providerId);
      if (p) notify(p.userId, 'payout', 'Weekly payout scheduled', `RM ${x.net.toFixed(2)} is in the ${label} — paid out after 8:00 pm Friday.`);
    });
    record('payout_batch_created', db.session || 'system', { meta: { count: batch.count, totalNet: batch.totalNet } });
    persist();
    return { value: batch };
  },
  async confirmPayoutBatch(batchId): Promise<Ok<PayoutBatch>> {
    if (!isAdminSession()) return { err: 'Only a Glamoora admin can confirm payout runs.' };
    const batch = db.payoutBatches.find((x) => x.id === batchId);
    if (!batch) return { err: 'Payout run not found' };
    if (batch.status !== 'open') return { err: 'This payout run was already confirmed.' };
    const lines = db.payouts.filter((x) => x.batchId === batchId && x.status === 'pending');
    if (lines.some((x) => !db.payoutAccounts.some((a) => a.providerId === x.providerId))) {
      return { err: 'Some payouts in this run are missing bank details.' };
    }
    const paidAt = Date.now();
    lines.forEach((x) => {
      x.status = 'paid';
      x.paidAt = paidAt;
    });
    batch.status = 'paid';
    batch.paidAt = paidAt;
    const byProvider = new Map<string, Payout[]>();
    lines.forEach((x) => {
      const list = byProvider.get(x.providerId) || [];
      list.push(x);
      byProvider.set(x.providerId, list);
    });
    for (const [providerId, providerLines] of byProvider) {
      const p = db.profiles.find((pr) => pr.id === providerId);
      if (!p) continue;
      const net = roundMoney(providerLines.reduce((sum, x) => sum + x.net, 0));
      notify(p.userId, 'payout', 'Payout sent', `RM ${net.toFixed(2)} was transferred in the ${batch.label}.`);
      const statementLines = providerLines.map((po) => {
        const booking = db.bookings.find((x) => x.id === po.bookingId);
        const service = booking ? db.services.find((s) => s.id === booking.serviceId) : undefined;
        return {
          bookingId: po.bookingId,
          ref: booking?.ref || '',
          serviceName: service?.name || 'Appointment',
          date: booking?.date || '',
          start: booking?.start || '',
          gross: po.gross,
          fee: po.fee,
          net: po.net,
        };
      }).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.ref.localeCompare(b.ref));
      const payload: PayoutStatementEmailPayload = {
        providerName: p.displayName || p.userId,
        batchId: batch.id,
        batchLabel: batch.label,
        paidAt: new Date(paidAt).toISOString(),
        totalGross: roundMoney(providerLines.reduce((sum, x) => sum + x.gross, 0)),
        totalFee: roundMoney(providerLines.reduce((sum, x) => sum + x.fee, 0)),
        totalNet: net,
        lines: statementLines,
      };
      queueEmail(p.userId, 'payout_statement', payload, {
        dedupeKey: `payout_statement:${batch.id}:${providerId}`,
        scheduledAt: paidAt,
        payoutBatchId: batch.id,
      });
    }
    record('payout_batch_paid', db.session || 'system', { meta: { count: lines.length, totalNet: batch.totalNet } });
    persist();
    return { value: batch };
  },
  payoutBatches() {
    if (!isAdminSession()) return [];
    return [...db.payoutBatches].sort((a, b) => b.createdAt - a.createdAt);
  },

  /* ---------------- reviews ---------------- */
  async addReview(bookingId, rating, comment): Promise<Ok<Review>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    if (b.customerId !== db.session) return { err: 'You can only review your own completed booking.' };
    if (b.status !== 'completed') return { err: 'Only completed bookings can be reviewed' };
    if (db.reviews.some((r) => r.bookingId === bookingId)) return { err: 'You already reviewed this booking' };
    if (!(rating >= 1 && rating <= 5)) return { err: 'Pick a rating from 1 to 5 stars.' };

    const review: Review = {
      id: uid('r'),
      bookingId,
      customerId: b.customerId,
      providerId: b.providerId,
      rating,
      comment: comment.trim().slice(0, 600),
      createdAt: Date.now(),
    };
    db.reviews.push(review);

    // Recompute the average from the full review set so it can never drift.
    const all = db.reviews.filter((r) => r.providerId === b.providerId);
    const p = db.profiles.find((x) => x.id === b.providerId);
    if (p) {
      p.avg = Math.round((all.reduce((sum, r) => sum + r.rating, 0) / all.length) * 10) / 10;
      p.reviewCount = all.length;
    }

    const firstName = db.users.find((u) => u.id === b.customerId)?.name.split(' ')[0] || 'A customer';
    if (p) notify(p.userId, 'review', `New review ★ ${rating}`, `${firstName} left you a ${rating}-star review.`);
    record('review_submitted', b.customerId, { providerId: b.providerId, bookingId, meta: { rating } });
    persist();
    return { value: review };
  },

  /* ---------------- favourites ---------------- */
  toggleFavourite(customerId, providerId) {
    const i = db.favourites.findIndex((f) => f.customerId === customerId && f.providerId === providerId);
    if (i >= 0) {
      db.favourites.splice(i, 1);
      persist();
      return false;
    }
    db.favourites.push({ customerId, providerId, createdAt: Date.now() });
    record('favourite_added', customerId, { providerId });
    persist();
    return true;
  },

  /* ---------------- provider catalogue ---------------- */
  updateProfile(providerId, patch) {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== db.session) return; // owner-only edit
    if (patch.displayName?.trim()) p.displayName = patch.displayName.trim();
    if (patch.bio !== undefined) p.bio = patch.bio;
    if (patch.phone !== undefined) p.phone = patch.phone;
    if (patch.categoryIds?.length) p.categoryIds = patch.categoryIds;
    if (patch.photo !== undefined) p.photo = patch.photo.slice(0, MAX_DOC_CHARS);
    if (patch.addr !== undefined && patch.addr.trim()) p.addr = patch.addr.trim().slice(0, 160);
    if (patch.lat !== undefined) p.lat = patch.lat;
    if (patch.lng !== undefined) p.lng = patch.lng;
    if (patch.radiusKm !== undefined && patch.radiusKm > 0) p.radiusKm = patch.radiusKm;
    if (patch.hasMassageChair !== undefined) p.hasMassageChair = patch.hasMassageChair;
    persist();
  },
  upsertService(svc) {
    if (svc.id) {
      const s = db.services.find((x) => x.id === svc.id);
      if (s) Object.assign(s, { ...svc, ...(svc.photo !== undefined ? { photo: svc.photo.slice(0, MAX_DOC_CHARS) } : {}) });
      persist();
      return;
    }
    const created: Service = {
      id: uid('s'),
      providerId: svc.providerId,
      categoryId: svc.categoryId || 'c1',
      name: svc.name || 'New service',
      desc: svc.desc || '',
      price: svc.price || 0,
      duration: svc.duration || 60,
      locationType: svc.locationType || 'provider',
      active: svc.active ?? true,
      photo: (svc.photo || '').slice(0, MAX_DOC_CHARS),
    };
    db.services.push(created);
    record('service_created', db.profiles.find((p) => p.id === created.providerId)?.userId || 'system', {
      providerId: created.providerId,
      meta: { price: created.price, duration: created.duration },
    });
    persist();
  },
  deleteService(id) {
    const i = db.services.findIndex((s) => s.id === id);
    if (i >= 0) db.services.splice(i, 1);
    db.portfolio.forEach((pf) => {
      if (pf.serviceId === id) pf.serviceId = null;
    });
    persist();
  },
  setServiceActive(id, active) {
    const s = db.services.find((x) => x.id === id);
    if (s) s.active = active;
    persist();
  },
  addPortfolioItem(providerId, serviceId, art, caption, photo = ''): PortfolioItem {
    const item: PortfolioItem = {
      id: uid('pf'),
      providerId,
      serviceId,
      art,
      grad: 'g' + (Math.floor(Math.random() * 6) + 1),
      caption,
      photo: photo.slice(0, MAX_DOC_CHARS),
    };
    db.portfolio.push(item);
    record('portfolio_uploaded', db.profiles.find((p) => p.id === providerId)?.userId || 'system', { providerId });
    persist();
    return item;
  },
  removePortfolioItem(id) {
    const i = db.portfolio.findIndex((x) => x.id === id);
    if (i >= 0) db.portfolio.splice(i, 1);
    persist();
  },

  /* ---------------- availability management ---------------- */
  setAvailability(providerId, day, on, start, end) {
    const ex = db.availability.find((a) => a.providerId === providerId && a.day === day);
    if (on && !ex) {
      db.availability.push({ id: uid('a'), providerId, day, start: start || '10:00', end: end || '18:00', active: true });
      record('availability_created', db.profiles.find((p) => p.id === providerId)?.userId || 'system', { providerId, meta: { day } });
    }
    if (ex) {
      const wasOff = !ex.active;
      ex.active = on;
      if (start) ex.start = start;
      if (end) ex.end = end;
      if (on && wasOff) record('availability_created', db.profiles.find((p) => p.id === providerId)?.userId || 'system', { providerId, meta: { day } });
    }
    persist();
  },
  addBreak(providerId, day, start, end) {
    db.breaks.push({ id: uid('b'), providerId, day, start, end });
    persist();
  },
  removeBreak(id) {
    const i = db.breaks.findIndex((b) => b.id === id);
    if (i >= 0) db.breaks.splice(i, 1);
    persist();
  },
  async addBlocked(providerId, date, start, end, reason): Promise<Ok<never>> {
    if (timeToMin(end) <= timeToMin(start)) return { err: 'End time must be after the start time.' };
    if (conflictsWith(heldRanges(providerId, date), start, end)) {
      return { err: 'That time overlaps an existing booking — it stays reserved.' };
    }
    db.blocked.push({ id: uid('k'), providerId, start: `${date} ${start}`, end: `${date} ${end}`, reason: reason.trim() || 'Blocked' });
    persist();
    return {};
  },
  removeBlocked(id) {
    const i = db.blocked.findIndex((k) => k.id === id);
    if (i >= 0) db.blocked.splice(i, 1);
    persist();
  },

  /* ---------------- trust & verification ---------------- */
  setVerification(providerId, v: Verification) {    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return;
    p.verification = v;
    notify(p.userId, 'verification', v === 'verified' ? 'You are verified ✓' : v === 'suspended' ? 'Account suspended' : 'Verification update', v === 'verified'
      ? 'Glamoora reviewed your studio — the verified badge is now live on your profile.'
      : v === 'suspended'
      ? 'Your studio was suspended by the Glamoora team. Contact support to appeal.'
      : 'Your verification status was updated.');
    persist();
  },
  /* ---------------- identity documents (PRD-03, PRD §7) ---------------- */
  async saveIdentityDoc(providerId, type: IdDocType, front: string, back?: string | null): Promise<Ok<never>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    // Restricted evidence: only the applicant's own signed-in account writes it.
    if (p.userId !== db.session) return { err: 'Only the studio owner can submit identity documents.' };
    if (p.verification === 'suspended') return { err: 'Suspended studios must contact support.' };
    if (p.verification === 'verified') return { err: 'Your identity was already verified.' };
    if (type !== 'ic' && type !== 'passport') return { err: 'Choose MyKad (IC) or passport.' };
    if (!front || front.length > MAX_DOC_CHARS) return { err: 'Upload a smaller image of the document front.' };
    if (type === 'passport' && back && back.trim().length) {
      return { err: 'Passport upload is one page only — do not add a back image.' };
    }
    if (type === 'ic') {
      if (!back || back.length > MAX_DOC_CHARS) return { err: 'Upload both IC sides (front and back).' };
    }

    const doc: IdDoc = {
      providerId,
      type,
      front,
      back: type === 'ic' ? back! : null,
      submittedAt: Date.now(),
    };
    db.idDocs[providerId] = doc;
    record('id_doc_saved', db.session || 'system', { providerId, meta: { docType: type } });
    persist();
    return {};
  },
  removeIdentityDoc(providerId) {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== db.session) return;
    // Keep evidence in place once it is in the queue or a decision exists.
    if (p.verification === 'pending' || p.verification === 'verified') return;
    delete db.idDocs[providerId];
    persist();
  },
  identityDoc(providerId) {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return undefined;
    // Restricted read (PRD §7): the applicant and reviewing admins only.
    if (db.session !== p.userId && db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return undefined;
    }
    return db.idDocs[providerId];
  },
  async requestVerification(providerId): Promise<Ok<never>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.verification === 'verified') return { err: 'You are already verified.' };
    if (p.verification === 'suspended') return { err: 'Suspended studios cannot request verification. Contact support.' };
    if (p.verification === 'pending') return { err: 'Your request is already with the Glamoora team.' };

    // Only a studio that actually looks complete can ask to be reviewed.
    const missing: string[] = [];
    if (!p.displayName.trim()) missing.push('a display name');
    if (p.bio.trim().length < 20) missing.push('a bio (at least 20 characters)');
    if (!p.phone.trim()) missing.push('a phone number');
    if (!p.categoryIds.length) missing.push('at least one category');
    if (!db.services.some((s) => s.providerId === providerId && s.active)) missing.push('at least one active service');
    if (db.availability.filter((a) => a.providerId === providerId && a.active).length < 1) missing.push('your weekly hours');
    const doc = db.idDocs[providerId];
    if (!doc) missing.push('your identity document (MyKad front and back, or one passport page)');
    if (doc && doc.type === 'ic' && !doc.back) missing.push('the back of your IC');
    if (missing.length) return { err: `Add ${missing.join(', ')} first.` };

    p.verification = 'pending';
    db.users
      .filter((u) => u.role === 'admin')
      .forEach((a) => notify(a.id, 'verification_request', 'Verification requested', `${p.displayName} asked to be verified.`));
    notify(p.userId, 'verification', 'Request sent', 'The Glamoora team will review your studio shortly.');
    persist();
    return {};
  },

  /* ---------------- admin ---------------- */
  setCategoryActive(id, active) {
    const c: Category | undefined = db.categories.find((x) => x.id === id);
    if (c) c.active = active;
    persist();
  },

  /* ---------------- v2 at-home marketplace (TDD §4) ---------------- */
  async saveCustomerAddress(customerId, input: NewAddressInput): Promise<Ok<CustomerAddress>> {
    if (db.session !== customerId && db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return { err: 'You can only manage your own addresses.' };
    }
    if (!db.users.some((u) => u.id === customerId)) return { err: 'Customer not found' };
    const label = input.label.trim();
    const line = input.addressLine.trim();
    if (!label) return { err: 'Give the address a label (e.g. Home).' };
    if (!line) return { err: 'Enter the street address.' };

    const address: CustomerAddress = {
      id: uid('addr'),
      customerId,
      label,
      addressLine: line,
      lat: input.lat,
      lng: input.lng,
      instructions: input.instructions.trim().slice(0, 300),
      isDefault: !db.customerAddresses.some((a) => a.customerId === customerId && a.isDefault),
      createdAt: Date.now(),
    };
    db.customerAddresses.push(address);
    record('address_saved', db.session || customerId, { meta: { label } });
    persist();
    return { value: address };
  },
  listCustomerAddresses(customerId) {
    // Private data (ARD-CUST-03): the owner and admins only.
    if (db.session !== customerId && db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return [];
    }
    return db.customerAddresses.filter((a) => a.customerId === customerId);
  },

  async saveApplicationDraft(providerId): Promise<Ok<SpecialistApplication>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== db.session) return { err: 'Only the studio owner can manage the application.' };
    const existing = db.applications
      .filter((a) => a.providerId === providerId)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (existing && existing.status === 'approved') return { err: 'Your application was approved.' };
    if (existing && (existing.status === 'submitted' || existing.status === 'under_review')) {
      return { value: existing }; // frozen while in the queue
    }
    if (existing) {
      // changes_requested / rejected / draft — reopen as a draft.
      existing.status = 'draft';
      existing.updatedAt = Date.now();
      persist();
      return { value: existing };
    }
    const app0: SpecialistApplication = {
      id: uid('app'),
      providerId,
      status: 'draft',
      submittedAt: null,
      reviewedAt: null,
      reviewerId: null,
      decisionReason: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    db.applications.push(app0);
    persist();
    return { value: app0 };
  },
  async submitApplication(applicationId): Promise<Ok<SpecialistApplication>> {
    const a = db.applications.find((x) => x.id === applicationId);
    if (!a) return { err: 'Application not found' };
    const p = db.profiles.find((x) => x.id === a.providerId);
    if (!p || p.userId !== db.session) return { err: 'Only the studio owner can submit the application.' };
    if (a.status === 'submitted' || a.status === 'under_review') return { err: 'Your application is already with the Glamoora team.' };
    if (a.status === 'approved') return { err: 'This application was approved.' };

    // A submit re-checks the same completeness gates as requestVerification
    // (PRD-04): identity evidence and a serviceable profile.
    const missing: string[] = [];
    if (!p.displayName.trim()) missing.push('a display name');
    if (p.bio.trim().length < 20) missing.push('a bio (at least 20 characters)');
    if (!p.phone.trim()) missing.push('a phone number');
    if (!p.categoryIds.length) missing.push('at least one category');
    if (!db.services.some((s) => s.providerId === p.id && s.active)) missing.push('at least one active service');
    if (db.availability.filter((av) => av.providerId === p.id && av.active).length < 1) missing.push('your weekly hours');
    const doc = db.idDocs[p.id];
    if (!doc) missing.push('your identity document (MyKad front and back, or one passport page)');
    if (doc && doc.type === 'ic' && !doc.back) missing.push('the back of your IC');
    if (missing.length) return { err: `Add ${missing.join(', ')} first.` };

    a.status = 'submitted';
    a.submittedAt = Date.now();
    a.updatedAt = Date.now();
    db.users.filter((u) => u.role === 'admin').forEach((adm) =>
      notify(adm.id, 'verification_request', 'Application submitted', `${p.displayName} submitted a specialist application.`)
    );
    notify(p.userId, 'verification', 'Application sent', 'The Glamoora team will review your application shortly.');
    record('application_submitted', db.session || 'system', { providerId: p.id, meta: { applicationId: a.id } });
    persist();
    return { value: a };
  },
  async reviewApplication({ applicationId, decision, reason }: ApplicationReviewInput): Promise<Ok<SpecialistApplication>> {
    if (db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return { err: 'Only a Glamoora admin can review applications.' };
    }
    const a = db.applications.find((x) => x.id === applicationId);
    if (!a) return { err: 'Application not found' };
    const legal: Record<string, ApplicationStatus[]> = {
      submitted: ['under_review', 'approved', 'changes_requested', 'rejected'],
      under_review: ['approved', 'changes_requested', 'rejected'],
    };
    if (!legal[a.status]?.includes(decision)) {
      return { err: `Cannot move a ${a.status.replace('_', ' ')} application to ${decision.replace('_', ' ')}.` };
    }
    a.status = decision;
    a.reviewedAt = Date.now();
    a.reviewerId = db.session;
    a.decisionReason = decision === 'approved' ? '' : reason.trim() || 'No reason recorded';
    a.updatedAt = Date.now();

    const p = db.profiles.find((x) => x.id === a.providerId);
    if (p) {
      if (decision === 'approved') {
        p.verification = 'verified';
        db.credentials
          .filter((c) => c.applicationId === a.id && c.reviewStatus === 'pending')
          .forEach((c) => {
            c.reviewStatus = 'approved';
            c.reviewedAt = Date.now();
          });
        notify(p.userId, 'verification', 'You are verified �œ“', 'Your application was approved �€” the verified badge is live on your profile.');
      } else if (decision === 'changes_requested') {
        notify(p.userId, 'verification', 'Changes requested', a.decisionReason);
      } else if (decision === 'rejected') {
        notify(p.userId, 'verification', 'Application not approved', a.decisionReason);
      } else {
        notify(p.userId, 'verification', 'Application under review', 'A Glamoora admin is reviewing your application.');
      }
    }
    record('application_reviewed', db.session || 'system', { providerId: a.providerId, meta: { decision, applicationId: a.id } });
    persist();
    return { value: a };
  },
  getApplication(providerId) {
    return currentApplication(providerId);
  },

  async saveCredentialEvidence(providerId, input: NewCredentialInput): Promise<Ok<CredentialEvidence>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== db.session) return { err: 'Only the studio owner can attach evidence.' };
    const a = currentApplication(providerId);
    if (!a) return { err: 'Start your application first.' };
    if (!input.type.trim()) return { err: 'Choose the document type.' };
    const files = (Array.isArray(input.files) ? input.files : []).map((f) => f.trim()).filter(Boolean);
    if (!files.length) return { err: 'Upload at least one document scan.' };
    if (files.length > 4) return { err: 'Attach up to 4 scans per certification.' };

    const ev: CredentialEvidence = {
      id: uid('cred'),
      applicationId: a.id,
      type: input.type.trim(),
      issuingAuthority: input.issuingAuthority.trim(),
      referenceNumber: input.referenceNumber.trim(),
      expiresAt: input.expiresAt,
      files,
      reviewStatus: 'pending',
      reviewedAt: null,
      createdAt: Date.now(),
    };
    db.credentials.push(ev);
    if (a.status === 'approved') {
      db.users.filter((u) => u.role === 'admin').forEach((adm) =>
        notify(adm.id, 'verification_request', 'Certification added for check', `${p.displayName} added "${ev.type}" for review.`)
      );
    }
    persist();
    return { value: ev };
  },
  async updateCredentialEvidence(providerId, credentialId, input: NewCredentialInput): Promise<Ok<CredentialEvidence>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== db.session) return { err: 'Only the studio owner can update evidence.' };
    const c = db.credentials.find((x) => x.id === credentialId);
    if (!c) return { err: 'Certification not found.' };
    const a = db.applications.find((x) => x.id === c.applicationId);
    if (!a || a.providerId !== providerId) return { err: 'Certification not found.' };
    if (!input.type.trim()) return { err: 'Choose the document type.' };
    const files = (Array.isArray(input.files) ? input.files : []).map((f) => f.trim()).filter(Boolean);
    if (!files.length) return { err: 'Upload at least one document scan.' };
    if (files.length > 4) return { err: 'Attach up to 4 scans per certification.' };

    const type = input.type.trim();
    const issuingAuthority = input.issuingAuthority.trim();
    const referenceNumber = input.referenceNumber.trim();
    const expiresAt = input.expiresAt || null;
    const same = c.type === type
      && c.issuingAuthority === issuingAuthority
      && c.referenceNumber === referenceNumber
      && (c.expiresAt || null) === expiresAt
      && c.files.length === files.length
      && c.files.every((f, i) => f === files[i]);
    if (same) return { value: c };

    c.type = type;
    c.issuingAuthority = issuingAuthority;
    c.referenceNumber = referenceNumber;
    c.expiresAt = expiresAt;
    c.files = files;
    c.reviewStatus = 'pending';
    c.reviewedAt = null;
    if (a.status === 'approved') {
      db.users.filter((u) => u.role === 'admin').forEach((adm) =>
        notify(adm.id, 'verification_request', 'Certification updated for check', `${p.displayName} updated "${c.type}" for review.`)
      );
    }
    record('credential_updated', db.session || 'system', { providerId, meta: { credentialId: c.id, applicationId: a.id } });
    persist();
    return { value: c };
  },
  async reviewCredential(credentialId, decision): Promise<Ok<CredentialEvidence>> {
    if (db.users.find((u) => u.id === db.session)?.role !== 'admin') {
      return { err: 'Only a Glamoora admin can check certifications.' };
    }
    const c = db.credentials.find((x) => x.id === credentialId);
    if (!c) return { err: 'Certification not found.' };
    if (decision !== 'approved' && decision !== 'rejected') return { err: 'Choose approved or rejected.' };
    const a = db.applications.find((x) => x.id === c.applicationId);
    const p = a ? db.profiles.find((x) => x.id === a.providerId) : undefined;
    c.reviewStatus = decision;
    c.reviewedAt = Date.now();
    if (p) {
      notify(
        p.userId,
        'verification',
        decision === 'approved' ? 'Certification checked' : 'Certification not approved',
        decision === 'approved'
          ? `Your certification "${c.type}" was checked and approved.`
          : `Your certification "${c.type}" was not approved. Update it in Studio.`
      );
      record('credential_reviewed', db.session || 'system', {
        providerId: p.id,
        meta: { credentialId: c.id, decision, applicationId: c.applicationId },
      });
    }
    persist();
    return { value: c };
  },
  listCredentialEvidence(applicationId) {
    // Restricted (ARD-PRO-02): the applicant and reviewing admins only.
    const a = db.applications.find((x) => x.id === applicationId);
    if (!a) return [];
    const p = db.profiles.find((x) => x.id === a.providerId);
    const isOwner = !!p && p.userId === db.session;
    const isAdmin = db.users.find((u) => u.id === db.session)?.role === 'admin';
    if (!isOwner && !isAdmin) return [];
    return db.credentials.filter((c) => c.applicationId === applicationId);
  },

  async saveTravelProfile(providerId, input: NewTravelInput): Promise<Ok<TravelProfile>> {
    const p = db.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== db.session) return { err: 'Only the studio owner can change travel settings.' };
    const ex = db.travelProfiles.find((t) => t.providerId === providerId);
    const next: TravelProfile = {
      providerId,
      mobileEnabled: input.mobileEnabled ?? ex?.mobileEnabled ?? false,
      radiusKm: input.radiusKm ?? ex?.radiusKm ?? 10,
      coverageAreas: input.coverageAreas ?? ex?.coverageAreas ?? [],
      travelBufferMinutes: input.travelBufferMinutes ?? ex?.travelBufferMinutes ?? 30,
      minimumLeadMinutes: input.minimumLeadMinutes ?? ex?.minimumLeadMinutes ?? 120,
      surchargePolicy: input.surchargePolicy !== undefined ? input.surchargePolicy : ex?.surchargePolicy ?? null,
    };
    if (next.mobileEnabled && next.radiusKm <= 0) return { err: 'Set a travel radius above 0 km.' };
    if (next.travelBufferMinutes < 0 || next.travelBufferMinutes > 240) return { err: 'Travel buffer must be 0–240 minutes.' };
    if (next.minimumLeadMinutes < 0) return { err: 'Minimum lead time cannot be negative.' };
    if (ex) Object.assign(ex, next);
    else db.travelProfiles.push(next);
    record('travel_profile_updated', db.session || 'system', { providerId, meta: { mobileEnabled: next.mobileEnabled, radiusKm: next.radiusKm } });
    persist();
    return { value: next };
  },
  getTravelProfile(providerId) {
    return db.travelProfiles.find((t) => t.providerId === providerId);
  },

  async createHomeVisitBooking(input: NewHomeVisitInput): Promise<Ok<Booking>> {
    const s = db.services.find((x) => x.id === input.serviceId);
    if (!s) return { err: 'Service not found' };
    if (!s.active) return { err: 'This service is no longer offered.' };
    if (s.locationType === 'provider') return { err: 'This service is only offered at the studio.' };

    const provider = db.profiles.find((x) => x.id === s.providerId);
    if (!provider) return { err: 'Professional not found' };
    if (provider.verification === 'suspended') return { err: 'This professional is suspended and cannot take bookings.' };

    const tp = db.travelProfiles.find((t) => t.providerId === s.providerId);
    if (!tp || !tp.mobileEnabled) return { err: 'This studio does not offer mobile visits.' };

    const address = db.customerAddresses.find((a) => a.id === input.addressId);
    if (!address || address.customerId !== input.customerId) return { err: 'Pick one of your saved addresses.' };
    const dist = haversine(address.lat, address.lng, provider.lat, provider.lng);
    if (dist > tp.radiusKm) {
      return { err: `This address is ${dist.toFixed(1)} km away — outside the ${tp.radiusKm} km service area.` };
    }

    const dow = parseISO(input.date).getDay();
    const win = availWindow(s.providerId, dow);
    if (!win) return { err: 'That day is closed. Please pick another date.' };

    const buffer = tp.travelBufferMinutes;
    const end = addMin(input.start, s.duration);
    const hold = holdRange(input.start, end, buffer);

    // Minimum lead time (ARD-TRAVEL-02): booking must respect the buffer too.
    if (input.date === todayISO()) {
      const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      if (timeToMin(hold.start) < nowMin + tp.minimumLeadMinutes) {
        return { err: `Book at least ${tp.minimumLeadMinutes} minutes ahead for at-home visits.` };
      }
    }

    // Write-time hold check first: the travel buffer is the source of truth
    // (TDD §5) and deserves its own rejection message.
    const blocked = blockedOn(s.providerId, input.date);
    if (conflictsWith([...heldRanges(s.providerId, input.date), ...blocked], hold.start, hold.end)) {
      return { err: 'The travel window overlaps another appointment or blocked time. Pick an earlier or later slot.' };
    }

    // Re-derive offered slots with hold-aware busy ranges.
    const offered = slotsForDate(win, breaksOf(s.providerId, dow), blockedOn(s.providerId, input.date), busyOn(s.providerId, input.date), s.duration, input.date);
    if (!offered.includes(input.start)) {
      return { err: conflictsWith(heldRanges(s.providerId, input.date), input.start, end)
        ? 'This slot was just taken. Please pick another time.'
        : 'That time is no longer available. Please pick another slot.' };
    }

    // Distance-based travel fee (ARD-TRAVEL-01): free radius then per-km.
    const tc = travelCharge(provider, address.lat, address.lng);
    const priced = pricedFields(s.price, tc.fee, tc.dist);

    const booking: Booking = {
      id: uid('bkg'),
      ref: newRef(),
      customerId: input.customerId,
      providerId: s.providerId,
      serviceId: input.serviceId,
      date: input.date,
      start: input.start,
      end,
      holdStart: hold.start,
      holdEnd: hold.end,
      price: priced.price,
      servicePrice: priced.servicePrice,
      travelFee: priced.travelFee,
      distanceKm: priced.distanceKm || undefined,
      // Only the label travels with the booking row; the exact address
      // snapshot stays in the restricted HomeVisit record (ARD-CUST-03).
      location: address.label + ' (at-home visit)',
      locType: 'customer',
      notes: input.notes,
      status: 'pending',
      payment: 'Pay after service',
      paymentStatus: 'unpaid',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    db.bookings.push(booking);

    const visit: HomeVisit = {
      bookingId: booking.id,
      addressSnapshot: {
        customerId: address.customerId,
        label: address.label,
        addressLine: address.addressLine,
        lat: address.lat,
        lng: address.lng,
        instructions: address.instructions,
      },
      arrivalStart: hold.start,
      arrivalEnd: input.start,
      preparationChecklist: [],
    };
    db.visits.push(visit);

    const customer = db.users.find((u) => u.id === input.customerId);
    const who = customer ? customer.name : 'A customer';
    notify(provider.userId, 'booking_new', 'New at-home booking request', `${who} requested ${s.name} on ${input.date}, arriving between ${hold.start} and ${input.start}.`);
    record('booking_created', input.customerId, { providerId: s.providerId, bookingId: booking.id, meta: { price: priced.price, travelFee: priced.travelFee, homeVisit: true } });
    record('booking_received', provider.userId, { providerId: s.providerId, bookingId: booking.id });
    persist();
    return { value: booking };
  },
  homeVisit(bookingId) {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return undefined;
    const p = db.profiles.find((x) => x.id === b.providerId);
    const isParticipant = b.customerId === db.session || (p && p.userId === db.session);
    const isAdmin = db.users.find((u) => u.id === db.session)?.role === 'admin';
    if (!isParticipant && !isAdmin) return undefined; // address snapshot stays restricted
    return db.visits.find((v) => v.bookingId === bookingId);
  },

  async appendVisitEvent(bookingId, input: NewVisitEventInput): Promise<Ok<VisitEvent>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = db.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== db.session) return { err: 'Only the assigned specialist can post visit updates.' };
    if (b.locType !== 'customer') return { err: 'Visit updates apply to at-home bookings only.' };
    if (b.status !== 'confirmed') return { err: 'Visit updates start once the booking is confirmed.' };
    const types: VisitEventType[] = ['kit_packed', 'on_the_way', 'arrived', 'in_service', 'complete'];
    if (!types.includes(input.type)) return { err: 'Unknown visit update.' };

    // Append-only timeline: events follow the fixed sequence exactly.
    const existing = db.visitEvents
      .filter((e) => e.bookingId === bookingId)
      .sort((x, y) => x.occurredAt - y.occurredAt);
    if (existing.some((e) => e.type === input.type)) {
      return { err: 'This update was already posted.' };
    }
    const order = types.indexOf(input.type);
    const last = existing[existing.length - 1];
    if (last && types.indexOf(last.type) + 1 !== order) {
      return { err: 'Post visit updates in order — the next step is ' + types[(types.indexOf(last.type) + 1) % types.length].replace(/_/g, ' ') + '.' };
    }

    const ev: VisitEvent = {
      id: uid('ve'),
      bookingId,
      type: input.type,
      note: input.note.trim().slice(0, 200),
      actorId: db.session || 'system',
      occurredAt: Date.now(),
    };
    db.visitEvents.push(ev);
    notify(b.customerId, 'visit_event', 'Visit update', `${p.displayName}: ${input.type.replace(/_/g, ' ')}${ev.note ? ' — ' + ev.note : ''}`);
    record('visit_event', db.session || 'system', { providerId: b.providerId, bookingId, meta: { type: input.type } });
    persist();
    return { value: ev };
  },
  listVisitEvents(bookingId) {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return [];
    const p = db.profiles.find((x) => x.id === b.providerId);
    const isParticipant = b.customerId === db.session || (p && p.userId === db.session);
    const isAdmin = db.users.find((u) => u.id === db.session)?.role === 'admin';
    if (!isParticipant && !isAdmin) return [];
    return db.visitEvents
      .filter((e) => e.bookingId === bookingId)
      .sort((x, y) => x.occurredAt - y.occurredAt);
  },
  visitLocation(bookingId) {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return undefined;
    const p = db.profiles.find((x) => x.id === b.providerId);
    const isParticipant = b.customerId === db.session || (p && p.userId === db.session);
    const isAdmin = db.users.find((u) => u.id === db.session)?.role === 'admin';
    if (!isParticipant && !isAdmin) return undefined;
    if (!trackingOpen(b)) return undefined;
    const loc = db.visitLocations.find((l) => l.bookingId === bookingId);
    if (!loc || !locationFresh(loc.updatedAt)) return undefined;
    return loc;
  },
  async shareVisitLocation(bookingId, lat, lng): Promise<Ok<VisitLocation>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = db.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== db.session) return { err: 'Only the assigned specialist can share their location.' };
    if (b.locType !== 'customer') return { err: 'Live location applies to at-home bookings only.' };
    if (b.status !== 'confirmed') return { err: 'Live location sharing starts once the booking is confirmed.' };
    if (!trackingOpen(b)) {
      return { err: 'Live location sharing opens one hour before the visit and ends when it finishes.' };
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      return { err: 'A valid location is required.' };
    }
    const point = approxCoords(lat, lng);
    const existing = db.visitLocations.find((l) => l.bookingId === bookingId);
    const loc: VisitLocation = {
      bookingId,
      providerId: b.providerId,
      lat: point.lat,
      lng: point.lng,
      updatedAt: Date.now(),
    };
    if (existing) Object.assign(existing, loc);
    else db.visitLocations.push(loc);
    if (!existing) {
      notify(b.customerId, 'visit_tracking', 'Live location shared', `${p.displayName} is sharing their approximate location for your visit.`);
    }
    persist();
    return { value: loc };
  },
  async stopVisitLocation(bookingId): Promise<Ok<never>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = db.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== db.session) return { err: 'Only the assigned specialist can stop sharing their location.' };
    db.visitLocations = db.visitLocations.filter((l) => l.bookingId !== bookingId);
    persist();
    return {};
  },

  async savePreparationItems(bookingId, items: NewPrepItemInput[]): Promise<Ok<never>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = db.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== db.session) return { err: 'Only the assigned specialist can set preparation items.' };
    if (b.locType !== 'customer') return { err: 'Preparation items apply to at-home bookings.' };
    const visit = db.visits.find((v) => v.bookingId === bookingId);
    if (!visit) return { err: 'Visit record not found' };
    const cleaned = items
      .map((i) => ({ label: i.label.trim(), hint: i.hint.trim().slice(0, 160) }))
      .filter((i) => i.label);
    if (!cleaned.length) return { err: 'Add at least one preparation item.' };
    visit.preparationChecklist = cleaned.map((i) => ({ id: uid('prep'), label: i.label, hint: i.hint, done: false }));
    persist();
    return {};
  },
  async togglePreparationItem(bookingId, itemId): Promise<Ok<PrepItem>> {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    if (b.customerId !== db.session) return { err: 'Only the customer can tick off preparation items.' };
    const visit = db.visits.find((v) => v.bookingId === bookingId);
    if (!visit) return { err: 'Visit record not found' };
    const item = visit.preparationChecklist.find((i) => i.id === itemId);
    if (!item) return { err: 'Preparation item not found' };
    // Customer-controlled convenience only — booking/payment state untouched.
    item.done = !item.done;
    persist();
    return { value: item };
  },

  /* ---------------- analytics ---------------- */
  track(input: TrackInput): AnalyticsEvent {
    const actorId = input.actorId || db.session || 'system';
    const actor = db.users.find((u) => u.id === actorId);
    const ev: AnalyticsEvent = {
      id: uid('ev'),
      name: input.name,
      actorId,
      role: actor ? actor.role : 'system',
      providerId: input.providerId,
      bookingId: input.bookingId,
      meta: input.meta,
      createdAt: Date.now(),
    };
    db.events.unshift(ev);
    if (db.events.length > 2000) db.events.length = 2000;
    persist();
    return ev;
  },
  events() {
    return db.events;
  },

  /* ---------------- moderation ---------------- */
  async fileReport(input: NewReportInput): Promise<Ok<Report>> {
    const reason = input.reason.trim();
    if (!reason) return { err: 'Choose a reason for the report.' };
    const providerId = resolveProviderId(input.targetType, input.targetId);
    if (!providerId) return { err: 'That content no longer exists.' };
    const dup = db.reports.find(
      (r) => r.reporterId === input.reporterId && r.targetType === input.targetType && r.targetId === input.targetId && r.status === 'open'
    );
    if (dup) return { err: 'You already reported this — our team is on it.' };

    const report: Report = {
      id: uid('rep'),
      reporterId: input.reporterId,
      targetType: input.targetType,
      targetId: input.targetId,
      providerId,
      reason,
      detail: (input.detail || '').trim().slice(0, 500),
      status: 'open',
      resolution: '',
      createdAt: Date.now(),
      resolvedAt: null,
    };
    db.reports.unshift(report);
    db.users
      .filter((u) => u.role === 'admin')
      .forEach((a) => notify(a.id, 'report', 'New report', `${reason} — ${db.profiles.find((p) => p.id === providerId)?.displayName || 'a studio'}`));
    record('report_filed', input.reporterId, { providerId });
    persist();
    return { value: report };
  },

  async resolveReport(reportId, resolution, action: ReportAction, status: ReportStatus = 'resolved'): Promise<Ok<never>> {
    const r = db.reports.find((x) => x.id === reportId);
    if (!r) return { err: 'Report not found' };
    if (r.status !== 'open') return { err: 'That report is already closed.' };

    if (action === 'remove_content') {
      if (r.targetType === 'portfolio') {
        const i = db.portfolio.findIndex((x) => x.id === r.targetId);
        if (i >= 0) db.portfolio.splice(i, 1);
      } else if (r.targetType === 'review') {
        const i = db.reviews.findIndex((x) => x.id === r.targetId);
        if (i >= 0) {
          const removed = db.reviews[i];
          db.reviews.splice(i, 1);
          const all = db.reviews.filter((x) => x.providerId === removed.providerId);
          const p = db.profiles.find((x) => x.id === removed.providerId);
          if (p) {
            p.avg = all.length ? Math.round((all.reduce((s, x) => s + x.rating, 0) / all.length) * 10) / 10 : 0;
            p.reviewCount = all.length;
          }
        }
      }
    }
    if (action === 'suspend_provider' || action === 'reinstate_provider') {
      const p = db.profiles.find((x) => x.id === r.providerId);
      if (p) {
        p.verification = action === 'suspend_provider' ? 'suspended' : 'unverified';
        notify(p.userId, action === 'suspend_provider' ? 'suspended' : 'verification', action === 'suspend_provider' ? 'Studio suspended' : 'Studio reinstated', action === 'suspend_provider'
          ? 'Your studio was suspended following a moderation review.'
          : 'Your studio is live on Glamoora again.');
      }
    }

    r.status = status;
    r.resolution = resolution.trim() || (action === 'none' ? 'No action needed' : 'Action taken');
    r.resolvedAt = Date.now();
    const provider = db.profiles.find((x) => x.id === r.providerId);
    if (provider) notify(provider.userId, 'report', 'A report about your studio was closed', r.resolution);
    record('report_resolved', db.session || 'system', { providerId: r.providerId });
    persist();
    return {};
  },
  reports() {
    return db.reports;
  },
};

/* Re-exported for the rare caller that needs the raw row types. */
export type { DB, User, ProviderProfile, Service, Booking, Review, Report };
