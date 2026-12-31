---
version: "4.0.0"
name: "Infinite Heroes — AAA Sci-Fi Spatial Game Universe"
---

# DESIGN.md — Infinite Heroes

## 1. Visual Identity & Art Direction (Decoupled from SaaS Dashboards)

Infinite Heroes is an **original AAA sci-fi multiplayer action game universe**, NOT a business dashboard.

- **Spatial First**: Full-viewport live 3D environments (Three.js PBR materials, dynamic faction lighting, volumetric atmosphere, animated cameras, orbital hero turntables, weapon inspection bays, and sector vistas).
- **Zero SaaS Dashboard Chrome on Lobby/Hub**: Do NOT wrap the game hub inside a `240px` left sidebar + rectangular bordered action card grid + empty stat boxes. Use floating, diegetic, game-native navigation anchored cleanly over the live 3D stage.
- **Depth, Lighting & VFX Encouraged**: Layered translucent HUD panels (`backdrop-filter` where helpful), dynamic rim lighting, faction glows, specular metal bevels, purposeful CGI/VFX bursts, and fluid spatial camera transitions (respecting `prefers-reduced-motion`).
- **Typography**:
  - Display / Titles: `'Oxanium'` / `'Orbitron'` (bold sci-fi geometric display, uppercase permitted for tactical game labels)
  - UI / HUD: `'Rajdhani'` (clean angular gaming sans)
  - Telemetry / Cooldowns: `'JetBrains Mono'` (`tabular-nums`)
- **Preserved Engineering Contracts**: Keep all Playwright & unit test hooks (`.nav-item[data-view=...]`, `#screen-splash`, `#screen-hub`, `#hud`, `#showcase-preview`, `.mission-card`, `.hero-card`, simulation IDs, WebSocket multiplayer, and game mechanics) intact.
- **Faction Color Grading**: Dynamic per-hero/biome atmospheric lighting (`vector_warden` cyan/cobalt, `bulwark_seven` crimson/amber, `voltgar` ultraviolet/arc, `whisper` emerald/stealth).

## 2. Core Screen Experiences

- **Splash & Entry**: Full-screen cinematic 3D title scene with minimal diegetic play trigger.
- **Command Hub / Lobby**: Live 3D hero turntable centered unobstructed in viewport; floating mode selector & squad dock with zero text-on-pedestal overlap.
- **Heroes / Suit Lab**: Full-height character inspection camera with orbit/zoom and diegetic loadout specs.
- **Armory / Loadout**: 3D/schematic weapon inspection stage with rarity lighting.
- **Missions / Sectors**: Illustrated/3D biome vistas instead of plain text lists.
- **In-Game Combat HUD**: Crisp diegetic health/shield bars, directional radar, unobtrusive killfeed (`#killfeed` static inside `.hud-top-right`), and compact controls strip.

## 3. Verification

Run `.agents/workflows/visual-qa.md` plus `npm run test:unit` and `npm run test:ui` after implementation changes.
