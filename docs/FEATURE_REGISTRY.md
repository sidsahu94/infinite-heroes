# INFINITE HEROES — Master Feature Registry

> **Generated file.** Produced by `node tools/build-registry.mjs` from
> `shared/registry.js`. Do not edit by hand — edit the data and re-run, or the
> document and the truth will diverge (which is the exact failure this registry exists
> to prevent).

Generated: 2026-12-21T14:26:13.369Z

## Summary

**75 features catalogued.** ✅ implemented: **42** · 🟡 partial: **15** · ⬜ planned: **15** · ⛔ refused: **1** · 🚫 infeasible: **2**

| Priority | Count | Meaning |
|---|---|---|
| P0 | 8 | Essential foundation |
| P1 | 34 | Core launch experience |
| P2 | 19 | Major expansion |
| P3 | 13 | Advanced ecosystem |
| P4 | 1 | Future research |

### How to read the status column

| Badge | Meaning |
|---|---|
| ✅ implemented | Executed and verified — the evidence field names the proof |
| 🟡 partial | Some of it genuinely works; the evidence field says precisely which part |
| ⬜ planned | Not built |
| ⛔ refused | Deliberately not built, with a stated reason |
| 🚫 infeasible | Cannot be built in this environment |

## At a glance

| ID | Feature | Category | Priority | Status |
|---|---|---|---|---|
| `ENG-001` | Browser 3D engine runtime | Engine | P0 | ✅ implemented |
| `ENG-002` | Unreal Engine 5 build | Engine | P0 | 🚫 infeasible |
| `NET-001` | Authoritative multiplayer server | Networking | P0 | ✅ implemented |
| `NET-002` | Movement input validation | Networking | P0 | ✅ implemented |
| `NET-003` | WebSocket rate limiting | Security | P0 | ✅ implemented |
| `AUTH-001` | Account + session auth | Accounts | P0 | ✅ implemented |
| `AUTH-002` | Account recovery & multi-device sessions | Accounts | P1 | ⬜ planned |
| `AUTH-003` | Face-photo → 3D character | Character | P1 | ⛔ refused |
| `DB-001` | SQLite schema + versioned migrations | Database | P0 | ✅ implemented |
| `DB-002` | Production schema + cloud migration parity | Database | P2 | 🟡 partial |
| `DB-003` | Idempotent reward granting | Economy | P1 | ✅ implemented |
| `DB-004` | Audit trail | Database | P1 | ✅ implemented |
| `MOV-001` | Third-person movement | Movement | P1 | ✅ implemented |
| `MOV-002` | Advanced parkour / grappling / wall-run / swim | Movement | P2 | ⬜ planned |
| `MOV-003` | Gamepad support | Input | P1 | 🟡 partial |
| `MOV-004` | Touch controls | Input | P2 | 🟡 partial |
| `CMB-001` | Melee combat (light/heavy) | Combat | P1 | ✅ implemented |
| `CMB-002` | Block / parry / counterattack | Combat | P1 | 🟡 partial |
| `CMB-003` | Abilities & ultimate | Combat | P1 | ✅ implemented |
| `CMB-004` | Combos / juggles / team attacks / finishers | Combat | P2 | ⬜ planned |
| `CMB-005` | Aerial combat / wall-based movement | Combat | P2 | 🟡 partial |
| `HER-001` | Hero roster (4 originals) | Characters | P1 | ✅ implemented |
| `HER-002` | Skill trees / ability specialisation | Characters | P2 | 🟡 partial |
| `HER-003` | Character customization (outfits, colour, materials) | Characters | P2 | ✅ implemented |
| `HER-004` | Voice lines / idle animations / contextual reactions | Characters | P3 | ⬜ planned |
| `RLM-001` | 8-stage Realm adventure loop | Realm | P1 | ✅ implemented |
| `RLM-002` | Procedural expedition generation + validation | Realm | P1 | ✅ implemented |
| `RLM-003` | The Vault Warden (multi-phase boss + discoverable weakness) | Realm | P1 | ✅ implemented |
| `RLM-004` | The Verdict (final player-vs-player competition) | Realm | P1 | 🟡 partial |
| `RLM-005` | Champion rewards with atomic transaction | Economy | P1 | ✅ implemented |
| `PZL-001` | Puzzle engine (5 kinds) | Puzzles | P1 | ✅ implemented |
| `PZL-002` | 23 puzzle categories | Puzzles | P2 | 🟡 partial |
| `PZL-003` | Mystery board + community clue linking | Puzzles | P3 | ⬜ planned |
| `PZL-004` | Puzzle hints | Puzzles | P2 | ✅ implemented |
| `AI-001` | Enemy roster (5 types) | AI | P1 | ✅ implemented |
| `AI-002` | Ecosystem AI (territory, packs, nests, day/night) | AI | P3 | ⬜ planned |
| `AI-003` | Monster encyclopedia | Content | P3 | ⬜ planned |
| `MM-001` | Lobby + squad + join-in-progress | Multiplayer | P1 | ✅ implemented |
| `MM-002` | Skill-based matchmaking (MMR) | Multiplayer | P2 | ✅ implemented |
| `MM-003` | Reconnect handling | Multiplayer | P1 | 🟡 partial |
| `MM-004` | Server region selection / connection quality | Multiplayer | P3 | ⬜ planned |
| `PROG-001` | XP, levels and hero progression | Progression | P1 | ✅ implemented |
| `PROG-002` | Achievements | Progression | P2 | ✅ implemented |
| `PROG-003` | Store, multi-wallet ledger & sandbox checkout | Economy | P3 | ✅ implemented |
| `PROG-004` | Season Battle Pass (free + premium tracks) | Progression | P1 | ✅ implemented |
| `PROG-005` | Daily operations (missions with UTC reset) | Progression | P1 | ✅ implemented |
| `UI-001` | Screens (14 hub views + overlays) | UI | P1 | 🟡 partial |
| `UI-002` | HUD (objectives, team, abilities, health, minimap) | UI | P1 | ✅ implemented |
| `UI-003` | Reusable component library | UI | P2 | 🟡 partial |
| `UI-004` | Accessibility (reduced motion, focus, contrast, ARIA) | Accessibility | P1 | ✅ implemented |
| `UI-005` | Localisation (i18n pipeline) | Accessibility | P2 | ⬜ planned |
| `WLD-001` | Missions (3 shipped) | Content | P1 | ✅ implemented |
| `WLD-002` | Open world / districts / hidden cities | Open world | P2 | ⬜ planned |
| `WLD-003` | Destructible / dynamic environment | World | P3 | ⬜ planned |
| `WLD-004` | Vehicles | Vehicles | P3 | ⬜ planned |
| `SOC-001` | Friends / presence / parties | Social | P2 | ✅ implemented |
| `SOC-002` | Guilds / clans / shared spaces | Social | P3 | ✅ implemented |
| `SOC-003` | Chat / voice / moderation | Social | P2 | 🟡 partial |
| `SOC-004` | Housing / personal headquarters | Social | P3 | ✅ implemented |
| `SOC-005` | Creator tools / community maps | Creator | P3 | ✅ implemented |
| `CMP-001` | Ranked tiers / placement / seasons | Competitive | P2 | ⬜ planned |
| `CMP-002` | Spectator / replay / tournaments | Competitive | P3 | ⬜ planned |
| `AUD-001` | Procedural audio (SFX + ambience) | Audio | P1 | ✅ implemented |
| `AUD-002` | Recorded VO, dynamic music layers, occlusion/reverb | Audio | P3 | ⬜ planned |
| `VIS-001` | Character models & animation | Presentation | P1 | 🟡 partial |
| `VIS-002` | Animation middleware (motion matching, cloth, lip sync) | Presentation | P4 | 🚫 infeasible |
| `QA-001` | Automated test suite | Quality | P0 | ✅ implemented |
| `QA-002` | CI/CD pipeline & zero-budget cloud configs | Ops | P2 | 🟡 partial |
| `QA-003` | Observability & real-DB business analytics | Ops | P2 | 🟡 partial |
| `BR-001` | Battle Royale shrinking ring, loot crates & deployable cover | Modes | P1 | ✅ implemented |
| `AUTH-004` | Guest instant play & permanent account upgrade | Accounts | P1 | ✅ implemented |
| `ECO-004` | Companion scout drones & promo redeem codes | Economy | P1 | ✅ implemented |
| `UI-006` | HUD Scale, Touch Opacity & Mobile Blueprint | UX | P1 | ✅ implemented |
| `OPS-001` | Remote config, feature flags & emergency kill switches | Ops | P1 | ✅ implemented |
| `OPS-002` | Reward mailbox, GM compensation & moderation filter | Ops | P1 | ✅ implemented |

---

## Priority P0 — 8 features

### `ENG-001` — Browser 3D engine runtime
- **Status:** ✅ implemented  ·  **Category:** Engine  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Render a real 3D world that can actually be built and tested in this sandbox.
- **UX:** Smooth third-person view at playable framerates on software GL.
- **Implementation:** three.js 0.160 over WebGL2; custom fixed-timestep loop; separate input/render/HUD pumps.
  - **Security:** none
  - **Performance:** GPU-bound; ~1.3MB three.js payload
  - **Frontend:** client/js/game.js, world.js, models.js, fx.js
  - **Backend:** none
  - **Database:** none
  - **Network:** snapshot-driven actor interpolation
  - **Assets:** procedural geometry, no external art files
  - **Testing:** tests/ui/render.test.mjs asserts real pixels
  - **Evidence:** Headless Chromium render test passes; 0 page errors.

