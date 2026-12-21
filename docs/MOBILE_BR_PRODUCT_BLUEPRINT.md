# INFINITE HEROES — Mobile Multiplayer Shooter Product Blueprint (Android & iOS)

> **Scope & Honesty Note:** This blueprint serves two functions: (1) a practical, production-grade 11-section product and technical design for taking **Infinite Heroes** to **Android and iOS** as an original cross-platform Battle Royale + short-match hero shooter, and (2) an honest capability ledger against the actual repository state as of Migration v6. Features marked **[Implemented Locally]** run today in our Node.js + WebGL (`Three.js`) + SQLite prototype; native mobile store builds (`.apk`/`.ipa`), 100-player UDP dedicated server fleets, and WebRTC proximity voice remain **[Launch / Infrastructure Dependent]**.

---

## Explicit Product & Constraint Assumptions

| Assumption | Value Assumed | Architectural & Plan Impact |
|---|---|---|
| **Target Platforms** | Android (API 26+, 3–4 GB RAM baseline) & iOS (iOS 15+, iPhone 11+ baseline), evolving from current Web/PC client | Forces aggressive LOD/draw-call budgets, touch-first HUD scaling, dynamic quality tiers, and low bandwidth snapshot delta framing; Play Billing & Apple StoreKit cannot ship inside our ₹0 browser MVP yet |
| **Initial Budget & Team** | ₹0 upfront infrastructure budget; solo developer + AI studio tooling | Prohibits paid multi-region dedicated UDP clusters at Day 0; MVP validates core combat, Battle Royale shrinking zone, progression, and social loop via single authoritative WebSocket server + hosted free-tier web portals (`Cloudflare Pages` / `Supabase` SQL) |
| **Engine Strategy** | Current playable client runs Three.js WebGL + Node.js 20 Hz simulation; UE5 C++ headers (`ue5/Source/InfiniteHeroes/`) scaffold native/mobile migration | Avoids burning months on heavyweight native Android packaging before retention and combat feel are validated |
| **Target Geography** | India & SEA mobile-first launch, expanding globally | Requires low-end device graphics presets, resilient reconnect handling on spotty 4G/5G cellular connections, INR-ready compliance (`Promotion and Regulation of Online Gaming Act, 2025`), and ₹0 pay-to-win strict cosmetics |
| **Match Capacity** | 1–4 player co-op & small-arena Battle Royale (`battle_royale`) in MVP; 40–100 players targeted at native UDP fleet launch | Keeps MVP server cost at ₹0 while proving authoritative ring shrink, ground loot, deployable cover, and server-side rewards |

---

## 1. Game Concept

- **Core Idea:** **Infinite Heroes** is an original futuristic tactical hero-shooter and survival universe set in Neo-Metropolis, Sector 9, and the Vault of the Sundered Sky. Players drop in as armored cyber-operatives (with swappable cosmetics and companion scout drones), combine gunplay/melee combos with class abilities, survive shrinking Void Storms, solve multi-stage Forbidden Realm cipher vaults, and squad up in 8–15 minute short-match loops.
- **Target Audience:** Competitive and social mobile-shooter players (16–30) across India, SEA, and global markets who enjoy the tactical survival stakes of PUBG Mobile, character skill expression of Free Fire, and snappy arena modes of COD Mobile—plus players who want puzzle/boss expeditions instead of nonstop TDM.
- **Unique Selling Proposition (USP):**
  1. **Original Hero Kit Synergy + Instant Aegis Cover (`G`):** Every hero wields 3 tactical abilities + Ultimate + universal deployable hard-light cover barriers inside a fast third-person combat loop.
  2. **The Forbidden Realm ("Survival of the Strongest"):** A signature PvEvP expedition combining multi-category cryptographic/frequency ciphers, environmental hazards, crafting, Guardian boss phases, and the dramatic final Verdict.
  3. **Zero Pay-to-Win Guarantee:** Strictly cosmetic skins, weapon finishes, hover-vehicles, and orbital companion scout drones; zero combat stats locked behind real currency.
