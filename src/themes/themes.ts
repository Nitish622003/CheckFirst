import type { ThemeId, ThemeMeta } from '../core/domain/types';

export const THEME_CATALOG: ThemeMeta[] = [
  {
    id: 'atelier-ivory',
    name: 'Atelier Ivory',
    era: 'Editorial Broadsheet',
    tagline: 'Architectural rag paper, mitered 8px corners & pine ink rules',
    tierLabel: 'Signature',
    isDark: false,
    swatches: ['#F6F3EC', '#FFFFFF', '#141715', '#0F5132'],
    craftNotes: 'Sharp mitered borders, broadsheet divider rules, zero heavy shadows.',
  },
  {
    id: 'sovereign-noir',
    name: 'Sovereign Noir',
    era: 'Private Swiss Vault',
    tagline: 'Smoked obsidian glass, gold refraction bevels & brass spotlight',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#070709', '#111116', '#F4EFE4', '#D4AF37'],
    craftNotes: 'Frosted glass blur, champagne brass rim light, radial vault sheen.',
  },
  {
    id: 'cashmere-brass',
    name: 'Cashmere & Brass',
    era: 'Boutique Stationery',
    tagline: 'Borderless warm linen cards, 24px soft geometry & antique brass',
    tierLabel: 'Ultra-Luxury',
    isDark: false,
    swatches: ['#EDE8DF', '#FAF7F1', '#1D1814', '#8F6A29'],
    craftNotes: 'Zero harsh outlines—depth built with warm floating linen layers.',
  },
  {
    id: 'velvet-oxblood',
    name: 'Velvet Oxblood',
    era: 'Mayfair Cordovan',
    tagline: 'Double-stitched leather inset borders & burnished rose-gold ink',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#12090C', '#1D0F14', '#F8EFEA', '#DF9F86'],
    craftNotes: 'Tailored stitched inset double-rules and warm pearl highlights.',
  },
  {
    id: 'swiss-cobalt',
    name: 'Swiss Technical',
    era: 'Braun / Leica Grid',
    tagline: '2px industrial corners, grotesque display & monospace telemetry',
    tierLabel: 'Precision',
    isDark: false,
    swatches: ['#F1F4F9', '#FFFFFF', '#0B1324', '#1D4ED8'],
    craftNotes: 'Swaps serif headers for stark geometric grotesque + crisp grid rules.',
  },
  {
    id: 'clarity-max',
    name: 'Clarity Max (50+)',
    era: 'High-Contrast 21:1',
    tagline: 'Pure black on white, 2px frames & 1.14x oversized tap targets',
    tierLabel: 'Accessible',
    isDark: false,
    swatches: ['#FFFFFF', '#FFFFFF', '#000000', '#003B8E'],
    craftNotes: 'Zero translucent glass or faint text—built for effortless senior readability.',
  },
];

export function applyTheme(themeId: ThemeId): void {
  const meta = THEME_CATALOG.find((t) => t.id === themeId) ?? THEME_CATALOG[0];
  document.documentElement.setAttribute('data-theme', meta.id);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', meta.swatches[0]);
}
