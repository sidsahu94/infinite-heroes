# Architecture — Infinite Heroes (vertical slice)

## 1. Process model

A single Node.js process hosts three responsibilities for the slice:

1. **REST API** (`express`) — authentication, profiles, match history, leaderboard, skills.
2. **WebSocket gateway** (`ws`) — real-time lobby + gameplay traffic on `/ws`.
3. **Authoritative simulation** — one `Room` instance per active mission, each running a
   20 Hz `setInterval` tick.

This is deliberate for the slice: one process is trivial to run, deploy and test, and all
gameplay state is co-located with the connections that own it (no cross-service locking).
The code is already split into services (`accounts`, `lobby`, `game/room`, `game/combat`,
`game/enemies`) so that the natural scaling split — move rooms to dedicated game servers,
keep the REST API and database central — is a deployment change rather than a rewrite.
See `docs/DEPLOYMENT.md §Scaling`.

## 2. Authoritative simulation model

### Tick loop (`server/game/room.js`)

```
tick() @ 20 Hz
 ├─ advance clock, clamp dt to 100 ms (protects against event-loop stalls)
 ├─ run scheduled timers (delayed AoE, multi-hit ultimates, summoned adds)
 ├─ resolve dashes (movement + path damage)
 ├─ cooldowns, shield regen, buff expiry, downed/bleed-out, auto-respawn
 ├─ updateEnemies()      AI per class
 ├─ updateBoss()         phase check, attack selection, telegraph→execute
 ├─ updateProjectiles()  homing/bouncing player projectiles, enemy projectiles
 ├─ updateZones()        DoT zones, barriers expiring
 ├─ cull dead enemies
 ├─ objective/survival spawn logic
 └─ mission timeout safeguard (20 min)
```

Snapshots are broadcast on a **separate** 20 Hz timer (`room.snapshotTimer`) so a slow tick
does not stall the network cadence.

### Snapshot contents

`t, state, players[], enemies[], boss|null, pylons[], projectiles[], enemyProjectiles[],
zones[], barriers[], objectives[], wave, enemiesRemaining`

Per player: `id, username, heroId, x/y/z, yaw, hp, maxHp, shield, maxShield, state,
ultimate, cooldowns{ability1..3, ultimate}, blocking, airborne, dodging, stealth,
downedUntil, respawnAt`.

Plus `events[]` — the one-shot combat events generated during that tick
(`attack`, `ability_cast`, `damage`, `player_hit`, `enemy_death`, `boss_phase`,
`boss_slam`, `pylon_destroyed`, `objective_complete`, `player_downed`, `chat`, …).
Events are drained each broadcast (`drainEvents()`), so they are never replayed.

## 3. Client-side model

* Snapshots are buffered with arrival timestamps; the renderer interpolates between the
  two snapshots bracketing `now - 100 ms`. This trades 100 ms of visual latency for
  smooth motion independent of network jitter.
* Player transforms are additionally smoothed per-frame (`lerp` toward the interpolated
  position) to hide snapshot stair-stepping.
* **No client-side prediction of damage.** Visual feedback (swing animation, muzzle flash,
  camera shake) fires immediately on input for responsiveness, but numbers, HP changes,
  deaths and cooldowns only ever come from server snapshots/events.
* Three independent cadences:
  * **Render** — `requestAnimationFrame`
  * **Input** — `setInterval(50)` (20 Hz)
  * **HUD** — `setInterval(66)` (~15 Hz)

  Decoupling these was a measured fix: previously input was pumped inside the rAF loop,
  so a weak GPU throttled control authority.

## 4. Module responsibilities

### Server

| Module | Responsibility | Must not |
|---|---|---|
| `index.js` | HTTP routes, WS gateway, lobby→room lifecycle, reaper | contain combat rules |
| `accounts.js` | auth, sessions, profiles, **all progression writes** | touch the simulation |
| `lobby.js` | lobbies, invite codes, matchmaking queue, reaping | compute rewards |
| `game/room.js` | one mission's authoritative state and tick | touch HTTP |
| `game/combat.js` | damage pipeline, ability resolution, stat derivation | mutate connections |
| `game/enemies.js` | enemy and boss AI | award rewards directly |

