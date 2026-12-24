/**
 * supabaseRepository — the hosted implementation of `Repository`.
 *
 * Shape: hydrate a synchronous in-memory cache in `init()` (and again after
 * every sign-in, when private rows become readable), keep it fresh with
 * Supabase Realtime, and write through to Postgres — rule-bearing writes
 * through the SECURITY DEFINER RPCs in `backend/supabase/migrations`, simple
 * CRUD directly to tables under owner-only RLS. The server's error strings
 * match the demo's, so screens show identical messages.
 *
 * Two write styles, matching how the screens consume them:
 *  - Value-returning writes (new bookings, reviews, applications…) are
 *    `async` — the authoritative server-generated id is awaited and returned.
 *  - Void/boolean writes (status changes, profile edits, catalogue CRUD…)
 *    stay synchronous: they validate against the same rules locally, mutate
 *    the cache immediately (so the screen's `bump()` shows the change), then
 *    fire the write; a failed write re-hydrates to the server truth.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import {
  conflictsWith,
  holdRange,
  holdsSlot,
  slotsForDate,
  type BusyRange,
  type TimeRange,
  type Window,
} from '../domain/slots';
import { travelFeeFor } from '../domain/metrics';
import { approxCoords, locationFresh, trackingOpen } from '../domain/tracking';
import type {
  AnalyticsEvent,
  Booking,
  BookingStatus,
  CredentialEvidence,
  CustomerAddress,
  DB,
  HomeVisit,
  IdDoc,
  PaymentStatus,
  Payout,
  PayoutAccount,
  PayoutBatch,
  PortfolioItem,
  RefundRequest,
  PrepItem,
  ProviderProfile,
  Report,
  Review,
  Service,
  SpecialistApplication,
  TravelProfile,
  User,
  Verification,
  VisitEvent,
  VisitLocation,
} from '../types';
import { addMin, parseISO, timeToMin, todayISO } from '../utils';
import { passwordProblem } from './password';
import { secureStorage } from './secureStore';
import type {
  ApplicationReviewInput,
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
  Repository,
  SignUpInput,
  TrackInput,
} from './repository';

/* ================= backend config ================= */

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

/** Photo/doc uploads are capped like the local backend's data-URI store. */
const MAX_DOC_CHARS = 600_000;

/* ================= row mapping ================= */

type Row = Record<string, unknown>;

const toMs = (v: unknown): number => (v ? new Date(String(v)).getTime() : 0);
const toHHMM = (v: unknown): string | null => (v ? String(v).slice(0, 5) : null);
const toStr = (v: unknown): string => (v == null ? '' : String(v));
const toNum = (v: unknown): number => (v == null ? 0 : Number(v));
const uuid = (): string => {
  const hex = () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
};
const uid = (prefix: string): string => `${prefix}_${uuid()}`;

function mapProfile(r: Row): ProviderProfile {
  return {
    id: toStr(r.id),
    userId: toStr(r.id),
    displayName: toStr(r.display_name),
    bio: toStr(r.bio),
    addr: toStr(r.addr),
    lat: toNum(r.lat),
    lng: toNum(r.lng),
    radiusKm: toNum(r.radius_km),
    verification: toStr(r.verification) as Verification,
    avg: toNum(r.avg),
    reviewCount: toNum(r.review_count),
    categoryIds: (r.category_ids as string[]) || [],
    phone: toStr(r.phone),
    photo: toStr(r.photo),
    hasMassageChair: !!r.has_massage_chair,
  };
}

function mapService(r: Row): Service {
  return {
    id: toStr(r.id),
    providerId: toStr(r.provider_id),
    categoryId: toStr(r.category_id),
    name: toStr(r.name),
    desc: toStr(r.description),
    price: toNum(r.price),
    duration: toNum(r.duration),
    locationType: toStr(r.location_type) as Service['locationType'],
    active: !!r.active,
    photo: toStr(r.photo),
  };
}

function mapPortfolio(r: Row): PortfolioItem {
  return {
    id: toStr(r.id),
    providerId: toStr(r.provider_id),
    serviceId: r.service_id ? toStr(r.service_id) : null,
    art: toStr(r.art),
    grad: toStr(r.grad),
    caption: toStr(r.caption),
    photo: toStr(r.photo),
  };
}

function mapBooking(r: Row): Booking {
  return {
    id: toStr(r.id),
    ref: toStr(r.ref),
    customerId: toStr(r.customer_id),
    providerId: toStr(r.provider_id),
    serviceId: toStr(r.service_id),
    date: toStr(r.booking_date),
    start: toHHMM(r.start_time),
    end: toHHMM(r.end_time),
    price: toNum(r.price),
    servicePrice: r.service_price == null ? undefined : toNum(r.service_price),
    travelFee: r.travel_fee == null ? 0 : toNum(r.travel_fee),
    distanceKm: r.distance_km == null ? undefined : toNum(r.distance_km),
    holdStart: toHHMM(r.hold_start),
    holdEnd: toHHMM(r.hold_end),
    location: toStr(r.location),
    locType: toStr(r.loc_type) as Booking['locType'],
    notes: toStr(r.notes),
    parkingInstructions: toStr(r.parking_instructions),
    status: toStr(r.status) as Booking['status'],
    payment: toStr(r.payment),
    paymentStatus: toStr(r.payment_status) as PaymentStatus,
    cancellationFee: r.cancellation_fee == null ? undefined : toNum(r.cancellation_fee),
    createdAt: toMs(r.created_at),
    updatedAt: toMs(r.updated_at),
  };
}

function mapReview(r: Row): Review {
  return {
    id: toStr(r.id),
    bookingId: toStr(r.booking_id),
    customerId: toStr(r.customer_id),
    providerId: toStr(r.provider_id),
    rating: toNum(r.rating),
    comment: toStr(r.comment),
    createdAt: toMs(r.created_at),
  };
}

function mapReport(r: Row): Report {
  return {
    id: toStr(r.id),
    reporterId: toStr(r.reporter_id),
    targetType: toStr(r.target_type) as Report['targetType'],
    targetId: toStr(r.target_id),
    providerId: toStr(r.provider_id),
    reason: toStr(r.reason),
    detail: toStr(r.detail),
    status: toStr(r.status) as Report['status'],
    resolution: toStr(r.resolution),
    createdAt: toMs(r.created_at),
    resolvedAt: r.resolved_at ? toMs(r.resolved_at) : null,
  };
}

function mapIdDoc(r: Row): IdDoc {
  return {
    providerId: toStr(r.provider_id),
    type: toStr(r.type) as IdDoc['type'],
    front: toStr(r.front),
    back: r.back == null ? null : toStr(r.back),
    submittedAt: toMs(r.submitted_at),
  };
}

function mapApplication(r: Row): SpecialistApplication {
  return {
    id: toStr(r.id),
    providerId: toStr(r.provider_id),
    status: toStr(r.status) as SpecialistApplication['status'],
    submittedAt: r.submitted_at ? toMs(r.submitted_at) : null,
    reviewedAt: r.reviewed_at ? toMs(r.reviewed_at) : null,
    reviewerId: r.reviewer_id ? toStr(r.reviewer_id) : null,
    decisionReason: toStr(r.decision_reason),
    createdAt: toMs(r.created_at),
    updatedAt: toMs(r.updated_at),
  };
}

function mapCredential(r: Row): CredentialEvidence {
  return {
    id: toStr(r.id),
    applicationId: toStr(r.application_id),
    type: toStr(r.type),
    issuingAuthority: toStr(r.issuing_authority),
    referenceNumber: toStr(r.reference_number),
    expiresAt: r.expires_at ? toStr(r.expires_at).slice(0, 10) : null,
    files: (r.files as string[]) || [],
    reviewStatus: toStr(r.review_status) as CredentialEvidence['reviewStatus'],
    reviewedAt: r.reviewed_at ? toMs(r.reviewed_at) : null,
    createdAt: toMs(r.created_at),
  };
}

function mapTravel(r: Row): TravelProfile {
  const free = r.surcharge_free_km;
  const rate = r.surcharge_per_km;
  return {
    providerId: toStr(r.provider_id),
    mobileEnabled: !!r.mobile_enabled,
    radiusKm: toNum(r.radius_km),
    coverageAreas: (r.coverage_areas as string[]) || [],
    travelBufferMinutes: toNum(r.travel_buffer_minutes),
    minimumLeadMinutes: toNum(r.minimum_lead_minutes),
    surchargePolicy: free != null && rate != null ? { freeKm: toNum(free), perKmRate: toNum(rate) } : null,
  };
}

function mapAddress(r: Row): CustomerAddress {
  return {
    id: toStr(r.id),
    customerId: toStr(r.customer_id),
    label: toStr(r.label),
    addressLine: toStr(r.address_line),
    lat: toNum(r.lat),
    lng: toNum(r.lng),
    instructions: toStr(r.instructions),
    isDefault: !!r.is_default,
    createdAt: toMs(r.created_at),
  };
}

function mapVisit(r: Row): HomeVisit {
  return {
    bookingId: toStr(r.booking_id),
    addressSnapshot: {
      customerId: toStr(r.addr_customer),
      label: toStr(r.addr_label),
      addressLine: toStr(r.addr_line),
      lat: toNum(r.addr_lat),
      lng: toNum(r.addr_lng),
      instructions: toStr(r.addr_notes),
    },
    arrivalStart: toHHMM(r.arrival_start),
    arrivalEnd: toHHMM(r.arrival_end),
    preparationChecklist: ((r.prep_items as Row[]) || []).map(
      (p): PrepItem => ({ id: toStr(p.id), label: toStr(p.label), hint: toStr(p.hint), done: !!p.done })
    ),
  };
}

function mapVisitEvent(r: Row): VisitEvent {
  return {
    id: toStr(r.id),
    bookingId: toStr(r.booking_id),
    type: toStr(r.type) as VisitEvent['type'],
    note: toStr(r.note),
    actorId: toStr(r.actor_id),
    occurredAt: toMs(r.occurred_at),
  };
}

