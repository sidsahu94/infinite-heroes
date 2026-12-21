# INFINITE HEROES — Multiplayer Superhero Action (Vertical Slice)

**An original, playable, real-multiplayer superhero action game.**

Original IP. No Marvel/DC characters, names, costumes or assets are used or referenced.
Four original heroes, an original villain, an original setting (Sector 9) and a
fully synthesised original soundtrack/SFX.

![Squad lobby](tests/screenshots/02-lobby-two-players.png)
![Co-op mission](tests/screenshots/03-coop-both-heroes.png)

---

## 1. What this actually is

A **2–4 player online co-op superhero action game** with:

* A third-person action controller (sprint, dodge with i-frames, jump, block, parry, lock-on)
* A combo-based melee + ability combat system resolved **entirely on an authoritative server**
* **Four visually and mechanically distinct original heroes** with 4 abilities each, passives and skill trees
* **Five original enemy classes** with different AI behaviours (chase, heavy slam, ranged kite, flying dive, ambush)
* A **three-phase co-op boss fight** (Grimslate, the Hollow Titan) with telegraphed attacks, a stagger/weak-point system and HP that scales with squad size
* Real **account registration/login**, server-side progression (XP, levels, credits), achievements, skill-point spending and match history
* Private lobbies with invite codes, public matchmaking, join-in-progress, reconnection and disconnect handling
* A cinematic, custom-built UI: splash/auth, hub, hero roster with live 3D previews, mission board, squad lobby, skill tree, cosmetics, records, settings, in-game HUD, pause menu, results screen

### This is a vertical slice, not the full "Infinite Heroes" universe

The brief describes a **huge** multi-mode live-service universe (battle royale, open
world, guilds, social feed, battle pass, mobile builds, admin dashboard…). That scope is
**years of work for a full studio** and cannot be delivered honestly in one session. Per
the brief's own instruction — *"Prioritize a genuinely playable multiplayer vertical slice
before attempting a massive open world"* — this deliverable is a **complete, tested,
genuinely playable co-op slice**. Everything listed above is real and works. Everything
not listed is tracked explicitly in **[docs/STATUS.md](docs/STATUS.md)**, which separates
**Implemented / Partially implemented / Planned** without softening anything.

---

## 2. Quick start

```bash
cd infinite-heroes
npm install
npm start
# → http://localhost:3000
```

Open the URL in **two browser tabs**. Register two different accounts, then:

**Tab A:** Squad → *Create New Squad* → read the invite code
**Tab B:** Squad → paste the code → *Join Squad*
Both tabs pick a hero → **Deploy Squad**

Requires Node.js **18+** (developed and tested on Node 20).

### Controls (keyboard + mouse)

| Input | Action |
|---|---|
| `W A S D` | Move (camera-relative) |
| `Mouse` | Look / aim |
| `Left Click` | Light attack (fast, low damage) |
| `Right Click` | Heavy attack (slower, higher damage, more knockback) |
| `Space` | Jump — **double-tap Space** to dodge (i-frames) |
| `Shift` | Sprint |
| `Q` / `F` / `E`* | Ability 1 / Ability 2 / Ability 3 |
| `R` | Ultimate (requires a full ultimate meter) |
| `C` (hold) | Block (frontal damage reduction) |
| `C` (tap) | Parry attempt (negates the next hit and refunds ability 2 cooldown) |
| `Tab` | Cycle lock-on target |
| `E`* | Interact (when a pylon or downed teammate is in range) |
| `Mouse wheel` | Camera zoom |
| `Enter` | Squad chat |
| `Esc` | Pause menu |

\* `E` is context-sensitive: it interacts when an objective is in range, otherwise casts Ability 2.

**Controller** (Gamepad API): left stick move, right stick look, A attack, B heavy,
X jump, Y dodge, LB/RB/LT/RT abilities 1-3 + ultimate.

**Touch**: virtual stick + 8 action buttons are generated automatically on touch devices.

---

## 3. Architecture

```
┌─────────────────────────────┐        ┌──────────────────────────────────────┐
│  Browser client             │        │  Node.js authoritative server        │
│  (three.js renderer)        │        │                                      │
│                             │  HTTP  │  express  ── /api/auth, /api/profile │
│  ui.js      ── DOM screens  ├───────►│            ── /api/match-history      │
│  game.js    ── scene + net  │        │            ── /api/leaderboard        │
│  models.js  ── hero rigs    │        │                                      │
│  animator.js── proc. anim   │   WS   │  ws  ── /ws  (protocol v3)           │
│  world.js   ── arena        ├───────►│      ├── LobbyService (in-memory)    │
│  fx.js      ── VFX          │  20Hz  │      └── Room (authoritative sim)    │
│  input.js   ── controller   │◄───────┤           ├── players / enemies      │
│  audio.js   ── Web Audio    │ 20Hz   │           ├── boss AI                │
│  net.js     ── ws client    │ snap.  │           ├── combat resolution      │
└─────────────────────────────┘        │           ├── objectives/mission     │
                                       │           └── rewards ──► Accounts   │
      shared/ (single source of truth) │                        │             │
      content.js  ── heroes, enemies,  │                     SQLite           │
      bosses, missions, progression    │               (Postgres-ready)       │
      world.js    ── geometry+physics  │                                      │
                                       └──────────────────────────────────────┘
```

