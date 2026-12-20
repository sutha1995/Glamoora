import { Platform } from 'react-native';

/**
 * Design tokens — modern-minimal-luxury system.
 *
 * Keys are stable app-wide; values were retuned from the hot-magenta palette to a
 * warm-ivory base with a single deep-berry accent, a champagne gold highlight and
 * warm near-black ink. Pink is now reserved for the logo mark only, so surfaces
 * read calm and expensive instead of monotone.
 *
 * See ../docs/DESIGN.md for the rationale and usage rules.
 */
export const C = {
  /** Accent — brand text, icons, active states (deep berry). */
  brand: '#7A1F42',
  /** Slightly lifted accent for pressed/highlight states. */
  brand600: '#94294F',
  /** Deep accent for text/icons on light surfaces. */
  brand700: '#5E1732',
  /** Darkest accent tone, used sparingly. */
  brand800: '#3A0F20',
  /** Soft accent tint — chips, wells, quiet fills. */
  brand100: '#EFE1E5',
  /** Lightest accent tint. */
  brand50: '#F6EDEF',
  /** Logo blush — decorative washes and accents only; never text on white. */
  blush: '#F9BCDB',
  /** Airy blush wash for hero backgrounds and icon wells. */
  blushSoft: '#FBE7F0',
  /** Rose accent derived from the logo's pink — gradient CTAs and large accents. */
  rose: '#B23A63',
  /** Deep rose for pressed/emphasis on light surfaces. */
  roseDeep: '#8E2A4E',
  /** Primary action — the one high-emphasis CTA per view. */
  act: '#7A1F42',
  /** Page base — warm ivory. */
  bg: '#F7F3EC',
  /** Primary readable text — warm near-black. */
  ink: '#1C1815',
  /** Secondary copy. */
  ink2: '#5A524A',
  /** Muted / meta copy (kept ≥4:1 on ivory for small text). */
  ink3: '#6F665C',
  /** Hairline dividers. */
  line: '#ECE5DA',
  /** Stronger borders. */
  line2: '#DCD3C5',
  white: '#FFFFFF',
  gold: '#9C7B34',
  goldBg: '#F3EAD6',
  green: '#2F6B4F',
  greenBg: '#E6F0E9',
  amber: '#8A651F',
  amberBg: '#F5EDDA',
  red: '#A32B24',
  redBg: '#F8E4E1',
  /** Inverse surface — dark headings and high-emphasis dark fills. */
  plum: '#241F1A',
};

export const R = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 };

export const SERIF = Platform.select({
  web: "Georgia, 'Times New Roman', serif",
  default: 'serif',
});

export const GRADS: Record<string, [string, string]> = {
  g1: ['#7A1F42', '#3A0F20'],
  g2: ['#94294F', '#5E1732'],
  g3: ['#2E5C4A', '#1C1815'],
  g4: ['#9C7B34', '#6A4E1C'],
  g5: ['#5A4A55', '#241F1A'],
  g6: ['#B98A9E', '#7A1F42'],
  /** Rose → berry — the signature primary-CTA gradient. */
  gRose: ['#C2416B', '#7A1F42'],
  /** Airy blush wash for hero backdrops. */
  gBlush: ['#FBE7F0', '#F7F3EC'],
};
export const AV_COLORS = ['#7A1F42', '#8A6A2E', '#2E5C4A', '#5A4A55', '#9C7B34', '#6A2F3E'];

// ---------- Minimal luxe surface tokens ----------
export const GLASS = {
  // Card surface: flat white with a warm hairline.
  cardBg: '#FFFFFF',
  cardBorder: 'rgba(28,24,21,0.07)',
  cardInnerGlow: '#FFFFFF',

  // Navigation & topbar frosted surfaces
  navBg: 'rgba(247,243,236,0.86)',
  navBorder: 'rgba(28,24,21,0.08)',

  // Chip tint — quiet neutral by default.
  chipBg: '#FFFFFF',
  chipBorder: 'rgba(28,24,21,0.10)',

  // Elevated shadow — soft, neutral, with a faint berry warmth.
  cardShadow: '0 1px 2px rgba(28,24,21,0.04), 0 12px 28px -18px rgba(122,31,66,0.16)',
  navShadow: '0 -1px 0 rgba(28,24,21,0.05)',
  /** Soft rose lift for the one primary CTA. */
  ctaShadow: '0 10px 22px -12px rgba(122,31,66,0.55)',

  // Hero glass panel overlay (auth / splash).
  heroPanel: 'rgba(255,255,255,0.30)',
  heroPanelBorder: 'rgba(255,255,255,0.55)',

  // Stat box glass
  statBg: '#FFFFFF',
  statBorder: 'rgba(28,24,21,0.07)',
};
