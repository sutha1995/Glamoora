/**
 * Compatibility facade over the active `Repository`.
 *
 * Screens import these friendly names; every call delegates to `repo`, so the
 * concrete backend (local today, Supabase later) is chosen once in
 * `src/db/index.ts`. New code should prefer `import { repo } from '../db'`.
 */
import { backend, repo } from './index';
import type { Booking, Review } from '../types';
import type { BookingAction } from './repository';

export { repo };
export const isHostedBackend = backend === 'supabase';
export { slotsForDate, SLOT_GRID_MIN, LEAD_TIME_MIN } from '../domain/slots';
export { DB_VERSION } from './local';

/* ---------------- lifecycle ---------------- */
export const initDB = () => repo.init();
export const saveDB = () => repo.save();
export const resetDB = () => repo.reset();
export const isReady = () => repo.isReady();
export const getDB = () => repo.snapshot();

/* ---------------- session ---------------- */
export const me = () => repo.me();
export const updateUserLocation = (userId: string, area: string, lat: number, lng: number) =>
  repo.updateUserLocation(userId, area, lat, lng);
export const setSession = (userId: string | null) => repo.setSession(userId);
export const deleteAccount = () => repo.deleteAccount();
export const requestPasswordReset = (email: string) => repo.requestPasswordReset(email);
export const preparePasswordReset = (code?: string) => repo.preparePasswordReset(code);
export const updatePassword = (pass: string) => repo.updatePassword(pass);
export const getAuthToken = () => repo.getAuthToken();

/* ---------------- lookups ---------------- */
export const userById = (id: string) => repo.userById(id);
export const profileOf = (id: string) => repo.profileOf(id);
export const myProfile = () => repo.myProfile();
export const servicesOf = (providerId: string) => repo.servicesOf(providerId);
export const activeServicesOf = (providerId: string) => repo.activeServicesOf(providerId);
export const serviceOf = (id: string | null | undefined) => repo.serviceOf(id);
export const catOf = (id: string) => repo.catOf(id);
export const reviewsOf = (providerId: string) => repo.reviewsOf(providerId);
export const portfolioOf = (providerId: string) => repo.portfolioOf(providerId);
export const isFav = (customerId: string, providerId: string) => repo.isFav(customerId, providerId);
export const unreadCount = (userId: string) => repo.unreadCount(userId);
export const markNotifRead = (notifId: string) => repo.markNotifRead(notifId);
export const markAllNotifsRead = (userId: string) => repo.markAllNotifsRead(userId);
export const customerName = (id: string) => repo.customerName(id);
export const minPrice = (providerId: string) => repo.minPrice(providerId);

/* ---------------- availability ---------------- */
export const availMap = (providerId: string) => repo.availMap(providerId);
export const providerSlots = (providerId: string, serviceId: string, date: string) =>
  repo.providerSlots(providerId, serviceId, date);

/* ---------------- bookings ---------------- */
export async function createBooking(
  customerId: string,
  serviceId: string,
  date: string,
  start: string | null,
  location: string,
  notes: string,
  visitLat?: number,
  visitLng?: number,
  parkingInstructions?: string
): Promise<{ err?: string; booking?: Booking }> {
  const res = await repo.createBooking({ customerId, serviceId, date, start, location, notes, visitLat, visitLng, parkingInstructions });
  return res.err ? { err: res.err } : { booking: res.value };
}

export const setBookingStatus = (bookingId: string, byCustomer: boolean, action: BookingAction, reason?: string) =>
  repo.setBookingStatus(bookingId, byCustomer, action, reason);
export const setBookingStatusAdmin = (bookingId: string, status: Parameters<typeof repo.setBookingStatusAdmin>[1]) =>
  repo.setBookingStatusAdmin(bookingId, status);
export const setPaymentStatus = (bookingId: string, status: Parameters<typeof repo.setPaymentStatus>[1], method?: string, reason?: string) =>
  repo.setPaymentStatus(bookingId, status, method, reason);

/* ---------------- payouts (payments both sides) ---------------- */
export const savePayoutAccount = (
  providerId: string,
  input: Parameters<typeof repo.savePayoutAccount>[1]
) => repo.savePayoutAccount(providerId, input);
export const payoutAccountOf = (providerId: string) => repo.payoutAccountOf(providerId);
export const payoutsFor = (providerId: string) => repo.payoutsFor(providerId);
export const setPayoutStatus = (payoutId: string, status: Parameters<typeof repo.setPayoutStatus>[1]) =>
  repo.setPayoutStatus(payoutId, status);

/* ---------------- refunds & weekly payout runs (money rules) ---------------- */
export const requestRefund = (bookingId: string, reason: string) => repo.requestRefund(bookingId, reason);
export const handleRefundRequest = (requestId: string, approve: boolean, note?: string) =>
  repo.handleRefundRequest(requestId, approve, note);
export const refundRequestOf = (bookingId: string) => repo.refundRequestOf(bookingId);
export const refundRequests = () => repo.refundRequests();
export const runWeeklyPayoutBatch = () => repo.runWeeklyPayoutBatch();
export const confirmPayoutBatch = (batchId: string) => repo.confirmPayoutBatch(batchId);
export const payoutBatches = () => repo.payoutBatches();

