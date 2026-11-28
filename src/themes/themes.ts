import type { ThemeId, ThemeMeta } from '../core/domain/types';

export const THEME_CATALOG: ThemeMeta[] = [
  {
    id: 'ledger-ivory',
    name: 'Ledger Ivory',
    tagline: 'Warm bone cardstock & deep pine emerald',
    tierLabel: 'Signature',
    isDark: false,
    swatches: ['#F6F4EF', '#FFFFFF', '#141715', '#0F5132'],
  },
  {
    id: 'sovereign-noir',
    name: 'Sovereign Noir',
    tagline: 'Carbon velvet & 24K champagne gold',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#09090B', '#121215', '#F5F0E6', '#D4AF37'],
  },
  {
    id: 'cashmere-brass',
    name: 'Cashmere & Brass',
    tagline: 'Raw linen parchment & brushed antique brass',
    tierLabel: 'Ultra-Luxury',
    isDark: false,
    swatches: ['#EFECE6', '#FAF8F4', '#1C1917', '#8F6D2E'],
  },
  {
    id: 'velvet-oxblood',
    name: 'Velvet Oxblood',
    tagline: 'Deep cordovan leather & burnished rose gold',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#130B0E', '#1D1115', '#F7EFEA', '#D99B82'],
  },
  {
    id: 'jade-atelier',
    name: 'Jade Atelier',
    tagline: 'Botanical deep jade & champagne celadon',
    tierLabel: 'Ultra-Luxury',
    isDark: true,
    swatches: ['#0A1512', '#11221C', '#ECF3EF', '#C8B273'],
  },
  {
    id: 'obsidian-studio',
    name: 'Obsidian Studio',
    tagline: 'Matte slate studio & calm sage mint',
    tierLabel: 'Modern',
    isDark: true,
    swatches: ['#0D0F10', '#16191C', '#F2F0EC', '#34D399'],
  },
  {
    id: 'editorial-terracotta',
    name: 'Editorial Terracotta',
    tagline: 'Sunlit cream paper & burnt sienna ink',
    tierLabel: 'Modern',
    isDark: false,
    swatches: ['#FAF3E8', '#FFFDF9', '#241914', '#B84314'],
  },
  {
    id: 'cobalt-swiss',
    name: 'Cobalt Swiss',
    tagline: 'Swiss poster alabaster & electric cobalt',
    tierLabel: 'Modern',
    isDark: false,
    swatches: ['#F2F5FA', '#FFFFFF', '#0F172A', '#1D4ED8'],
  },
  {
    id: 'clarity-max',
    name: 'Clarity Max (50+)',
    tagline: '21:1 pure contrast, 2px borders, 1.14x text',
    tierLabel: 'Accessible',
    isDark: false,
    swatches: ['#FFFFFF', '#FFFFFF', '#000000', '#003B8E'],
  },
];

export function applyTheme(themeId: ThemeId): void {
  const meta = THEME_CATALOG.find((t) => t.id === themeId) ?? THEME_CATALOG[0];
  document.documentElement.setAttribute('data-theme', meta.id);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', meta.swatches[0]);
  }
}