### Client

| Module | Responsibility |
|---|---|
| `main.js` | app orchestration, input pump, HUD pump, net event wiring |
| `ui.js` | every DOM screen, 3D hero previews, HUD rendering, results |
| `game.js` | three.js scene, actors, snapshot interpolation, event→VFX |
| `models.js` | procedural hero/enemy/boss geometry |
| `animator.js` | procedural skeletal-ish animation per hero |
| `world.js` | arena construction from shared colliders, lighting, weather |
| `fx.js` | pooled VFX, ability visuals, damage numbers, camera shake |
| `input.js` | keyboard/mouse/gamepad/touch + third-person camera |
| `audio.js` | Web Audio synthesis (all SFX + adaptive music) |
| `net.js` | HTTP + WS client, reconnect with backoff, latency measurement |

### Shared (single source of truth)

`shared/content.js` and `shared/world.js` are served to the browser at `/shared/*` and
imported directly by the server. Balance changes therefore cannot drift between the two.
If a malicious client edits them, only its own *display* changes.

## 5. Security boundaries

```
UNTRUSTED                     │  TRUSTED (server)
──────────────────────────────┼──────────────────────────────────────────
input vector, yaw, sprint     │ speed clamp, collision, arena bounds
"fire ability 1"              │ cooldown check, resource check, hit detection
"attack"                      │ cone/range test, crit roll, damage math
"interact"                    │ proximity test, objective state machine
displayed HP/cooldowns        │ authoritative HP/cooldowns (client mirrors)
(never sent) damage, XP,      │
credits, inventory, results   │
```

* Every `action` is validated against the player's live state (alive? cooldown? meter?).
* Damage is computed inside `applyDamage`/`applyDamageToPlayer` only.
* Rewards are computed from simulation counters and written in one transaction.
* `recordMatchResult` is only reachable from `Room.endMission`, which itself is guarded by
  the room state machine (`running → won/lost`, idempotent).

## 6. Failure handling

* **Socket loss** — the player is marked `disconnected`, a 30 s grace timer runs, and the
  room continues. On reconnect (same account, new socket) `tryReconnect()` re-attaches the
  connection to the live room and emits `player_reconnected`.
* **Session replacement** — a second connection for the same account closes the old socket
  with code 4002.
* **Invalid/expired token** — the socket is closed with 4001 and the client returns to sign-in.
* **Room teardown** — always returns the lobby to `forming` or removes it entirely if no
  members remain connected; wrapped in `try/catch` so a broadcast failure cannot crash.
* **Lobby leak** — a 60 s reaper removes idle, empty and orphaned lobbies.
* **Process safety nets** — `uncaughtException` and `unhandledRejection` handlers log and
  keep serving rather than taking down every live match.
* **DB errors** — surfaced as structured `{ error, message }` JSON; progression failures are
  logged per player and do not abort the mission result for everyone else.

## 7. Data flow: recording a mission

```
Room.endMission('victory')
 ├─ compute per-player stats (damage, kills, pylons, revives, boss damage)
 ├─ derive achievements from those stats
 ├─ for each player → Accounts.recordMatchResult(userId, {...})
 │    └─ ONE transaction:
 │         achievements (dedup) → XP → level-ups → skill points → hero unlocks
 │         → hero XP → mission record → match_history → audit_log
 └─ emit mission_end + result to clients → UI shows results screen
```

The client's results screen renders `progression` returned by the server, never a locally
calculated value.

## 8. Deliberate non-goals for the slice

Documented so they are not mistaken for oversights (see `docs/STATUS.md`):

* No client-side prediction + reconciliation of movement (server-acknowledged only).
* No dedicated-server binary; rooms live in the Node process.
* No spatial partitioning / interest management — the arena is small and fully replicated.
* No UDP/unreliable transport — WebSockets (TCP) are adequate at this scale and add
  head-of-line-blocking latency, which the interpolation window absorbs.