- **Core Gameplay Loop:** Queue/Drop (`battle_royale`, `hollow_signal`, `forbidden_realm`, `arena_skirmish`) → Scavenge ground crates & Airdrops + fight Null patrols/players inside shrinking safe zone → Deploy tactical Aegis cover & chain hero Ultimates → Extract / Defeat Final Custodian / Win Ring → Receive server-verified XP, Credits, and Battle Pass progression.
- **Player-Retention Loop:** Daily contracts (with UTC reset countdown) → Battle Pass free & premium cosmetic tiers → Specialization Skill Nexus unlocks → Companion Drone collection & Customizer styling → Clan/Guild chat, Friends DMs, Custom Creator Maps, and Ranked MMR climbing.

---

## 2. Game Modes

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Apex Drop: Battle Royale (`battle_royale`) [Implemented Locally]** | Solo/Squad drop into a shrinking Void Storm (`44m → 8m`), periodic Airdrops, ground Medkits/Shield Cells, wave pressure & Apex Custodian finale | Delivers signature BR zone tension & replayability inside our 20 Hz server | **Must-have (MVP)** | Requires large 8×8 km streamed maps & 40–100 player UDP scaling for native mobile launch |
| **Operation: Hollow Signal (`hollow_signal`) [Implemented Locally]** | 1–4 player tactical objective mission: sever 4 relay pylons, repel waves, defeat multi-phase titan Grimslate | Immediate PvE onboarding & boss choreography testbed | **Must-have (MVP)** | Needs ongoing enemy variety so veteran squads stay challenged |
| **The Forbidden Realm (`forbidden_realm`) [Implemented Locally]** | Multi-act vault expedition with 20+ puzzle categories, hazards, gathering/crafting, Vault Warden & competitive Verdict | Flagship differentiator separating Infinite Heroes from generic BR shooters | **Should-have (Launch)** | Procedural cipher solvability must remain 100% deterministic; high tutorial clarity needed |
| **Trial: Endless Null / Training (`survival_trial`) [Implemented Locally]** | Wave survival & instant solo training deployment for testing controls, aim, and hero cooldowns | Zero-queue practice arena reduces early-churn for new mobile players | **Must-have (MVP)** | Bot/wave pacing should avoid empty pauses or unfair spikes |
| **Extraction: Storm Docks (`extraction_docks`) & Arena (`arena_skirmish`) [Implemented Locally]** | High-stakes relay recovery & fast Arctic incursion skirmish | Delivers CODM-style 5–8 minute quick sessions alongside BR | **Should-have (Launch)** | Splitting queues across too many modes hurts matchmaking speed early on |
| **Ranked Competitive Queue** | Skill-based MMR tiers (Bronze → Grandmaster) tracked in SQL (`player_rating`) with seasonal resets | Drives long-term mastery and retention | **Should-have (Launch)** | Smurfing & latency mismatches; requires backfill relaxation thresholds (`shared/rating.js`) |
| **Custom Rooms & Creator Worlds (`World of Wonder` style) [Implemented Locally]** | Private lobby invite codes + sandboxed 64-object Creator Studio maps with trigger logic links | Infinite community replayability without studio content bottlenecks | **Could-have (Future)** | Server-side schema validation critical so user logic never executes arbitrary code |

---

