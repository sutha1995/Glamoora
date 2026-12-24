/**
 * Address lookup helpers for checkout and nearby search.
 *
 * Coordinates come from the public Photon (OpenStreetMap) geocoder so a typed
 * street address produces a real map point, not just an area centre. On
 * native, expo-location's platform geocoder is used as a fallback. No API key
 * is required; callers handle a null result (offline or unknown address)
 * rather than guessing a location.
 */
import * as Location from 'expo-location';
import { Platform } from 'react-native';

export interface LatLng {
  lat: number;
  lng: number;
}

const PHOTON = 'https://photon.komoot.io';

function inMalaysia(lat: number, lng: number): boolean {
  return lat > 0.7 && lat < 7.6 && lng > 99 && lng < 120;
}

async function fetchJson(url: string): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function photonLine(feature: any): string {
  const p = feature?.properties || {};
  const street = [p.housenumber, p.street].filter(Boolean).join(' ') || p.name || '';
  const cityLine = [p.postcode, p.city || p.district || p.county].filter(Boolean).join(' ');
  const parts = [street, cityLine, p.state]
    .filter((v): v is string => !!v)
    .filter((v, i, arr) => arr.indexOf(v) === i);
  return parts.join(', ');
}

/** Resolve a street address to map coordinates, or null when it cannot be found. */
export async function geocodeAddress(addressLine: string): Promise<LatLng | null> {
  const query = addressLine.trim();
  if (!query) return null;
  const parts = query.split(',').map((s) => s.trim()).filter(Boolean);
  const candidates = [query];
  if (parts.length > 2) candidates.push(parts.slice(1).join(', '));
  for (const candidate of candidates) {
    const url = `${PHOTON}/api/?limit=1&lang=en&q=${encodeURIComponent(`${candidate}, Malaysia`)}`;
    const data = await fetchJson(url);
    const coords = data?.features?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && inMalaysia(lat, lng)) {
        return { lat, lng };
      }
    }
  }
  if (Platform.OS !== 'web') {
    try {
      const hits = await Location.geocodeAsync(query);
      const hit = hits[0];
      if (hit && inMalaysia(hit.latitude, hit.longitude)) {
        return { lat: hit.latitude, lng: hit.longitude };
      }
    } catch {
      // Platform geocoder unavailable; caller will ask the customer to retry.
    }
  }
  return null;
}

/** Turn GPS coordinates into a readable street address, or null when unavailable. */
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  if (Platform.OS !== 'web') {
    try {
      const places = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
      const g = places[0];
      if (g) {
        const street = [g.streetNumber, g.street].filter(Boolean).join(' ') || g.name || '';
        const cityLine = [g.postalCode, g.city || g.subregion || g.region].filter(Boolean).join(' ');
        const line = [street, cityLine, g.region]
          .filter((v): v is string => !!v)
          .filter((v, i, arr) => arr.indexOf(v) === i)
          .join(', ');
        if (line) return line;
      }
    } catch {
      // Fall through to Photon.
    }
  }
  const url = `${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=1&lang=en`;
  const data = await fetchJson(url);
  const line = photonLine(data?.features?.[0]);
  return line || null;
}