/* ---------------- reviews ---------------- */
export async function addReview(
  bookingId: string,
  rating: number,
  comment: string
): Promise<{ err?: string; review?: Review }> {
  const res = await repo.addReview(bookingId, rating, comment);
  return res.err ? { err: res.err } : { review: res.value };
}

/* ---------------- favourites ---------------- */
export const toggleFavourite = (customerId: string, providerId: string) =>
  repo.toggleFavourite(customerId, providerId);

/* ---------------- provider catalogue ---------------- */
export const updateProfile = (providerId: string, patch: Parameters<typeof repo.updateProfile>[1]) =>
  repo.updateProfile(providerId, patch);
export const upsertService = (svc: Parameters<typeof repo.upsertService>[0]) => repo.upsertService(svc);
export const deleteService = (id: string) => repo.deleteService(id);
export const setServiceActive = (id: string, active: boolean) => repo.setServiceActive(id, active);
export const addPortfolioItem = (providerId: string, serviceId: string, art: string, caption: string, photo?: string) =>
  repo.addPortfolioItem(providerId, serviceId, art, caption, photo);
export const removePortfolioItem = (id: string) => repo.removePortfolioItem(id);

/* ---------------- availability management ---------------- */
export const setAvailability = (providerId: string, day: number, on: boolean, start?: string, end?: string) =>
  repo.setAvailability(providerId, day, on, start, end);
export const addBreak = (providerId: string, day: number, start: string, end: string) =>
  repo.addBreak(providerId, day, start, end);
export const removeBreak = (id: string) => repo.removeBreak(id);
export const addBlocked = (providerId: string, date: string, start: string, end: string, reason: string) =>
  repo.addBlocked(providerId, date, start, end, reason);
export const removeBlocked = (id: string) => repo.removeBlocked(id);

/* ---------------- trust, verification, admin ---------------- */
export const setVerification = (providerId: string, v: Parameters<typeof repo.setVerification>[1]) =>
  repo.setVerification(providerId, v);
export const requestVerification = (providerId: string) => repo.requestVerification(providerId);

/* ---------------- identity documents (PRD-03, PRD §7) ---------------- */
export const saveIdentityDoc = (
  providerId: string,
  type: Parameters<typeof repo.saveIdentityDoc>[1],
  front: string,
  back?: string | null
) => repo.saveIdentityDoc(providerId, type, front, back);
export const removeIdentityDoc = (providerId: string) => repo.removeIdentityDoc(providerId);
export const identityDoc = (providerId: string) => repo.identityDoc(providerId);
export const setCategoryActive = (id: string, active: boolean) => repo.setCategoryActive(id, active);

/* ---------------- specialist applications & certifications (PRD-04, ARD-PRO-02) ---------------- */
export const saveApplicationDraft = (providerId: string) => repo.saveApplicationDraft(providerId);
export const submitApplication = (applicationId: string) => repo.submitApplication(applicationId);
export const reviewApplication = (input: Parameters<typeof repo.reviewApplication>[0]) => repo.reviewApplication(input);
export const getApplication = (providerId: string) => repo.getApplication(providerId);
export const saveCredentialEvidence = (
  providerId: string,
  input: Parameters<typeof repo.saveCredentialEvidence>[1]
) => repo.saveCredentialEvidence(providerId, input);
export const updateCredentialEvidence = (
  providerId: string,
  credentialId: string,
  input: Parameters<typeof repo.updateCredentialEvidence>[2]
) => repo.updateCredentialEvidence(providerId, credentialId, input);
export const reviewCredential = (
  credentialId: string,
  decision: Parameters<typeof repo.reviewCredential>[1]
) => repo.reviewCredential(credentialId, decision);
export const listCredentialEvidence = (applicationId: string) => repo.listCredentialEvidence(applicationId);

/* ---------------- customer addresses (TDD §5) ---------------- */
export const saveCustomerAddress = (customerId: string, input: Parameters<typeof repo.saveCustomerAddress>[1]) =>
  repo.saveCustomerAddress(customerId, input);
export const listCustomerAddresses = (customerId: string) => repo.listCustomerAddresses(customerId);

/* ---------------- provider travel / coverage (TDD §5) ---------------- */
export const saveTravelProfile = (providerId: string, input: Parameters<typeof repo.saveTravelProfile>[1]) =>
  repo.saveTravelProfile(providerId, input);
export const getTravelProfile = (providerId: string) => repo.getTravelProfile(providerId);

/* ---------------- analytics ---------------- */
export const track = (input: Parameters<typeof repo.track>[0]) => repo.track(input);
export const events = () => repo.events();

/* ---------------- moderation ---------------- */
export const fileReport = (input: Parameters<typeof repo.fileReport>[0]) => repo.fileReport(input);
export const resolveReport = (
  reportId: string,
  resolution: string,
  action: Parameters<typeof repo.resolveReport>[2],
  status?: Parameters<typeof repo.resolveReport>[3]
) => repo.resolveReport(reportId, resolution, action, status);
export const reports = () => repo.reports();