## 3. Player-Facing Features

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Guest Quick-Play + Account Upgrade [Implemented Locally]** | 1-tap `POST /api/auth/guest` creates instant session; `POST /api/auth/upgrade-guest` locks in permanent callsign without wiping progress | Eliminates onboarding friction (~30–40% higher Day-0 conversion on mobile) | **Must-have (MVP)** | Orphaned guest DB bloat; mitigate via TTL cleanup on inactive un-upgraded guests |
| **Secure Auth & Data Portability [Implemented Locally]** | Scrypt salted credentials, hashed sessions, passphrase rotation, JSON export & self-deletion | Builds player trust and satisfies DPDP / GDPR privacy rules | **Must-have (MVP)** | Credential stuffing; mitigated by per-IP and per-username rate buckets |
| **Hero Profile, MMR & Leaderboards [Implemented Locally]** | Career stats, hero mastery levels, top-player XP & MMR rating ladders | Social comparison and identity pride | **Must-have (MVP)** | Exposing private account metadata; strictly project public fields |
| **Friends, Squad Lobbies & 6-Char Invite Codes [Implemented Locally]** | Add/accept friends, private/public lobbies up to 4 players, ready state & join-in-progress | Co-op virality and higher retention in squad queues | **Must-have (MVP)** | Privacy leaks if public requests bypass user privacy preference (`public`/`friends`/`private`) |
| **Clans / Guilds & Real-Time Chat [Implemented Locally]** | Guild creation, roles, member roster, squad in-match chat & persistent 1:1 DMs | Deep social stickiness and community ownership | **Should-have (Launch)** | Chat spam/toxicity; requires server sanitization, profanity filtering, mute & block lists |
| **Safety, Reporting & Blocking [Implemented Locally]** | One-tap player block (`blocked_players`) and incident reporting (`player_reports`) queued for staff review | Mandatory App Store & Play Store compliance | **Must-have (MVP)** | False mass-reporting abuse; never auto-ban without human/staff audit thresholds |
| **Daily Missions, Quizzes & Achievements [Implemented Locally]** | UTC-reset contracts, universe-lore quizzes with explanations, milestone badges | Daily login habit formation without dark patterns | **Must-have (MVP)** | Clock desync between client & server; always compute day keys server-side (`UTC`) |
| **Promotional Redeem Codes (`redeem_codes`) [Implemented Locally]** | Single-use server-verified reward codes (e.g. `HEROES2026`, `CYBERDRONE`) tied to atomic ledger | Streamlined creator giveaways, launch campaigns, and compensation drops | **Should-have (Launch)** | Brute-force code guessing; apply strict per-account rate limit (`5/s` burst cap) |
| **Voice Chat (Proximity & Team)** | Real-time compressed voice channels with push-to-talk and mute controls | Essential tactical coordination for Ranked Squad BR | **Should-have (Launch)** | **Deferred locally:** Requires hosted WebRTC SFU / Vivox / EOS Voice relay + store age-gating |

---

