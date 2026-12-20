/**
 * Privacy-safe navigation handoff for at-home visits (PRD §7 spirit).
 *
 * The provider sees the full shared address inside the app (participants
 * only, enforced by the repository). When handing off to Google Maps, Waze
 * or TuJu, we pass only street-level approximated coordinates — the exact
 * doorstep pin, gate codes and access instructions never leave the app
 * through a URL.
 */
import { Linking } from 'react-native';
import { approxCoords } from '../domain/tracking';

export { approxCoords };

export function gmapsDirections(lat: number, lng: number): string {
  const p = approxCoords(lat, lng);
  return 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lng + '&travelmode=driving';
}

export function wazeDirections(lat: number, lng: number): string {
  const p = approxCoords(lat, lng);
  return 'https://waze.com/ul?ll=' + p.lat + '%2C' + p.lng + '&navigate=yes';
}

/**
 * TuJu has no public turn-by-turn deep link: its navigation button hands off
 * to Google Maps. Keep the TuJu option on the same coordinate-only safe URL.
 */
export function tujuDirections(lat: number, lng: number): string {
  return gmapsDirections(lat, lng);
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
