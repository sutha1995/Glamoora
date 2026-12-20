import type { Booking } from '../types';

export const VISIT_TRACKING_LEAD_MINUTES = 60;
export const LOCATION_FRESH_MS = 3 * 60 * 1000;
const MYT_SUFFIX = '+08:00';

export type TrackingPhase = 'waiting' | 'open' | 'closed';

export function approxCoords(lat: number, lng: number): { lat: number; lng: number } {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { lat: round(lat), lng: round(lng) };
}

export function visitStartMs(date: string, start: string): number {
  return Date.parse(`${date}T${start}:00${MYT_SUFFIX}`);
}

export function visitEndMs(date: string, start: string, end?: string | null): number {
  const startMs = visitStartMs(date, start);
  if (!end) return startMs + 60 * 60 * 1000;
  const endMs = Date.parse(`${date}T${end}:00${MYT_SUFFIX}`);
  return Number.isFinite(endMs) && endMs > startMs ? endMs : startMs + 60 * 60 * 1000;
}

export function trackingOpensAt(date: string, start: string): number {
  return visitStartMs(date, start) - VISIT_TRACKING_LEAD_MINUTES * 60 * 1000;
}

type TrackingSchedule = Pick<Booking, 'date' | 'start' | 'end' | 'locType' | 'status'>;

export function trackingPhase(booking: TrackingSchedule, now: number = Date.now()): TrackingPhase {
  if (booking.locType !== 'customer' || booking.status !== 'confirmed' || !booking.start) return 'closed';
  const opensAt = trackingOpensAt(booking.date, booking.start);
  const endsAt = visitEndMs(booking.date, booking.start, booking.end);
  if (now < opensAt) return 'waiting';
  if (now >= endsAt) return 'closed';
  return 'open';
}

export function trackingOpen(booking: TrackingSchedule, now: number = Date.now()): boolean {
  return trackingPhase(booking, now) === 'open';
}

export function locationFresh(updatedAt: number, now: number = Date.now()): boolean {
  return now - updatedAt <= LOCATION_FRESH_MS;
}