## 4. Gameplay Systems

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Cross-Platform Movement & Combat [Implemented Locally]** | 3D third-person sprint, jump, double-tap dodge, light/heavy combo, timed parry/block & target lock-on | Responsive, skill-expressive combat loop across mouse/keyboard, gamepad & mobile touch | **Must-have (MVP)** | Client speed-hack risk; mitigate via server movement clamping (`moveEntity`) & cooldown verification |
| **Hero Kit + Specialization Nexus [Implemented Locally]** | 4 original launch heroes (Vanguard/Vector, Bulwark, Voltgar, Whisper) with 3 abilities + Ultimate + passive skill tree | Deep build variety without buying stat boosts | **Must-have (MVP)** | Balance outliers; maintain telemetry win-rate audits |
| **Deployable Tactical Cover (`G` / Aegis Wall) [Implemented Locally]** | Instant front-facing energy barrier (480 HP, 9s duration, 14s server cooldown) absorbing enemy hits | Delivers Free Fire Gloo Wall tactical skill play in open terrain | **Must-have (MVP)** | Pathing blocks & barrier stacking; enforce finite expiry and server cooldown |
| **Shrinking Safe Zone / Void Storm [Implemented Locally]** | Multi-phase containment ring that shrinks on timer and applies barrier-piercing storm damage outside | Forces dynamic rotations and prevents infinite stalling in BR | **Must-have (MVP)** | Sudden instant death feels unfair; warn players via 3D dome, minimap circle & phase banners |
| **Scavengable Loot & Airdrops [Implemented Locally]** | Ground Nano-Medkits, Shield Cells & legendary Apex Airdrop Cores picked up authoritatively via `interact` (`E`) | Core risk-reward BR scavenging cadence | **Must-have (MVP)** | Client double-claim exploits; delete loot item atomically inside server tick on first claim |
| **Revive & Teammate Spectate Camera [Implemented Locally]** | Knocked players can be revived by teammates within `3.5m`; dead squadmates smoothly spectate living teammates | Keeps squads engaged until wipe instead of quitting immediately | **Must-have (MVP)** | Camera jitter when spectated player teleports or dies; fallback cleanly |
| **Weapons, Attachments & Armor Customization [Implemented Locally]** | Primary/secondary weapons + sights/mags/muzzles + 52-piece parametric armor/helmet/cape customization | Visible personalization that drives store & Battle Pass value | **Should-have (Launch)** | High poly count on low-end phones; optimize via merged geometry & shared canvas PBR textures |
| **Companion Scout Drones [Implemented Locally]** | Cosmetic orbiting holo-drones (`aegis_spark`, `emerald_wisp`, `solar_kite`, `void_watcher`) rendered in 3D beside each player | High-margin non-P2W cosmetic collectible | **Should-have (Launch)** | Must never add unfair hitboxes or combat damage |
| **Drivable Vehicles & Ballistic Reloading** | Multi-seat cars, hover-bikes & hitscan/projectile weapon recoil patterns with manual reload | Essential for full 8×8 km Battle Royale traversal | **Could-have (Future)** | Server physics desync on high-ping mobile; requires lag-compensated vehicle replication in UE5 |
| **Match Replay & Kill-Cam** | Compact snapshot stream playback of the last 8 seconds before elimination | Crucial transparency against false cheating accusations | **Could-have (Future)** | Increases client RAM snapshot buffer size |

---

## 5. Screens and UI

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Splash / Access Terminal [Implemented Locally]** | Animated crest logo, Sign In, Register, **Guest Quick-Play**, live server ping & build status | Clean, instant first impression with zero clutter | **Must-have (MVP)** | Slow cold-start check; show non-blocking offline banner gracefully |
| **Interactive 3D Command Lobby [Implemented Locally]** | Live Three.js turntable with spline camera dolly, drag-to-spin hero showcase, Daily Missions & Deploy CTA | Immediate AAA feel before entering combat | **Must-have (MVP)** | GPU drain while idling in menu; cap canvas DPR smoothly on software/low-end hardware |
| **Heroes & Specialization Nexus [Implemented Locally]** | Hero roster cards, 5-axis SVG stat radar, orbital Skill Nexus & 3D suit customizer (matte/metallic/gloss/holo finishes) | Drives hero attachment and cosmetic revenue | **Must-have (MVP)** | Overwhelming text density; keep stats scannable (`tabular-nums`) |
| **Loadout, Armory, Companion Bay & Store [Implemented Locally]** | Equipped weapon telemetry, crafting table, cosmetic store, **Companion Drones**, **Redeem Code** input, & Sandbox checkout + Wallet Ledger | Single clean hub for gear, monetization, and transparency | **Must-have (MVP)** | UI overload on mobile widths; collapse grids to 1-column cleanly below `1100px` |
| **Matchmaking & Squad Room [Implemented Locally]** | Queue timer with solo fallback, 6-character party share codes, public room list, biome selector & ready indicators | Frictionless party assembly | **Must-have (MVP)** | Stale zombie lobbies; clean up empty lobbies immediately on disconnect |
| **Adaptive In-Match HUD + Customizer [Implemented Locally]** | Dynamic compass, Void Storm & enemy telemetry, minimap with safe-zone ring, 5 ability/cover cooldown slots, **HUD Scale & Opacity sliders**, and floating mobile touch controls | Prevents accidental taps on varied phone screen ratios (`375px` to tablets) | **Must-have (MVP)** | Tiny touch hit targets <44px; enforce responsive CSS + user scale sliders |
| **Match Results & Battle Pass Progression [Implemented Locally]** | Victory/Defeat summary, squad MVP breakdown, animated XP ring, new achievements, and instant Redeploy CTA | High-dopamine loop closure driving "one more match" clicks | **Must-have (MVP)** | Delayed DB flush; return authoritative rewards synchronously with `mission_end` |
| **Settings, Safety, Guest Upgrade & Admin Telemetry [Implemented Locally]** | Low/Med/High/Ultra GFX presets, A11y (Reduced Motion, High Contrast, Text Scaling), Guest Upgrade, Privacy, Support Tickets & RBAC Staff Analytics | Accessibility, self-service compliance & zero-cost live-ops oversight | **Must-have (MVP)** | Staff endpoints leaking to players; strictly enforce `role IN ('admin','moderator')` |

