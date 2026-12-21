export type Role = 'customer' | 'provider' | 'admin';
export type Verification = 'unverified' | 'pending' | 'verified' | 'suspended';
export type BookingStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'completed' | 'no_show';
export type LocationType = 'provider' | 'customer' | 'both';
/**
 * Identity documents accepted for specialist applications (PRD-03).
 * Malaysian applicants upload MyKad (IC) front + back; non-Malaysians
 * upload a single passport data page.
 */
export type IdDocType = 'ic' | 'passport';

export interface User {
  id: string;
  role: Role;
  email: string;
  password: string;
  name: string;
  phone: string;
  area: string;
  lat: number;
  lng: number;
  createdAt: number;
}

export interface ProviderProfile {
  id: string;
  userId: string;
  displayName: string;
  bio: string;
  addr: string;
  lat: number;
  lng: number;
  radiusKm: number;
  verification: Verification;
  avg: number;
  reviewCount: number;
  categoryIds: string[];
  phone: string;
  /** Profile photo (data URI). Empty string = render initials instead. */
  photo: string;
  /** Whether the studio has a massage chair available for treatments. */
  hasMassageChair: boolean;
}

export interface Category {
  id: string;
  name: string;
  desc: string;
  icon: string;
  active: boolean;
}

export interface Service {
  id: string;
  providerId: string;
  categoryId: string;
  name: string;
  desc: string;
  price: number;
  duration: number;
  locationType: LocationType;
  active: boolean;
  /** Service photo (data URI). Every bookable service carries one. */
  photo: string;
}

export interface PortfolioItem {
  id: string;
  providerId: string;
  serviceId: string | null;
  art: string;
  grad: string;
  caption: string;
  /** Uploaded work photo (data URI). Empty = render the branded illustration. */
  photo: string;
}

/**
 * Restricted identity evidence (PRD-03, PRD §7). Stored outside
 * `ProviderProfile` so public profile objects never carry identity images.
 * `front`/`back` are image data URIs; demo seed data uses placeholder tokens.
 */
export interface IdDoc {
  providerId: string;
  type: IdDocType;
  /** IC front, or the single passport page. */
  front: string;
  /** IC back only — passports must not carry one. */
  back: string | null;
  submittedAt: number;
}

export interface Availability {
  id: string;
  providerId: string;
  day: number; // 0=Sunday
  start: string;
  end: string;
  active: boolean;
}

export interface BreakSlot {
  id: string;
  providerId: string;
  day: number;
  start: string;
  end: string;
}

export interface BlockedSlot {
  id: string;
  providerId: string;
  start: string; // "YYYY-MM-DD HH:MM"
  end: string;
  reason: string;
}

export type PaymentStatus = 'unpaid' | 'mock_paid' | 'refunded';

