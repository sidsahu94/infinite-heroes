---
version: "3.0.0"
name: "Infinite Heroes - Sector 9 AAA Military-Fantasy Spatial System"
---

# DESIGN.md - Infinite Heroes

## 1. Visual Theme & Art Direction

Infinite Heroes uses a **cinematic futuristic military-fantasy** visual system built on **OLED Canvas** (`#050505`), **Obsidian** (`#080B12`), **Deep Tactical Navy** (`#101827`), **Graphite** (`#191E28`), and **Gunmetal** (`#303945`), framed by **Champagne Gold** (`#D9AD55`), **Brushed Silver** (`#B8C2CE`), **Electric Cyan** (`#28D7FF`), **Crimson** (`#A52D42`), **Emerald** (`#34D399`), and **Ultraviolet** (`#9278C8`) faction accents.

- **Single Source of Truth**: `client/css/theme.css` + `client/css/components.css` + `client/css/main.css` + `client/js/components.js` + `tailwind.config.ts` share the exact same tokens across all 13 navigation views, boot/splash screens, modals, and HUD.
- **Anti-Slop Craft**: Crisp `2px` architectural corners, `1px` specular metallic borders, solid/translucent obsidian elevation (`rgba(12, 18, 30, 0.84)` without blur), zero decorative gradients, zero drop shadows, zero hover transform bounce, zero emojis, zero em dashes.
- **Spatial Showcases & Environments**:
  - Command Sanctuary: 3D turntable with dual-axis orbital reticles, companion drone, faction lighting, and zero-clipping responsive deck.
  - Heroes / Suit Lab: Faction-lit hero profiles (`vector_warden` cyan/cobalt, `bulwark_seven` crimson/gold, `voltgar` ultraviolet/arc, `whisper` emerald/stealth).
  - Loadout / Armory: Inline SVG weapon telemetry schematic (`VX-9 Plasma Rifle` / equipped primary) + rarity-accented slots.
  - Missions / Sector Biomes: Custom architectural SVG vistas for all 5 biomes.
  - Hero HQ: Architectural 3D penthouse deck with skyline towers and 3 holographic hero pedestals.
- **Combat HUD (`#hud`)**: Segmented cyan shield bar over gold/amber health bar, crimson `LIVES 3`, compact two-row controls strip, radar with concentric range rings and directional player triangle.

## 2. Palette Tokens (`client/css/theme.css`)

| Token | Hex / Value | Role |
| :--- | :--- | :--- |
| `--bg-void` | `#050505` | OLED canvas backdrop |
| `--bg-obsidian` | `#080B12` | Nav rail, boot console, deep frames |
| `--bg-navy` | `#101827` | Active nav, unlocked battle pass tiers, tactical navy |
| `--bg-glass` | `#191E28` | Graphite primary panel surface |
| `--bg-elevated` | `#232A36` | Elevated interactive plate & modal surface |
| `--bg-gunmetal` | `#303945` | Structural hardware dividers |
| `--ink-ice` | `#E8E9E6` | Warm white primary ink |
| `--ink-silver` | `#B8C2CE` | Brushed silver secondary labels |
| `--accent-sovereign-gold` | `#D9AD55` | Champagne gold primary CTAs, active nav, rewards |
| `--accent-aurora-cyan` | `#28D7FF` | Electric cyan telemetry, shield bar, conduits |
| `--accent-crimson-flare` | `#A52D42` | Crimson combat alerts, danger actions, lives pill |
| `--accent-emerald-pulse` | `#34D399` | Online pulse, healing, stealth faction |
| `--accent-coral-epic` | `#FF6B4A` | Coral epic rarity & hostile blips |
| `--accent-astral-violet` | `#9278C8` | Ultraviolet mythic rarity & arc faction |

## 3. Typography & Hierarchy

- **Display**: `'Cinzel', 'Palatino Linotype', 'Book Antiqua', Georgia, serif`
- **Body / UI**: `'Rajdhani', 'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif`
- **Telemetry / Cooldowns / Numbers**: `'IBM Plex Mono', ui-monospace, monospace` with `font-variant-numeric: tabular-nums`