---

## 6. Application Components and Architecture

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Mobile Client Layer (Rendering, Input, Audio, Local Cache)** | Scene graph + LODs, virtual touch joystick + Gamepad API, WebAudio/MetaSounds synthesis, settings in localStorage, asset caching | Smooth 30–60 FPS across mid-tier phones | **Must-have (MVP)** | Thermal throttling & WebGL context loss; expose Low graphics preset (`0.6x` pixel ratio, shadows off) |
| **Authoritative 20 Hz Simulation Server [Implemented Locally]** | Owns movement bounds, cooldowns, zone damage, loot consumption, boss AI & reward calculation (`server/game/room.js`) | Stops memory-editing cheats completely | **Must-have (MVP)** | Single Node process scales to ~150–300 concurrent players; horizontal split required for global launch |
| **Core Backend API Gateway [Implemented Locally]** | Express REST endpoints for auth, profiles, armory, battle pass, social, creator studio, commerce & moderation | Clean separation of persistent meta from real-time match loop | **Must-have (MVP)** | Unbounded bursts; apply per-IP and per-user token-bucket limiters |
| **Persistent Database & Migration Pipeline [Implemented Locally]** | Normalized SQLite (local MVP) -> Supabase PostgreSQL (`cloud/supabase/migrations/001_infinite_heroes.sql`) with Row-Level Security | Portable zero-data-loss persistence across upgrades | **Must-have (MVP)** | Missing migration rollback test; automate schema checks in CI |
| **Dedicated Game Server Orchestration (Agones / GameLift)** | Autoscaling containerized UE5 dedicated headless server instances routed by lowest-latency region (`<60ms`) | Supports true 50–100 player native BR lobbies | **Could-have (Future)** | **Cannot run on ₹0 laptop:** Incurs cloud compute spend once concurrency exceeds free Oracle/fly tiers |
| **Admin & Live-Ops Console [Implemented Locally]** | Staff telemetry (`DAU/MAU`, store visits, sandbox INR revenue), ban controls, moderation queue & seasonal toggles | Lets lean team manage community safely | **Should-have (Launch)** | Accidental prod edits; log every admin mutation in `admin_audit_logs` |

---

## 7. Data and Integrations

### Core Relational Data Model (`55` tables in Migration v6)
- **Identity & Security:** `users` (`id`, `is_guest`, `role`, `privacy_mode`, `banned`) ← 1:N → `sessions` (`token_hash`, `expires_at`), `audit_log`
- **Progression & Inventory:** `users` ← 1:1 → `player_progress` (`level`, `xp`, `credits`, `equipped_pet`), `player_currency` (`tokens`), `player_rating` (`rating`, `peak_rating`); ← 1:N → `hero_progress`, `hero_customization`, `player_inventory`, `player_pets`, `achievements`
- **Social & Moderation:** `friends` (`user_a`, `user_b`), `blocked_players`, `guilds` + `guild_members`, `direct_messages`, `player_reports`, `support_tickets`
- **UGC & Commerce:** `creator_maps` + `creator_content` + `creator_sales`; `products` + `product_prices` → `payment_transactions` (`idempotency_key`, `status`) → `payment_receipts` + `refunds` + `player_entitlements`; `virtual_currency_wallets` + `currency_ledger`; `redeem_codes` → `redeem_claims`