### Key design decisions

**The client never computes damage, cooldowns, rewards or progression.**
The client sends `input` (movement vector, yaw, sprint, jump, dodge) and `action`
(`light`, `heavy`, `ability`, `block`, `parry`, `interact`, `respawn`). The server alone
decides whether an action is legal, what it hits, how much it deals and what it rewards.
`shared/content.js` is imported by **both** sides so the client can render cooldown
sweeps using the same numbers the server enforces — but a modified client only changes
what it *displays*, never what happens.

**State is snapshotted, not trusted.** The server runs a fixed **20 Hz** simulation and
broadcasts a **20 Hz** snapshot (player/enemy transforms, HP, shields, cooldowns, boss
state, objectives, projectiles, zones) plus the one-shot combat events generated that
tick. The client buffers snapshots and renders actors **~100 ms behind** the newest one,
interpolating between them, so motion stays smooth on jittery connections.

**Control input is decoupled from rendering.** The input pump is a 50 ms timer, not part
of the render loop. On a weak GPU that drops to 15 FPS, the player still gets 20 Hz
control authority (this was a real bug found by testing — see §7).

**Shared world geometry.** `shared/world.js` holds the arena colliders, `heightAt()`,
`collides()` and `moveEntity()`. The server moves entities with it; the client builds the
visual arena from the *same collider array*, so you collide with exactly what you see.

### Directory layout

```
infinite-heroes/
├─ server/
│  ├─ index.js           HTTP API + WebSocket gateway + room lifecycle
│  ├─ db.js              SQLite connection, versioned migrations, scrypt hashing
│  ├─ accounts.js        registration/login/sessions/progression (all writes)
│  ├─ lobby.js           lobbies, invite codes, matchmaking, stale-lobby reaper
│  └─ game/
│     ├─ combat.js       damage pipeline, ability resolution, melee cones
│     ├─ enemies.js      enemy AI classes + boss AI with phases
│     └─ room.js         authoritative simulation, objectives, rewards
├─ shared/
│  ├─ content.js         heroes, abilities, enemies, boss, missions, progression, protocol
│  └─ world.js           arena geometry, physics, deterministic RNG
├─ client/
│  ├─ index.html         all screens
│  ├─ css/main.css       design system
│  └─ js/                main, ui, game, models, animator, world, fx, input, audio, net
├─ tests/
│  ├─ unit/              combat math, hero kits, physics, progression, downed/revive
│  ├─ integration/       real WebSocket clients: 2P + 4P, auth, anti-abuse, boss phases
│  ├─ ui/                headless Chromium: render + input + HUD assertions
│  ├─ screenshots/       captured evidence
│  └─ run-all.sh         one-command full suite
├─ tools/capture-coop.mjs  drives a real 2-player session for screenshots
└─ docs/                 architecture, API, database, testing, performance, status
```

---

## 4. Heroes

| Hero | Role | Identity | Signature |
|---|---|---|---|
| **Vector Warden** | Armored Genius | Slim suit, thruster pods, gauntlet blades, antenna fin | Repulsor Lance dash, Arc Barrier dome, homing Micro Swarm, Orbital Lance beam |
| **Bulwark Seven** | Super Soldier | Wide heavy frame, oversized shoulder plates, back shield crest | Bouncing shield throw, Brace Wall taunt+DR, Linebreaker Charge, Aegis Slam shockwave |
| **Voltgar** | Thunder Guardian | Tall lean build, bolt shoulder spikes, conductor dreadlocks, chest coil | Chain Arc (jumps to 4), Storm Step teleport strike, Static Field slow zone, Skyfall (5 strikes) |
| **Whisper** | Shadow Assassin | Low crouched stance, hood + face wrap, twin sheaths, scarf | Blink Cut, Smoke Veil stealth, Razor Fan cone, Nightfall execute (crits staggered foes) |

Each has genuinely different base HP, shield, speed, damage, armor, attack rates,
cooldowns and a 3-node skill tree with real effects applied server-side
(`computeHeroStats()` in `server/game/combat.js`).

## 5. Enemies & boss

