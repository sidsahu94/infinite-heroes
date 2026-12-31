# PLATFORM COMPATIBILITY — INFINITE HEROES

**Ladder:** Implemented → Compiles → Packaged → Installed → Launched → Functionally tested → Tested on physical hardware → Production deployed.

| Platform | Implemented | Launched | Functionally Tested | Physical Hardware | Cloud Deployed | Notes |
|---|---|---|---|---|---|---|
| **Web (Desktop Chrome / Edge)** | ✅ | ✅ | ✅ (`render`, `realm-ui`, `a11y`, `rewards`, `ecosystem-ui`) | ✅ (local Windows Chromium) | Config ready (`cloud/`) | 1440x900 tested; auto-detects software WebGL vs GPU |
| **Web (Mobile Browser 375x812)** | ✅ | ✅ | 🟡 Chromium 375x812 viewport emulation (`scrollWidth === 375`) | ❌ No physical phone/tablet run yet | Config ready | Responsive horizontal nav + touch virtual stick overlay |
| **Windows Native (UE5 `.exe`)** | ❌ | ❌ | ❌ | ❌ | ❌ | Engine is Three.js + Node.js, not UE5 |
| **Android Native (`.apk`/Play)** | ❌ | ❌ | ❌ | ❌ | ❌ | Deferred under ₹0 upfront budget ($25 Play Console fee; launch Web first) |
| **iOS Native (`.ipa`/App Store)** | ❌ | ❌ | ❌ | ❌ | ❌ | Deferred (requires macOS/Xcode + $99/yr Apple Dev Program) |

## Cross-Platform Strategy (₹0 Launch Route)
- **Web-First Cross-Play:** Single browser codebase serves desktop & mobile users over HTTPS/WSS (`cloud/oracle/Caddyfile` + Cloudflare Pages).
- **Cloud-Backed Progression:** All player accounts, heroes, suit customizations, loadouts, inventories, wallets, and Quest/Battle Pass states live on the authoritative server (`data/infinite-heroes.db`, mirrored in Supabase PostgreSQL SQL migration), so players signing in across devices keep identical progression.