export interface Booking {
  id: string;
  ref: string;
  customerId: string;
  providerId: string;
  serviceId: string;
  date: string; // YYYY-MM-DD
  start: string | null;
  end: string | null;
  price: number;
  location: string;
  locType: LocationType;
  notes: string;
  /** Required customer parking directions for at-home bookings. */
  parkingInstructions?: string;
  status: BookingStatus;
  /** Human-readable payment label shown in the UI. */
  payment: string;
  /** Mock payment state machine (PRD Phase 14): unpaid -> mock_paid -> refunded. */
  paymentStatus: PaymentStatus;
  /** Why the customer or provider cancelled, captured at cancellation time. */
  cancelReason?: string;
  /** Why a paid booking was refunded, captured at refund time. */
  refundReason?: string;
  /**
   * RM50 late-cancellation fee: charged when the customer cancels a confirmed
   * booking within 1 hour of the start, unless the booking itself was created
   * inside that same hour (an instant booking — nothing was really held).
   */
  cancellationFee?: number;
  /**
   * Travel-buffer hold range for at-home bookings (TDD §5): the specialist's
   * travel time is reserved around the execution window. Null for studio
   * bookings, where they mirror `start`/`end`.
   */
  holdStart?: string | null;
  holdEnd?: string | null;
  /** Service price before the travel fee. Null on legacy rows (equals `price`). */
  servicePrice?: number;
  /** Distance-based travel surcharge the customer pays for at-home visits. */
  travelFee?: number;
  /** Straight-line distance (km) between the studio base and the visit address. */
  distanceKm?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Review {
  id: string;
  bookingId: string;
  customerId: string;
  providerId: string;
  rating: number;
  comment: string;
  createdAt: number;
}

export interface Favourite {
  customerId: string;
  providerId: string;
  createdAt: number;
}

export interface Notif {
  id: string;
  userId: string;
  type: string;
  title: string;
  msg: string;
  read: boolean;
  createdAt: number;
}

/* ================= v2 at-home marketplace (TDD §3) ================= */

/** Specialist application lifecycle (PRD-04). */
export type ApplicationStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'changes_requested' | 'rejected';

export interface SpecialistApplication {
  id: string;
  providerId: string;
  status: ApplicationStatus;
  submittedAt: number | null;
  reviewedAt: number | null;
  reviewerId: string | null;
  decisionReason: string;
  createdAt: number;
  updatedAt: number;
}

export type CredentialReviewStatus = 'pending' | 'approved' | 'rejected';

/** Restricted evidence metadata (ARD-PRO-02). Raw files stay in private storage. */
export interface CredentialEvidence {
  id: string;
  applicationId: string;
  type: string;
  issuingAuthority: string;
  referenceNumber: string;
  expiresAt: string | null;
  /** One or more scans/photos of the same certificate (data URIs or tokens). */
  files: string[];
  reviewStatus: CredentialReviewStatus;
  reviewedAt: number | null;
  createdAt: number;
}

/** Travel readiness for mobile services (ARD-TRAVEL-01). */
export interface SurchargePolicy {
  freeKm: number;
  perKmRate: number;
}

export interface TravelProfile {
  providerId: string;
  mobileEnabled: boolean;
  radiusKm: number;
  coverageAreas: string[];
  travelBufferMinutes: number;
  minimumLeadMinutes: number;
  surchargePolicy: SurchargePolicy | null;
}

/** Customer service address (ARD-CUST-01/03). Private to the customer. */
export interface CustomerAddress {
  id: string;
  customerId: string;
  label: string;
  addressLine: string;
  lat: number;
  lng: number;
  instructions: string;
  isDefault: boolean;
  createdAt: number;
}

export interface PrepItem {
  id: string;
  label: string;
  hint: string;
  /** Customer-controlled; never changes booking state (PRD-12). */
  done: boolean;
}

/** Immutable per-booking record for an at-home appointment (ARD-BOOK-01). */
export interface HomeVisit {
  bookingId: string;
  addressSnapshot: Omit<CustomerAddress, 'id' | 'customerId' | 'isDefault' | 'createdAt'> & { customerId: string };
  arrivalStart: string | null;
  arrivalEnd: string | null;
  preparationChecklist: PrepItem[];
}

export type VisitEventType = 'kit_packed' | 'on_the_way' | 'arrived' | 'in_service' | 'complete';

/* ================= payouts (payments both sides) ================= */

/** Restricted bank details Glamoora pays provider earnings into. */
export interface PayoutAccount {
  providerId: string;
  bankName: string;
  /** Bank account number — digits only, stored restricted like identity docs. */
  accountNumber: string;
  accountHolderName: string;
  updatedAt: number;
}

/** Life cycle of a provider payout: earned → disbursed (or cancelled on refund). */
export type PayoutStatus = 'pending' | 'paid' | 'cancelled';

/** One earnings line per paid booking, split with the platform fee. */
export interface Payout {
  id: string;
  bookingId: string;
  providerId: string;
  /** What the customer paid (service + travel fee). */
  gross: number;
  /** Astra Martech Lab commission (10%). */
  fee: number;
  /** gross − fee — the amount transferred to the provider's bank account. */
  net: number;
  status: PayoutStatus;
  /** The weekly payout run this line was swept into, once one exists. */
  batchId?: string | null;
  createdAt: number;
  paidAt: number | null;
}

/**
 * A weekly payout run: every Friday 8:00 pm (MYT) pending payout lines cleared
 * by the Friday 12:00 pm (MYT) cut-off are swept into one batch; an admin
 * confirms the batch after the bank transfers.
 */
export interface PayoutBatch {
  id: string;
  /** Label shown to admins/providers, e.g. "Fri 18 Dec, 8:00 pm run". */
  label: string;
  count: number;
  totalGross: number;
  totalFee: number;
  totalNet: number;
  status: 'open' | 'paid';
  createdAt: number;
  paidAt: number | null;
}

/** Customer refund request on a paid booking — admins approve or refuse. */
export type RefundRequestStatus = 'requested' | 'settled' | 'refused';

export interface RefundRequest {
  id: string;
  bookingId: string;
  customerId: string;
  providerId: string;
  reason: string;
  status: RefundRequestStatus;
  /** Amount actually refunded (price minus any late-cancellation fee). */
  amount: number;
  /** Admin note, e.g. why a request was refused or settled manually. */
  note?: string;
  createdAt: number;
  handledAt: number | null;
}

export type EmailTemplate =
  | 'welcome_customer'
  | 'welcome_provider'
  | 'reminder_24h'
  | 'reminder_1h'
  | 'payout_statement';

export type EmailStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled';

export interface WelcomeEmailPayload {
  name: string;
  studioName?: string;
}

export interface ReminderEmailPayload {
  bookingId: string;
  ref: string;
  serviceName: string;
  providerName: string;
  customerName: string;
  date: string;
  start: string;
  end: string | null;
  location: string;
  locType: LocationType;
}

export interface PayoutStatementLine {
  bookingId: string;
  ref: string;
  serviceName: string;
  date: string;
  start: string;
  gross: number;
  fee: number;
  net: number;
}

export interface PayoutStatementEmailPayload {
  providerName: string;
  batchId: string;
  batchLabel: string;
  paidAt: string;
  totalGross: number;
  totalFee: number;
  totalNet: number;
  lines: PayoutStatementLine[];
}

export type EmailPayload = WelcomeEmailPayload | ReminderEmailPayload | PayoutStatementEmailPayload;

/** Transactional email outbox row (mirrors public.email_outbox on Supabase). */
export interface EmailMessage {
  id: string;
  userId: string | null;
  recipientEmail: string;
  template: EmailTemplate;
  subject: string;
  payload: EmailPayload;
  status: EmailStatus;
  scheduledAt: number;
  attempts: number;
  lastError: string | null;
  providerMessageId: string | null;
  dedupeKey: string;
  bookingId: string | null;
  payoutBatchId: string | null;
  createdAt: number;
  updatedAt: number;
  sentAt: number | null;
}

/** Provider-authored, append-only visit progress (PRD-11). */
export interface VisitEvent {
  id: string;
  bookingId: string;
  type: VisitEventType;
  note: string;
  actorId: string;
  occurredAt: number;
}

/** Latest approximate provider position while sharing during the visit window. */
export interface VisitLocation {
  bookingId: string;
  providerId: string;
  lat: number;
  lng: number;
  updatedAt: number;
}

/* ================= analytics (PRD §16) ================= */
export type AnalyticsEventName =
  /* customer */
  | 'signup' | 'category_view' | 'provider_view' | 'service_view'
  | 'booking_started' | 'booking_created' | 'booking_completed' | 'booking_cancelled'
  | 'review_submitted' | 'favourite_added' | 'search'
  /* provider */
  | 'provider_signup' | 'profile_completed' | 'service_created' | 'portfolio_uploaded'
  | 'availability_created' | 'booking_received' | 'booking_accepted' | 'booking_rejected'
  /* moderation */
  | 'report_filed' | 'report_resolved'
  | 'id_doc_saved'
  /* v2 at-home marketplace */
  | 'address_saved' | 'application_submitted' | 'application_reviewed'
  | 'credential_updated' | 'credential_reviewed'
  | 'travel_profile_updated' | 'visit_event'
  | 'payout_account_saved' | 'payout_created' | 'payout_paid' | 'payout_cancelled'
  | 'payout_batch_created' | 'payout_batch_paid' | 'refund_requested' | 'refund_handled'
  | 'payment_refunded'
  /* ai */
  | 'ai_search' | 'ai_assistant';

export interface AnalyticsEvent {
  id: string;
  name: AnalyticsEventName;
  /** 'system' for events with no signed-in actor. */
  actorId: string;
  role: Role | 'system';
  providerId?: string;
  bookingId?: string;
  meta?: Record<string, string | number | boolean>;
  createdAt: number;
}

/* ================= moderation (PRD §15) ================= */
export type ReportTarget = 'provider' | 'portfolio' | 'review';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';

export interface Report {
  id: string;
  reporterId: string;
  targetType: ReportTarget;
  targetId: string;
  /** The provider that owns the reported content, so admins can act in one place. */
  providerId: string;
  reason: string;
  detail: string;
  status: ReportStatus;
  resolution: string;
  createdAt: number;
  resolvedAt: number | null;
}

export interface DB {
  v: number;
  session: string | null;
  categories: Category[];
  users: User[];
  profiles: ProviderProfile[];
  services: Service[];
  portfolio: PortfolioItem[];
  availability: Availability[];
  breaks: BreakSlot[];
  blocked: BlockedSlot[];
  bookings: Booking[];
  reviews: Review[];
  favourites: Favourite[];
  notifs: Notif[];
  events: AnalyticsEvent[];
  reports: Report[];
  /** Restricted evidence, keyed by provider id — owner/admin read only. */
  idDocs: Record<string, IdDoc>;
  /* v2 at-home marketplace (TDD §3) */
  applications: SpecialistApplication[];
  credentials: CredentialEvidence[];
  travelProfiles: TravelProfile[];
  customerAddresses: CustomerAddress[];
  visits: HomeVisit[];
  visitEvents: VisitEvent[];
  visitLocations: VisitLocation[];
  /* payouts */
  /** Restricted bank details keyed by provider id — owner/admin read only. */
  payoutAccounts: PayoutAccount[];
  payouts: Payout[];
  /** Weekly Friday-8pm payout runs. */
  payoutBatches: PayoutBatch[];
  /** Customer refund requests awaiting admin review. */
  refundRequests: RefundRequest[];
  /** Transactional email outbox (welcome, appointment reminders, payout statements). */
  emails: EmailMessage[];
}

export interface Area {
  name: string;
  lat: number;
  lng: number;
}
