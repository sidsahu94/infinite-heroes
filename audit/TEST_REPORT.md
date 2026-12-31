# TEST REPORT — INFINITE HEROES

**Environment:** Windows 11 laptop (~8 GB RAM), Node.js v22.20.0, Playwright Chromium headless (SwiftShader WebGL2).
**Command:** `npm test` (`node tools/run-all.mjs` — isolated throwaway temp DBs per suite, ports `3123` for integration and `3124` for Chromium UI).
**Note on final verification:** After fixing `.hub-main` scroll reset in `client/js/ui.js` and view transition opacity in `client/css/main.css`, the full `npm test` suite is re-run and verified before release readiness is reported.

---

## Suite Structure

1. **Unit tests (`tests/unit/*.test.js` — 9 files, 134 tests)**
   - `battlepass-daily.test.js` (10): Battle Pass XP feeding, UTC daily rollover isolation, single-payout enforcement, cosmetic equip validation.
   - `combat.test.js` (16): Damage ordering/armor, 4 original hero kits, 5 enemy archetypes, ult gating, solo lives & squad revive.
   - `commerce.test.js` (4): Zero pay-to-win SQL `CHECK (competitive_advantage = 0)`, idempotent sandbox checkout & receipt HMAC signature verification, isolated currency wallets, refund entitlement revocation, RBAC business analytics denial/reporting.
   - `ecosystem.test.js` (12): Suit customization sanitization, armory/loadout/crafting/store, quizzes, social/blocks/DM, guilds leader transfer, HQ, sandboxed Creator Studio validation, RBAC admin bans & feature flags.
   - `matchmaking.test.js` (9): Skill-proximity grouping, cross-mission isolation, outlier handling.
   - `rating-persistence.test.js` (9): Elo rating durability, unique `(user_id, match_key)` idempotency.
   - `rating.test.js` (17): Provisional K, team asymmetry, tier continuity.
   - `realmgen.test.js` (17): Deterministic Forbidden Realm expedition generator + structural validation.
   - `realmroom.test.js` (24): 6-act Realm state machine, proximity/answer gating, monotonic hint tiers, Warden seams, Verdict, champion grant.
   - `registry.test.js` (11): Feature registry integrity, dependency acyclicity, evidence backing, summary accuracy, doc sync.
   - `world-collision.test.js` (8): Collider push-out, sub-step clamping, arena bounds, `heightAt`.

2. **Integration tests (`tests/integration/*.test.js` — 6 files, 18 tests over real HTTP + WebSockets)**
   - `battlepass-api.test.js` (4): Auth gating, one-time premium pass debit, daily claim, claim-all, cosmetic equip over HTTP.
   - `commerce-api.test.js` (1): Health payment mode, SHA-256 asset manifest, sandbox checkout + idempotency replay + refund revocation + 403 non-staff business analytics.
   - `ecosystem-api.test.js` (1): End-to-end REST + WS suite for customizer, armory/craft, social/block/DM, guilds, HQ, Creator Studio publish/like/lobby launch, account password revoke, GDPR export & deletion, RBAC moderation.
   - `multiplayer.test.js` (4): Two real WS clients, private lobby code, hero selection, live snapshots & combat sync.
   - `realm.test.js` (1): Forbidden Realm end-to-end over WebSockets + DB-level idempotent champion reward proof.
   - `squad4.test.js` (3): 4-player squad victory, XP, `titan_felled` achievement, match history, idempotent `endMission`.
   - `verdict-rating.test.js` (4): Real Verdict MMR persistence vs co-op rating isolation and replay guard.

3. **Browser Playwright suites (`tests/ui/*.test.mjs` — 5 suites, 1440x900 desktop & 375x812 mobile)**
   - `a11y.test.mjs` (18 checks): Landmarks, ARIA live regions, accessible button names, reduce-motion propagation to `GameClient.reduceMotion`, high contrast, text scaling, reload persistence.
   - `ecosystem-ui.test.mjs`: Command Center lobby deck, Suit Customizer save, Armory/Loadout + Sandbox Digital Catalog, 5 missions + 5 biomes, Battle Pass, Social & Quiz terminal, 3D Hero HQ, Creator Studio grid/logic links, `375x812` mobile zero horizontal overflow (`scrollWidth === 375`).
   - `realm-ui.test.mjs`: Real keyboard navigation to all 3 Forbidden Realm altars, proximity modal, wrong-answer rejection, seal break, crafting UI, 0 page errors.
   - `render.test.mjs`: 3D WebGL scene pixel & triangle validation (`> 5000` tris), server-accepted ability casts + live cooldowns, keyboard movement, live HUD, 0 page errors.
   - `rewards.test.mjs`: Season 01 Battle Pass claim, daily quiz completion & claim, skin unlock & equip persistence, 0 page errors.

---

## Verified Honest Gaps (Not Claimed as Tested)
- **Physical Android / iOS hardware:** Not run on physical smartphones or tablets (tested only under Chromium `375x812` viewport emulation).
- **Real-hardware GPU FPS / high-concurrency load tests:** Not benchmarked at 50–100 concurrent players; browser suites run under SwiftShader CPU rasterization.
- **Live cloud deployment URL:** Configs exist (`cloud/`), but no external Cloudflare/Supabase/Oracle tenancy has been provisioned yet.
- **Native UE5 / Windows `.exe` / Android `.apk` / iOS `.ipa` builds:** Not possible in this Web-stack environment.