| Enemy | Class | Behaviour |
|---|---|---|
| Null Trooper | Infantry | Melee chase, wind-up telegraph, strike |
| Null Breaker | Heavy | Slow advance, telegraphed AoE ground slam |
| Null Sentinel | Ranged | Maintains preferred range, backs off when crowded, fires projectiles |
| Skitter Drone | Flying | Hovers above, dives to strike, retreats |
| Null Phantom | Stealth | Circles at mid-range, flickers visible/invisible, bursts in for a strike |

Enemies use a **shared focus map** so they don't all dogpile the same hero, prefer the
closest valid target, and cannot see stealthed heroes.

**Grimslate, the Hollow Titan** — 9,000 HP (+55% per extra squadmate), 18% armor,
three phases (`Foundation → Fracture → Hollow Rage`) that increase move speed and attack
rate. Attacks: Tectonic Slam (telegraphed circle), Null Sweep (telegraphed line beam),
Hollow Call (summons minions), Resonance Ring (phase 2+, expanding shockwave), Hollow Core
(phase 3, big burst). Sustained damage fills a stagger meter that exposes the weak core
for bonus damage. Victory is triggered by felling the titan.

## 6. Mission flow

**Operation: Hollow Signal**
1. Sever the 4 Null Relay Pylons (interact or damage them) — the Null keep spawning until they're down
2. Survive the response
3. Grimslate is called in → defeat it

**Trial: Endless Null** — escalating survival waves with scaling rewards.

Both are server-authoritative with objective tracking, and results award XP/credits,
levels, skill points, hero XP, achievements and a match-history row inside a single
database transaction.

---

## 7. Testing — what was actually executed

Run everything:

```bash
npm start            # terminal 1
./tests/run-all.sh   # terminal 2
```

**Result of the final full run: all suites passed.**

| Suite | Tests | Result |
|---|---|---|
| Unit (`tests/unit`) | 16 | ✅ pass |
| Integration (`tests/integration`) | 6 | ✅ pass |
| Browser/render (`tests/ui`) | 1 flow | ✅ pass |

What the tests actually prove:

* **Two real clients** register independently, form a squad by invite code, pick
  *different* heroes, launch into the **same authoritative room**, each see both players,
  and see one player's movement replicated to the other. Ability casts are observed by
  the other client as server events.
* **Four real clients** fill a squad; a **fifth is rejected** with `lobby_full`.
  All four heroes synchronise into one room.
* **Full mission completion** with a 4-player squad awards XP, credits, levels, mission
  counts, boss kills, achievements and match-history rows to **every** player, and calling
  `endMission` twice is **idempotent** (no duplicate rewards).
* **Boss passes through all three phases** and can be staggered.
* **Cooldown-spam abuse** (40 ability casts in 300 ms) results in ≤2 accepted casts.
* **Auth security**: duplicate usernames → 409, wrong password → 401, unauthenticated
  profile access → 401, short passwords rejected.
* **Combat math**: armor/DR caps, crit ordering, cone facing, skill-tree stat merging.
* **Physics**: collision against real geometry, arena clamping, gravity landing.
* **Downed/revive**: solo players die outright; squad members go down and can be revived.
* **Blocking** reduces frontal damage but not damage from behind.
* **Ultimates** cannot be cast below 100% meter and consume the meter on cast.
* **Solo missions scale enemy pressure to squad size** (a lone hero faces a smaller wave
  than a four-player squad) and give the lone hero a **3-life budget** so a single death is
  a setback rather than an instant mission loss.
* **Browser**: a real headless Chromium (WebGL2) loads the game with **zero uncaught
  errors**, registers, renders the 3D scene (asserted via PNG pixel analysis: 185 distinct
  colours, 59% lit pixels), moves the hero **5.6+ units from real keyboard input**,
  gets ability casts accepted by the server with live cooldowns, and populates the HUD.

### Bugs found by testing and fixed

These are real defects the test suite caught — not hypothetical:

1. **Server crash** (`TypeError` in `lobbyBroadcast`) when a lobby contained a member with
   no live connection. Fixed by comparing against `WebSocket.OPEN` and adding a resilient
   teardown path plus process-level safety nets.
2. **Unbounded lobby leak** — 22 stale lobbies accumulated during development. Added a
   periodic reaper (idle forming lobbies, dead-mission lobbies, empty lobbies, stale queue
   entries) and logged evidence of it clearing lobbies.
3. **Input starvation** — control input was driven by `requestAnimationFrame`; on a weak
   GPU the loop dropped to ~3 FPS and the hero barely moved. Decoupled input to its own
   20 Hz timer (input went from 3 → 26 sends per 2 s, movement 0.32 → 6.08 units).
4. **HUD never activated** — `startMissionUI` called `stopMission()` *after* adding the
   HUD class, and `stopMission` removes it. Reordered.
