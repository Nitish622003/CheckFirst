import type { ThemeId, ThemeMeta } from '../core/domain/types';
import { syncNativeSystemBars } from '../platform/nativeShieldBridge';

export const THEME_CATALOG: ThemeMeta[] = [
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    era: 'Frosted Spatial Glassmorphism',
    tagline: 'Translucent blur(28px) glass cards over ambient sapphire-teal mesh',
    tierLabel: 'Modern UI',
    isDark: false,
    swatches: ['#E8F1FA', '#FFFFFF', '#0D1B2A', '#0284C7'],
    craftNotes: 'Layered specular white top bevels, saturated backdrop blur, luminous mesh orbs.',
  },
  {
    id: 'aurora-velvet',
    name: 'Dark Graphite',
    era: 'Clean Consumer Dark',
    tagline: 'Deep graphite surfaces, crisp borders & emerald highlights',
    tierLabel: 'Modern UI',
    isDark: true,
    swatches: ['#0B0F17', '#131A26', '#F1F5F9', '#10B981'],
    craftNotes: 'Balanced low-glare dark surfaces with high-legibility emerald accents.',
  },
  {
    id: 'neo-brutal',
    name: 'Neo-Brutalist Pop',
    era: 'Hard Ink & Offset Shadow',
    tagline: 'Thick 2.5px ink frames, 4px offset hard shadows & physical press physics',
    tierLabel: 'Modern UI',
    isDark: false,
    swatches: ['#FFFDF4', '#FFFFFF', '#111111', '#FFCC00'],
    craftNotes: 'Zero blur, razor graphic contrast, physical depressible buttons.',
  },
  {
    id: 'bento-pastel',
    name: 'Soft Clay Bento',
    era: 'Tactile Claymorphism',
    tagline: '28px rounded pillowed clay surfaces, soft ambient lift & coral accents',
    tierLabel: 'Modern UI',
    isDark: false,
    swatches: ['#EDF1F7', '#F9FBFF', '#1E2433', '#E11D48'],
    craftNotes: 'Inner porcelain rim highlight paired with soft multi-stop clay shadows.',
  },
  {
    id: 'cyber-kinetic',
    name: 'Kinetic Terminal',
    era: 'Dot-Grid Fintech HUD',
    tagline: 'Matrix dot-grid canvas, sharp telemetry cards & electric emerald neon',
    tierLabel: 'Modern UI',
    isDark: true,
    swatches: ['#05070B', '#0B1018', '#E5F2EC', '#10B981'],
    craftNotes: 'Architectural dot matrix, monospace headers, laser-sharp 4px geometry.',
  },
  {
    id: 'sovereign-noir',
    name: 'Sovereign Noir',
    era: 'Private Swiss Gold Vault',
    tagline: 'Smoked obsidian glass, gold refraction bevels & brass spotlight',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#070709', '#111116', '#F4EFE4', '#D4AF37'],
    craftNotes: 'Champagne brass rim light, serif editorial prestige, deep vault shadows.',
  },
  {
    id: 'cashmere-brass',
    name: 'Cashmere & Brass',
    era: 'Boutique Linen Stationery',
    tagline: 'Borderless warm linen cards, soft elevation & antique brass',
    tierLabel: 'Ultra-Luxury',
    isDark: false,
    swatches: ['#EDE8DF', '#FAF7F1', '#1D1814', '#8F6A29'],
    craftNotes: 'Zero harsh outlines—depth sculpted purely with warm shadows.',
  },
  {
    id: 'velvet-oxblood',
    name: 'Velvet Oxblood',
    era: 'Mayfair Cordovan Leather',
    tagline: 'Double-stitched leather inset borders & burnished rose-gold ink',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#12090C', '#1D0F14', '#F8EFEA', '#DF9F86'],
    craftNotes: 'Tailored stitched inset double-rules and warm pearl highlights.',
  },
  {
    id: 'atelier-ivory',
    name: 'Daylight Clean',
    era: 'Default Modern Consumer',
    tagline: 'Pure white elevated cards over neutral slate canvas with emerald clarity',
    tierLabel: 'Signature',
    isDark: false,
    swatches: ['#F5F7FA', '#FFFFFF', '#0F172A', '#009966'],
    craftNotes: 'Clean geometric hierarchy, hairline borders & generous whitespace.',
  },
  {
    id: 'swiss-cobalt',
    name: 'Swiss Technical',
    era: 'Braun / Leica Grid',
    tagline: '2px industrial corners, grotesque display & monospace telemetry',
    tierLabel: 'Signature',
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
  void syncNativeSystemBars(meta.swatches[0], meta.isDark);
}
