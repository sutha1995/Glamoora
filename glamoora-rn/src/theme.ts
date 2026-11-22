import { Platform } from 'react-native';

/**
 * Design tokens — see ../docs/DESIGN.md §2 (wireframe Tailwind theme).
 * Keys are stable app-wide; values follow the approved hot-magenta palette.
 */
export const C = {
  /** Primary — brand text, icons, active states (#B90061). */
  brand: '#B90061',
  /** Bright pink for pressed/highlight (#DF227A, tertiary container). */
  brand600: '#DF227A',
  /** Deep primary for text/icons on light surfaces (#8E0049). */
  brand700: '#8E0049',
  /** Darkest primary tone (#3E001D, on-primary-fixed). */
  brand800: '#3E001D',
  /** Secondary-fixed soft pink (#FBDAEA). */
  brand100: '#FBDAEA',
  /** Secondary-container chips and icon wells (#F8D7E7). */
  brand50: '#F8D7E7',
  /** Primary action — main CTAs (#E6007A). One per view. */
  act: '#E6007A',
  bg: '#FFF8F9',
  ink: '#1F1A1D',
  ink2: '#5B3F47',
  ink3: '#8F6F77',
  line: '#EFE6E9',
  line2: '#E3BDC6',
  white: '#FFFFFF',
  gold: '#B98A3E',
  goldBg: '#F7EEDD',
  green: '#3E7C59',
  greenBg: '#E4F0E9',
  amber: '#A9761F',
  amberBg: '#F9EFDC',
  red: '#BA1A1A',
  redBg: '#FFDAD6',
  /** Inverse surface — dark headings and high-emphasis dark fills (#342F31). */
  plum: '#342F31',
};

export const R = { sm: 8, md: 12, lg: 12, xl: 16, pill: 999 };

export const SERIF = Platform.select({
  web: "Georgia, 'Times New Roman', serif",
  default: 'serif',
});

export const GRADS: Record<string, [string, string]> = {
  g1: ['#B90061', '#8E0049'],
  g2: ['#DF227A', '#B90061'],
  g3: ['#C7006B', '#5E0030'],
  g4: ['#B98A3E', '#8A6524'],
  g5: ['#705765', '#342F31'],
  g6: ['#F191C2', '#B90061'],
};
export const AV_COLORS = ['#B90061', '#DF227A', '#B98A3E', '#705765', '#8E0049', '#E6007A'];

// ---------- Warm Glass Hybrid tokens ----------
export const GLASS = {
  // Card surface: white with a blush outline (outline-variant at low alpha)
  cardBg: 'rgba(255,255,255,0.85)',
  cardBorder: 'rgba(227,189,198,0.55)',
  cardInnerGlow: 'rgba(255,255,255,0.92)',

  // Navigation & topbar frosted surfaces
  navBg: 'rgba(255,248,249,0.85)',
  navBorder: 'rgba(227,189,198,0.60)',

  // Chip tint — secondary container at low alpha
  chipBg: 'rgba(248,215,231,0.55)',
  chipBorder: 'rgba(255,255,255,0.65)',

  // Elevated shadow — soft pink glow beneath cards (DESIGN.md §2.3)
  cardShadow: '0 2px 0 rgba(255,255,255,0.90) inset, 0 8px 24px rgba(185,0,97,0.10), 0 1px 3px rgba(31,26,29,0.06)',
  navShadow: '0 -1px 0 rgba(255,255,255,0.70) inset, 0 -8px 24px rgba(185,0,97,0.08)',

  // Hero glass panel overlay (auth / splash — sits on the #F9BCDB brand field)
  heroPanel: 'rgba(255,255,255,0.30)',
  heroPanelBorder: 'rgba(255,255,255,0.55)',

  // Stat box glass
  statBg: 'rgba(255,255,255,0.80)',
  statBorder: 'rgba(255,255,255,0.70)',
};
