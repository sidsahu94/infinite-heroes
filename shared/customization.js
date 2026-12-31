/**
 * INFINITE HEROES — Hero Customization, Cosmetics & Armory Catalog
 * -----------------------------------------------------------------
 * Shared single source of truth for parametric suit customization,
 * PBR material finishes, unlockable/craftable skins, hover-bikes,
 * and HQ displays. Server validates every input through sanitizeCustomization().
 */

export const MATERIAL_FINISHES = {
  standard: { id: 'standard', name: 'Tactical Alloy', metalness: 0.55, roughness: 0.42 },
  carbon:   { id: 'carbon',   name: 'Carbon Weave',   metalness: 0.35, roughness: 0.62 },
  chrome:   { id: 'chrome',   name: 'Chrome Titanium',metalness: 0.90, roughness: 0.18 },
  plasma:   { id: 'plasma',   name: 'Plasma Core',    metalness: 0.65, roughness: 0.25, emissiveBoost: 1.4 },
};

export const HELMET_STYLES = ['default', 'visor', 'crest', 'hood'];
export const BACK_STYLES   = ['default', 'none', 'cape', 'thruster', 'wings'];
export const EMBLEMS       = ['nexus', 'vanguard', 'vault', 'storm', 'shadow'];

export const RARITY_COLORS = {
  common: '#B8C2CE',
  uncommon: '#34D399',
  rare: '#28D7FF',
  epic: '#FF6B4A',
  legendary: '#D9AD55',
  mythic: '#9278C8',
};

/**
 * Unified cosmetic & collectible catalog.
 * Zero pay-to-win stats; all items are earned via level, credits, Battle Pass, or Realm victory.
 */
