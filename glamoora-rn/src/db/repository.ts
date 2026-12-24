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
  CustomerAddress,
  CredentialEvidence,
  DB,
  HomeVisit,
  IdDoc,
  IdDocType,
  PaymentStatus,
  Payout,
  PayoutAccount,
  PayoutBatch,
  PayoutStatus,
  PortfolioItem,
  PrepItem,
  ProviderProfile,
  RefundRequest,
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
  VisitLocation,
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
  /**
   * Coordinates of the visit location for at-home bookings. When present (and
   * the service happens at the customer), the distance-based travel fee is
   * computed from the provider's surcharge policy and added to the price.
   */
  visitLat?: number;
  visitLng?: number;
  /** Required for at-home bookings so the professional knows where to park. */
  parkingInstructions?: string;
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
  /** One or more scans/photos of the same certificate. */
  files: string[];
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

export interface NewPayoutAccountInput {
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
}

export interface SignUpInput {
  role: 'customer' | 'provider';
  name: string;
  email: string;
  phone: string;
  pass: string;
  biz?: string;
  bio?: string;
  area?: string;
  cats?: string[];
}

export interface BecomeProviderInput {
  biz: string;
  bio: string;
  phone: string;
  area: string;
  cats: string[];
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
  /** Persist the signed-in user's search/current location so distances survive reloads. */
  updateUserLocation(userId: string, area: string, lat: number, lng: number): void;
  setSession(userId: string | null): void;
  /**
   * Email+password sign-in. Returns an error string on failure, null on
   * success (the session is then readable via `me()`). Async: the Supabase
   * backend performs a real auth round-trip; the local backend matches
   * against its cached demo users.
   */
  signIn(email: string, pass: string): Promise<string | null>;
  /**
   * Create an account (customer or provider) and sign in. Same contract as
   * `signIn`. The Supabase backend creates an auth user; the
   * `handle_new_user` trigger creates the profile row.
   */
  signUp(args: SignUpInput): Promise<string | null>;
  /**
   * Send a password-reset email with a link back to the app. Returns null on
   * success, or an error message. Available only on the hosted backend.
   */
  requestPasswordReset(email: string): Promise<string | null>;
  /**
   * Finish a password-reset redirect: exchange the PKCE recovery code when
   * needed and establish the short-lived recovery session. Returns null when
   * the app has a recovery session, or an error message.
   */
  preparePasswordReset(code?: string): Promise<string | null>;
  /** Set a new password using the signed-in recovery session. */
  updatePassword(pass: string): Promise<string | null>;
  /**
   * Permanently close the signed-in account. Returns null on success, or a
   * blocking error message (active bookings, pending payouts/refunds, admin).
   * Clears the session on success.
   */
  deleteAccount(): Promise<string | null>;
  /**
   * Google OAuth sign-in/sign-up. Returns an error string on failure, null on
   * success (the session is then readable via `me()`). Available only on the
   * hosted Supabase backend; the local backend returns a clear message.
   */
  signInWithGoogle(): Promise<string | null>;
  /**
   * Promote the signed-in customer account to a provider and fill in the
   * business profile after a first Google sign-up. Never touches role
   * elevation to admin or verification — those stay admin-only.
   */
  becomeProvider(args: BecomeProviderInput): Promise<string | null>;
  /**
   * Access token for the signed-in hosted session, used as a Bearer token when
   * calling authenticated Edge Functions. Null on the local backend or when
   * signed out.
   */
  getAuthToken(): Promise<string | null>;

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
  /** Mark one notification read (owner only). */
  markNotifRead(notifId: string): Promise<{ err?: string }>;
  /** Mark every notification belonging to this user read. */
  markAllNotifsRead(userId: string): Promise<{ err?: string }>;
  customerName(id: string): string;
  minPrice(providerId: string): number;

  /* ---------------- availability (PRD Phase 6) ---------------- */
  availMap(providerId: string): Record<number, Window>;
  providerSlots(providerId: string, serviceId: string, date: string): string[];