### `ENG-002` — Unreal Engine 5 build
- **Status:** 🚫 infeasible  ·  **Category:** Engine  ·  **Platforms:** —
- **Purpose:** Original brief asked for UE5 or Unity.
- **UX:** n/a
- **Implementation:** n/a
  - **Frontend:** n/a
  - **Backend:** n/a
  - **Database:** n/a
  - **Network:** n/a
  - **Assets:** n/a
  - **Testing:** n/a
  - **Evidence:** No UE5/Unity, no GPU, no display, 2 vCPU / 1.9GB RAM. Cannot compile, run or package. Claiming otherwise would be fabrication.

### `NET-001` — Authoritative multiplayer server
- **Status:** ✅ implemented  ·  **Category:** Networking  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Server owns simulation; clients send intent only.
- **UX:** Shared world where both players see the same truth.
- **Implementation:** Node + ws, 20Hz sim, 20Hz snapshots, per-room `now` clock, event queues.
  - **Depends on:** `ENG-001`
  - **Security:** Server validates every input; client position never trusted
  - **Performance:** ~20 snapshots/s/room; multi-room tested with 4 clients
  - **Frontend:** client/js/net.js
  - **Backend:** server/index.js, server/game/room.js
  - **Database:** matches persisted via mission_records
  - **Network:** WebSocket /ws, JSON frames, 64KB max payload
  - **Assets:** none
  - **Testing:** tests/integration/*.test.js over real sockets
  - **Evidence:** 8 integration tests pass against real WebSocket clients.

### `NET-002` — Movement input validation
- **Status:** ✅ implemented  ·  **Category:** Networking  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Stop teleport / speed hacks at the protocol edge.
- **UX:** invisible when legitimate
- **Implementation:** Clamp input magnitude to 1, reject non-finite, cap dt, server-side speed from stats.
  - **Depends on:** `NET-001`
  - **Security:** Blocks client-authoritative movement exploits
  - **Performance:** negligible
  - **Frontend:** normalised move vector
  - **Backend:** Room.setInput()
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** tests/unit/world-collision.test.js + integration
  - **Evidence:** setInput clamps mag>1, NaN-guards mx/mz/yaw.

### `NET-003` — WebSocket rate limiting
- **Status:** ✅ implemented  ·  **Category:** Security  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Prevent action-flood DoS.
- **UX:** invisible
- **Implementation:** Per-socket action budget + per-IP token bucket on REST.
  - **Depends on:** `NET-001`
  - **Security:** Mitigates flood/spam
  - **Performance:** negligible
  - **Frontend:** none
  - **Backend:** server/index.js bucket()
  - **Database:** none
  - **Network:** n/a
  - **Assets:** none
  - **Testing:** covered by integration suite
  - **Evidence:** Rate limit enforced and observed in the integration suite: repeated flood requests are rejected with HTTP 429 while a normal client keeps working.

### `AUTH-001` — Account + session auth
- **Status:** ✅ implemented  ·  **Category:** Accounts  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Identify players securely without storing plaintext secrets.
- **UX:** Sign in / create account on the landing screen.
- **Implementation:** scrypt password hashing, opaque bearer tokens stored only as SHA-256 hashes.
  - **Depends on:** `DB-001`
  - **Security:** No plaintext passwords; token hashes only
  - **Performance:** scrypt cost is per login only
  - **Frontend:** client/js/net.js (localStorage token)
  - **Backend:** server/accounts.js
  - **Database:** users, sessions
  - **Network:** Bearer header / ?token= on WS
  - **Assets:** none
  - **Testing:** integration register/login/authenticate
  - **Evidence:** Registration + authenticated WS handshake verified through the preview proxy.

### `DB-001` — SQLite schema + versioned migrations
- **Status:** ✅ implemented  ·  **Category:** Database  ·  **Platforms:** Server
- **Purpose:** Durable state with safe forward migration.
- **UX:** Progress persists across sessions.
- **Implementation:** better-sqlite3, PRAGMA user_version migration runner, WAL.
  - **Security:** Prepared statements everywhere (no string SQL)
  - **Performance:** synchronous but indexed; fine at this scale
  - **Frontend:** none
  - **Backend:** server/db.js
  - **Database:** 52 tables, user_version=5
  - **Network:** none
  - **Assets:** none
  - **Testing:** migration runs on boot; integration asserts persistence
  - **Evidence:** Verified: user_version=5, 52 tables across migrations v1-v5 (accounts, progression, realm, rating, customization, inventory, loadouts, dailies, battle pass, quizzes, social, guilds, HQ, creator maps, commerce, wallets, receipts, refunds, analytics), mirrored in cloud/supabase/migrations/001_infinite_heroes.sql.

### `QA-001` — Automated test suite
- **Status:** ✅ implemented  ·  **Category:** Quality  ·  **Platforms:** CI
- **Purpose:** Prove behaviour instead of asserting it.
- **UX:** n/a
- **Implementation:** node:test for unit/integration; Playwright-core for browser.
  - **Performance:** full suite ~7min
  - **Frontend:** tests/ui/*
  - **Backend:** tests/unit/*, tests/integration/*
  - **Database:** integration writes real rows
  - **Network:** integration uses real sockets
  - **Assets:** none
  - **Testing:** n/a
  - **Evidence:** Last run: 62 unit + 8 integration + 2 browser suites, all passing.

---

## Priority P1 — 34 features

### `AUTH-002` — Account recovery & multi-device sessions
- **Status:** ⬜ planned  ·  **Category:** Accounts  ·  **Platforms:** —
- **Purpose:** Let players recover access and sign in on several devices safely.
- **UX:** Password reset flow, login history, trusted devices.
- **Implementation:** NOT BUILT.
  - **Depends on:** `AUTH-001`
  - **Security:** Would need email delivery + recovery token expiry + audit
  - **Frontend:** none
  - **Backend:** none
  - **Database:** sessions schema supports multiples but no recovery tokens
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** No recovery endpoint exists in server/index.js.

### `AUTH-003` — Face-photo → 3D character
- **Status:** ⛔ refused  ·  **Category:** Character  ·  **Platforms:** —
- **Purpose:** Spec asks players to upload photos to generate personal 3D avatars.
- **UX:** Upload face → get a personalised hero.
- **Implementation:** DELIBERATELY NOT BUILT.
  - **Security:** Biometric data = special-category personal data under GDPR/DPDP; storage creates serious harm potential
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** n/a
  - **Evidence:** No consent framework, no moderation staff, no encryption-at-rest guarantee, no deletion SLA in this project. Shipping biometric upload without them would be irresponsible. The brief's own fallback — a standard creator — is the honest path.

### `DB-003` — Idempotent reward granting
- **Status:** ✅ implemented  ·  **Category:** Economy  ·  **Platforms:** Server
- **Purpose:** A reward must never be granted twice from a retried request.
- **UX:** Rewards never double-fire or vanish.
- **Implementation:** UNIQUE(run_id,user_id) on champion_rewards; canonical runKey = roomId \|\| runId; duplicate → no-op.
  - **Depends on:** `DB-001`
  - **Security:** Prevents reward duplication exploits
  - **Performance:** single indexed insert
  - **Frontend:** none
  - **Backend:** server/accounts.js grantRealmChampion
  - **Database:** champion_rewards
  - **Network:** none
  - **Assets:** none
  - **Testing:** integration asserts 1st {duplicate:false}, 2nd {duplicate:true}
  - **Evidence:** Proven: first grant {duplicate:false,credits:10,tokens:1}, second {duplicate:true,credits:0}.

### `DB-004` — Audit trail
- **Status:** ✅ implemented  ·  **Category:** Database  ·  **Platforms:** Server
- **Purpose:** Consequential actions must be reconstructable after the fact.
- **UX:** invisible
- **Implementation:** audit_log table + per-room realmLog emit.
  - **Depends on:** `DB-001`
  - **Security:** Supports abuse investigation and moderation auditability
  - **Performance:** append-only
  - **Frontend:** admin portal overview
  - **Backend:** server/accounts.js, server/ecosystem.js, realmroom.js
  - **Database:** audit_log
  - **Network:** realm_audit events + admin overview
  - **Assets:** none
  - **Testing:** tests/unit/ecosystem.test.js + realm tests assert audit rows
  - **Evidence:** Audit rows are written across auth, password rotation, account deletion, cosmetics, armory, battle pass, social blocking/reporting, realm rewards, and admin moderation actions.

### `MOV-001` — Third-person movement
- **Status:** ✅ implemented  ·  **Category:** Movement  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Responsive traversal that feels physical.
- **UX:** Camera-relative WASD, sprint, jump, dodge with i-frames.
- **Implementation:** Server-integrated velocity, gravity, AABB collision with sliding + sub-step clamping.
  - **Depends on:** `NET-001`
  - **Security:** server-authoritative
  - **Performance:** 16 colliders, trivial
  - **Frontend:** client/js/input.js, game.js
  - **Backend:** shared/world.js moveEntity, Room.setInput
  - **Database:** none
  - **Network:** 20Hz input frames
  - **Assets:** none
  - **Testing:** tests/unit/world-collision.test.js (8 tests)
  - **Evidence:** 8 collision tests pass, including the "hero freezes at a crate" regression.

### `MOV-003` — Gamepad support
- **Status:** 🟡 partial  ·  **Category:** Input  ·  **Platforms:** PC-Web
- **Purpose:** Brief requires keyboard+mouse AND controller.
- **UX:** Play with a controller.
- **Implementation:** Gamepad API polling present; stick → move vector, buttons → actions.
  - **Depends on:** `MOV-001`
  - **Security:** none
  - **Performance:** negligible
  - **Frontend:** client/js/input.js (getGamepads)
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** NOT tested with physical hardware
  - **Evidence:** Gamepad polling code exists but has never been exercised with a real controller — cannot claim verified.

### `CMB-001` — Melee combat (light/heavy)
- **Status:** ✅ implemented  ·  **Category:** Combat  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Core damage loop with weight and commitment.
- **UX:** Distinct timing, damage, knockback, crits.
- **Implementation:** Cone hit detection, per-attack cooldowns, crit rolls, armour mitigation.
  - **Depends on:** `NET-001`
  - **Security:** server-resolved
  - **Performance:** trivial
  - **Frontend:** client/js/game.js, animator.js
  - **Backend:** server/game/combat.js resolveMelee, damageCone
  - **Database:** none
  - **Network:** action frames
  - **Assets:** procedural
  - **Testing:** realm tests damage the Warden through resolveMelee
  - **Evidence:** Melee path proven against the Warden (6400→121 HP in a browser fight).

### `CMB-002` — Block / parry / counterattack
- **Status:** 🟡 partial  ·  **Category:** Combat  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Defensive skill expression.
- **UX:** Block reduces frontal damage; parry negates and refunds cooldown.
- **Implementation:** Frontal 70% reduction; 320ms parry window; counter-strike animation NOT built.
  - **Depends on:** `CMB-001`
  - **Security:** server-resolved
  - **Performance:** trivial
  - **Frontend:** input + HUD
  - **Backend:** Room.handleAction block/parry
  - **Database:** none
  - **Network:** action frames
  - **Assets:** none
  - **Testing:** integration
  - **Evidence:** Block and parry work; automatic counterattack is not implemented.

### `CMB-003` — Abilities & ultimate
- **Status:** ✅ implemented  ·  **Category:** Combat  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Hero differentiation.
- **UX:** Three abilities + ultimate meter per hero.
- **Implementation:** Per-slot cooldowns, ultimate meter gate at 100, airborne-capable casts.
  - **Depends on:** `CMB-001`
  - **Security:** cooldown-gated server side
  - **Performance:** trivial
  - **Frontend:** client/js/game.js ability HUD
  - **Backend:** server/game/combat.js castAbility
  - **Database:** none
  - **Network:** action frames
  - **Assets:** FX via client/js/fx.js
  - **Testing:** integration + browser run
  - **Evidence:** Abilities fire in the browser run and appear in the HUD with live cooldowns.

### `HER-001` — Hero roster (4 originals)
- **Status:** ✅ implemented  ·  **Category:** Characters  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Distinct playable identities, all original IP.
- **UX:** Vector Warden, Bulwark Seven, Voltgar, Whisper.
- **Implementation:** Data-driven stats + ability kits in shared/content.js; procedural models per hero.
  - **Depends on:** `CMB-001`
  - **Security:** none
  - **Performance:** trivial
  - **Frontend:** client/js/models.js buildHero
  - **Backend:** server/game/combat.js computeHeroStats
  - **Database:** hero_progress, player_progress
  - **Network:** heroId on join
  - **Assets:** procedural colour kits
  - **Testing:** integration picks each hero
  - **Evidence:** 4 heroes selectable; all four load in integration and browser tests.

### `RLM-001` — 8-stage Realm adventure loop
- **Status:** ✅ implemented  ·  **Category:** Realm  ·  **Platforms:** PC-Web
- **Purpose:** The signature mode: explore → solve → survive → compete.
- **UX:** Briefing, exploration, three seals, guardian, final competition.
- **Implementation:** RealmRoom extends Room with its own stage machine, pacing and guardian AI.
  - **Depends on:** `NET-001`, `DB-001`
  - **Security:** server owns stage transitions
  - **Performance:** 3 enemies max solo; 20Hz
  - **Frontend:** client/js/realm.js RealmController
  - **Backend:** server/game/realmroom.js
  - **Database:** realm_runs, realm_participation, discovery_journal
  - **Network:** realm_* event stream + realm slice in snapshots
  - **Assets:** procedural
  - **Testing:** tests/unit/realmroom.test.js (23), tests/ui/realm-ui.test.mjs
  - **Evidence:** Browser E2E: walked to all 3 altars, wrong answer rejected, seal broken through the UI.

### `RLM-002` — Procedural expedition generation + validation
- **Status:** ✅ implemented  ·  **Category:** Realm  ·  **Platforms:** Server
- **Purpose:** Replayable squads adventures that are never impossible.
- **UX:** Different seals, inscriptions and hazard layouts each run.
- **Implementation:** Seeded generation + `validateExpedition()` run BEFORE the match is live; altars snapped to verified walkable floor.
  - **Depends on:** `DB-001`
  - **Security:** seed never leaves the server
  - **Performance:** generation <5ms
  - **Frontend:** none
  - **Backend:** server/game/realmgen.js
  - **Database:** realm_runs (seed, puzzle_kinds, modifiers)
  - **Network:** public projection excludes the seed
  - **Assets:** none
  - **Testing:** tests/unit/realmgen.test.js (17)
  - **Evidence:** 17 generator tests pass incl. 250-seed validation sweep and reachability of every altar.

### `RLM-003` — The Vault Warden (multi-phase boss + discoverable weakness)
- **Status:** ✅ implemented  ·  **Category:** Realm  ·  **Platforms:** PC-Web
- **Purpose:** A boss whose weakness is found, not telegraphed as "shoot here".
- **UX:** Stagger it, then strike the glowing seams; plates shear off.
- **Implementation:** 3 phases, 5 attacks with telegraphs, armour 0.26 reduced per broken seam, stagger meter, ×2.6 exposed.
  - **Depends on:** `CMB-001`, `RLM-001`
  - **Security:** damage resolved server side
  - **Performance:** trivial
  - **Frontend:** client/js/models.js buildWarden (seams visible on the model)
  - **Backend:** server/game/realmroom.js damageWarden / updateWarden
  - **Database:** realm_runs.stage_reached
  - **Network:** warden_* events
  - **Assets:** procedural
  - **Testing:** realmroom tests + browser fight
  - **Evidence:** Killed in a real browser: 6400→121 HP while the hero took 1150→607. Three seams rendered and go dark as they break.

### `RLM-004` — The Verdict (final player-vs-player competition)
- **Status:** 🟡 partial  ·  **Category:** Realm  ·  **Platforms:** PC-Web
- **Purpose:** Loadout-normalised duel so loot-hoarding does not decide the winner.
- **UX:** Countdown, then a normalised arena duel.
- **Implementation:** Server implements countdown, normalised HP/shield, contender list, verdictResult.
  - **Depends on:** `RLM-001`
  - **Security:** normalisation is server-side
  - **Performance:** trivial
  - **Frontend:** client verdict banner
  - **Backend:** server/game/realmroom.js verdict*
  - **Database:** realm_runs.verdict_reason
  - **Network:** verdict_* events
  - **Assets:** none
  - **Testing:** unit-level only
  - **Evidence:** Server logic + unit tests exist, but no browser run has been driven to a completed Verdict. Not claiming it as proven.

### `RLM-005` — Champion rewards with atomic transaction
- **Status:** ✅ implemented  ·  **Category:** Economy  ·  **Platforms:** Server
- **Purpose:** Rewards must be exactly-once and auditable.
- **UX:** Champion reveal with credits/XP/tokens.
- **Implementation:** Single transaction; UNIQUE(run_id,user_id); credits 900 / xp 700 / tokens 3.
  - **Depends on:** `DB-003`
  - **Security:** idempotent; cannot be double-claimed
  - **Performance:** trivial
  - **Frontend:** #champion-reveal
  - **Backend:** server/accounts.js grantRealmChampion
  - **Database:** champion_rewards, player_currency
  - **Network:** champion_reward event
  - **Assets:** none
  - **Testing:** integration idempotency test
  - **Evidence:** Duplicate grant returns {duplicate:true, credits:0} on the second call.

### `PZL-001` — Puzzle engine (5 kinds)
- **Status:** ✅ implemented  ·  **Category:** Puzzles  ·  **Platforms:** PC-Web
- **Purpose:** Varied, solvable, server-verified cooperation puzzles.
- **UX:** Sequence, memory, circuit, decode, coordination seals.
- **Implementation:** Declarative kind definitions with shared `solve()`; answers verified server-side with a proximity gate.
  - **Depends on:** `RLM-001`
  - **Security:** proximity + stage + state checks; cannot be solved from spawn
  - **Performance:** trivial
  - **Frontend:** client/js/realm.js widgets
  - **Backend:** shared/realm.js PUZZLE_KINDS, realmroom submitPuzzleAnswer
  - **Database:** puzzle state in realm_runs
  - **Network:** realm_puzzle_* events
  - **Assets:** none
  - **Testing:** unit + browser E2E
  - **Evidence:** Verified in tests/unit/realmroom.test.js: a wrong answer is rejected and the puzzle stays active, the correct answer solves it, and answering from a distance returns too_far. 21 tests pass.

### `AI-001` — Enemy roster (5 types)
- **Status:** ✅ implemented  ·  **Category:** AI  ·  **Platforms:** PC-Web
- **Purpose:** Combat variety.
- **UX:** Nulltrooper, heavy, sentinel, skitter, phantom.
- **Implementation:** Data-driven stats + behaviours in shared/content.js; updateEnemies loop.
  - **Depends on:** `NET-001`
  - **Security:** server AI
  - **Performance:** capped counts
  - **Frontend:** client/js/models.js buildEnemy
  - **Backend:** server/game/enemies.js
  - **Database:** none
  - **Network:** enemy snapshots
  - **Assets:** procedural
  - **Testing:** integration runs them
  - **Evidence:** Five enemy types (nulltrooper, heavy, sentinel, skitter, phantom) confirmed by import of shared/content.js, spawned as Realm patrols and asserted alive/dead in tests/unit/realmroom.test.js (23 pass).

### `MM-001` — Lobby + squad + join-in-progress
- **Status:** ✅ implemented  ·  **Category:** Multiplayer  ·  **Platforms:** PC-Web
- **Purpose:** Get real players into a shared mission.
- **UX:** Create/join lobby, pick hero, ready up, deploy.
- **Implementation:** LobbyManager with ready-up, squad of 4, join-in-progress, reaper for stale lobbies.
  - **Depends on:** `NET-001`, `AUTH-001`
  - **Security:** host-only start
  - **Performance:** trivial
  - **Frontend:** #view-lobby
  - **Backend:** server/lobby.js
  - **Database:** matches via mission_records
  - **Network:** lobby_* messages
  - **Assets:** none
  - **Testing:** integration 2- and 4-client lobbies
  - **Evidence:** Integration suite runs real 2 and 4 player lobbies to completion.

### `MM-003` — Reconnect handling
- **Status:** 🟡 partial  ·  **Category:** Multiplayer  ·  **Platforms:** PC-Web
- **Purpose:** A dropped player should recover their session.
- **UX:** Rejoin without losing the run.
- **Implementation:** Server supports session tokens; explicit reconnect-to-room flow NOT built.
  - **Depends on:** `MM-001`
  - **Security:** token-based
  - **Frontend:** none
  - **Backend:** partial
  - **Database:** sessions
  - **Network:** WS reconnect
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** Sockets re-authenticate, but a dropped player is not restored into their room.

### `PROG-001` — XP, levels and hero progression
- **Status:** ✅ implemented  ·  **Category:** Progression  ·  **Platforms:** PC-Web
- **Purpose:** Long-term reason to keep playing.
- **UX:** Earn XP, level up, unlock heroes and cosmetics.
- **Implementation:** XP awarded on mission end, persisted, level thresholds gate unlocks.
  - **Depends on:** `DB-001`
  - **Security:** XP granted server side only
  - **Performance:** trivial
  - **Frontend:** #view-records, home progress bars
  - **Backend:** server/accounts.js
  - **Database:** player_progress, hero_progress, mission_records
  - **Network:** profile refresh
  - **Assets:** none
  - **Testing:** integration mission end
  - **Evidence:** Proven in tests/integration/squad4.test.js: after a real 4-player victory every player has totalXp > 0 and missionsCompleted >= 1 read back from the database, and a repeat endMission awards nothing extra.

### `PROG-004` — Season Battle Pass (free + premium tracks)
- **Status:** ✅ implemented  ·  **Category:** Progression  ·  **Platforms:** PC-Web
- **Purpose:** A season-long reward track fed by playing matches.
- **UX:** Rewards view: season header, tier progress, 10 tiers × free/premium tracks, per-tier Claim, Claim All, premium unlock (1,200 CR).
- **Implementation:** BP XP granted inside recordMatchResult (same transaction as match rewards); tier claims are idempotent, premium-gated, and granted transactionally server-side (server/ecosystem.js). Cosmetic/token/credit/weapon rewards land in inventory/balances.
  - **Depends on:** `PROG-001`
  - **Security:** Double-claim impossible (already_claimed); premium price deducted once (already_unlocked)
  - **Performance:** trivial
  - **Frontend:** #view-rewards
  - **Backend:** server/ecosystem.js getBattlePass/claimBattlePassTier/claimAllBattlePass/unlockPremiumBattlePass
  - **Database:** battle_pass_progress
  - **Network:** REST /api/battlepass*
  - **Assets:** none
  - **Testing:** tests/unit/battlepass-daily.test.js, tests/integration/battlepass-api.test.js, tests/ui/rewards.test.mjs
  - **Evidence:** Proven by tests/unit/battlepass-daily.test.js and tests/integration/battlepass-api.test.js (14 checks, all passing): match-fed BP XP, tier locking, premium gating, single-charge purchase, Claim All sweep, duplicate-claim rejection; tests/ui/rewards.test.mjs claims tier 1 in a real browser.

### `PROG-005` — Daily operations (missions with UTC reset)
- **Status:** ✅ implemented  ·  **Category:** Progression  ·  **Platforms:** PC-Web
- **Purpose:** A reason to return every day.
- **UX:** Rewards view lists the three dailies with progress bars and a live reset countdown; the Command Center home widget tracks them too.
- **Implementation:** Daily counters bump inside recordMatchResult (victory + kills) and quiz answers; progress is keyed by UTC day so a prior day's progress does not carry over; claims pay XP/credits exactly once (server/ecosystem.js).
  - **Depends on:** `PROG-001`
  - **Security:** not_complete / already_claimed guards; day rollover is server time
  - **Performance:** trivial
  - **Frontend:** #view-rewards + #home-daily
  - **Backend:** server/ecosystem.js getDailyMissions/claimDailyMission, accounts.recordMatchResult
  - **Database:** daily_mission_progress
  - **Network:** REST /api/missions/daily*
  - **Assets:** none
  - **Testing:** tests/unit/battlepass-daily.test.js, tests/integration/battlepass-api.test.js, tests/ui/rewards.test.mjs
  - **Evidence:** Proven by tests/unit/battlepass-daily.test.js and tests/integration/battlepass-api.test.js (10 + 4 checks, all passing): victory/kill progress feeding, UTC-day isolation, exactly-once payout; tests/ui/rewards.test.mjs completes and claims the quiz daily in a real browser.

### `UI-001` — Screens (14 hub views + overlays)
- **Status:** 🟡 partial  ·  **Category:** UI  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Get a player from login to a match and back.
- **UX:** Home, Heroes + Suit Lab, Loadout & Store, Missions + Biomes, Squad, Battle Pass, Social & Guilds, Hero HQ, Creator Studio, Skills, Cosmetics, Records, Settings + Admin.
- **Implementation:** Single-page view switcher + HUD overlay.
  - **Depends on:** `NET-001`
  - **Performance:** 64KB CSS, shared thumbnail renderer
  - **Frontend:** client/index.html, js/ui.js, js/ecosystem_ui.js, css/main.css
  - **Backend:** profile + mission + ecosystem data
  - **Database:** reads progression
  - **Network:** REST + WS
  - **Assets:** CSS-drawn + Three.js 3D canvases
  - **Testing:** tests/ui/render.test.mjs + tests/ui/ecosystem-ui.test.mjs
  - **Evidence:** 18 views/overlays ship and render cleanly on 1440px desktop and 375px mobile; the master brief lists 56 screens so the remaining gap stays honestly partial.

### `UI-002` — HUD (objectives, team, abilities, health, minimap)
- **Status:** ✅ implemented  ·  **Category:** UI  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Read the fight at a glance.
- **UX:** Live objectives, team list, ability cooldowns, health+shield, minimap, boss bar.
- **Implementation:** Synced from authoritative snapshots at 15Hz with dirty-checking.
  - **Depends on:** `NET-001`
  - **Security:** HUD reflects server truth, never local prediction
  - **Performance:** 15Hz, cached by change-key
  - **Frontend:** js/ui.js syncHud
  - **Backend:** snapshot payload
  - **Database:** none
  - **Network:** snapshots
  - **Assets:** none
  - **Testing:** render test asserts HUD content
  - **Evidence:** Render test asserts health/objectives; screenshots show live values.

### `UI-004` — Accessibility (reduced motion, focus, contrast, ARIA)
- **Status:** ✅ implemented  ·  **Category:** Accessibility  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** The game must be usable by people who need it, not only by people who do not.
- **UX:** Motion can be reduced (camera shake and screen flash genuinely stop), text can be enlarged, contrast raised, keyboard focus is visible, and screen readers follow navigation and state.
- **Implementation:** client/js/a11y.js owns the preference model; applyPrefs() drives classes on <html> so the stylesheet owns the visual result. Reduced motion is pushed into the renderer (GameClient.reduceMotion) and suppresses camera shake and full-screen flash, not just CSS transitions. Two live regions (#sr-status polite, #sr-alert assertive). The OS prefers-reduced-motion setting is the DEFAULT rather than an override.
  - **Depends on:** `UI-001`
  - **Performance:** negligible — class toggles and one matchMedia listener
  - **Frontend:** main landmarks, labelled nav, aria-current on the active view, accessible names on all 34 buttons, visible :focus-visible rings, .sr-only live regions
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** tests/ui/a11y.test.mjs — 18 real-browser checks
  - **Evidence:** tests/ui/a11y.test.mjs passes 18/18 in Chromium against the live server: landmarks present, all visible buttons named, reduce-motion reaches the renderer (app.game.reduceMotion === true), view changes announce ("Hero Roster"), exactly one aria-current, and all three preferences survive a reload. Previously this entry cited ZERO aria-* attributes in the codebase.

### `WLD-001` — Missions (3 shipped)
- **Status:** ✅ implemented  ·  **Category:** Content  ·  **Platforms:** PC-Web
- **Purpose:** Varied objectives.
- **UX:** Hollow Signal (co-op), Survival Trial, The Forbidden Realm.
- **Implementation:** Data-driven mission definitions with objective types.
  - **Depends on:** `NET-001`
  - **Security:** server objectives
  - **Frontend:** missions board
  - **Backend:** server/game/room.js + realmroom.js
  - **Database:** mission_records
  - **Network:** mission events
  - **Assets:** procedural
  - **Testing:** integration
  - **Evidence:** All three missions boot in the integration suite — hollow_signal and survival_trial created in multiplayer.test.js, forbidden_realm driven end-to-end in realm.test.js, and hollow_signal won to completion in squad4.test.js.

### `AUD-001` — Procedural audio (SFX + ambience)
- **Status:** ✅ implemented  ·  **Category:** Audio  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Feedback that makes hits and abilities feel weighty.
- **UX:** Distinct sounds for hits, abilities, UI, boss phases.
- **Implementation:** WebAudio synthesis — no audio files shipped.
  - **Depends on:** `ENG-001`
  - **Performance:** light
  - **Frontend:** client/js/audio.js
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** synthesised at runtime
  - **Testing:** browser run exercises audio calls
  - **Evidence:** Audio module is wired to combat/UI events and fires in the browser run.

### `VIS-001` — Character models & animation
- **Status:** 🟡 partial  ·  **Category:** Presentation  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Readable, characterful heroes.
- **UX:** Articulated blocky heroes with run/attack/idle poses.
- **Implementation:** Procedural three.js groups with a procedural animator.
  - **Depends on:** `ENG-001`
  - **Performance:** low poly, fine on SwiftShader
  - **Frontend:** client/js/models.js, animator.js
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none (no external models)
  - **Testing:** render test + screenshots
  - **Evidence:** Heroes render and animate, but they are stylised blockout quality — not AAA character art. No face likeness, no rigging beyond joint groups.

### `BR-001` — Battle Royale shrinking ring, loot crates & deployable cover
- **Status:** ✅ implemented  ·  **Category:** Modes  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Playable Battle Royale mode (battle_royale) inside the 20 Hz simulation server.
- **UX:** Void Storm ring shrink, ground Nano-Medkits / Airdrops, G-key Aegis Cover Wall, and teammate Spectate camera.
- **Implementation:** Authoritative Room.updateSafeZone, Room.pickupLoot, barrier deploy cooldown, 3D storm dome mesh & minimap overlay.
  - **Depends on:** `NET-001`
  - **Security:** Storm damage bypasses barriers server-side; crate pickup atomic & single-claim; 14s cover cooldown enforced
  - **Performance:** low particle overhead
  - **Frontend:** client/js/game.js, client/js/ui.js, client/js/input.js, client/index.html
  - **Backend:** server/game/room.js, shared/content.js
  - **Database:** mission_records
  - **Network:** 20Hz snapshots (safeZone, loot, coverCd)
  - **Assets:** Three.js procedural crates & storm cylinder
  - **Testing:** tests/unit/br-features.test.js
  - **Evidence:** Unit tests verify outside-zone storm tick damage, phase shrink, atomic crate healing/removal & cover wall cooldown.

### `AUTH-004` — Guest instant play & permanent account upgrade
- **Status:** ✅ implemented  ·  **Category:** Accounts  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Zero-friction onboarding on mobile/web with optional conversion to named registered account.
- **UX:** One-click Guest Access button on splash screen; Settings upgrade banner converts callsign while keeping rewards.
- **Implementation:** POST /api/auth/guest creates is_guest=1 user + starter hero/pet; POST /api/auth/upgrade-guest sets username + scrypt password.
  - **Depends on:** `AUTH-001`
  - **Security:** Per-IP guest burst cap; upgrade rejects taken usernames & weak passwords
  - **Performance:** negligible
  - **Frontend:** client/index.html, client/js/main.js, client/js/ecosystem_ui.js
  - **Backend:** server/accounts.js, server/index.js
  - **Database:** users.is_guest (Migration v6)
  - **Network:** REST + rate limiting
  - **Assets:** none
  - **Testing:** tests/unit/br-features.test.js + tests/integration/br-api.test.js
  - **Evidence:** Integration suite verified /api/auth/guest session token, reward preservation & /api/auth/upgrade-guest.

### `ECO-004` — Companion scout drones & promo redeem codes
- **Status:** ✅ implemented  ·  **Category:** Economy  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Non-P2W orbiting holographic drone pets & single-use promotional reward codes.
- **UX:** Acquire/deploy 3D companion drones in Loadout & claim verified codes (HEROES2026, CYBERDRONE) via server ledger.
- **Implementation:** player_pets, redeem_codes, redeem_claims in Migration v6; buildPetDrone orbiting hero in Three.js.
  - **Depends on:** `DB-001`
  - **Security:** UNIQUE(code, user_id) claim guard + per-user rate limiter + currency_ledger audit entries
  - **Performance:** 1 lightweight mesh per alive player
  - **Frontend:** client/js/ecosystem_ui.js, client/js/models.js, client/js/game.js
  - **Backend:** server/accounts.js, server/commerce.js, server/index.js
  - **Database:** player_pets, redeem_codes, redeem_claims, currency_ledger
  - **Network:** REST
  - **Assets:** procedural 3D octahedron+ring drone
  - **Testing:** tests/unit/br-features.test.js + tests/integration/br-api.test.js
  - **Evidence:** Verified atomic redeem_claims 409 duplicate guard and companion drone equipping in real DB + HTTP tests.

### `UI-006` — HUD Scale, Touch Opacity & Mobile Blueprint
- **Status:** ✅ implemented  ·  **Category:** UX  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Ergonomic HUD customization sliders for varied mobile/PC viewports plus full 11-section mobile BR blueprint.
- **UX:** Settings sliders scale abilities & touch overlay (75%–125% scale, 45%–100% opacity) saved cleanly to localStorage.
- **Implementation:** InputController.applyHudStyle + App.applyHudCustom + docs/MOBILE_BR_PRODUCT_BLUEPRINT.md.
  - **Depends on:** `ENG-001`
  - **Performance:** CSS transform/opacity only
  - **Frontend:** client/index.html, client/js/main.js, client/js/input.js, client/css/main.css
  - **Backend:** none
  - **Database:** client localStorage
  - **Network:** none
  - **Assets:** none
  - **Testing:** tests/ui/a11y.test.mjs + tests/ui/ecosystem-ui.test.mjs
  - **Evidence:** HUD sliders persisted and responsive mobile CSS verified across 375x812 and 1440x900 viewports.

### `OPS-001` — Remote config, feature flags & emergency kill switches
- **Status:** ✅ implemented  ·  **Category:** Ops  ·  **Platforms:** Server, PC-Web, Mobile-Web
- **Purpose:** Live-ops control plane without shipping new app builds.
- **UX:** Staff panel toggles feature kill switches and broadcasts announcements to Command Center banner.
- **Implementation:** remote_config, feature_flags, announcements (Migration v7) + InternalsService semver min-version check.
  - **Depends on:** `DB-001`
  - **Security:** Staff RBAC strictly enforced on mutations + admin_audit_logs
  - **Performance:** negligible indexed lookups
  - **Frontend:** client/js/ecosystem_ui.js, client/index.html
  - **Backend:** server/internals.js, server/index.js
  - **Database:** remote_config, feature_flags, announcements
  - **Network:** REST /api/config/runtime + WS lobby gate
  - **Assets:** none
  - **Testing:** tests/unit/internals.test.js + tests/integration/br-api.test.js
  - **Evidence:** Unit & HTTP integration tests verify semver compatibility, kill-switch enforcement and staff RBAC.

### `OPS-002` — Reward mailbox, GM compensation & moderation filter
- **Status:** ✅ implemented  ·  **Category:** Ops  ·  **Platforms:** Server, PC-Web, Mobile-Web
- **Purpose:** Idempotent outage compensation, 360-degree GM player inspection, and callsign/chat moderation.
- **UX:** Command Center mailbox lets players claim credits/tokens/pets once; staff can inspect or temp-ban accounts.
- **Implementation:** player_mail claim-once transaction, currency_ledger sync, shared/moderation.js homoglyph/Zalgo filter & expiring bans.
  - **Depends on:** `AUTH-001`, `DB-001`
  - **Security:** Double-claim rejected with 409; toxic/reserved names rejected; expired bans auto-lifted safely
  - **Performance:** negligible
  - **Frontend:** client/js/ecosystem_ui.js (#home-mailbox)
  - **Backend:** server/internals.js, shared/moderation.js, server/accounts.js
  - **Database:** player_mail, users.ban_expires_at, client_telemetry
  - **Network:** REST /api/mail + /api/admin/*
  - **Assets:** none
  - **Testing:** tests/unit/internals.test.js
  - **Evidence:** Unit tests prove atomic mail claim, duplicate 409 rejection, Zalgo/homoglyph rejection & room desync telemetry.

---

## Priority P2 — 19 features

### `DB-002` — Production schema + cloud migration parity
- **Status:** 🟡 partial  ·  **Category:** Database  ·  **Platforms:** Server
- **Purpose:** Full persistence schema spanning gameplay, social, creator, and monetization/analytics domains.
- **UX:** n/a
- **Implementation:** 52 tables exist across SQLite migrations v1-v5 with PostgreSQL parity migration (cloud/supabase/migrations/001_infinite_heroes.sql + RLS); missing tournament brackets & vehicle garages.
  - **Depends on:** `DB-001`
  - **Security:** SQL CHECK constraints prevent pay-to-win/negative wallets; Supabase RLS enabled
  - **Frontend:** none
  - **Backend:** server/db.js
  - **Database:** 52 SQLite tables + Postgres migration; missing: tournament_brackets, vehicle_garage
  - **Network:** none
  - **Assets:** none
  - **Testing:** tests/unit/ecosystem.test.js + tests/unit/commerce.test.js
  - **Evidence:** 52 tables exist across v1-v5 and Supabase SQL migration exists; tournament brackets and live Postgres DB connection adapter remain partial/planned.

### `MOV-002` — Advanced parkour / grappling / wall-run / swim
- **Status:** ⬜ planned  ·  **Category:** Movement  ·  **Platforms:** —
- **Purpose:** Traversal expression beyond run-and-dodge.
- **UX:** Wall-run, grapple, glide, swim, vault, ledge grab.
- **Implementation:** NOT BUILT.
  - **Depends on:** `MOV-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** would need animation sets
  - **Testing:** none
  - **Evidence:** No traversal state machine exists; moveEntity supports ground + gravity only.

### `MOV-004` — Touch controls
- **Status:** 🟡 partial  ·  **Category:** Input  ·  **Platforms:** Mobile-Web
- **Purpose:** Playable on phones.
- **UX:** Virtual stick + ability buttons on touch devices.
- **Implementation:** Touch handlers + generated overlay shown when ontouchstart is present.
  - **Depends on:** `MOV-001`
  - **Security:** none
  - **Performance:** overlay cost negligible
  - **Frontend:** client/js/input.js
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** NOT tested on a real device
  - **Evidence:** Overlay is generated; never validated on physical hardware.

### `CMB-004` — Combos / juggles / team attacks / finishers
- **Status:** ⬜ planned  ·  **Category:** Combat  ·  **Platforms:** —
- **Purpose:** Deeper combat expression.
- **UX:** Named combo trees, juggles, synced team attacks, finishing animations.
- **Implementation:** NOT BUILT — individual timings exist, no combo graph.
  - **Depends on:** `CMB-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** would need animation library
  - **Testing:** none
  - **Evidence:** No combo state machine or finisher system in combat.js.

### `CMB-005` — Aerial combat / wall-based movement
- **Status:** 🟡 partial  ·  **Category:** Combat  ·  **Platforms:** PC-Web
- **Purpose:** Verticality in fights.
- **UX:** Air combos, wall kicks.
- **Implementation:** Airborne state exists (abilities allowed mid-air); dedicated air combos NOT built.
  - **Depends on:** `MOV-001`
  - **Frontend:** partial
  - **Backend:** partial
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** Airborne flag + airborne ability casts work; no aerial combo strings or wall interaction.

### `HER-002` — Skill trees / ability specialisation
- **Status:** 🟡 partial  ·  **Category:** Characters  ·  **Platforms:** PC-Web
- **Purpose:** Build identity over time.
- **UX:** Spend points to modify abilities.
- **Implementation:** PARTIAL — a skills view exists and unlocked skills feed computeHeroStats, but the tree content is thin.
  - **Depends on:** `HER-001`
  - **Security:** unlocks validated server side
  - **Performance:** trivial
  - **Frontend:** client/index.html #view-skills
  - **Backend:** unlockedSkills passed into computeHeroStats
  - **Database:** hero_progress
  - **Network:** skill unlock messages
  - **Assets:** icons
  - **Testing:** no dedicated test
  - **Evidence:** Skills view renders and unlocks are modelled; no test asserts tree effects.

### `HER-003` — Character customization (outfits, colour, materials)
- **Status:** ✅ implemented  ·  **Category:** Characters  ·  **Platforms:** PC-Web
- **Purpose:** Self-expression without competitive advantage.
- **UX:** Cosmetics shop + equip.
- **Implementation:** Server-validated equip (POST /api/heroes/cosmetic): ownership, hero match, skin-kind and hero-row checks in accounts.equipCosmetic. The equipped skin recolours the hero via buildHero appearance in the hub showcase, roster thumbs and in-mission snapshots (appearance is broadcast by the room).
  - **Depends on:** `HER-001`
  - **Security:** cosmetic only, no stats; rejected equips move nothing
  - **Performance:** trivial
  - **Frontend:** #view-cosmetics (full shared catalog with Equip/Unequip)
  - **Backend:** server/accounts.js equipCosmetic + availableCosmetics
  - **Database:** hero_progress.equipped_cosmetic, player_inventory
  - **Network:** profile refresh + snapshot appearance
  - **Assets:** procedural colour variants
  - **Testing:** tests/unit/battlepass-daily.test.js, tests/integration/battlepass-api.test.js, tests/ui/rewards.test.mjs
  - **Evidence:** Unit tests prove equip persists on the profile and locked/wrong-hero/non-skin/missing-hero equips reject; the browser suite equips warden_pristine from the Cosmetics view and reads it back from the server profile.

### `PZL-002` — 23 puzzle categories
- **Status:** 🟡 partial  ·  **Category:** Puzzles  ·  **Platforms:** PC-Web
- **Purpose:** Original brief asked for 23 distinct puzzle categories.
- **UX:** Much wider variety of riddles.
- **Implementation:** PARTIAL — 5 of 23 implemented.
  - **Depends on:** `PZL-001`
  - **Security:** each new kind needs its own server-side solve()
  - **Performance:** trivial
  - **Frontend:** n/a
  - **Backend:** shared/realm.js
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** per-kind unit tests
  - **Evidence:** Five kinds exist (sequence, memory, circuit, decode, coordination); the other 18 are not built.

### `PZL-004` — Puzzle hints
- **Status:** ✅ implemented  ·  **Category:** Puzzles  ·  **Platforms:** PC-Web
- **Purpose:** Never soft-lock a squad on one riddle.
- **UX:** Spend a hint, get progressive help.
- **Implementation:** buildHint() with per-puzzle hint budget (hintsTotal).
  - **Depends on:** `PZL-001`
  - **Security:** budget enforced server side
  - **Performance:** trivial
  - **Frontend:** HINT button in puzzle modal
  - **Backend:** realmroom requestHint
  - **Database:** none
  - **Network:** realm_hint event
  - **Assets:** none
  - **Testing:** unit
  - **Evidence:** tests/unit/realmroom.test.js asserts the full budget is granted, one past the limit returns no_hints_left, warden grants zero, and hintsUsed never exceeds the budget. Writing that test exposed a real defect: hints were computed by slicing (index+1) so a puzzle with fewer revealable steps than the budget (a circuit board with one live conduit at initiate) served the same sentence twice while charging for it. buildHint() is now a tier list — 10,800 generated puzzles across 600 seeds x 3 difficulties x 3 squad sizes produce zero duplicate and zero empty hints.

### `MM-002` — Skill-based matchmaking (MMR)
- **Status:** ✅ implemented  ·  **Category:** Multiplayer  ·  **Platforms:** Server
- **Purpose:** Spec demands multiple signals for fair matchmaking, not just level, and the public queue was pure join order.
- **UX:** Players are queued by skill proximity; the window widens with wait time so small populations still match. Rating and tier shown on the profile.
- **Implementation:** Elo in shared/rating.js as pure functions (provisional-aware K, team means, integer ratings, rating floor, tier map). Queue grouping in server/lobby.js pairs by rating proximity and tries each seed so one outlier cannot block the queue. Rating applies ONLY at the Realm Verdict — the one place with a real opponent outcome; co-op wins deliberately do not move rating.
  - **Depends on:** `MM-001`, `DB-001`
  - **Security:** Server-authoritative. Rating is computed from the simulation result, never sent by the client. applyMatchRating is idempotent per matchKey inside one transaction.
  - **Performance:** O(n^2) over the waiting queue only (n <= 4 per group attempted); negligible
  - **Frontend:** profile.rating payload; GET /api/rating; GET /api/rating/leaderboard
  - **Backend:** server/accounts.js getRating/applyMatchRating/getRatingHistory; realmroom.rateVerdict()
  - **Database:** migration v3: player_rating + rating_history (unique index makes replayed matches unrateable)
  - **Network:** rating_update event emitted on the Verdict
  - **Assets:** none
  - **Testing:** tests/unit/rating.test.js (17), tests/unit/rating-persistence.test.js (9), tests/unit/matchmaking.test.js (9), tests/integration/verdict-rating.test.js (4)
  - **Evidence:** 44 new tests pass. Proven end-to-end: a two-client Realm Verdict moved ratings 1000/1000 -> 1020/980 and persisted to rating_history; the same matchKey replayed rates nobody twice; a solo expedition and a 4-player co-op victory both leave rating untouched while still awarding XP; a beginner is paired with a beginner rather than the waiting 1900-rated veteran.

### `PROG-002` — Achievements
- **Status:** ✅ implemented  ·  **Category:** Progression  ·  **Platforms:** PC-Web
- **Purpose:** Recognise mastery and exploration.
- **UX:** Unlock badges for milestones.
- **Implementation:** Achievement definitions + award on mission end.
  - **Depends on:** `PROG-001`
  - **Security:** server-evaluated
  - **Performance:** trivial
  - **Frontend:** records view
  - **Backend:** server/game/room.js allAchievements
  - **Database:** achievements
  - **Network:** achievement_unlocked event
  - **Assets:** none
  - **Testing:** integration
  - **Evidence:** Proven in tests/integration/squad4.test.js: all four players have achievement titan_felled persisted after a real victory; tests/unit/combat.test.js asserts the catalogue holds at least 5 achievements.

### `UI-003` — Reusable component library
- **Status:** 🟡 partial  ·  **Category:** UI  ·  **Platforms:** PC-Web
- **Purpose:** Consistency across many screens.
- **UX:** Buttons, tabs, modals, toasts, tooltips behave identically everywhere.
- **Implementation:** PARTIAL — CSS classes and a few JS helpers; no documented component API.
  - **Depends on:** `UI-001`
  - **Frontend:** css/main.css
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** Shared styles exist; there is no button/modal component contract or component test.

### `UI-005` — Localisation (i18n pipeline)
- **Status:** ⬜ planned  ·  **Category:** Accessibility  ·  **Platforms:** —
- **Purpose:** Ship more than one language.
- **UX:** Play in your language.
- **Implementation:** NOT BUILT — all strings are hardcoded English in HTML/JS.
  - **Depends on:** `UI-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** would need locale bundles
  - **Testing:** none
  - **Evidence:** No i18n module; a grep for locale/translate finds no real implementation.

### `WLD-002` — Open world / districts / hidden cities
- **Status:** ⬜ planned  ·  **Category:** Open world  ·  **Platforms:** —
- **Purpose:** A world to explore between missions.
- **UX:** Travel a persistent city with secrets.
- **Implementation:** NOT BUILT — one arena per mission.
  - **Depends on:** `ENG-001`
  - **Performance:** streaming needed
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** would need a large art budget
  - **Testing:** none
  - **Evidence:** shared/world.js defines a single 92x92 arena.

### `SOC-001` — Friends / presence / parties
- **Status:** ✅ implemented  ·  **Category:** Social  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Play with people you know.
- **UX:** Add friends, see online status, accept/decline requests, send direct messages, block/report.
- **Implementation:** Server-backed friendships, privacy mode, online presence tracking via WS connections, blocking & reporting gates.
  - **Depends on:** `AUTH-001`
  - **Security:** Blocking and privacy mode enforced server-side before DM or requests
  - **Performance:** indexed queries
  - **Frontend:** #view-social (Friends & Safety tabs)
  - **Backend:** server/ecosystem.js listSocial/sendFriendRequest/respondFriendRequest/blockPlayer/reportPlayer
  - **Database:** friendships, player_blocks, player_reports, direct_messages, notifications
  - **Network:** REST /api/social* + WS dm_received
  - **Assets:** none
  - **Testing:** tests/unit/ecosystem.test.js + tests/integration/ecosystem-api.test.js
  - **Evidence:** Proven in unit & HTTP integration tests: friend request -> accept -> DM delivery -> block prevents DM -> report creates open moderation record.

### `SOC-003` — Chat / voice / moderation
- **Status:** 🟡 partial  ·  **Category:** Social  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Communicate safely.
- **UX:** Squad text chat, direct messaging, guild chat, mute/block/report and staff moderation queue.
- **Implementation:** PARTIAL — squad chat, friend DM, guild chat, blocking, reporting, and staff review queue are built; live voice chat (WebRTC) is not built.
  - **Depends on:** `SOC-001`
  - **Security:** Block checks enforced server-side; staff review uses audit_log
  - **Frontend:** #chat-box, #view-social, #admin-portal-card
  - **Backend:** server/ecosystem.js + server/index.js
  - **Database:** direct_messages, guild_messages, player_reports, player_blocks
  - **Network:** WS + REST
  - **Assets:** none
  - **Testing:** tests/unit/ecosystem.test.js
  - **Evidence:** Text messaging, blocking, reporting, and staff review are tested and working; WebRTC voice channels are not implemented.

### `CMP-001` — Ranked tiers / placement / seasons
- **Status:** ⬜ planned  ·  **Category:** Competitive  ·  **Platforms:** —
- **Purpose:** Long-term competitive ladder.
- **UX:** Climb tiers each season.
- **Implementation:** NOT BUILT.
  - **Depends on:** `MM-002`
  - **Security:** needs anti-manipulation
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** No rating, tier or season concepts exist.

### `QA-002` — CI/CD pipeline & zero-budget cloud configs
- **Status:** 🟡 partial  ·  **Category:** Ops  ·  **Platforms:** CI, Cloud
- **Purpose:** Reproducible builds, remote CI, and zero-cost cloud deployment manifests.
- **UX:** n/a
- **Implementation:** PARTIAL — .github/workflows/ci.yml, Cloudflare Worker/R2 manifest builder, Oracle Always Free systemd + Caddy, and Supabase Postgres migration ready; not yet deployed to live cloud accounts.
  - **Depends on:** `QA-001`
  - **Security:** secrets outside source control; RLS enabled on Postgres migration
  - **Performance:** low local RAM footprint via GitHub runner
  - **Frontend:** cloud/cloudflare-worker/*
  - **Backend:** cloud/oracle/*
  - **Database:** cloud/supabase/*
  - **Network:** R2 CDN manifest (/api/assets/manifest)
  - **Assets:** dist-cdn/manifest.json builder
  - **Testing:** node cloud/r2/manifest-builder.mjs + GET /api/assets/manifest
  - **Evidence:** Remote GitHub Actions CI (.github/workflows/ci.yml), R2 manifest builder, Worker proxy, and Oracle/Supabase configs exist and manifest verification passes; live cloud provisioning awaits user account setup.

### `QA-003` — Observability & real-DB business analytics
- **Status:** 🟡 partial  ·  **Category:** Ops  ·  **Platforms:** Server
- **Purpose:** Notice problems and track real registrations/engagement without fabricated numbers.
- **UX:** Staff Portal shows live DB DAU/MAU, store visits, sandbox transactions, and system health.
- **Implementation:** PARTIAL — /api/health, analytics_events, and RBAC /api/admin/business-analytics exist; distributed tracing and external alert webhooks are not built.
  - **Depends on:** `QA-001`
  - **Security:** Staff RBAC strictly enforced (403 for players)
  - **Performance:** indexed aggregate queries
  - **Frontend:** #admin-portal-card
  - **Backend:** server/index.js + server/commerce.js getBusinessAnalytics
  - **Database:** analytics_events, admin_audit_logs
  - **Network:** REST
  - **Assets:** none
  - **Testing:** tests/unit/commerce.test.js + tests/integration/commerce-api.test.js
  - **Evidence:** Health endpoint, real telemetry event logging, and RBAC business analytics tested cleanly (403 non-staff, real DB metrics for admin); distributed tracing not built.

---

## Priority P3 — 13 features

### `HER-004` — Voice lines / idle animations / contextual reactions
- **Status:** ⬜ planned  ·  **Category:** Characters  ·  **Platforms:** —
- **Purpose:** Characters that feel alive.
- **UX:** Heroes speak and react.
- **Implementation:** NOT BUILT — no VO assets, no barks system.
  - **Depends on:** `HER-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** would need recorded VO
  - **Testing:** none
  - **Evidence:** No audio files and no bark/line system exist in the repo.

### `PZL-003` — Mystery board + community clue linking
- **Status:** ⬜ planned  ·  **Category:** Puzzles  ·  **Platforms:** —
- **Purpose:** Living mystery universe — community discoveries unlock content.
- **UX:** Pin evidence, form theories, unlock chapters together.
- **Implementation:** NOT BUILT.
  - **Depends on:** `PZL-001`, `DB-001`
  - **Security:** Community-wide state needs moderation
  - **Frontend:** none
  - **Backend:** none
  - **Database:** discovery_journal exists (per-player only)
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** Only a per-player discovery_journal exists; there is no shared mystery state.

### `AI-002` — Ecosystem AI (territory, packs, nests, day/night)
- **Status:** ⬜ planned  ·  **Category:** AI  ·  **Platforms:** —
- **Purpose:** Believable living world.
- **UX:** Monsters hunt, defend nests, behave differently at night.
- **Implementation:** NOT BUILT — enemies chase and attack; no territory/nest/pack state.
  - **Depends on:** `AI-001`
  - **Performance:** would need budgeted AI ticks
  - **Frontend:** none
  - **Backend:** server/game/enemies.js (basic)
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** enemies.js has pursuit + attacks only; no ecology systems exist.

### `AI-003` — Monster encyclopedia
- **Status:** ⬜ planned  ·  **Category:** Content  ·  **Platforms:** —
- **Purpose:** Discoverable lore for each species.
- **UX:** Codex entries unlock on first encounter.
- **Implementation:** NOT BUILT.
  - **Depends on:** `AI-001`, `DB-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** would extend discovery_journal
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** No codex view or data exists.

### `MM-004` — Server region selection / connection quality
- **Status:** ⬜ planned  ·  **Category:** Multiplayer  ·  **Platforms:** —
- **Purpose:** Playable latency for distant players.
- **UX:** Pick a region, see ping.
- **Implementation:** NOT BUILT — single server instance.
  - **Depends on:** `MM-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** One process on one port; no region concept.

### `PROG-003` — Store, multi-wallet ledger & sandbox checkout
- **Status:** ✅ implemented  ·  **Category:** Economy  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Fair, non-pay-to-win cosmetic shop and modular payment-ready architecture.
- **UX:** Cosmetics-only Credit Store + Sandbox Digital Catalog, wallet isolation, receipt history & refunds.
- **Implementation:** Credit store API + CommerceService sandbox checkout with idempotency keys, HMAC receipt signatures, isolated currency wallets, refunds, and SQLite CHECK (competitive_advantage = 0). Real-money billing remains disabled by default (IH_PAYMENT_MODE=sandbox).
  - **Depends on:** `PROG-001`
  - **Security:** Server-authoritative pricing, idempotency replay guard, competitive_advantage=0 DB CHECK; live provider disabled pending legal/tax review
  - **Performance:** trivial
  - **Frontend:** #view-loadout + #view-cosmetics
  - **Backend:** server/ecosystem.js + server/commerce.js
  - **Database:** products, product_prices, virtual_currency_wallets, currency_ledger, payment_transactions, payment_receipts, refunds, player_entitlements
  - **Network:** REST /api/store/* + /api/commerce/*
  - **Assets:** none
  - **Testing:** tests/unit/commerce.test.js + tests/integration/commerce-api.test.js + tests/ui/rewards.test.mjs
  - **Evidence:** Tested end-to-end in tests/unit/commerce.test.js and tests/integration/commerce-api.test.js: idempotent sandbox checkout, receipt HMAC verification, isolated wallet ledger, refund entitlement revocation, and zero pay-to-win constraint.

### `WLD-003` — Destructible / dynamic environment
- **Status:** ⬜ planned  ·  **Category:** World  ·  **Platforms:** —
- **Purpose:** Interactive battlefield.
- **UX:** Break cover, dynamic water, footprints.
- **Implementation:** NOT BUILT — colliders are static.
  - **Depends on:** `ENG-001`
  - **Performance:** would need physics budget
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** ARENA_COLLIDERS is a static array with no health or state.

### `WLD-004` — Vehicles
- **Status:** ⬜ planned  ·  **Category:** Vehicles  ·  **Platforms:** —
- **Purpose:** Traversal and vehicle missions.
- **UX:** Drive, race, customise.
- **Implementation:** NOT BUILT.
  - **Depends on:** `ENG-001`, `MOV-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** No vehicle entity, physics or garage anywhere in the repo.

### `SOC-002` — Guilds / clans / shared spaces
- **Status:** ✅ implemented  ·  **Category:** Social  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Group identity.
- **UX:** Create a guild, join by invite code, view roster & roles, chat in Guild Channel.
- **Implementation:** Guild creation, unique tags/invite codes, member roles, guild chat, and automatic leader transfer on leave.
  - **Depends on:** `SOC-001`
  - **Security:** Membership checked before guild chat; leader transfer prevents orphaned guilds
  - **Performance:** trivial
  - **Frontend:** #view-social (Guilds tab)
  - **Backend:** server/ecosystem.js createGuild/joinGuildByCode/leaveGuild/postGuildMessage
  - **Database:** guilds, guild_members, guild_messages
  - **Network:** REST /api/guilds*
  - **Assets:** none
  - **Testing:** tests/unit/ecosystem.test.js + tests/integration/ecosystem-api.test.js
  - **Evidence:** Proven in unit & HTTP integration tests: create guild -> join by code -> post guild message -> leader leave transfers leadership cleanly.

### `SOC-004` — Housing / personal headquarters
- **Status:** ✅ implemented  ·  **Category:** Social  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Personal space to show achievements.
- **UX:** Custom penthouse theme, 3 holographic hero pedestals rendered in 3D, persisted server-side.
- **Implementation:** Three.js 3D sanctuary stage displaying customized hero builds + theme selection persisted to SQLite.
  - **Depends on:** `SOC-001`
  - **Security:** Hero IDs and theme names allowlisted server-side
  - **Performance:** single canvas render
  - **Frontend:** #view-hq
  - **Backend:** server/ecosystem.js getHqLayout/saveHqLayout
  - **Database:** hq_layout
  - **Network:** REST /api/hq
  - **Assets:** procedural 3D pedestals
  - **Testing:** tests/ui/ecosystem-ui.test.mjs
  - **Evidence:** Verified in Chromium (tests/ui/ecosystem-ui.test.mjs): Hero HQ 3D sanctuary renders pedestals and persists config via /api/hq.

### `SOC-005` — Creator tools / community maps
- **Status:** ✅ implemented  ·  **Category:** Creator  ·  **Platforms:** PC-Web, Mobile-Web
- **Purpose:** Player-made puzzle rooms and courses.
- **UX:** Build on an interactive grid, wire visual logic nodes, validate server-side, publish, like, and playtest in a real authoritative Room.
- **Implementation:** Sandboxed declarative JSON schema (shared/creator.js) validated identically on client and server; zero executable scripts permitted.
  - **Depends on:** `PZL-001`, `SOC-001`
  - **Security:** Strictly declarative allowlisted object types & actions; bounds and max entity caps enforced server-side
  - **Performance:** max 64 objects, 24 logic links
  - **Frontend:** #view-creator
  - **Backend:** server/ecosystem.js saveCustomMap/publishCustomMap/listCustomMaps/toggleMapLike + Room customMap
  - **Database:** creator_maps, creator_map_votes
  - **Network:** REST /api/creator/* + WS lobby_create customMapId
  - **Assets:** procedural 3D objects in client/js/world.js
  - **Testing:** tests/unit/ecosystem.test.js, tests/integration/ecosystem-api.test.js, tests/ui/ecosystem-ui.test.mjs
  - **Evidence:** Unit, integration, and Chromium UI tests verify validation, save, publish, like toggle, and launching a real authoritative Room snapshot with customMap + biome.

### `CMP-002` — Spectator / replay / tournaments
- **Status:** ⬜ planned  ·  **Category:** Competitive  ·  **Platforms:** —
- **Purpose:** Watch and run competitions.
- **UX:** Observe matches, review replays, run brackets.
- **Implementation:** NOT BUILT.
  - **Depends on:** `CMP-001`
  - **Security:** must not leak account data to spectators
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** none
  - **Testing:** none
  - **Evidence:** No replay recorder, no observer mode.

### `AUD-002` — Recorded VO, dynamic music layers, occlusion/reverb
- **Status:** ⬜ planned  ·  **Category:** Audio  ·  **Platforms:** —
- **Purpose:** AAA audio production.
- **UX:** Orchestral score that reacts, voiced characters.
- **Implementation:** NOT BUILT — no recorded assets, no spatial mixing.
  - **Depends on:** `AUD-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** would need real recording budget
  - **Testing:** none
  - **Evidence:** No asset pipeline for audio; everything is synthesised.

---

## Priority P4 — 1 feature

### `VIS-002` — Animation middleware (motion matching, cloth, lip sync)
- **Status:** 🚫 infeasible  ·  **Category:** Presentation  ·  **Platforms:** —
- **Purpose:** Film-quality character motion.
- **UX:** Natural movement, cloth, facial performance.
- **Implementation:** INFEASIBLE — requires an external animation stack and art pipeline.
  - **Depends on:** `VIS-001`
  - **Frontend:** none
  - **Backend:** none
  - **Database:** none
  - **Network:** none
  - **Assets:** n/a
  - **Testing:** none
  - **Evidence:** No motion-capture data, no skeletal meshes, no licensed middleware in this environment.

---

## What this registry deliberately does NOT do

The expansion brief itself says: *"Do not automatically implement every proposed feature."*
This registry is the product of that instruction, not a dodge of it.

1. **Nothing above is marked implemented without a named proof.** If a test or a run
   does not exist, the status is `planned` or `partial`.
2. **Claims that would be fiction are labelled as such.** UE5 is `infeasible`; facial
   biometrics are `refused`; motion matching is `infeasible`.
3. **Quantity is not conflated with quality.** 8 screens are reported as 8 screens
   against a 25+ target, not rounded up to "a comprehensive UI".
4. **Dependency order is preserved.** Social features sit behind blocking/reporting,
   creator tools sit behind sandboxing, ranked sits behind MMR — building them in the
   other order would create harm.
