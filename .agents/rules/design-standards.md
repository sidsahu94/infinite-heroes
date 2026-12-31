# Infinite Heroes — Design & Visual Standards

1. **Follow `DESIGN.md` v4.0.0**: Infinite Heroes is a full-viewport 3D sci-fi multiplayer game — NOT a SaaS dashboard. Rich PBR lighting, atmospheric gradients, translucency, VFX, and diegetic HUD geometry are explicitly encouraged.
2. **Preserve all Playwright & unit test hooks**: Keep `.nav-item[data-view=...]`, `#screen-splash`, `#screen-hub`, `#hud`, `#showcase-preview`, `.mission-card`, `.hero-card`, and game simulation IDs intact.
3. **Zero Overlap / Zero Clipping**:
   - Hero tagline/name labels must never overlap the 3D pedestal ring.
   - `#killfeed` flows inside `.hud-top-right` (`position: static`), never colliding with `#hud-district`.
   - `.hud-director` maintains clearance from `.hud-top-left` and `.hud-top-right`.
4. **Verify Visually**: Run `.agents/workflows/visual-qa.md`, `npm run test:unit`, and `npm run test:ui` after client changes.