  /* ---------------- bookings (PRD Phase 7) ---------------- */
  /**
   * Async: the hosted backend awaits the authoritative server-generated
   * booking id; the local backend resolves immediately.
   */
  createBooking(input: NewBookingInput): Promise<Ok<Booking>>;
  /** `reason` is the customer/provider-chosen cancellation reason, kept on the booking. */
  setBookingStatus(bookingId: string, byCustomer: boolean, action: BookingAction, reason?: string): boolean;
  /** Admin override with a legal-transition guard (PRD Phase 15). */
  setBookingStatusAdmin(bookingId: string, status: BookingStatus): boolean;
  /**
   * Mock payment state machine (PRD Phase 14): unpaid -> mock_paid -> refunded.
   * `method` is the customer-chosen checkout method (card, Apple Pay, Google
   * Pay, FPX, DuitNow QR, TNG eWallet) recorded on the booking label; `reason`
   * is the chosen refund reason, kept on the booking.
   */
  setPaymentStatus(bookingId: string, status: PaymentStatus, method?: string, reason?: string): boolean;

  /* ---------------- payouts (payments both sides) ---------------- */
  /** Save the bank account Glamoora pays this provider's earnings into. Owner-only. */
  savePayoutAccount(providerId: string, input: NewPayoutAccountInput): Promise<Ok<PayoutAccount>>;
  /** Restricted read: the owner and admins only. */
  payoutAccountOf(providerId: string): PayoutAccount | undefined;
  /** Earnings lines for one provider (admins may read any provider's). */
  payoutsFor(providerId: string): Payout[];
  /** Admin marks a pending payout as disbursed to the provider's bank account. */
  setPayoutStatus(payoutId: string, status: PayoutStatus): Promise<Ok<Payout>>;

  /* ---------------- refunds & weekly payout runs (money rules) ---------------- */
  /**
   * Customer asks for their money back on a paid booking. One open request per
   * booking; an admin later settles or refuses it.
   */
  requestRefund(bookingId: string, reason: string): Promise<Ok<RefundRequest>>;
  /** Admin settles (refunds the customer) or refuses a refund request. */
  handleRefundRequest(requestId: string, approve: boolean, note?: string): Promise<Ok<RefundRequest>>;
  /** Restricted: the booking's customer and admins. */
  refundRequestOf(bookingId: string): RefundRequest | undefined;
  /** Admin queue: every refund request, newest first. */
  refundRequests(): RefundRequest[];
  /**
   * Sweep pending payout lines cleared by the Friday 12:00 pm MYT cut-off into
   * this week's Friday 8:00 pm run. Idempotent: an existing open batch is
   * returned unchanged. Later earnings stay pending for the following week.
   */
  runWeeklyPayoutBatch(at?: number): Promise<Ok<PayoutBatch>>;
  /** Admin confirms the batch after doing the bank transfers; lines turn paid. */
  confirmPayoutBatch(batchId: string): Promise<Ok<PayoutBatch>>;
  /** Admin-only list of payout runs, newest first. */
  payoutBatches(): PayoutBatch[];

  /* ---------------- reviews (PRD Phase 10) ---------------- */
  addReview(bookingId: string, rating: number, comment: string): Promise<Ok<Review>>;

  /* ---------------- favourites (PRD Phase 11) ---------------- */
  toggleFavourite(customerId: string, providerId: string): boolean;

  /* ---------------- provider catalogue (PRD Phase 4) ---------------- */
  /** Owner-only edit of the studio's own profile (PRD-05). */
  updateProfile(providerId: string, patch: Partial<Pick<ProviderProfile, 'displayName' | 'bio' | 'phone' | 'categoryIds' | 'photo' | 'addr' | 'lat' | 'lng' | 'radiusKm' | 'hasMassageChair'>>): void;
  upsertService(svc: Partial<Service> & { providerId: string }): void;
  deleteService(id: string): void;
  setServiceActive(id: string, active: boolean): void;
  addPortfolioItem(providerId: string, serviceId: string, art: string, caption: string, photo?: string): PortfolioItem;
  removePortfolioItem(id: string): void;

  /* ---------------- provider availability management ---------------- */
  setAvailability(providerId: string, day: number, on: boolean, start?: string, end?: string): void;
  addBreak(providerId: string, day: number, start: string, end: string): void;
  removeBreak(id: string): void;
  addBlocked(providerId: string, date: string, start: string, end: string, reason: string): Promise<Ok<never>>;
  removeBlocked(id: string): void;

  /* ---------------- trust & verification (PRD §15) ---------------- */
  setVerification(providerId: string, v: Verification): void;
  /**
   * Provider asks to be reviewed -> 'pending'. Honest verification: the badge
   * is only ever granted by an admin.
   */
  requestVerification(providerId: string): Promise<Ok<never>>;