function mapVisitLocation(r: Row): VisitLocation {
  return {
    bookingId: toStr(r.booking_id),
    providerId: toStr(r.provider_id),
    lat: toNum(r.lat),
    lng: toNum(r.lng),
    updatedAt: toMs(r.updated_at),
  };
}

function mapPayout(r: Row): Payout {
  return {
    id: toStr(r.id),
    bookingId: toStr(r.booking_id),
    providerId: toStr(r.provider_id),
    gross: toNum(r.gross),
    fee: toNum(r.fee),
    net: toNum(r.net),
    status: toStr(r.status) as Payout['status'],
    batchId: r.batch_id == null ? null : toStr(r.batch_id),
    createdAt: toMs(r.created_at),
    paidAt: r.paid_at ? toMs(r.paid_at) : null,
  };
}

function mapPayoutBatch(r: Row): PayoutBatch {
  return {
    id: toStr(r.id),
    label: toStr(r.label),
    count: toNum(r.count),
    totalGross: toNum(r.total_gross),
    totalFee: toNum(r.total_fee),
    totalNet: toNum(r.total_net),
    status: toStr(r.status) as PayoutBatch['status'],
    createdAt: toMs(r.created_at),
    paidAt: r.paid_at ? toMs(r.paid_at) : null,
  };
}

function mapRefundRequest(r: Row): RefundRequest {
  return {
    id: toStr(r.id),
    bookingId: toStr(r.booking_id),
    customerId: toStr(r.customer_id),
    providerId: toStr(r.provider_id),
    reason: toStr(r.reason),
    status: toStr(r.status) as RefundRequest['status'],
    amount: toNum(r.amount),
    note: r.note == null ? undefined : toStr(r.note),
    createdAt: toMs(r.created_at),
    handledAt: r.handled_at ? toMs(r.handled_at) : null,
  };
}

function mapPayoutAccount(r: Row): PayoutAccount {
  return {
    providerId: toStr(r.provider_id),
    bankName: toStr(r.bank_name),
    accountNumber: toStr(r.account_number),
    accountHolderName: toStr(r.account_holder_name),
    updatedAt: toMs(r.updated_at),
  };
}

/* ================= state ================= */

function blankDb(): DB {
  return {
    v: 1,
    session: null,
    categories: [],
    users: [],
    profiles: [],
    services: [],
    portfolio: [],
    availability: [],
    breaks: [],
    blocked: [],
    bookings: [],
    reviews: [],
    favourites: [],
    notifs: [],
    events: [],
    reports: [],
    idDocs: {},
    applications: [],
    credentials: [],
    travelProfiles: [],
    customerAddresses: [],
    visits: [],
    visitEvents: [],
    visitLocations: [],
    payoutAccounts: [],
    payouts: [],
    payoutBatches: [],
    refundRequests: [],
    emails: [],
  };
}

let client: SupabaseClient | null = null;
let cache: DB = blankDb();
let ready = false;
/** Auth uid of the signed-in account; null = anonymous browse. */
let authUid: string | null = null;

/* ================= slot helpers (over the cache) ================= */

