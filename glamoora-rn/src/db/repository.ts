/**
 * Repository contract — the single seam between the UI and the data store.
 *
 * Every screen reads/writes through this interface (via `repo`), never through
 * a concrete backend. Today the only implementation is `localRepository`
 * (seeded, offline, AsyncStorage/localStorage). Swapping in Supabase later
 * means writing `supabaseRepository` against this same interface and changing
 * one line in `src/db/index.ts` — no screen changes.
 *
 * Why the methods are synchronous: the app is offline-first. A Supabase
 * implementation keeps the same shape by hydrating a local cache on `init()`
 * and keeping it fresh with Supabase Realtime, then writing through to
 * Postgres. Row Level Security (PRD §14) still enforces the same ownership
 * rules that `assert*` helpers below enforce client-side.
 */
import type {
  AnalyticsEvent,
  AnalyticsEventName,
  Booking,
  BookingStatus,
  Category,
  Conversation,
  CustomerAddress,
  CredentialEvidence,
  DB,
  HomeVisit,
  IdDoc,
  IdDocType,
  Message,
  PaymentStatus,
  PortfolioItem,
  PrepItem,
  ProviderProfile,
  Report,
  ReportStatus,
  ReportTarget,
  Review,
  Role,
  Service,
  SpecialistApplication,
  ApplicationStatus,
  SurchargePolicy,
  TravelProfile,
  User,
  Verification,
  VisitEvent,
  VisitEventType,
} from '../types';
import type { Window } from '../domain/slots';

export type BookingAction = 'accept' | 'reject' | 'cancel' | 'complete' | 'noshow';

export interface Ok<T> {
  err?: string;
  value?: T;
}

export interface TrackInput {
  name: AnalyticsEventName;
  /** Defaults to the signed-in user; 'system' when there is none. */
  actorId?: string;
  providerId?: string;
  bookingId?: string;
  meta?: Record<string, string | number | boolean>;
}

export interface NewBookingInput {
  customerId: string;
  serviceId: string;
  date: string;
  start: string | null;
  location: string;
  notes: string;
}

export interface NewReportInput {
  reporterId: string;
  targetType: ReportTarget;
  targetId: string;
  reason: string;
  detail?: string;
}

export type ReportAction = 'none' | 'remove_content' | 'suspend_provider' | 'reinstate_provider';

export interface NewAddressInput {
  label: string;
  addressLine: string;
  lat: number;
  lng: number;
  instructions: string;
}

export interface NewCredentialInput {
  type: string;
  issuingAuthority: string;
  referenceNumber: string;
  expiresAt: string | null;
  storageRef: string;
}

export interface NewTravelInput {
  mobileEnabled?: boolean;
  radiusKm?: number;
  coverageAreas?: string[];
  travelBufferMinutes?: number;
  minimumLeadMinutes?: number;
  surchargePolicy?: SurchargePolicy | null;
}

export interface NewHomeVisitInput {
  customerId: string;
  serviceId: string;
  date: string;
  start: string;
  addressId: string;
  notes: string;
}

export interface ApplicationReviewInput {
  applicationId: string;
  decision: ApplicationStatus;
  reason: string;
}

export interface NewVisitEventInput {
  type: VisitEventType;
  note: string;
}

export interface NewPrepItemInput {
  label: string;
  hint: string;
}

export interface Repository {
  /* ---------------- lifecycle ---------------- */
  init(): Promise<void>;
  save(): Promise<void>;
  reset(): Promise<void>;
  isReady(): boolean;
  /**
   * The whole dataset as a locally cached, mutable snapshot.
   * Local backend: the live object. Remote backend: the synced cache.
   */
  snapshot(): DB;

  /* ---------------- session ---------------- */
  me(): User | null;
  setSession(userId: string | null): void;

  /* ---------------- lookups ---------------- */
  userById(id: string): User | undefined;
  profileOf(id: string): ProviderProfile | undefined;
  myProfile(): ProviderProfile | undefined;
  servicesOf(providerId: string): Service[];
  activeServicesOf(providerId: string): Service[];
  serviceOf(id: string | null | undefined): Service | undefined;
  catOf(id: string): Category | undefined;
  reviewsOf(providerId: string): Review[];
  portfolioOf(providerId: string): PortfolioItem[];
  isFav(customerId: string, providerId: string): boolean;
  unreadCount(userId: string): number;
  customerName(id: string): string;
  minPrice(providerId: string): number;

  /* ---------------- availability (PRD Phase 6) ---------------- */
  availMap(providerId: string): Record<number, Window>;
  providerSlots(providerId: string, serviceId: string, date: string): string[];

  /* ---------------- bookings (PRD Phase 7) ---------------- */
  createBooking(input: NewBookingInput): Ok<Booking>;
  setBookingStatus(bookingId: string, byCustomer: boolean, action: BookingAction): boolean;
  /** Admin override with a legal-transition guard (PRD Phase 15). */
  setBookingStatusAdmin(bookingId: string, status: BookingStatus): boolean;
  /** Mock payment state machine (PRD Phase 14): unpaid -> mock_paid -> refunded. */
  setPaymentStatus(bookingId: string, status: PaymentStatus): boolean;

  /* ---------------- reviews (PRD Phase 10) ---------------- */
  addReview(bookingId: string, rating: number, comment: string): Ok<Review>;

  /* ---------------- favourites (PRD Phase 11) ---------------- */
  toggleFavourite(customerId: string, providerId: string): boolean;