  /* ---------------- identity documents (PRD-03, PRD §7) ---------------- */
  /**
   * Save identity evidence: IC front + back (two images) or a single passport
   * page. Owner-only write; passports must not carry a back page.
   */
  saveIdentityDoc(providerId: string, type: IdDocType, front: string, back?: string | null): Promise<Ok<never>>;
  removeIdentityDoc(providerId: string): void;
  /**
   * Restricted read (PRD §7): identity images are visible only to the
   * applicant and reviewing admins — never to customers.
   */
  identityDoc(providerId: string): IdDoc | undefined;

  /* ---------------- v2 at-home marketplace (TDD §4) ---------------- */
  /** Customer service addresses (ARD-CUST-01/03). Owner-only writes. */
  saveCustomerAddress(customerId: string, input: NewAddressInput): Promise<Ok<CustomerAddress>>;
  /** Restricted list: the owner (or an admin) only. */
  listCustomerAddresses(customerId: string): CustomerAddress[];

  /** Application state machine (PRD-04): draft -> submitted -> decision. */
  saveApplicationDraft(providerId: string): Promise<Ok<SpecialistApplication>>;
  submitApplication(applicationId: string): Promise<Ok<SpecialistApplication>>;
  /** Admin-only review action; records reviewer, reason and timestamp. */
  reviewApplication(input: ApplicationReviewInput): Promise<Ok<SpecialistApplication>>;
  /** Latest application for a provider (all statuses). */
  getApplication(providerId: string): SpecialistApplication | undefined;

  /** Restricted credential evidence (ARD-PRO-02). */
  saveCredentialEvidence(providerId: string, input: NewCredentialInput): Promise<Ok<CredentialEvidence>>;
  /** Owner-only edit; changed evidence returns to pending for an admin check. */
  updateCredentialEvidence(providerId: string, credentialId: string, input: NewCredentialInput): Promise<Ok<CredentialEvidence>>;
  /** Admin-only check decision for a certification. */
  reviewCredential(credentialId: string, decision: 'approved' | 'rejected'): Promise<Ok<CredentialEvidence>>;
  listCredentialEvidence(applicationId: string): CredentialEvidence[];

  /** Travel readiness (ARD-TRAVEL-01/04). Owner-only writes. */
  saveTravelProfile(providerId: string, input: NewTravelInput): Promise<Ok<TravelProfile>>;
  getTravelProfile(providerId: string): TravelProfile | undefined;

  /** Travel-buffer-aware at-home booking (TDD §5, ARD-BOOK-01/03). */
  createHomeVisitBooking(input: NewHomeVisitInput): Promise<Ok<Booking>>;
  /** Participants + admin only; address snapshot stays restricted. */
  homeVisit(bookingId: string): HomeVisit | undefined;

  /** Provider-authored append-only visit events (PRD-11). */
  appendVisitEvent(bookingId: string, input: NewVisitEventInput): Promise<Ok<VisitEvent>>;
  listVisitEvents(bookingId: string): VisitEvent[];

  /** Latest approximate provider position, visible only during the tracking window. */
  visitLocation(bookingId: string): VisitLocation | undefined;
  shareVisitLocation(bookingId: string, lat: number, lng: number): Promise<Ok<VisitLocation>>;
  stopVisitLocation(bookingId: string): Promise<Ok<never>>;

  /** Provider defines prep items on a confirmed at-home booking (PRD-12). */
  savePreparationItems(bookingId: string, items: NewPrepItemInput[]): Promise<Ok<never>>;
  /** Customer-controlled completion; never changes booking state (PRD-12). */
  togglePreparationItem(bookingId: string, itemId: string): Promise<Ok<PrepItem>>;

  /* ---------------- admin (PRD Phase 15) ---------------- */
  setCategoryActive(id: string, active: boolean): void;

  /* ---------------- analytics (PRD §16) ---------------- */
  track(input: TrackInput): AnalyticsEvent;
  events(): AnalyticsEvent[];

  /* ---------------- moderation (PRD Phase 15) ---------------- */
  fileReport(input: NewReportInput): Promise<Ok<Report>>;
  resolveReport(reportId: string, resolution: string, action: ReportAction, status?: ReportStatus): Promise<Ok<never>>;
  reports(): Report[];
}

/** Roles allowed to perform an action — mirrors the RLS policies of PRD §14. */
export function roleOf(user: User | null): Role | 'anonymous' {
  return user ? user.role : 'anonymous';
}