function availWindow(providerId: string, day: number): Window | undefined {
  const list = cache.availability.filter((a) => a.providerId === providerId && a.active && a.day === day);
  if (!list.length) return undefined;
  list.sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
  return { start: list[0].start, end: list[0].end };
}
function breaksOf(providerId: string, day: number): TimeRange[] {
  return cache.breaks.filter((b) => b.providerId === providerId && b.day === day);
}
function blockedOn(providerId: string, date: string): TimeRange[] {
  return cache.blocked
    .filter((b) => b.providerId === providerId && b.start.slice(0, 10) === date)
    .map((b) => ({ start: b.start.slice(11, 16), end: b.end.slice(11, 16) }));
}
function busyOn(providerId: string, date: string): BusyRange[] {
  return cache.bookings
    .filter((b) => b.providerId === providerId && b.date === date && holdsSlot(b.status) && b.start && b.end)
    .map((b) => ({ s: timeToMin(b.holdStart || b.start!), e: timeToMin(b.holdEnd || b.end!) }));
}
function heldRanges(providerId: string, date: string): TimeRange[] {
  return cache.bookings
    .filter((b) => b.providerId === providerId && b.date === date && holdsSlot(b.status) && b.start && b.end)
    .map((b) => ({ start: b.holdStart || b.start!, end: b.holdEnd || b.end! }));
}
function isAdmin(): boolean {
  return cache.users.find((u) => u.id === authUid)?.role === 'admin';
}
function isAdminId(id: string): boolean {
  return cache.users.find((u) => u.id === id)?.role === 'admin';
}
function applyReviewStats(providerId: string): void {
  const all = cache.reviews.filter((r) => r.providerId === providerId);
  const p = cache.profiles.find((x) => x.id === providerId);
  if (p) {
    p.avg = all.length ? Math.round((all.reduce((s, r) => s + r.rating, 0) / all.length) * 10) / 10 : 0;
    p.reviewCount = all.length;
  }
}
/** Distance-based travel charge from the provider's base (mirrors local.ts). */
function travelCharge(provider: ProviderProfile, visitLat: number, visitLng: number): number {
  const R = 6371;
  const dLat = ((visitLat - provider.lat) * Math.PI) / 180;
  const dLng = ((visitLng - provider.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((provider.lat * Math.PI) / 180) * Math.cos((visitLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  const dist = 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  const tp = cache.travelProfiles.find((t) => t.providerId === provider.id);
  return travelFeeFor(dist, tp?.surchargePolicy ?? null);
}

/* ================= hydration & write-through plumbing ================= */

async function pull(): Promise<void> {
  const c = client;
  if (!c) return;
  const sel = (table: string) => c.from(table).select();
  const [
    cats, profs, dir, svcs, port, avail, brks, blocked, books, revs, authors, favs,
    nots, events, reports, tps, apps, creds, docs, addrs, visits, vevs, vloc, payouts, paccts,
    pbatches, rreqs,
  ] = await Promise.all([
    sel('categories'), sel('profiles'), sel('provider_directory'), sel('services'), sel('portfolio'),
    sel('availability'), sel('breaks'), sel('blocked_slots'), sel('bookings'),
    sel('reviews'), sel('review_authors'), sel('favourites'), sel('notifs'), sel('analytics_events'),
    sel('reports'), sel('travel_profiles'), sel('applications'), sel('credentials'),
    sel('id_docs'), sel('customer_addresses'), sel('home_visits'), sel('visit_events'),
    sel('visit_locations'), sel('payouts'), sel('payout_accounts'),
    sel('payout_batches'), sel('refund_requests'),
  ]);
  const rows = (res: { data: unknown }): Row[] => ((res.data as Row[]) || []);

  let selfEmail = '';
  if (authUid) {
    const { data } = await c.auth.getUser();
    selfEmail = data.user?.email || '';
  }

  const profRows = rows(profs);
  const dirRows = rows(dir);
  const authorRows = rows(authors);

  // Profiles are readable only by self, admins and booking counterparts, so
  // public provider cards come from provider_directory and reviewer names from
  // review_authors. RLS rows merge on top to restore the owner/counterpart
  // private columns (phone).
  const profileMap = new Map<string, ProviderProfile>();
  for (const r of dirRows) profileMap.set(toStr(r.id), mapProfile(r));
  const isAdmin = profRows.some((r) => toStr(r.id) === authUid && toStr(r.role) === 'admin');
  for (const r of profRows) {
    if (toStr(r.role) !== 'provider') continue;
    // provider_directory carries the public (district/Taman + state) address.
    // Only the provider's own row or an admin may restore the full base address.
    if (toStr(r.id) !== authUid && !isAdmin) continue;
    profileMap.set(toStr(r.id), mapProfile(r));
  }
  const profiles = Array.from(profileMap.values());

  const toUser = (r: Row): User => ({
    id: toStr(r.id),
    role: toStr(r.role) as User['role'],
    email: toStr(r.id) === authUid ? selfEmail : '',
    password: '',
    name: toStr(r.name) || mapProfile(r).displayName,
    phone: toStr(r.phone),
    area: toStr(r.area),
    lat: toNum(r.lat),
    lng: toNum(r.lng),
    createdAt: toMs(r.created_at),
  });
  const userMap = new Map<string, User>();
  for (const r of dirRows) userMap.set(toStr(r.id), toUser(r));
  for (const r of authorRows) {
    const id = toStr(r.customer_id);
    const existing = userMap.get(id);
    userMap.set(id, {
      ...(existing ?? {
        id,
        role: 'customer' as User['role'],
        email: '',
        password: '',
        name: '',
        phone: '',
        area: '',
        lat: 0,
        lng: 0,
        createdAt: 0,
      }),
      name: existing?.name || toStr(r.name),
    });
  }
  for (const r of profRows) userMap.set(toStr(r.id), toUser(r));
  const users = Array.from(userMap.values());

  cache = {
    v: 1,
    session: authUid,
    categories: rows(cats).map((r) => ({
      id: toStr(r.id), name: toStr(r.name), desc: toStr(r.description), icon: toStr(r.icon), active: !!r.active,
    })),
    users,
    profiles,
    services: rows(svcs).map(mapService),
    portfolio: rows(port).map(mapPortfolio),
    availability: rows(avail).map((r) => ({
      id: toStr(r.id), providerId: toStr(r.provider_id), day: toNum(r.day),
      start: toHHMM(r.start_time)!, end: toHHMM(r.end_time)!, active: !!r.active,
    })),
    breaks: rows(brks).map((r) => ({
      id: toStr(r.id), providerId: toStr(r.provider_id), day: toNum(r.day),
      start: toHHMM(r.start_time)!, end: toHHMM(r.end_time)!,
    })),
    blocked: rows(blocked).map((r) => ({
      id: toStr(r.id), providerId: toStr(r.provider_id),
      start: `${toStr(r.block_date)} ${toHHMM(r.start_time)}`,
      end: `${toStr(r.block_date)} ${toHHMM(r.end_time)}`,
      reason: toStr(r.reason),
    })),
    bookings: rows(books).map(mapBooking),
    reviews: rows(revs).map(mapReview),
    favourites: rows(favs).map((r) => ({
      customerId: toStr(r.customer_id), providerId: toStr(r.provider_id), createdAt: toMs(r.created_at),
    })),
    notifs: rows(nots)
      .map((r) => ({
        id: toStr(r.id), userId: toStr(r.user_id), type: toStr(r.type), title: toStr(r.title),
        msg: toStr(r.msg), read: !!r.read, createdAt: toMs(r.created_at),
      }))
      .sort((a, b) => b.createdAt - a.createdAt),
    events: rows(events)
      .map((r) => ({
        id: toStr(r.id),
        name: toStr(r.name) as AnalyticsEvent['name'],
        actorId: toStr(r.actor_id),
        role: (toStr(r.role) || 'system') as AnalyticsEvent['role'],
        providerId: r.provider_id ? toStr(r.provider_id) : undefined,
        bookingId: r.booking_id ? toStr(r.booking_id) : undefined,
        meta: (r.meta as AnalyticsEvent['meta']) ?? undefined,
        createdAt: toMs(r.created_at),
      }))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 2000),
    reports: rows(reports).map(mapReport),
    idDocs: Object.fromEntries(rows(docs).map((r) => [toStr(r.provider_id), mapIdDoc(r)])),
    applications: rows(apps).map(mapApplication),
    credentials: rows(creds).map(mapCredential),
    travelProfiles: rows(tps).map(mapTravel),
    customerAddresses: rows(addrs).map(mapAddress),
    visits: rows(visits).map(mapVisit),
    visitEvents: rows(vevs).map(mapVisitEvent),
    visitLocations: rows(vloc).map(mapVisitLocation),
    payoutAccounts: rows(paccts).map(mapPayoutAccount),
    payouts: rows(payouts).map(mapPayout),
    payoutBatches: rows(pbatches).map(mapPayoutBatch).sort((a, b) => b.createdAt - a.createdAt),
    refundRequests: rows(rreqs).map(mapRefundRequest).sort((a, b) => b.createdAt - a.createdAt),
    emails: [],
  };
}

async function rpc<T = Row>(fn: string, args: Row): Promise<{ data: T | null; err: string | null }> {
  const { data, error } = await client!.rpc(fn, args);
  if (error) return { data: null, err: error.message };
  return { data: (data as T) ?? null, err: null };
}

/** Fire-and-forget table write; a failure re-hydrates to the server truth. */
function fireTable(table: string, op: () => PromiseLike<{ error: { message: string } | null }>): void {
  void Promise.resolve()
    .then(op)
    .then((r) => {
      if (r?.error) {
        console.warn(`[glamoora] ${table} write failed: ${r.error.message}`);
        return pull();
      }
    })
    .catch(() => pull());
}

/** Fire-and-forget RPC; a failure re-hydrates to the server truth. */
function fireRpc(fn: string, args: Row): void {
  void rpc(fn, args)
    .then((r) => {
      if (r.err) {
        console.warn(`[glamoora] ${fn} failed: ${r.err}`);
        return pull();
      }
    })
    .catch(() => pull());
}

/** Client-side analytics write-through (server records its own for rule writes). */
function record(name: AnalyticsEvent['name'], extra: { providerId?: string; bookingId?: string; meta?: Row } = {}): void {
  cache.events.unshift({
    id: uid('ev'),
    name,
    actorId: authUid || 'system',
    role: authUid ? (isAdminId(authUid) ? 'admin' : cache.users.find((u) => u.id === authUid)?.role || 'customer') : 'system',
    providerId: extra.providerId,
    bookingId: extra.bookingId,
    meta: extra.meta as AnalyticsEvent['meta'],
    createdAt: Date.now(),
  });
  if (cache.events.length > 2000) cache.events.length = 2000;
  fireRpc('record_event', {
    p_name: name,
    p_actor: authUid || 'system',
    p_provider: extra.providerId ?? null,
    p_booking: extra.bookingId ?? null,
    p_meta: extra.meta ?? null,
  });
}

/* ================= OAuth helpers ================= */

/** Turn provider/callback failures into the short strings the UI shows. */
function oauthError(message: string): string {
  if (/provider is not enabled|unsupported provider|validation_failed/i.test(message)) {
    return 'Google sign-in is not enabled for this project yet.';
  }
  if (/popup|window\.open|blocked/i.test(message)) {
    return 'Your browser blocked the Google sign-in window. Allow popups and try again.';
  }
  if (/verifier|authorization code|missing.*code/i.test(message)) {
    return 'Google sign-in could not be completed. Please try again.';
  }
  return message;
}

/** Read the PKCE `code` from the deep-link URL the browser hands back. */
function authCodeFrom(url: string): string | null {
  try {
    const code = Linking.parse(url).queryParams?.code;
    if (typeof code === 'string' && code) return code;
  } catch {
    /* fall through to the regex */
  }
  const m = /[?&]code=([^&#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
}

/* ================= rule tables (client mirror of local.ts) ================= */

const TRANSITIONS: Record<BookingAction, [BookingStatus, BookingStatus]> = {
  accept: ['pending', 'confirmed'],
  reject: ['pending', 'rejected'],
  cancel: ['pending', 'cancelled'],
  complete: ['confirmed', 'completed'],
  noshow: ['confirmed', 'no_show'],
};
const ADMIN_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  pending: ['confirmed', 'rejected', 'cancelled', 'completed', 'no_show'],
  confirmed: ['rejected', 'cancelled', 'completed', 'no_show'],
  rejected: ['cancelled'],
  cancelled: [],
  completed: ['no_show', 'cancelled'],
  no_show: ['cancelled'],
};
const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  unpaid: ['mock_paid'],
  mock_paid: ['refunded'],
  refunded: [],
};

/* ================= the repository ================= */

export const supabaseRepository: Repository = {
  async init() {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY');
    }
    if (!client) {
      client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth:
          Platform.OS === 'web'
            ? { flowType: 'pkce' }
            : { storage: secureStorage, persistSession: true, autoRefreshToken: true, flowType: 'pkce' },
      });
      client.auth.onAuthStateChange((_event, session) => {
        const uid2 = session?.user?.id ?? null;
        if (uid2 !== authUid) {
          authUid = uid2;
          void pull();
        }
      });
      client
        .channel('glamoora-cache')
        .on('postgres_changes', { event: '*', schema: 'public' }, () => {
          void pull();
        })
        .subscribe();
    }
    const { data } = await client.auth.getSession();
    authUid = data.session?.user?.id ?? null;
    await pull();
    ready = true;
  },
  async save() {
    /* writes are immediate; nothing to flush */
  },
  async reset() {
    await pull();
  },
  isReady() {
    return ready;
  },
  snapshot() {
    return cache;
  },

  /* ---------------- session ---------------- */
  me() {
    return cache.users.find((u) => u.id === authUid) || null;
  },
  updateUserLocation(userId, area, lat, lng) {
    if (userId !== authUid) return;
    const u = cache.users.find((x) => x.id === userId);
    if (!u) return;
    u.area = area;
    u.lat = lat;
    u.lng = lng;
    fireTable('profiles', () =>
      client!.from('profiles').update({ area, lat, lng }).eq('id', userId)
    );
  },
  setSession(userId) {
    if (userId === null) {
      authUid = null;
      void client!.auth
        .signOut()
        .then(() => pull())
        .catch(() => pull());
      return;
    }
    // Direct session sets only make sense for the demo backend; the hosted
    // backend switches sessions through signIn/signUp.
    authUid = userId;
  },
  async deleteAccount() {
    if (!client) return 'Account deletion is unavailable right now.';
    const { error } = await client.rpc('delete_my_account');
    if (error) return error.message || 'Could not delete your account.';
    authUid = null;
    await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    await pull().catch(() => undefined);
    return null;
  },
  async getAuthToken() {
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? null;
  },
  async signIn(email, pass) {
    const { error } = await client!.auth.signInWithPassword({ email: email.trim(), password: pass });
    if (error) {
      const msg = error.message || '';
      if (/invalid login credentials/i.test(msg)) return 'Invalid email or password.';
      if (/email not confirmed/i.test(msg)) return 'Confirm your email first, then log in.';
      return msg;
    }
    const { data } = await client!.auth.getUser();
    authUid = data.user?.id ?? null;
    await pull();
    return null;
  },
  async requestPasswordReset(email) {
    if (!client) return 'Password reset is still starting up. Please try again.';
    const clean = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return 'Please enter a valid email.';
    const isWeb = Platform.OS === 'web';
    const redirectTo = isWeb
      ? typeof window !== 'undefined'
        ? `${window.location.origin}/reset-password`
        : undefined
      : Linking.createURL('reset-password');
    const { error } = await client.auth.resetPasswordForEmail(
      clean,
      redirectTo ? { redirectTo } : undefined
    );
    if (error) {
      const msg = error.message || '';
      if (/rate limit|too many/i.test(msg)) {
        return 'Too many reset emails requested. Please wait a few minutes and try again.';
      }
      if (/invalid.*email|validate email/i.test(msg)) return 'Please enter a valid email.';
      return msg || 'Could not send the reset email. Please try again.';
    }
    return null;
  },
  async preparePasswordReset(code) {
    if (!client) return 'Password reset is still starting up. Please try again.';
    // On web supabase-js exchanges the PKCE code during client initialisation.
    if (Platform.OS === 'web') {
      const { data: existing } = await client.auth.getSession();
      if (existing.session) {
        authUid = existing.session.user?.id ?? null;
        await pull();
        return null;
      }
    }
    if (!code) return 'Open the latest password reset link from your email to choose a new password.';
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error) {
      const msg = error.message || '';
      if (/expired|invalid|code|verifier/i.test(msg)) {
        return 'This password reset link has expired or was already used. Request a new link.';
      }
      return msg || 'Could not verify the password reset link. Request a new link.';
    }
    authUid = data.session?.user?.id ?? data.user?.id ?? null;
    await pull();
    return authUid ? null : 'Could not verify the password reset link. Request a new link.';
  },
  async updatePassword(pass) {
    if (!client) return 'Password reset is still starting up. Please try again.';
    const pwProblem = passwordProblem(pass);
    if (pwProblem) return pwProblem;
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) {
      return 'Open the latest password reset link from your email, then try again.';
    }
    const { error } = await client.auth.updateUser({ password: pass });
    if (error) {
      const msg = error.message || '';
      if (/different from the old|should be different/i.test(msg)) {
        return 'Choose a password different from your current one.';
      }
      if (/session|not authenticated|jwt|expired/i.test(msg)) {
        return 'Your reset link has expired. Request a new link.';
      }
      if (/password/i.test(msg)) {
        return 'Password must be at least 8 characters and include letters and numbers.';
      }
      return msg || 'Could not update your password. Please try again.';
    }
    const { data } = await client.auth.getUser();
    authUid = data.user?.id ?? sessionData.session.user?.id ?? null;
    await pull();
    return null;
  },
  async signUp(args): Promise<string | null> {
    const name = args.name.trim();
    const email = args.email.trim().toLowerCase();
    if (name.length < 2) return 'Please enter your name.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Please enter a valid email.';
    const pwProblem = passwordProblem(args.pass);
    if (pwProblem) return pwProblem;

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

    const metadata: Record<string, unknown> = {
      role: args.role, name, phone: args.phone, area: areaName, lat: coords.lat, lng: coords.lng,
    };
    if (args.role === 'provider') {
      metadata.display_name = (args.biz || '').trim() || name + ' Studio';
      metadata.bio = (args.bio || '').trim() || 'New on Glamoora — check out my work!';
      metadata.addr = areaName + ' area, Kuala Lumpur';
      metadata.category_ids = args.cats?.length ? args.cats.slice(0, 24) : ['c1'];
    }
    const { data, error } = await client!.auth.signUp({
      email,
      password: args.pass,
      options: { data: metadata },
    });
    if (error) {
      if (/already registered/i.test(error.message)) return 'An account with this email already exists.';
      if (/password/i.test(error.message)) return 'Password must be at least 8 characters and include letters and numbers.';
      return error.message;
    }
    if (!data.session) {
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return 'An account with this email already exists.';
      }
      return 'Check your email to confirm your account, then log in.';
    }
    authUid = data.session.user?.id ?? data.user?.id ?? null;
    await pull();

    if (args.role === 'provider' && authUid) {
      const cols = {
        display_name: (args.biz || '').trim() || name + ' Studio',
        bio: (args.bio || '').trim() || 'New on Glamoora — check out my work!',
        addr: areaName + ' area, Kuala Lumpur',
        category_ids: args.cats?.length ? args.cats : ['c1'],
      };
      const { error: pErr } = await client!.from('profiles').update(cols).eq('id', authUid);
      if (pErr) console.warn('[glamoora] provider profile fill failed: ' + pErr.message);
      else {
        const p = cache.profiles.find((x) => x.userId === authUid);
        if (p) Object.assign(p, cols);
      }
      record('provider_signup', { providerId: authUid });
      record('profile_completed', { providerId: authUid });
    } else {
      record('signup');
    }
    return null;
  },
  async signInWithGoogle() {
    if (!client) return 'Google sign-in is still starting up. Please try again.';
    const isWeb = Platform.OS === 'web';
    const redirectTo = isWeb
      ? typeof window !== 'undefined'
        ? window.location.origin
        : SUPABASE_URL
      : Linking.createURL('auth');
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: !isWeb,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) return oauthError(error.message);
    // Web: the browser navigates to Google; the PKCE code exchange happens
    // automatically when the redirect lands back on the app origin.
    if (isWeb) return null;
    if (!data?.url) return 'Could not start Google sign-in. Please try again.';
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') {
      return result.type === 'cancel'
        ? 'Google sign-in was cancelled.'
        : 'Google sign-in could not be opened. Please try again.';
    }
    const code = authCodeFrom(result.url);
    if (!code) return 'Google sign-in did not return an authorization code. Please try again.';
    const { data: exchanged, error: exErr } = await client.auth.exchangeCodeForSession(
      code,
      data.flowId ? { flowId: data.flowId } : undefined
    );
    if (exErr) return oauthError(exErr.message);
    authUid = exchanged.user?.id ?? exchanged.session?.user?.id ?? null;
    await pull();
    return authUid ? null : 'Google sign-in did not create a session. Please try again.';
  },
  async becomeProvider(args) {
    const u = cache.users.find((x) => x.id === authUid);
    if (!u) return 'Sign in first.';
    if (u.role !== 'customer') return 'Your account is already set up as a professional.';
    const biz = args.biz.trim();
    if (biz.length < 2) return 'Please enter your business name.';
    if (!args.cats?.length) return 'Pick at least one category.';
    const areaName = args.area || u.area || 'Bukit Bintang, KL';
    const cols = {
      role: 'provider',
      display_name: biz,
      bio: args.bio.trim() || 'New on Glamoora — check out my work!',
      addr: areaName + ' area, Kuala Lumpur',
      category_ids: args.cats,
      phone: args.phone.trim() || u.phone,
    };
    const { error } = await client!.from('profiles').update(cols).eq('id', authUid);
    if (error) return error.message;
    const p = cache.profiles.find((x) => x.id === authUid);
    if (p) {
      Object.assign(p, {
        displayName: cols.display_name,
        bio: cols.bio,
        addr: cols.addr,
        categoryIds: cols.category_ids,
        phone: cols.phone,
        hasMassageChair: false,
      });
    }
    u.role = 'provider';
    record('provider_signup', { providerId: authUid || undefined });
    record('profile_completed', { providerId: authUid || undefined });
    await pull();
    return null;
  },

  /* ---------------- lookups ---------------- */
  userById: (id) => cache.users.find((u) => u.id === id),
  profileOf: (id) => cache.profiles.find((p) => p.id === id),
  myProfile: () => cache.profiles.find((p) => p.userId === authUid),
  servicesOf: (providerId) => cache.services.filter((s) => s.providerId === providerId),
  activeServicesOf: (providerId) => cache.services.filter((s) => s.providerId === providerId && s.active),
  serviceOf: (id) => (id ? cache.services.find((s) => s.id === id) : undefined),
  catOf: (id) => cache.categories.find((c) => c.id === id),
  reviewsOf: (providerId) =>
    cache.reviews.filter((r) => r.providerId === providerId).sort((a, b) => b.createdAt - a.createdAt),
  portfolioOf: (providerId) => cache.portfolio.filter((x) => x.providerId === providerId),
  isFav: (customerId, providerId) =>
    cache.favourites.some((f) => f.customerId === customerId && f.providerId === providerId),
  unreadCount: (userId) => cache.notifs.filter((n) => n.userId === userId && !n.read).length,
  async markNotifRead(notifId) {
    if (!authUid) return { err: 'Sign in to update notifications.' };
    const n = cache.notifs.find((x) => x.id === notifId && x.userId === authUid);
    if (!n) return { err: 'Notification not found' };
    if (n.read) return {};
    const { error } = await client!.from('notifs').update({ read: true }).eq('id', notifId).eq('user_id', authUid);
    if (error) return { err: error.message };
    n.read = true;
    return {};
  },
  async markAllNotifsRead(userId) {
    if (!authUid || userId !== authUid) return { err: 'Sign in to update notifications.' };
    const unread = cache.notifs.filter((n) => n.userId === authUid && !n.read);
    if (!unread.length) return {};
    const { error } = await client!.from('notifs').update({ read: true }).eq('user_id', authUid).eq('read', false);
    if (error) return { err: error.message };
    unread.forEach((n) => {
      n.read = true;
    });
    return {};
  },
  customerName(id) {
    const u = cache.users.find((x) => x.id === id);
    return u ? u.name.split(' ')[0] : 'Guest';
  },
  minPrice(providerId) {
    const s = cache.services.filter((x) => x.providerId === providerId && x.active);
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
    const svc = cache.services.find((s) => s.id === serviceId);
    if (!svc) return [];
    const dow = parseISO(date).getDay();
    const win = availWindow(providerId, dow);
    if (!win) return [];
    return slotsForDate(win, breaksOf(providerId, dow), blockedOn(providerId, date), busyOn(providerId, date), svc.duration, date);
  },

  /* ---------------- bookings ---------------- */
  async createBooking(input): Promise<Ok<Booking>> {
    const svc = cache.services.find((x) => x.id === input.serviceId);
    if (!svc) return { err: 'Service not found' };
    if (!svc.active) return { err: 'This service is no longer offered.' };
    if (!input.start) return { err: 'Pick a date and time first' };
    const provider = cache.profiles.find((p) => p.id === svc.providerId);
    if (!provider) return { err: 'Professional not found' };
    if (provider.verification === 'suspended') return { err: 'This professional is suspended and cannot take bookings.' };

    const end = addMin(input.start, svc.duration);
    const dow = parseISO(input.date).getDay();
    const win = availWindow(svc.providerId, dow);
    if (!win) return { err: 'That day is closed. Please pick another date.' };
    const offered = slotsForDate(win, breaksOf(svc.providerId, dow), blockedOn(svc.providerId, input.date), busyOn(svc.providerId, input.date), svc.duration, input.date);
    if (!offered.includes(input.start)) {
      return {
        err: conflictsWith(heldRanges(svc.providerId, input.date), input.start, end)
          ? 'This slot was just taken. Please pick another time.'
          : 'That time is no longer available. Please pick another slot.',
      };
    }

    const atHome = svc.locationType === 'customer'
      || (svc.locationType === 'both' && input.visitLat != null && input.visitLng != null);
    const parkingInstructions = (input.parkingInstructions || '').trim().slice(0, 300);
    if (atHome && parkingInstructions.length < 3) {
      return { err: 'Please add parking instructions for your at-home appointment.' };
    }

    const { data, err } = await rpc('create_booking', {
      p_service_id: input.serviceId,
      p_date: input.date,
      p_start: input.start,
      p_location: input.location,
      p_notes: input.notes,
      p_visit_lat: input.visitLat ?? null,
      p_visit_lng: input.visitLng ?? null,
      p_parking_instructions: parkingInstructions,
    });
    if (err) return { err };
    const booking = mapBooking(data as Row);
    cache.bookings.push(booking);
    return { value: booking };
  },

  setBookingStatus(bookingId, byCustomer, action, reason): boolean {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return false;
    if (byCustomer) {
      // Customers cancel pending freely; confirmed under the late-cancellation
      // fee rule — both run through the same server RPC.
      if (b.customerId !== authUid) return false;
      if (action !== 'cancel') return false;
      if (b.status !== 'pending' && b.status !== 'confirmed') return false;
    } else {
      const [from, to] = TRANSITIONS[action];
      if (b.status !== from) return false;
      const p = cache.profiles.find((x) => x.id === b.providerId);
      if (authUid && p?.userId !== authUid) return false;
    }
    b.status = byCustomer ? 'cancelled' : TRANSITIONS[action][1];
    if (reason) b.cancelReason = reason;
    b.updatedAt = Date.now();
    fireRpc('set_booking_status', { p_booking_id: bookingId, p_action: action });
    return true;
  },

  setBookingStatusAdmin(bookingId, status): boolean {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b || !isAdmin()) return false;
    if (!ADMIN_TRANSITIONS[b.status]?.includes(status)) return false;
    b.status = status;
    b.updatedAt = Date.now();
    fireRpc('set_booking_status_admin', { p_booking_id: bookingId, p_status: status });
    return true;
  },

  setPaymentStatus(bookingId, status, method, reason): boolean {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return false;
    if (!PAYMENT_TRANSITIONS[b.paymentStatus]?.includes(status)) return false;
    b.paymentStatus = status;
    if (status === 'refunded' && reason) b.refundReason = reason;
    b.payment =
      status === 'mock_paid'
        ? `Paid via ${method || 'card'}`
        : status === 'refunded'
        ? 'Refunded'
        : 'Pay after service';
    b.updatedAt = Date.now();
    fireRpc('set_payment_status', { p_booking_id: bookingId, p_status: status, p_method: method ?? null, p_real: false });
    return true;
  },

  /* ---------------- payouts ---------------- */
  async savePayoutAccount(providerId, input): Promise<Ok<PayoutAccount>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== authUid) return { err: 'Only the studio owner can manage payout details.' };
    const bankName = input.bankName.trim().slice(0, 60);
    const digits = input.accountNumber.replace(/[\s-]/g, '');
    const holder = input.accountHolderName.trim().slice(0, 80);
    if (!bankName) return { err: 'Choose or enter your bank.' };
    if (!/^\d{6,20}$/.test(digits)) return { err: 'Enter a valid bank account number (6–20 digits).' };
    if (!holder) return { err: "Enter the account holder's full name." };
    const { data, err } = await rpc('save_payout_account', {
      p_bank_name: bankName, p_account_number: digits, p_account_holder_name: holder,
    });
    if (err) return { err };
    const account = mapPayoutAccount(data as Row);
    const i = cache.payoutAccounts.findIndex((x) => x.providerId === providerId);
    if (i >= 0) cache.payoutAccounts[i] = account;
    else cache.payoutAccounts.push(account);
    return { value: account };
  },
  payoutAccountOf(providerId) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return undefined;
    if (authUid !== p.userId && !isAdmin()) return undefined;
    return cache.payoutAccounts.find((x) => x.providerId === providerId);
  },
  payoutsFor(providerId) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return [];
    if (authUid !== p.userId && !isAdmin()) return [];
    return cache.payouts.filter((x) => x.providerId === providerId).sort((a, b) => b.createdAt - a.createdAt);
  },
  async setPayoutStatus(payoutId, status): Promise<Ok<Payout>> {
    if (!isAdmin()) return { err: 'Only a Glamoora admin can update payouts.' };
    const { data, err } = await rpc('set_payout_status', { p_payout_id: payoutId, p_status: status });
    if (err) return { err };
    const po = mapPayout(data as Row);
    const i = cache.payouts.findIndex((x) => x.id === payoutId);
    if (i >= 0) cache.payouts[i] = po;
    return { value: po };
  },

  /* ---------------- refunds & weekly payout runs ---------------- */
  async requestRefund(bookingId, reason): Promise<Ok<RefundRequest>> {
    const { data, err } = await rpc('request_refund', { p_booking_id: bookingId, p_reason: reason });
    if (err) return { err };
    const req = mapRefundRequest(data as Row);
    const i = cache.refundRequests.findIndex((x) => x.id === req.id);
    if (i >= 0) cache.refundRequests[i] = req;
    else cache.refundRequests.unshift(req);
    return { value: req };
  },
  async handleRefundRequest(requestId, approve, note): Promise<Ok<RefundRequest>> {
    const { data, err } = await rpc('handle_refund_request', { p_request_id: requestId, p_approve: approve, p_note: note ?? null });
    if (err) return { err };
    const req = mapRefundRequest(data as Row);
    const i = cache.refundRequests.findIndex((x) => x.id === req.id);
    if (i >= 0) cache.refundRequests[i] = req;
    await pull();
    return { value: req };
  },
  refundRequestOf(bookingId) {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (b && b.customerId === authUid) return cache.refundRequests.find((x) => x.bookingId === bookingId);
    if (isAdmin()) return cache.refundRequests.find((x) => x.bookingId === bookingId);
    return undefined;
  },
  refundRequests() {
    if (!isAdmin()) return [];
    return [...cache.refundRequests];
  },
  async runWeeklyPayoutBatch(): Promise<Ok<PayoutBatch>> {
    const { data, err } = await rpc('run_weekly_payout_batch', {});
    if (err) return { err };
    if (!data) {
      await pull();
      return { err: 'No payouts are ready for the Friday run. Check bank details or the Friday 12:00 pm cut-off.' };
    }
    const batch = mapPayoutBatch(data as Row);
    const i = cache.payoutBatches.findIndex((x) => x.id === batch.id);
    if (i >= 0) cache.payoutBatches[i] = batch;
    else cache.payoutBatches.unshift(batch);
    await pull();
    return { value: batch };
  },
  async confirmPayoutBatch(batchId): Promise<Ok<PayoutBatch>> {
    const { data, err } = await rpc('confirm_payout_batch', { p_batch_id: batchId });
    if (err) return { err };
    const batch = mapPayoutBatch(data as Row);
    const i = cache.payoutBatches.findIndex((x) => x.id === batch.id);
    if (i >= 0) cache.payoutBatches[i] = batch;
    await pull();
    return { value: batch };
  },
  payoutBatches() {
    if (!isAdmin()) return [];
    return [...cache.payoutBatches];
  },

  /* ---------------- reviews ---------------- */
  async addReview(bookingId, rating, comment): Promise<Ok<Review>> {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    if (b.customerId !== authUid) return { err: 'You can only review your own completed booking.' };
    if (b.status !== 'completed') return { err: 'Only completed bookings can be reviewed' };
    if (cache.reviews.some((r) => r.bookingId === bookingId)) return { err: 'You already reviewed this booking' };
    if (!(rating >= 1 && rating <= 5)) return { err: 'Pick a rating from 1 to 5 stars.' };
    const { data, err } = await rpc('add_review', { p_booking_id: bookingId, p_rating: rating, p_comment: comment });
    if (err) return { err };
    const review = mapReview(data as Row);
    cache.reviews.push(review);
    applyReviewStats(review.providerId);
    return { value: review };
  },

  /* ---------------- favourites ---------------- */
  toggleFavourite(customerId, providerId): boolean {
    if (customerId !== authUid) return false;
    const i = cache.favourites.findIndex((f) => f.customerId === customerId && f.providerId === providerId);
    const nowFav = i < 0;
    if (i >= 0) cache.favourites.splice(i, 1);
    else cache.favourites.push({ customerId, providerId, createdAt: Date.now() });
    fireRpc('toggle_favourite', { p_provider_id: providerId });
    if (nowFav) record('favourite_added', { providerId });
    return nowFav;
  },

  /* ---------------- provider catalogue ---------------- */
  updateProfile(providerId, patch) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== authUid) return;
    const cols: Row = {};
    if (patch.displayName?.trim()) cols.display_name = patch.displayName.trim();
    if (patch.bio !== undefined) cols.bio = patch.bio;
    if (patch.phone !== undefined) cols.phone = patch.phone;
    if (patch.categoryIds?.length) cols.category_ids = patch.categoryIds;
    if (patch.photo !== undefined) cols.photo = patch.photo.slice(0, MAX_DOC_CHARS);
    if (patch.addr !== undefined && patch.addr.trim()) cols.addr = patch.addr.trim().slice(0, 160);
    if (patch.lat !== undefined) cols.lat = patch.lat;
    if (patch.lng !== undefined) cols.lng = patch.lng;
    if (patch.radiusKm !== undefined && patch.radiusKm > 0) cols.radius_km = patch.radiusKm;
    if (patch.hasMassageChair !== undefined) cols.has_massage_chair = patch.hasMassageChair;
    Object.assign(p, {
      ...(cols.display_name ? { displayName: cols.display_name } : {}),
      ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
      ...(patch.categoryIds?.length ? { categoryIds: patch.categoryIds } : {}),
      ...(patch.photo !== undefined ? { photo: cols.photo } : {}),
      ...(cols.addr ? { addr: cols.addr } : {}),
      ...(patch.lat !== undefined ? { lat: patch.lat } : {}),
      ...(patch.lng !== undefined ? { lng: patch.lng } : {}),
      ...(patch.radiusKm !== undefined ? { radiusKm: patch.radiusKm } : {}),
      ...(patch.hasMassageChair !== undefined ? { hasMassageChair: patch.hasMassageChair } : {}),
    });
    fireTable('profiles', () => client!.from('profiles').update(cols).eq('id', providerId));
  },
  upsertService(svc) {
    const cols: Row = {
      provider_id: svc.providerId,
      category_id: svc.categoryId || 'c1',
      name: svc.name || 'New service',
      description: svc.desc || '',
      price: svc.price || 0,
      duration: svc.duration || 60,
      location_type: svc.locationType || 'provider',
      active: svc.active ?? true,
      photo: (svc.photo || '').slice(0, MAX_DOC_CHARS),
    };
    if (svc.id) {
      const s = cache.services.find((x) => x.id === svc.id);
      if (s) Object.assign(s, {
        categoryId: cols.category_id as string, name: cols.name as string, desc: cols.description as string,
        price: cols.price as number, duration: cols.duration as number,
        locationType: cols.location_type as Service['locationType'], active: cols.active as boolean,
        photo: cols.photo as string,
      });
      fireTable('services', () => client!.from('services').update(cols).eq('id', svc.id!));
      return;
    }
    const created: Service = {
      id: uid('svc'),
      providerId: svc.providerId,
      categoryId: cols.category_id as string,
      name: cols.name as string,
      desc: cols.description as string,
      price: cols.price as number,
      duration: cols.duration as number,
      locationType: cols.location_type as Service['locationType'],
      active: cols.active as boolean,
      photo: cols.photo as string,
    };
    cache.services.push(created);
    record('service_created', { providerId: created.providerId, meta: { price: created.price, duration: created.duration } });
    fireTable('services', async () => {
      const r = await client!.from('services').insert(cols).select();
      if (!r.error && r.data?.length) {
        const saved = mapService(r.data[0] as Row);
        const i = cache.services.findIndex((x) => x.id === created.id);
        if (i >= 0) cache.services[i] = saved;
      }
      return r;
    });
  },
  deleteService(id) {
    cache.services = cache.services.filter((s) => s.id !== id);
    cache.portfolio.forEach((pf) => {
      if (pf.serviceId === id) pf.serviceId = null;
    });
    fireTable('services', () => client!.from('services').delete().eq('id', id));
  },
  setServiceActive(id, active) {
    const s = cache.services.find((x) => x.id === id);
    if (s) s.active = active;
    fireTable('services', () => client!.from('services').update({ active }).eq('id', id));
  },
  addPortfolioItem(providerId, serviceId, art, caption, photo = ''): PortfolioItem {
    const item: PortfolioItem = {
      id: uuid(),
      providerId,
      serviceId: serviceId || null,
      art,
      grad: 'g' + (Math.floor(Math.random() * 6) + 1),
      caption,
      photo: photo.slice(0, MAX_DOC_CHARS),
    };
    cache.portfolio.push(item);
    record('portfolio_uploaded', { providerId });
    fireTable('portfolio', async () => {
      const r = await client!.from('portfolio').insert({
        id: item.id,
        provider_id: providerId,
        service_id: serviceId || null,
        art,
        grad: item.grad,
        caption,
        photo: item.photo,
      }).select();
      if (!r.error && r.data?.length) {
        const saved = mapPortfolio(r.data[0] as Row);
        const i = cache.portfolio.findIndex((x) => x.id === item.id);
        if (i >= 0) cache.portfolio[i] = saved;
      }
      return r;
    });
    return item;
  },
  removePortfolioItem(id) {
    cache.portfolio = cache.portfolio.filter((x) => x.id !== id);
    fireTable('portfolio', () => client!.from('portfolio').delete().eq('id', id));
  },

  /* ---------------- availability management ---------------- */
  setAvailability(providerId, day, on, start, end) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== authUid) return;
    const ex = cache.availability.find((a) => a.providerId === providerId && a.day === day);
    const wasOff = !!ex && !ex.active;
    if (on && !ex) {
      const row = { id: uid('a'), providerId, day, start: start || '10:00', end: end || '18:00', active: true };
      cache.availability.push(row);
      fireTable('availability', async () => {
        const r = await client!.from('availability').insert({
          provider_id: providerId, day, start_time: row.start, end_time: row.end, active: true,
        }).select();
        if (!r.error && r.data?.length) {
          const saved = r.data[0] as Row;
          row.id = toStr(saved.id);
          row.start = toHHMM(saved.start_time)!;
          row.end = toHHMM(saved.end_time)!;
        }
        return r;
      });
    } else if (ex) {
      const cols: Row = { active: on };
      if (start) cols.start_time = start;
      if (end) cols.end_time = end;
      Object.assign(ex, { active: on, ...(start ? { start } : {}), ...(end ? { end } : {}) });
      fireTable('availability', () => client!.from('availability').update(cols).eq('id', ex.id));
    }
    if (on && wasOff) record('availability_created', { providerId, meta: { day } });
  },
  addBreak(providerId, day, start, end) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== authUid) return;
    const row = { id: uid('b'), providerId, day, start, end };
    cache.breaks.push(row);
    fireTable('breaks', async () => {
      const r = await client!.from('breaks').insert({ provider_id: providerId, day, start_time: start, end_time: end }).select();
      if (!r.error && r.data?.length) row.id = toStr((r.data[0] as Row).id);
      return r;
    });
  },
  removeBreak(id) {
    cache.breaks = cache.breaks.filter((b) => b.id !== id);
    fireTable('breaks', () => client!.from('breaks').delete().eq('id', id));
  },
  addBlocked(providerId, date, start, end, reason): Promise<Ok<never>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== authUid) return Promise.resolve({ err: 'Not allowed.' });
    if (timeToMin(end) <= timeToMin(start)) return Promise.resolve({ err: 'End time must be after the start time.' });
    if (conflictsWith(heldRanges(providerId, date), start, end)) {
      return Promise.resolve({ err: 'That time overlaps an existing booking — it stays reserved.' });
    }
    return rpc('add_blocked_slot', { p_block_date: date, p_start: start, p_end: end, p_reason: reason.trim() || 'Blocked' }).then(
      ({ data, err }) => {
        if (err) return { err };
        const r = data as Row;
        cache.blocked.push({
          id: toStr(r.id), providerId,
          start: `${date} ${toHHMM(r.start_time)}`, end: `${date} ${toHHMM(r.end_time)}`,
          reason: toStr(r.reason),
        });
        return {};
      },
    );
  },
  removeBlocked(id) {
    cache.blocked = cache.blocked.filter((k) => k.id !== id);
    fireTable('blocked_slots', () => client!.from('blocked_slots').delete().eq('id', id));
  },

  /* ---------------- trust & verification ---------------- */
  setVerification(providerId, v: Verification) {
    if (!isAdmin()) return;
    const p = cache.profiles.find((x) => x.id === providerId);
    if (p) p.verification = v;
    fireRpc('set_verification', { p_provider_id: providerId, p_status: v });
  },
  requestVerification(providerId): Promise<Ok<never>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return Promise.resolve({ err: 'Profile not found' });
    if (p.userId !== authUid) return Promise.resolve({ err: 'Not allowed.' });
    if (p.verification === 'verified') return Promise.resolve({ err: 'You are already verified.' });
    if (p.verification === 'suspended') return Promise.resolve({ err: 'Suspended studios cannot request verification. Contact support.' });
    if (p.verification === 'pending') return Promise.resolve({ err: 'Your request is already with the Glamoora team.' });
    const doc = cache.idDocs[providerId];
    const missing: string[] = [];
    if (!p.displayName.trim()) missing.push('a display name');
    if (p.bio.trim().length < 20) missing.push('a bio (at least 20 characters)');
    if (!p.phone.trim()) missing.push('a phone number');
    if (!p.categoryIds.length) missing.push('at least one category');
    if (!cache.services.some((s) => s.providerId === providerId && s.active)) missing.push('at least one active service');
    if (cache.availability.filter((a) => a.providerId === providerId && a.active).length < 1) missing.push('your weekly hours');
    if (!doc) missing.push('your identity document (MyKad front and back, or one passport page)');
    if (doc && doc.type === 'ic' && !doc.back) missing.push('the back of your IC');
    if (missing.length) return Promise.resolve({ err: `Add ${missing.join(', ')} first.` });
    return rpc('request_verification', {}).then(({ err }) => {
      if (err) return { err };
      p.verification = 'pending';
      return {};
    });
  },

  /* ---------------- identity documents ---------------- */
  saveIdentityDoc(providerId, type, front, back): Promise<Ok<never>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return Promise.resolve({ err: 'Profile not found' });
    if (p.userId !== authUid) return Promise.resolve({ err: 'Only the studio owner can submit identity documents.' });
    if (p.verification === 'suspended') return Promise.resolve({ err: 'Suspended studios must contact support.' });
    if (p.verification === 'verified') return Promise.resolve({ err: 'Your identity was already verified.' });
    if (type !== 'ic' && type !== 'passport') return Promise.resolve({ err: 'Choose MyKad (IC) or passport.' });
    if (!front || front.length > MAX_DOC_CHARS) return Promise.resolve({ err: 'Upload a smaller image of the document front.' });
    if (type === 'passport' && back && back.trim().length) {
      return Promise.resolve({ err: 'Passport upload is one page only — do not add a back image.' });
    }
    if (type === 'ic' && (!back || back.length > MAX_DOC_CHARS)) {
      return Promise.resolve({ err: 'Upload both IC sides (front and back).' });
    }
    return rpc('save_identity_doc', { p_type: type, p_front: front, p_back: back ?? null }).then(({ err }) => {
      if (err) return { err };
      cache.idDocs[providerId] = { providerId, type, front, back: type === 'ic' ? back! : null, submittedAt: Date.now() };
      return {};
    });
  },
  removeIdentityDoc(providerId) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p || p.userId !== authUid) return;
    if (p.verification === 'pending' || p.verification === 'verified') return;
    delete cache.idDocs[providerId];
    fireRpc('remove_identity_doc', {});
  },
  identityDoc(providerId) {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return undefined;
    if (authUid !== p.userId && !isAdmin()) return undefined;
    return cache.idDocs[providerId];
  },

  /* ---------------- customer addresses ---------------- */
  async saveCustomerAddress(customerId, input: NewAddressInput): Promise<Ok<CustomerAddress>> {
    if (customerId !== authUid && !isAdmin()) return { err: 'You can only manage your own addresses.' };
    if (!cache.users.some((u) => u.id === customerId)) return { err: 'Customer not found' };
    const label = input.label.trim();
    const line = input.addressLine.trim();
    if (!label) return { err: 'Give the address a label (e.g. Home).' };
    if (!line) return { err: 'Enter the street address.' };
    const { data, err } = await rpc('save_customer_address', {
      p_label: label, p_address_line: line, p_lat: input.lat, p_lng: input.lng, p_instructions: input.instructions,
    });
    if (err) return { err };
    const address = mapAddress(data as Row);
    cache.customerAddresses.push(address);
    return { value: address };
  },
  listCustomerAddresses(customerId) {
    if (authUid !== customerId && !isAdmin()) return [];
    return cache.customerAddresses.filter((a) => a.customerId === customerId);
  },

  /* ---------------- applications & credentials ---------------- */
  async saveApplicationDraft(providerId): Promise<Ok<SpecialistApplication>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== authUid) return { err: 'Only the studio owner can manage the application.' };
    const existing = cache.applications
      .filter((a) => a.providerId === providerId)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (existing && existing.status === 'approved') return { err: 'Your application was approved.' };
    if (existing && (existing.status === 'submitted' || existing.status === 'under_review')) return { value: existing };
    const { data, err } = await rpc('save_application_draft', {});
    if (err) return existing ? { value: existing } : { err };
    const draft = mapApplication(data as Row);
    if (existing) {
      Object.assign(existing, draft);
      return { value: existing };
    }
    cache.applications.push(draft);
    return { value: draft };
  },
  async submitApplication(applicationId): Promise<Ok<SpecialistApplication>> {
    const a = cache.applications.find((x) => x.id === applicationId);
    if (!a) return { err: 'Application not found' };
    const p = cache.profiles.find((x) => x.id === a.providerId);
    if (!p || p.userId !== authUid) return { err: 'Only the studio owner can submit the application.' };
    if (a.status === 'submitted' || a.status === 'under_review') return { err: 'Your application is already with the Glamoora team.' };
    if (a.status === 'approved') return { err: 'This application was approved.' };
    const doc = cache.idDocs[p.id];
    const missing: string[] = [];
    if (!p.displayName.trim()) missing.push('a display name');
    if (p.bio.trim().length < 20) missing.push('a bio (at least 20 characters)');
    if (!p.phone.trim()) missing.push('a phone number');
    if (!p.categoryIds.length) missing.push('at least one category');
    if (!cache.services.some((s) => s.providerId === p.id && s.active)) missing.push('at least one active service');
    if (cache.availability.filter((av) => av.providerId === p.id && av.active).length < 1) missing.push('your weekly hours');
    if (!doc) missing.push('your identity document (MyKad front and back, or one passport page)');
    if (doc && doc.type === 'ic' && !doc.back) missing.push('the back of your IC');
    if (missing.length) return { err: `Add ${missing.join(', ')} first.` };
    const { data, err } = await rpc('submit_application', {});
    if (err) return { err };
    const updated = mapApplication(data as Row);
    Object.assign(a, updated);
    return { value: a };
  },
  async reviewApplication({ applicationId, decision, reason }: ApplicationReviewInput): Promise<Ok<SpecialistApplication>> {
    if (!isAdmin()) return { err: 'Only a Glamoora admin can review applications.' };
    const { data, err } = await rpc('review_application', { p_application_id: applicationId, p_decision: decision, p_reason: reason });
    if (err) return { err };
    const updated = mapApplication(data as Row);
    const a = cache.applications.find((x) => x.id === applicationId);
    if (a) Object.assign(a, updated);
    const p = cache.profiles.find((x) => x.id === updated.providerId);
    if (p && decision === 'approved') {
      p.verification = 'verified';
      cache.credentials
        .filter((c) => c.applicationId === applicationId && c.reviewStatus === 'pending')
        .forEach((c) => {
          c.reviewStatus = 'approved';
          c.reviewedAt = Date.now();
        });
    }
    return { value: updated };
  },
  getApplication(providerId) {
    return cache.applications
      .filter((a) => a.providerId === providerId)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  },
  async saveCredentialEvidence(providerId, input: NewCredentialInput): Promise<Ok<CredentialEvidence>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== authUid) return { err: 'Only the studio owner can attach evidence.' };
    const a = this.getApplication(providerId);
    if (!a) return { err: 'Start your application first.' };
    if (!input.type.trim()) return { err: 'Choose the document type.' };
    const files = (Array.isArray(input.files) ? input.files : []).map((f) => f.trim()).filter(Boolean);
    if (!files.length) return { err: 'Upload at least one document scan.' };
    if (files.length > 4) return { err: 'Attach up to 4 scans per certification.' };
    const { data, err } = await rpc('save_credential', {
      p_application_id: a.id, p_type: input.type.trim(),
      p_issuing_authority: input.issuingAuthority.trim(), p_reference_number: input.referenceNumber.trim(),
      p_expires_at: input.expiresAt, p_files: files,
    });
    if (err) return { err };
    const ev = mapCredential(data as Row);
    cache.credentials.push(ev);
    return { value: ev };
  },
  async updateCredentialEvidence(providerId, credentialId, input: NewCredentialInput): Promise<Ok<CredentialEvidence>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== authUid) return { err: 'Only the studio owner can update evidence.' };
    const c = cache.credentials.find((x) => x.id === credentialId);
    if (!c) return { err: 'Certification not found.' };
    const a = cache.applications.find((x) => x.id === c.applicationId);
    if (!a || a.providerId !== providerId) return { err: 'Certification not found.' };
    if (!input.type.trim()) return { err: 'Choose the document type.' };
    const files = (Array.isArray(input.files) ? input.files : []).map((f) => f.trim()).filter(Boolean);
    if (!files.length) return { err: 'Upload at least one document scan.' };
    if (files.length > 4) return { err: 'Attach up to 4 scans per certification.' };
    const { data, err } = await rpc('update_credential', {
      p_credential_id: credentialId, p_type: input.type.trim(),
      p_issuing_authority: input.issuingAuthority.trim(), p_reference_number: input.referenceNumber.trim(),
      p_expires_at: input.expiresAt, p_files: files,
    });
    if (err) return { err };
    const updated = mapCredential(data as Row);
    Object.assign(c, updated);
    return { value: c };
  },
  async reviewCredential(credentialId, decision): Promise<Ok<CredentialEvidence>> {
    if (!isAdmin()) return { err: 'Only a Glamoora admin can check certifications.' };
    if (decision !== 'approved' && decision !== 'rejected') return { err: 'Choose approved or rejected.' };
    const { data, err } = await rpc('review_credential', {
      p_credential_id: credentialId, p_decision: decision,
    });
    if (err) return { err };
    const updated = mapCredential(data as Row);
    const c = cache.credentials.find((x) => x.id === credentialId);
    if (c) Object.assign(c, updated);
    return { value: updated };
  },
  listCredentialEvidence(applicationId) {
    const a = cache.applications.find((x) => x.id === applicationId);
    if (!a) return [];
    const p = cache.profiles.find((x) => x.id === a.providerId);
    if (authUid !== p?.userId && !isAdmin()) return [];
    return cache.credentials.filter((c) => c.applicationId === applicationId);
  },

  /* ---------------- travel profile ---------------- */
  async saveTravelProfile(providerId, input: NewTravelInput): Promise<Ok<TravelProfile>> {
    const p = cache.profiles.find((x) => x.id === providerId);
    if (!p) return { err: 'Profile not found' };
    if (p.userId !== authUid) return { err: 'Only the studio owner can change travel settings.' };
    const ex = cache.travelProfiles.find((t) => t.providerId === providerId);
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
    const { data, err } = await rpc('save_travel_profile', {
      p_mobile_enabled: next.mobileEnabled,
      p_radius_km: next.radiusKm,
      p_coverage_areas: next.coverageAreas,
      p_travel_buffer_minutes: next.travelBufferMinutes,
      p_minimum_lead_minutes: next.minimumLeadMinutes,
      p_surcharge_free_km: next.surchargePolicy?.freeKm ?? null,
      p_surcharge_per_km: next.surchargePolicy?.perKmRate ?? null,
    });
    if (err) return { err };
    const saved = mapTravel(data as Row);
    if (ex) Object.assign(ex, saved);
    else cache.travelProfiles.push(saved);
    return { value: saved };
  },
  getTravelProfile(providerId) {
    return cache.travelProfiles.find((t) => t.providerId === providerId);
  },

  /* ---------------- at-home bookings ---------------- */
  async createHomeVisitBooking(input): Promise<Ok<Booking>> {
    const svc = cache.services.find((x) => x.id === input.serviceId);
    if (!svc) return { err: 'Service not found' };
    if (!svc.active) return { err: 'This service is no longer offered.' };
    if (svc.locationType === 'provider') return { err: 'This service is only offered at the studio.' };
    const provider = cache.profiles.find((x) => x.id === svc.providerId);
    if (!provider) return { err: 'Professional not found' };
    if (provider.verification === 'suspended') return { err: 'This professional is suspended and cannot take bookings.' };
    const tp = cache.travelProfiles.find((t) => t.providerId === svc.providerId);
    if (!tp || !tp.mobileEnabled) return { err: 'This studio does not offer mobile visits.' };
    const address = cache.customerAddresses.find((a) => a.id === input.addressId);
    if (!address || address.customerId !== input.customerId) return { err: 'Pick one of your saved addresses.' };

    const dow = parseISO(input.date).getDay();
    const win = availWindow(svc.providerId, dow);
    if (!win) return { err: 'That day is closed. Please pick another date.' };
    const end = addMin(input.start, svc.duration);
    const hold = holdRange(input.start, end, tp.travelBufferMinutes);
    if (input.date === todayISO()) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (timeToMin(hold.start) < nowMin + tp.minimumLeadMinutes) {
        return { err: `Book at least ${tp.minimumLeadMinutes} minutes ahead for at-home visits.` };
      }
    }
    if (conflictsWith([...heldRanges(svc.providerId, input.date), ...blockedOn(svc.providerId, input.date)], hold.start, hold.end)) {
      return { err: 'The travel window overlaps another appointment or blocked time. Pick an earlier or later slot.' };
    }
    const offered = slotsForDate(win, breaksOf(svc.providerId, dow), blockedOn(svc.providerId, input.date), busyOn(svc.providerId, input.date), svc.duration, input.date);
    if (!offered.includes(input.start)) {
      return { err: conflictsWith(heldRanges(svc.providerId, input.date), input.start, end)
        ? 'This slot was just taken. Please pick another time.'
        : 'That time is no longer available. Please pick another slot.' };
    }

    const { data, err } = await rpc('create_home_visit_booking', {
      p_service_id: input.serviceId, p_date: input.date, p_start: input.start,
      p_address_id: input.addressId, p_notes: input.notes,
    });
    if (err) return { err };
    const booking = mapBooking(data as Row);
    cache.bookings.push(booking);
    const { data: vr } = await client!.from('home_visits').select().eq('booking_id', booking.id);
    if (vr?.length) cache.visits.push(mapVisit(vr[0] as Row));
    return { value: booking };
  },
  homeVisit(bookingId) {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return undefined;
    const p = cache.profiles.find((x) => x.id === b.providerId);
    const isParticipant = b.customerId === authUid || (p && p.userId === authUid);
    if (!isParticipant && !isAdmin()) return undefined;
    return cache.visits.find((v) => v.bookingId === bookingId);
  },

  async appendVisitEvent(bookingId, input: NewVisitEventInput): Promise<Ok<VisitEvent>> {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = cache.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== authUid) return { err: 'Only the assigned specialist can post visit updates.' };
    if (b.locType !== 'customer') return { err: 'Visit updates apply to at-home bookings only.' };
    if (b.status !== 'confirmed') return { err: 'Visit updates start once the booking is confirmed.' };
    const last = cache.visitEvents
      .filter((e) => e.bookingId === bookingId)
      .sort((x, y) => y.occurredAt - x.occurredAt)[0];
    const ORDER: Record<string, number> = { kit_packed: 1, on_the_way: 2, arrived: 3, in_service: 4, complete: 5 };
    if (last) {
      if (last.type === input.type) return { err: 'This update was already posted.' };
      if (ORDER[last.type] + 1 !== ORDER[input.type]) {
        return { err: `Post visit updates in order — the next step is ${(Object.entries(ORDER).find(([, v]) => v === ORDER[last.type] + 1) || ['complete'])[0].replace('_', ' ')}.` };
      }
    } else if (input.type !== 'kit_packed') {
      return { err: 'Post visit updates in order — the next step is kit packed.' };
    }
    const { data, err } = await rpc('append_visit_event', { p_booking_id: bookingId, p_type: input.type, p_note: input.note });
    if (err) return { err };
    const ev = mapVisitEvent(data as Row);
    cache.visitEvents.push(ev);
    return { value: ev };
  },
  listVisitEvents(bookingId) {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return [];
    const p = cache.profiles.find((x) => x.id === b.providerId);
    const isParticipant = b.customerId === authUid || (p && p.userId === authUid);
    if (!isParticipant && !isAdmin()) return [];
    return cache.visitEvents
      .filter((e) => e.bookingId === bookingId)
      .sort((a, b2) => a.occurredAt - b2.occurredAt);
  },
  visitLocation(bookingId) {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return undefined;
    const p = cache.profiles.find((x) => x.id === b.providerId);
    const isParticipant = b.customerId === authUid || (p && p.userId === authUid);
    if (!isParticipant && !isAdmin()) return undefined;
    if (!trackingOpen(b)) return undefined;
    const loc = cache.visitLocations.find((l) => l.bookingId === bookingId);
    if (!loc || !locationFresh(loc.updatedAt)) return undefined;
    return loc;
  },
  async shareVisitLocation(bookingId, lat, lng): Promise<Ok<VisitLocation>> {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = cache.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== authUid) return { err: 'Only the assigned specialist can share their location.' };
    if (b.locType !== 'customer') return { err: 'Live location applies to at-home bookings only.' };
    if (b.status !== 'confirmed') return { err: 'Live location sharing starts once the booking is confirmed.' };
    if (!trackingOpen(b)) {
      return { err: 'Live location sharing opens one hour before the visit and ends when it finishes.' };
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      return { err: 'A valid location is required.' };
    }
    const point = approxCoords(lat, lng);
    const { data, err } = await rpc('share_visit_location', { p_booking_id: bookingId, p_lat: point.lat, p_lng: point.lng });
    if (err) return { err };
    const loc = mapVisitLocation(data as Row);
    const existing = cache.visitLocations.find((l) => l.bookingId === bookingId);
    if (existing) Object.assign(existing, loc);
    else cache.visitLocations.push(loc);
    return { value: loc };
  },
  async stopVisitLocation(bookingId): Promise<Ok<never>> {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = cache.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== authUid) return { err: 'Only the assigned specialist can stop sharing their location.' };
    const { err } = await rpc('stop_visit_location', { p_booking_id: bookingId });
    if (err) return { err };
    cache.visitLocations = cache.visitLocations.filter((l) => l.bookingId !== bookingId);
    return {};
  },

  async savePreparationItems(bookingId, items): Promise<Ok<never>> {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const p = cache.profiles.find((x) => x.id === b.providerId);
    if (!p || p.userId !== authUid) return { err: 'Only the assigned specialist can set preparation items.' };
    if (b.status !== 'confirmed') return { err: 'Prep items are set on a confirmed booking.' };
    const clean = items.map((it, i) => ({
      id: 'prep' + (i + 1),
      label: it.label.trim().slice(0, 120),
      hint: (it.hint || '').trim().slice(0, 200),
      done: false,
    }));
    const { err } = await rpc('save_preparation_items', { p_booking_id: bookingId, p_items: clean });
    if (err) return { err };
    const v = cache.visits.find((x) => x.bookingId === bookingId);
    if (v) v.preparationChecklist = clean;
    return {};
  },
  async togglePreparationItem(bookingId, itemId): Promise<Ok<PrepItem>> {
    const b = cache.bookings.find((x) => x.id === bookingId);
    if (!b) return { err: 'Booking not found' };
    const v = cache.visits.find((x) => x.bookingId === bookingId);
    const item = v?.preparationChecklist.find((x) => x.id === itemId);
    if (!v || !item) return { err: 'Preparation item not found' };
    if (b.customerId !== authUid && !isAdmin()) return { err: 'Only the customer can tick preparation items.' };
    const { data, err } = await rpc('toggle_preparation_item', { p_booking_id: bookingId, p_item_id: itemId });
    if (err) return { err };
    const updated = ((data as Row).prep_items as Row[]) || [];
    v.preparationChecklist = updated.map((pi) => ({ id: toStr(pi.id), label: toStr(pi.label), hint: toStr(pi.hint), done: !!pi.done }));
    const found = v.preparationChecklist.find((x) => x.id === itemId);
    return found ? { value: found } : { err: 'Preparation item not found' };
  },

  /* ---------------- admin ---------------- */
  setCategoryActive(id, active) {
    if (!isAdmin()) return;
    const c = cache.categories.find((x) => x.id === id);
    if (c) c.active = active;
    fireTable('categories', () => client!.from('categories').update({ active }).eq('id', id));
  },

  /* ---------------- analytics ---------------- */
  track(input: TrackInput): AnalyticsEvent {
    record(input.name, { providerId: input.providerId, bookingId: input.bookingId, meta: input.meta as Row | undefined });
    return cache.events[0];
  },
  events() {
    return cache.events;
  },

  /* ---------------- moderation ---------------- */
  async fileReport(input: NewReportInput): Promise<Ok<Report>> {
    const { data, err } = await rpc('file_report', {
      p_target_type: input.targetType,
      p_target_id: input.targetId,
      p_reason: input.reason,
      p_detail: input.detail || '',
    });
    if (err) return { err };
    const report = mapReport(data as Row);
    cache.reports.push(report);
    return { value: report };
  },
  async resolveReport(reportId, resolution, action, status): Promise<Ok<never>> {
    if (!isAdmin()) return { err: 'Only a Glamoora admin can resolve reports.' };
    const { err } = await rpc('resolve_report', {
      p_report_id: reportId,
      p_resolution: resolution,
      p_action: action,
      p_status: status ?? 'resolved',
    });
    if (err) return { err };
    const r = cache.reports.find((x) => x.id === reportId);
    if (r) {
      r.resolution = resolution;
      r.status = status ?? 'resolved';
      r.resolvedAt = Date.now();
    }
    // Moderation may suspend/reinstate a studio — refresh the profile truth.
    await pull();
    return {};
  },
  reports() {
    if (!isAdmin()) return [];
    return cache.reports;
  },
};
