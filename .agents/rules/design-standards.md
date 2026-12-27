# Infinite Heroes — Design & Visual Standards

1. **Follow `DESIGN.md` strictly**: All tokens live in `client/css/theme.css` (`Sanctuary Navy-Slate & Brushed-Gold`). Never introduce purple gradients, emojis in UI chrome, wireframe debug rings, or conflicting stylesheets.
2. **Preserve all Playwright & unit test hooks**: Keep `.nav-item[data-view=...]`, `#screen-splash`, `#screen-hub`, `#hud`, `#showcase-preview`, `.mission-card`, `.hero-card`, and game simulation IDs intact.
3. **Zero Overlap / Zero Clipping**:
   - All Command deck columns must fit comfortably within `1440x900` without hiding `Recent Operations` or covering the 3D hero rig.
   - `#killfeed` must flow inside `.hud-top-right` (`position: static`), never colliding with `#hud-district`.
   - `.hud-director` must maintain clearance from `.hud-top-left` and `.hud-top-right`.
4. **Verify Visually**: After any client CSS/HTML/3D change, run `.agents/workflows/visual-qa.md` and `npm run test:unit` + `npm run test:ui`.
