/**
 * Privacy-safe navigation handoff for at-home visits (PRD §7 spirit).
 *
 * The provider sees the full shared address inside the app (participants
 * only, enforced by the repository). When handing off to Google Maps or
 * Waze, we pass only street-level approximated coordinates — the exact
 * doorstep pin, gate codes and access instructions never leave the app
 * through a URL.
 */
import { Linking } from 'react-native';

/**
 * Round to 3 decimals (~110 m). Good enough to navigate to the street;
 * deliberately not precise enough to mark the exact unit/door.
 */
export function approxCoords(lat: number, lng: number): { lat: number; lng: number } {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { lat: r(lat), lng: r(lng) };
}

export function gmapsDirections(lat: number, lng: number): string {
  const p = approxCoords(lat, lng);
  return 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lng + '&travelmode=driving';
}

export function wazeDirections(lat: number, lng: number): string {
  const p = approxCoords(lat, lng);
  return 'https://waze.com/ul?ll=' + p.lat + '%2C' + p.lng + '&navigate=yes';
}

/** Opens Google Maps directions; falls back to Waze when unavailable. */
export async function openDirections(lat: number, lng: number): Promise<void> {
  const url = gmapsDirections(lat, lng);
  try {
    const ok = await Linking.canOpenURL(url);
    await Linking.openURL(ok ? url : wazeDirections(lat, lng));
  } catch {
    // Nothing to do if no map app can be opened.
  }
}
