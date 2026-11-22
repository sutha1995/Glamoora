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
}

export interface PortfolioItem {
  id: string;
  providerId: string;
  serviceId: string | null;
  art: string;
  grad: string;
  caption: string;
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
  status: BookingStatus;
  /** Human-readable payment label shown in the UI. */
  payment: string;
  /** Mock payment state machine (PRD Phase 14): unpaid -> mock_paid -> refunded. */
  paymentStatus: PaymentStatus;
  /**
   * Travel-buffer hold range for at-home bookings (TDD §5): the specialist's
   * travel time is reserved around the execution window. Null for studio
   * bookings, where they mirror `start`/`end`.
   */
  holdStart?: string | null;
  holdEnd?: string | null;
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
  storageRef: string;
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

/** Provider-authored, append-only visit progress (PRD-11). */
export interface VisitEvent {
  id: string;
  bookingId: string;
  type: VisitEventType;
  note: string;
  actorId: string;
  occurredAt: number;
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
  | 'travel_profile_updated' | 'visit_event'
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

/* ================= messaging (PRD Phase 13) ================= */
export interface Conversation {
  id: string;
  customerId: string;
  /** provider_profiles.id */
  providerId: string;
  /** Optional link to the booking the thread is about. */
  bookingId: string | null;
  createdAt: number;
  lastAt: number;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  readBy: string[];
  createdAt: number;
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
  conversations: Conversation[];
  messages: Message[];
  /** Restricted evidence, keyed by provider id — owner/admin read only. */
  idDocs: Record<string, IdDoc>;
  /* v2 at-home marketplace (TDD §3) */
  applications: SpecialistApplication[];
  credentials: CredentialEvidence[];
  travelProfiles: TravelProfile[];
  customerAddresses: CustomerAddress[];
  visits: HomeVisit[];
  visitEvents: VisitEvent[];
}

export interface Area {
  name: string;
  lat: number;
  lng: number;
}