export const COSMETIC_CATALOG = {
  warden_pristine: {
    id: 'warden_pristine', name: 'Pristine Alloy', heroId: 'vector_warden', kind: 'skin', rarity: 'uncommon',
    desc: 'Untarnished pre-lockout orbital plating.', unlockAtLevel: 3, priceCredits: 350,
    colors: { primary: 0xdbeafe, secondary: 0x1e293b, accent: 0x38bdf8, glow: 0x7dd3fc }, finish: 'chrome',
  },
  warden_ion: {
    id: 'warden_ion', name: 'Ion Burn', heroId: 'vector_warden', kind: 'skin', rarity: 'rare',
    desc: 'Titanium scorched cyan by atmospheric reentry.', unlockAtLevel: 6, priceCredits: 600,
    colors: { primary: 0x0f172a, secondary: 0x1e1b4b, accent: 0x22d3ee, glow: 0x06b6d4 }, finish: 'plasma',
  },
  warden_chronos: {
    id: 'warden_chronos', name: 'Chronos Vanguard', heroId: 'vector_warden', kind: 'skin', rarity: 'legendary',
    desc: 'Obsidian-and-gold prototype battle suit from Season 01.', unlockAtLevel: 99, priceCredits: 1800,
    colors: { primary: 0x181c24, secondary: 0x0b0e14, accent: 0xf59e0b, glow: 0xffd166 }, finish: 'chrome',
  },
  bulwark_dress: {
    id: 'bulwark_dress', name: 'Dress Colors', heroId: 'bulwark_seven', kind: 'skin', rarity: 'uncommon',
    desc: 'Ceremonial Linebreaker crimson and ivory.', unlockAtLevel: 4, priceCredits: 400,
    colors: { primary: 0xe2e8f0, secondary: 0x7f1d1d, accent: 0xfbbf24, glow: 0xfde68a }, finish: 'standard',
  },
  bulwark_rust: {
    id: 'bulwark_rust', name: 'Siege Worn', heroId: 'bulwark_seven', kind: 'skin', rarity: 'rare',
    desc: 'Thirty days holding the Sector 9 breach.', unlockAtLevel: 8, priceCredits: 700,
    colors: { primary: 0x78350f, secondary: 0x1c1917, accent: 0xf97316, glow: 0xfb923c }, finish: 'carbon',
  },
  voltgar_ascend: {
    id: 'voltgar_ascend', name: 'Ascendant Storm', heroId: 'voltgar', kind: 'skin', rarity: 'epic',
    desc: 'Superheated superconductor coils pulsing violet.', unlockAtLevel: 7, priceCredits: 950,
    colors: { primary: 0x312e81, secondary: 0x090d16, accent: 0xc084fc, glow: 0xe879f9 }, finish: 'plasma',
  },
  whisper_null: {
    id: 'whisper_null', name: 'Nullskin', heroId: 'whisper', kind: 'skin', rarity: 'epic',
    desc: 'Refractive stealth weave salvaged from Null Phantoms.', unlockAtLevel: 9, priceCredits: 1100,
    colors: { primary: 0x111827, secondary: 0x030712, accent: 0x34d399, glow: 0x6ee7b7 }, finish: 'carbon',
  },
  cosmetic_warden_crown: {
    id: 'cosmetic_warden_crown', name: 'Warden\'s Crown', heroId: 'any', kind: 'skin', rarity: 'legendary',
    desc: 'Awarded to Champions of The Forbidden Realm.', unlockAtLevel: 99, priceCredits: 0,
    colors: { primary: 0x1f2937, secondary: 0x0f172a, accent: 0xfbbf24, glow: 0x5fc9ff }, finish: 'chrome',
  },
  bike_vector9: {
    id: 'bike_vector9', name: 'Vector-9 Hover-Bike', heroId: 'any', kind: 'vehicle', rarity: 'epic',
    desc: 'Twin-thruster reconnaissance skimmer for open districts.', unlockAtLevel: 99, priceCredits: 1200,
    colors: { primary: 0xf59e0b, secondary: 0x111827, accent: 0xfef08a, glow: 0xfbbf24 }, finish: 'chrome',
  },
  bike_neoshadow: {
    id: 'bike_neoshadow', name: 'Neo-Shadow Hover-Bike', heroId: 'any', kind: 'vehicle', rarity: 'mythic',
    desc: 'Zero-acoustic interceptor cycle.', unlockAtLevel: 99, priceCredits: 2400,
    colors: { primary: 0x111827, secondary: 0x05070d, accent: 0xff5566, glow: 0xff5566 }, finish: 'plasma',
  },
  emote_salute: {
    id: 'emote_salute', name: 'Apex Recon Salute', heroId: 'any', kind: 'emote', rarity: 'uncommon',
    desc: 'Signature squad deployment salute.', unlockAtLevel: 2, priceCredits: 250,
  },
  trophy_titan: {
    id: 'trophy_titan', name: 'Grimslate Core Holo-Trophy', heroId: 'any', kind: 'trophy', rarity: 'rare',
    desc: 'Holographic relic displayed in your Hero HQ.', unlockAtLevel: 5, priceCredits: 500,
  },
};

export function sanitizeHexColor(val, fallback) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.min(0xffffff, Math.floor(val)));
  }
  if (typeof val === 'string') {
    const clean = val.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return parseInt(clean, 16);
  }
  return fallback;
}

export function sanitizeCustomization(hero, raw = {}) {
  const baseColors = hero?.colors || { primary: 0x2f7bff, secondary: 0x0b2d5c, accent: 0x7fe8ff, glow: 0x7fe8ff };
  const scale = Number(raw.armorScale);
  return {
    helmetStyle: HELMET_STYLES.includes(raw.helmetStyle) ? raw.helmetStyle : 'default',
    backStyle: BACK_STYLES.includes(raw.backStyle) ? raw.backStyle : 'default',
    materialFinish: MATERIAL_FINISHES[raw.materialFinish] ? raw.materialFinish : 'standard',
    emblem: EMBLEMS.includes(raw.emblem) ? raw.emblem : 'nexus',
    armorScale: Number.isFinite(scale) ? Math.max(0.88, Math.min(1.18, Math.round(scale * 100) / 100)) : 1.0,
    primaryColor: sanitizeHexColor(raw.primaryColor, baseColors.primary),
    secondaryColor: sanitizeHexColor(raw.secondaryColor, baseColors.secondary),
    accentColor: sanitizeHexColor(raw.accentColor, baseColors.accent),
    glowColor: sanitizeHexColor(raw.glowColor, baseColors.glow),
  };
}

export function numToHex(n) {
  return '#' + (Number(n || 0) & 0xffffff).toString(16).padStart(6, '0');
}