5. **Ultimate had no cooldown** — a full meter could be re-spent instantly. Added a 2 s
   post-cast lockout.
6. **Squad view ejected teammates** — navigating to the Squad tab unconditionally sent
   `lobby_create`, replacing the lobby and kicking everyone already in it. Now only
   creates a lobby when the player has none.
7. **Broken module import** (`GAME` imported from the wrong module) blanked the game.
8. **Blown-out lighting** — decorative point lights were treating the arena like a
   floodlit stage; the ground was pure white and silhouettes were unreadable. Retuned the
   entire lighting rig and added a PMREM environment probe so metallic materials render.
9. **Giant glowing slab** — the platform "edge glow" was one solid emissive box because
   it was positioned before the parent mesh. Replaced with four thin inlay strips.
10. **Objective/pylon flow** — destroying the final pylon never re-evaluated mission flow,
    so the titan never spawned. Added the re-evaluation hook.
11. **Wave data shape** — the spawn table was flat where the spawner expected per-wave
    groups, crashing on the first tick.
12. **Solo missions were unwinnable** — enemy volume never scaled *down* for one player, so
    a lone hero faced a full four-player wave and was overwhelmed within ~15 s (found by
    the browser test reporting `state: "dead"` while the hero should still be fighting).
    Enemy counts now scale with squad size.
13. **The solo respawn never triggered** — `checkDefeat()` ended the mission the instant the
    only player died, making the documented solo respawn path unreachable. Solo runs now
    have a 3-life budget shown in the HUD; co-op still ends on a full squad wipe.

---

## 8. Performance notes (honest)

* The simulation renders **~14,700 triangles** with shadows at 1440×900 in the test
  environment.
* The test sandbox has **no GPU** — Chromium falls back to **SwiftShader software
  rasterisation**, where the game runs at **~12–18 FPS**. That number says nothing about
  real hardware; it is the floor imposed by CPU rasterisation in a 2-vCPU container.
* The client is written to scale: **Low/Medium/High/Ultra** presets change pixel ratio and
  shadow enablement (`setGraphics()`), the skyline is a single `InstancedMesh` (1 draw call
  instead of 60), the minimap is throttled to ~6 Hz, and snapshots are 20 Hz.
* A real 60 FPS target on desktop GPUs is expected but **has not been measured on GPU
  hardware** — this environment cannot measure it. Treat FPS claims accordingly.

## 9. Security posture

* Passwords hashed with **scrypt** (N=16384, r=8, p=1) and a per-user 16-byte salt;
  verified with `timingSafeEqual`.
* Session tokens are 32 random bytes, stored server-side **only as SHA-256 hashes**,
  expire after 7 days.
* Every gameplay-critical value is computed server-side. Clients cannot submit damage,
  XP, credits, inventory or results.
* Per-IP token-bucket rate limiting on the REST API; a 120 msg/sec per-socket cap; an
  extra limiter on login attempts.
* Movement is speed-clamped and collision-checked; diagonal input is normalised;
  non-finite input values are rejected.
* All progression writes go through `Accounts.recordMatchResult()` in a **single SQL
  transaction**, and mission results are **idempotent**.
* CORS is allowlisted (`IH_ALLOWED_ORIGINS`), with sandbox preview hosts permitted.
* An `audit_log` table records registration, login, skill unlocks and match results.

## 10. Configuration

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP + WebSocket port |
| `HOST` | `0.0.0.0` | Bind address |
| `IH_DB_PATH` | `data/infinite-heroes.db` | SQLite file |
| `IH_DATA_DIR` | `data/` | Directory created if missing |
| `IH_ALLOWED_ORIGINS` | *(unset)* | Comma-separated CORS allowlist |

No credentials or API keys are required or stored by this slice.

---

## 11. Documentation index

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, netcode, threading, tick model, data flow |
| [docs/API.md](docs/API.md) | Every REST endpoint + full WebSocket protocol reference |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema, relationships, migrations, Postgres porting notes |
| [docs/TESTING.md](docs/TESTING.md) | Test inventory, what each proves, how to run |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) | Measurements, what was and wasn't measured, optimisation work |
| [docs/STATUS.md](docs/STATUS.md) | **Implemented / Partially implemented / Planned** — the honest feature ledger |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local run, production deployment, scaling path |
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) | Combat design, balance tables, mission and boss design |

---

## 12. Licence & originality

All code is original and written for this project. All 3D characters, enemies, boss,
environment, UI, sound effects and music are **procedurally generated in code** — there are
no third-party art or audio assets, so there are no asset licensing obligations. Character
names, lore, abilities and the Sector 9 setting are original. This project has **no
affiliation** with Marvel, DC, or any other publisher, and reproduces no protected
characters, logos, music, maps or storylines.
