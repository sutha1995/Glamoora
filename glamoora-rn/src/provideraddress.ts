/**
 * Public provider location shown to customers.
 *
 * Provider base addresses are kept in full for the studio itself (geocoding,
 * distance and studio settings), but customers should only ever see an
 * approximate district/Taman and state. Unit numbers, building names, street
 * names and postcodes are deliberately dropped before display.
 */

const STATE_ALIASES: Record<string, string> = {
  johor: 'Johor',
  kedah: 'Kedah',
  kelantan: 'Kelantan',
  melaka: 'Melaka',
  malacca: 'Melaka',
  'negeri sembilan': 'Negeri Sembilan',
  pahang: 'Pahang',
  perak: 'Perak',
  perlis: 'Perlis',
  'pulau pinang': 'Pulau Pinang',
  penang: 'Pulau Pinang',
  sabah: 'Sabah',
  sarawak: 'Sarawak',
  selangor: 'Selangor',
  terengganu: 'Terengganu',
  'kuala lumpur': 'Kuala Lumpur',
  kl: 'Kuala Lumpur',
  'wp kuala lumpur': 'Kuala Lumpur',
  'w.p. kuala lumpur': 'Kuala Lumpur',
  'wilayah persekutuan kuala lumpur': 'Kuala Lumpur',
  labuan: 'Labuan',
  'wp labuan': 'Labuan',
  'w.p. labuan': 'Labuan',
  'wilayah persekutuan labuan': 'Labuan',
  putrajaya: 'Putrajaya',
  'wp putrajaya': 'Putrajaya',
  'w.p. putrajaya': 'Putrajaya',
  'wilayah persekutuan putrajaya': 'Putrajaya',
};

const STREET_RE = /\b(jalan|jln|lorong|lor|persiaran|lebuh|lebuhraya|pintu|lintang|susur|off)\b/i;
const BUILDING_RE = /\b(unit|apt|apartment|apartmen|residence|residences|condominium|condo|tower|menara|suite|suites|plaza|mall|block|blok|building|bangunan|hotel|kompleks|complex|wisma|level|tingkat|lot|no)\b/i;

function canonicalState(raw: string): string | null {
  return STATE_ALIASES[raw.trim().toLowerCase().replace(/\s+/g, ' ')] ?? null;
}

export function publicProviderLocation(addr: string): string {
  const raw = (addr || '').trim();
  if (!raw) return '';

  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return '';

  let state = '';
  for (const part of parts) {
    const found = canonicalState(part);
    if (found) state = found;
  }

  let district = '';
  for (const original of parts) {
    let part = original;
    if (canonicalState(part)) continue;

    part = part.replace(/^\d{5}\s+/, '').trim();
    if (!part || /^\d{5}$/.test(part) || /^[0-9]+[a-z]?$/i.test(part)) continue;
    if (STREET_RE.test(part) || BUILDING_RE.test(part)) continue;
    if (/^[a-z][-/]\d/i.test(part)) continue;

    part = part.replace(/\s+area$/i, '').trim();
    if (!part) continue;
    if (state && part.toLowerCase() === state.toLowerCase()) continue;
    district = part;
    break;
  }

  if (district && state) return `${district}, ${state}`;
  if (district) return district;
  return state || 'Malaysia';
}
