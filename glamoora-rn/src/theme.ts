import { Platform } from 'react-native';

export const C = {
  brand: '#A87182',
  brand600: '#96626F',
  brand700: '#7E4F5C',
  brand800: '#5F3A46',
  brand100: '#F2E4E7',
  brand50: '#FAF3F5',
  bg: '#FDFAFB',
  ink: '#332227',
  ink2: '#5C464C',
  ink3: '#93797F',
  line: '#F0E1E4',
  line2: '#E5D2D6',
  white: '#FFFFFF',
  gold: '#B98A3E',
  goldBg: '#F7EEDD',
  green: '#3E7C59',
  greenBg: '#E4F0E9',
  amber: '#A9761F',
  amberBg: '#F9EFDC',
  red: '#B04A4A',
  redBg: '#F7E4E4',
  plum: '#4A3238',
};

export const R = { sm: 9, md: 12, lg: 16, xl: 22, pill: 999 };

export const SERIF = Platform.select({
  web: "Georgia, 'Times New Roman', serif",
  default: 'serif',
});

export const GRADS: Record<string, [string, string]> = {
  g1: ['#A87182', '#7E4F5C'],
  g2: ['#C99AA5', '#96626F'],
  g3: ['#8A5A66', '#5F3A46'],
  g4: ['#B98A3E', '#8A6524'],
  g5: ['#6E5A63', '#46363E'],
  g6: ['#C4A0AB', '#7E4F5C'],
};
export const AV_COLORS = ['#A87182', '#8A5A66', '#B98A3E', '#6E5A63', '#96626F', '#7E4F5C'];

// ---------- Warm Glass Hybrid tokens ----------
export const GLASS = {
  // Card surface: soft warm-white with hint of blush
  cardBg: 'rgba(255,251,252,0.82)',
  cardBorder: 'rgba(255,255,255,0.72)',
  cardInnerGlow: 'rgba(255,255,255,0.88)',

  // Navigation & topbar frosted surfaces
  navBg: 'rgba(253,250,251,0.80)',
  navBorder: 'rgba(240,225,228,0.70)',

  // Chip tint
  chipBg: 'rgba(242,228,231,0.75)',
  chipBorder: 'rgba(255,255,255,0.60)',

  // Elevated shadow — warm rosy glow beneath cards
  cardShadow: '0 2px 0 rgba(255,255,255,0.88) inset, 0 8px 24px rgba(168,113,130,0.18), 0 1px 3px rgba(74,50,56,0.08)',
  navShadow: '0 -1px 0 rgba(255,255,255,0.70) inset, 0 -8px 24px rgba(168,113,130,0.10)',

  // Hero glass panel overlay (auth / splash)
  heroPanel: 'rgba(255,255,255,0.13)',
  heroPanelBorder: 'rgba(255,255,255,0.30)',

  // Stat box glass
  statBg: 'rgba(255,251,252,0.78)',
  statBorder: 'rgba(255,255,255,0.65)',
};