  /* ---------------- provider catalogue (PRD Phase 4) ---------------- */
  /** Owner-only edit of the studio's own profile (PRD-05). */
  updateProfile(providerId: string, patch: Partial<Pick<ProviderProfile, 'displayName' | 'bio' | 'phone' | 'categoryIds'>>): void;
  upsertService(svc: Partial<Service> & { providerId: string }): void;
  deleteService(id: string): void;
  setServiceActive(id: string, active: boolean): void;
  addPortfolioItem(providerId: string, serviceId: string, art: string, caption: string): PortfolioItem;
  removePortfolioItem(id: string): void;

  /* ---------------- provider availability management ---------------- */
  setAvailability(providerId: string, day: number, on: boolean, start?: string, end?: string): void;
  addBreak(providerId: string, day: number, start: string, end: string): void;
  removeBreak(id: string): void;
  addBlocked(providerId: string, date: string, start: string, end: string, reason: string): Ok<never>;
  removeBlocked(id: string): void;

  /* ---------------- trust & verification (PRD §15) ---------------- */
  setVerification(providerId: string, v: Verification): void;
  /**
   * Provider asks to be reviewed -> 'pending'. Honest verification: the badge
   * is only ever granted by an admin.
   */
  requestVerification(providerId: string): Ok<never>;

  /* ---------------- identity documents (PRD-03, PRD §7) ---------------- */
  /**
   * Save identity evidence: IC front + back (two images) or a single passport
   * page. Owner-only write; passports must not carry a back page.
   */
  saveIdentityDoc(providerId: string, type: IdDocType, front: string, back?: string | null): Ok<never>;
  removeIdentityDoc(providerId: string): void;
  /**
   * Restricted read (PRD §7): identity images are visible only to the
   * applicant and reviewing admins — never to customers.
   */
  identityDoc(providerId: string): IdDoc | undefined;

  /* ---------------- v2 at-home marketplace (TDD §4) ---------------- */
  /** Customer service addresses (ARD-CUST-01/03). Owner-only writes. */
  saveCustomerAddress(customerId: string, input: NewAddressInput): Ok<CustomerAddress>;
  /** Restricted list: the owner (or an admin) only. */
  listCustomerAddresses(customerId: string): CustomerAddress[];

  /** Application state machine (PRD-04): draft -> submitted -> decision. */
  saveApplicationDraft(providerId: string): Ok<SpecialistApplication>;
  submitApplication(applicationId: string): Ok<SpecialistApplication>;
  /** Admin-only review action; records reviewer, reason and timestamp. */
  reviewApplication(input: ApplicationReviewInput): Ok<SpecialistApplication>;
  /** Latest application for a provider (all statuses). */
  getApplication(providerId: string): SpecialistApplication | undefined;

  /** Restricted credential evidence (ARD-PRO-02). */
  saveCredentialEvidence(providerId: string, input: NewCredentialInput): Ok<CredentialEvidence>;
  listCredentialEvidence(applicationId: string): CredentialEvidence[];

  /** Travel readiness (ARD-TRAVEL-01/04). Owner-only writes. */
  saveTravelProfile(providerId: string, input: NewTravelInput): Ok<TravelProfile>;
  getTravelProfile(providerId: string): TravelProfile | undefined;

  /** Travel-buffer-aware at-home booking (TDD §5, ARD-BOOK-01/03). */
  createHomeVisitBooking(input: NewHomeVisitInput): Ok<Booking>;
  /** Participants + admin only; address snapshot stays restricted. */
  homeVisit(bookingId: string): HomeVisit | undefined;

  /** Provider-authored append-only visit events (PRD-11). */
  appendVisitEvent(bookingId: string, input: NewVisitEventInput): Ok<VisitEvent>;
  listVisitEvents(bookingId: string): VisitEvent[];

  /** Provider defines prep items on a confirmed at-home booking (PRD-12). */
  savePreparationItems(bookingId: string, items: NewPrepItemInput[]): Ok<never>;
  /** Customer-controlled completion; never changes booking state (PRD-12). */
  togglePreparationItem(bookingId: string, itemId: string): Ok<PrepItem>;

  /* ---------------- admin (PRD Phase 15) ---------------- */
  setCategoryActive(id: string, active: boolean): void;

  /* ---------------- analytics (PRD §16) ---------------- */
  track(input: TrackInput): AnalyticsEvent;
  events(): AnalyticsEvent[];

  /* ---------------- moderation (PRD Phase 15) ---------------- */
  fileReport(input: NewReportInput): Ok<Report>;
  resolveReport(reportId: string, resolution: string, action: ReportAction, status?: ReportStatus): Ok<never>;
  reports(): Report[];

  /* ---------------- messaging (PRD Phase 13) ---------------- */
  conversationsFor(userId: string): Conversation[];
  /** Find-or-create the thread between a customer and a provider. */
  openConversation(customerId: string, providerId: string, bookingId?: string | null): Conversation;
  conversationById(id: string): Conversation | undefined;
  messagesOf(conversationId: string): Message[];
  sendMessage(conversationId: string, senderId: string, body: string): Ok<Message>;
  markThreadRead(conversationId: string, userId: string): void;
  unreadMessages(userId: string): number;
}

/** Roles allowed to perform an action — mirrors the RLS policies of PRD §14. */
export function roleOf(user: User | null): Role | 'anonymous' {
  return user ? user.role : 'anonymous';
}