### Third-Party Integrations to Evaluate (Vendor-Agnostic)
| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Static Edge CDN & Object Storage (`Cloudflare R2 / Pages`)** | Serves hashed client bundles, 3D textures, and downloadable map packs with SHA-256 verification (`api/assets/manifest`) | Cuts origin bandwidth to ~0 and speeds up mobile downloads | **Must-have (Launch)** | Cache invalidation bugs; solve via immutable content-hashed URLs |
| **Hosted Auth & PostgreSQL (`Supabase Free Tier` / Equivalent)** | Managed Postgres + Row-Level Security + automated backups | Removes laptop dependency cleanly | **Must-have (Launch)** | Free-tier 500 MB DB pause after 7d inactivity; upgrade smoothly from first revenue |
| **Native Store Billing (Google Play Billing / Apple StoreKit)** | Verified mobile IAP purchases with webhook refund syncing | Required to distribute paid cosmetics on Android/iOS stores | **Should-have (Launch)** | 15–30% platform cut & Play registration cost ($25); start via web launch while ₹0 constrained |
| **Voice & Push Notifications (EOS Voice / FCM / APNs)** | Low-latency squad voice rooms & "Friend invited you" mobile push alerts | Massive lift in squad return rate | **Could-have (Future)** | OS background battery kills; never block core gameplay on push delivery |
| **Crash & Telemetry Ingestion (Sentry / Self-Hosted Funnel)** | Client FPS drops, WebGL failures, unhandled promise rejections | Catches device-specific crashes on budget phones early | **Should-have (Launch)** | Excessive PII in crash dumps; strip tokens/usernames before logging |

---

## 8. Fairness, Safety, and Reliability

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Server-Authoritative Physics & Cooldowns [Implemented Locally]** | Clamps movement velocity, validates line-of-sight/distance for loot & revives, tracks cooldowns on server | Eliminates speed-hacks, infinite ults & client reward spoofing | **Must-have (MVP)** | Perceived input lag on >150ms links; smooth with client animation prediction |
| **Ban Enforcement & Socket Termination [Implemented Locally]** | Immediately rejects banned tokens and severs live WebSocket connections | Neutralizes disruptive cheaters cleanly in real time | **Must-have (MVP)** | False positives on shared NAT IPs; base bans on account ID + evidence logs |
| **Account Protection & Safety Controls [Implemented Locally]** | Rate-limited auth/redeem endpoints, XSS HTML escaping, player block/mute/report workflows | Protects minors & prevents social engineering | **Must-have (MVP)** | Unmoderated guild names/UGC titles; sanitize inputs and enforce length/charset rules |
| **WebSocket Reconnect & State Recovery [Implemented Locally]** | Exponential backoff client reconnect + server room re-attachment (`tryReconnect`) | Recovers cleanly from subway/elevator mobile network drops | **Must-have (MVP)** | Reconnect storm if server restarts; add jittered backoff |
| **Accessibility & Low-End Device Support [Implemented Locally]** | Reduce Motion (disables shake/flash), High Contrast, UI Text Scaling, `Low` graphics preset (`0.6x` resolution, zero shadows) & HUD opacity controls | Expands addressable market to budget 2–3 GB RAM Android phones & accessible audiences | **Must-have (MVP)** | Visual parity gap; verify contrast >= 4.5:1 across all presets |
| **Localization (`i18n`) Framework** | Externalize UI copy keys for English, Hindi, Spanish, Portuguese, Indonesian | Major conversion multiplier across India, LatAm & SEA | **Could-have (Future)** | Overflowing longer translated strings on compact mobile HUD buttons |

---

## 9. Monetization

