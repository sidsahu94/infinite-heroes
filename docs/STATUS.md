# Development Status — the honest ledger (Updated 2026-12-14)

> **Registry Truth Source:** `shared/registry.js` (`69` features: **`36` implemented · `15` partial · `15` planned · `1` refused · `2` infeasible**), verified by `tests/unit/registry.test.js` and `node tools/build-registry.mjs`.

## Highlights Added Across Phases 1–4 + Cloud/Monetization Sprint

- **Gameplay & Core Universe**: Authoritative 20 Hz simulation (`server/game/room.js` + `realmroom.js`), 4 distinct playable heroes, 5 arena biomes, 5 deployable missions, melee + blocking/parry + lock-on, Grimslate boss + multi-phase Vault Warden with weak-point seams, 5 verified puzzle kinds with monotonic hints, MMR Elo matchmaking (`shared/rating.js`).
- **Player Ecosystem**: Hero Suit Lab customization (with local privacy-safe palette sampler), Weapon Loadouts & Crafting Station, Cosmetic Credit Store, Season 01 Battle Pass, UTC Daily Operations, Intelligence Quiz Terminal, Friends/DM/Blocking/Reporting, Guilds with leader transfer, Hero HQ 3D Sanctuary, and declarative Sandboxed Creator Studio (launchable in real Rooms).
- **Commerce & Legal Sandbox (`server/commerce.js`)**: Database Migration v5 (**52 SQLite tables**), `IH_PAYMENT_MODE=sandbox` default (₹0 / zero real charges), idempotent sandbox checkout, HMAC-SHA256 receipt verification, isolated currency wallets (`gameplay_credits`, `premium_shards`, `event_tokens`, `creator_earnings`), refund entitlement revocation, SQL `CHECK (competitive_advantage = 0)`, real DB telemetry (`analytics_events` + RBAC `business-analytics`).
- **Cloud-First & Laptop-Light Tooling**: Supabase PostgreSQL migration (`cloud/supabase/migrations/001_infinite_heroes.sql` + RLS), Cloudflare Worker & R2 CDN manifest builder (`dist-cdn/manifest.json`: 29 files, 8.76 MB), Oracle Always Free `systemd` + `Caddyfile`, GitHub Actions remote CI (`.github/workflows/ci.yml`), adaptive software WebGL optimization (`client/js/game.js`), and `375x812` responsive UI.

## What Stays Honestly Unclaimed / Partial / Planned
- **Unreal Engine 5 / Native Mobile APKs / IPAs**: Not built (`ENG-002`: infeasible here; ₹0 Web-first distribution chosen instead of $25 Play / $99/yr Apple fees).
- **Photogrammetry Face Upload (`AUTH-003`)**: Explicitly **refused** (DPDP / GDPR biometric compliance).
- **Live Cloud Deployment & Postgres Adapter**: Configs/migrations are ready, but live URL provisioning and a runtime `pg` DB driver adapter for `server/db.js` await user cloud credentials.
- **Physical Mobile Hardware & 50–100 Player Load Benchmarks**: Not yet executed.
- **Future Mode Expansions**: Open-world terrain streaming, Battle Royale zone shrinkage, drivable vehicles, WebRTC voice chat, i18n, replays/spectating remain in `shared/registry.js` cleanly prioritized for later phases.

For detailed technical, cloud, and legal documentation see [COMPLETE_PROJECT_AUDIT.md](../audit/COMPLETE_PROJECT_AUDIT.md), [CLOUD_AND_DEPLOYMENT_STRATEGY.md](CLOUD_AND_DEPLOYMENT_STRATEGY.md), and [MONETIZATION_AND_LEGAL_COMPLIANCE.md](MONETIZATION_AND_LEGAL_COMPLIANCE.md).
