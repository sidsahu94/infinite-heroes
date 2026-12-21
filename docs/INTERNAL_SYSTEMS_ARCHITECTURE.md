# INFINITE HEROES — Internal Layer Architecture & Operations Ledger

This document audits the back-of-house **"operating system"** layers (Sections 1–22 and Sections A–R of the Production Internal Systems Architecture) against what is genuinely built and tested in this repository versus what requires cloud/native mobile infrastructure at launch.

---

## Summary Implementation Status Matrix

| Internal Layer | What Is Implemented & Tested Locally | Deferred / Requires External Mobile or Cloud Fleet |
|---|---|---|
| **1–2. Runtime & Character Internals** | Authoritative 20 Hz `Room` state machine (`idle`/`running`/`won`/`lost`), input clamping, HP+Shield+Armor damage pipeline, stealth/overdrive/slow status buffs, parry/revive/cover barriers, object lifecycle & cleanup (`dispose()`), `Room.getDiagnostics()` tick over-budget & desync counters | Native C++/UE5 ECS memory pools (`TArray` object pooling), full ragdoll & IK limbs, destructible static geometry walls |
| **3–5. Combat, Inventory & World Systems** | Server-side weapon/ability cooldowns, melee cones/lines, projectiles with homing/bounce, Forbidden Realm multi-stage puzzle verification, 64-object sandboxed Creator Studio blueprints (`validateCustomMap`), shrinking Void Storm zones, atomic ground loot crates | Multi-hitbox headshot limbs, penetration material physics, 8×8 km streamed navmesh + terrain chunking |
| **6–9. Vehicles, Visuals, Audio & AI** | Parametric hero rigs, suit customization, orbiting holographic companion drones, procedural WebAudio combat/FX soundscapes, multi-type Null enemy AI + multi-phase Warden/Titan bosses | Physical multiplayer vehicle driving/seat replication, HRTF spatial FMOD/Wwise audio occlusion, humanized bot-fill squads |
| **10–11. Match Lifecycle & Networking** | Authenticated WebSocket gateway, sequence numbers, snapshot interpolation (`100ms`), auto-reconnect (`tryReconnect`), duplicate-result prevention, atomic progression grants | Binary UDP quantization/bit-packing, PVS line-of-sight network culling, multi-region relay clusters |
| **12–13. Identity, Sessions & Data Integrity** | Guest quick-play (`is_guest = 1`) + permanent account upgrade (`upgradeGuestAccount`), Scrypt + SHA-256 session tokens, expiring suspension state machine (`ban_expires_at`), double-entry `currency_ledger`, Migration v1–v7, DSAR JSON export & deletion, reserved/homoglyph/Zalgo name validation (`shared/moderation.js`) | Google/Apple/Facebook OAuth merging, OTP/2FA SMS delivery, cross-region DB sharding & automated PITR backups |
| **14–16. Commerce, Anti-Cheat & Safety** | Direct catalog, HMAC-signed sandbox receipts (`CommerceService`), atomic refunds, promo codes (`redeem_codes`), idempotent Reward Mailbox (`player_mail`), single/mass GM Compensation (`sendCompensation`), friend/block/report pipeline, chat/DM profanity + Zalgo filter (`sanitizeChatText`) | Live Google Play Billing / Apple StoreKit webhooks, Play Integrity / App Attest root detection, ML voice/toxicity screening |
| **17–22. Live-Ops, Monitoring, CI & Analytics** | Remote Config (`remote_config`), deterministic Feature Flags (`feature_flags`) & **Emergency Kill Switches** (`setKillSwitch`), min-client semver gate (`getRuntimeConfig`), Live-Ops Announcements (`announcements`), GM Player Inspector (`inspectPlayer`), client runtime telemetry (`client_telemetry`), RBAC Business Analytics (`getBusinessAnalytics`), GitHub Actions CI + Playwright QA | Kafka/BigQuery warehouse ETL, Sentry native crash symbolication, physical Android device cloud farms, staged store rollouts (`1% -> 100%`) |

---

## Core Internal Modules Added (Migration v7)

1. **`shared/moderation.js`** — Unicode NFKD diacritic/Zalgo stripping, leetspeak homoglyph normalization (`0->o`, `1->i`, `3->e`, `4->a`, `5->s`, `7->t`), reserved staff/system callsign blocking, and chat profanity masking.
2. **`server/internals.js` (`InternalsService`)** — Owns `remote_config`, `feature_flags` (deterministic cohort bucketing + emergency kill switches enforced on WebSocket matchmaking & HTTP routes), idempotent `player_mail` rewards & GM outage compensation, `announcements`, GM 360° player inspection (`inspectPlayer`), timed suspensions (`setAccountBan`), and `client_telemetry` + live room tick diagnostics.
3. **`server/game/room.js` Diagnostics** — Every 20 Hz room step measures execution duration (`overbudgetTicks > 40ms`) and tracks out-of-bounds/non-finite movement payloads (`desyncAnomalies`).

---

## Explicitly Infeasible in Local Sandbox (Preserved Honestly)

- **Multi-Region Dedicated Game Server Orchestration (`Agones`/`GameLift` warm pools, UDP 30–128 Hz, 100 players):** Requires funded cloud VMs and native UE5/C++ Linux headless server builds.
- **Mobile Store Attestation & Native OS Hardware Hooks (Play Integrity, App Attest, thermal/battery governors, `Firebase Cloud Messaging`):** Require compiled `.apk`/`.ipa` mobile wrappers.
- **Enterprise Data Pipeline (`Perforce`, `Kafka`, `BigQuery`, `AppsFlyer` MMP):** Unnecessary overhead until post-launch scale exceeds single PostgreSQL capacity.