> **Compliance & Trust Mandate:** Zero pay-to-win stats, zero paid loot boxes/gacha odds (avoiding gambling classification under India's *Promotion and Regulation of Online Gaming Act, 2025*), and isolated currency wallets (`gameplay_credits` earned vs `premium_shards` cosmetic vs `event_tokens` vs `creator_earnings`).

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Direct-Purchase Cosmetic Store [Implemented Locally]** | Fixed-price skins, armor trims, hover-vehicles, and orbital companion scout drones | Transparent, high-trust revenue with zero P2W backlash | **Must-have (Launch)** | **Player-trust risk:** Accidental double-tap purchase → *Mitigation:* Idempotency keys, confirmation UI & clear refund policy |
| **Seasonal Battle Pass (Free + Premium Tracks) [Implemented Locally]** | 25+ tiered cosmetic & credit progression unlocked purely through gameplay XP | Strongest D30 retention & recurring ₹/$ driver | **Must-have (Launch)** | **Player-trust risk:** Impossible grind feeling like FOMO ransom → *Mitigation:* Generous Daily contracts + 100% non-power rewards |
| **Creator Skins & Promo Code Partnerships [Implemented Locally]** | Verified event/creator promo codes (`REDEEM_CODES`) & future UGC cosmetic revenue share | Low-CAC acquisition via YouTube/Instagram gaming creators | **Should-have (Launch)** | **Player-trust risk:** Expired/scam codes or delayed creator payouts → *Mitigation:* Defer creator cashouts cleanly (`deferred_legal`) until KYC & legal terms operate |
| **Opt-In Rewarded Video Ads (Non-Intrusive)** | Optional post-match video ad for +50 Gameplay Credits (capped/day, never mid-combat) | Monetizes 95% non-paying ₹0 mobile cohort sustainably | **Should-have (Future)** | **Player-trust risk:** Forced popups destroy retention → *Mitigation:* Strictly user-initiated opt-in only |
| **VIP Convenience Membership (Cosmetic Loadout Slots)** | Extra showcase slots, exclusive emblem frame, monthly cosmetic shard stipend | Predictable recurring ARR | **Could-have (Future)** | **Player-trust risk:** Queue-priority rumors → *Mitigation:* Explicitly ban matchmaking/stat perks in terms |

---

## 10. Development Plan

### Suggested Delivery Sequence
1. **Stage 1 — Playable Core MVP (Complete Locally):** Auth + Guest Quick-Play, 4 Heroes, Authoritative Room (`hollow_signal`, `survival_trial`, `battle_royale` shrinking zone + loot + cover + spectate), Core UI + A11y + Unit/Integration/Playwright QA.
2. **Stage 2 — Public Cloud Launch (Zero-Budget Track):** Push static web client to **Cloudflare Pages**, R2 CDN assets, Supabase PostgreSQL migration (`001_infinite_heroes.sql`), and single Oracle Always Free / Railway node backend; test real mobile Safari/Chrome touch controls & gather telemetry KPIs.
3. **Stage 3 — Commercial Mobile Readiness (Launch Version):** Implement **Voice Chat**, **Ranked Season Reset**, **i18n Localization**, live **Razorpay/Play Billing/StoreKit webhooks** (replacing sandbox mode only after legal/GST/business registration), and anti-cheat anomaly alerts.
4. **Stage 4 — Scale & Future Differentiation:** Native **UE5 Android/iOS client** migration (`ue5/`), **Agones/GameLift** regional 50–100 player BR fleets, drivable physics vehicles, opt-in rewarded ads, and legal KYC-verified **Creator Marketplace payouts**.

| Feature/component | What it does | Player or business value | Priority | Dependencies/risks |
|---|---|---|---|---|
| **Stage 1: MVP Playable Loop & Safety Baseline [Complete Locally]** | Authoritative server, 4 Heroes, BR ring/loot/cover/spectate, Guest login, Redeem codes, Social/Reports, A11y & Automated Tests | Validates fun & architectural security before spending ₹1 | **Must-have (MVP)** | Limited to single-node concurrency until Stage 2 cloud rollout |
| **Stage 2: Zero-Budget Cloud Hosting & Telemetry Verification** | Deploy DB/Web/Backend to free cloud tiers + collect live funnel KPIs (`D1`, `crash rate`, `queue time`) | Proves real player retention outside local developer hardware | **Must-have (Launch)** | Free-tier cold starts & Supabase inactivity limits |
| **Stage 3: Mobile Store Packaging, Real Billing & Voice** | Play Store / App Store compliance, StoreKit/Play Billing server verification, Voice relay, i18n | Unlocks real revenue & mainstream mobile distribution | **Should-have (Launch)** | Requires ~$25 Google Play / $99 Apple Developer fees + GST/legal review |
| **Stage 4: 100-Player Native UE5 Fleet & Vehicles** | Multi-region UDP dedicated servers, 8×8km streamed worlds, vehicles & kill-cam | Enables full AAA BR market scale | **Could-have (Future)** | High dedicated server cloud bill; fund strictly from validated Stage 3 revenue |

---

## 11. Testing and Success Measures

### Concrete Test Suite Verification Examples
1. **Functional Tests (`tests/unit/br-features.test.js`, `tests/unit/commerce.test.js`):** Verify shrinking safe zone deals barrier-piercing storm damage outside `radius`, crate loot (`medkit`, `shield_cell`, `overdrive_core`) is consumed atomically once per pickup, deployable Aegis cover honors 14s server cooldown, guest upgrade preserves credits, and idempotent commerce transactions + refunds revert entitlements cleanly.
2. **Multiplayer & Recovery Tests (`tests/integration/multiplayer.test.js`, `squad4.test.js`):** 4 concurrent WebSocket clients connect to an authoritative Room, verify cooldown/movement clamping, squad revive, downed-to-spectate camera fallback, and clean reconnection without duplicate state grants.
3. **Performance & Device Profiling (`tests/ui/render.test.mjs`):** Measure triangle/draw-call budgets (`~13.8k` tris cleanly), WebGL memory stability, mobile `375x812` viewport (`0` horizontal overflow), and zero uncaught page/console errors on software/low-end GPU profiles.
4. **Security & Anti-Cheat Tests (`tests/integration/br-api.test.js`, `security`):** Verify rate limiting on auth/redeem codes, XSS-escaped chat/DMs, single-claim promo enforcement (`409 Conflict` on replay), staff RBAC blocking player access to `/api/admin/*` (`403 Forbidden`), and tampered WebSocket damage messages ignored cleanly.
5. **Usability & Accessibility Tests (`tests/ui/a11y.test.mjs`):** Keyboard navigation (`Tab`/`Escape`), `aria-live` status updates, High Contrast & Reduced Motion toggles disabling camera shake/flash, and touch control scale/opacity slider responsiveness.

### Launch KPIs & Real-Data Targets
*(Note: No KPIs below are live telemetry claims until Stage 2 public launch; our Admin Portal `/api/admin/business-analytics` reports strictly `actual_db` counts.)*

| Metric | Launch Target | Why It Matters |
|---|---|---|
| **Crash-Free Sessions** | **>= 99.0%** | Primary store review killer on 3 GB RAM Android phones |
| **Match Completion Rate** | **>= 88%** | Measures stability of reconnect logic & session pacing |
| **Median Queue Time** | **<= 20 seconds** | Longer waits spike pre-drop quits; triggers smart bot/solo fallback telemetry |
| **Day 1 / Day 7 Retention** | **D1 >= 35% · D7 >= 12%** | Core signal of combat loop fun + Daily contract stickiness |
| **Confirmed Cheating Reports / 1k Matches** | **<= 2.0** | Server authority keeps combat integrity high without intrusive kernel bloat |
| **Payer Conversion & ARPPU (Live Stage 3+)** | **2–4% Conversion · < 1.5% Refund Rate** | Confirms fair cosmetic value without buyer's remorse or billing bugs |
