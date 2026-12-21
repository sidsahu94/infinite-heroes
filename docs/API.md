# API & Network Protocol Reference

Base URL: `http://<host>:3000`
WebSocket: `ws://<host>:3000/ws?token=<sessionToken>`

All REST bodies are JSON. Authenticated routes require `Authorization: Bearer <token>`.

---

## REST API

### `GET /api/health`
Public. Liveness + service summary.

```json
{ "ok": true, "version": "0.1.0-slice", "protocol": 3, "uptimeSec": 412,
  "lobbies": 3, "queue": 0, "activeRooms": 1 }
```

### `GET /api/content`
Public. Returns the exact balance data the server enforces (`heroes`, `missions`, `game`,
`protocol`) so clients can display cooldowns without duplicating numbers.

### `POST /api/auth/register`
```json
{ "username": "NovaStrike", "password": "atleast8chars", "email": "optional@example.com" }
```
* `201` → `{ "token": "...", "profile": { ... } }`
* `400 invalid_username` — 3–18 chars, `[A-Za-z0-9_]`
* `400 weak_password` — 8–128 chars
* `409 username_taken` — case-insensitive
* `400 invalid_email`

### `POST /api/auth/login`
```json
{ "username": "NovaStrike", "password": "atleast8chars" }
```
* `200` → `{ "token", "profile" }`
* `401 invalid_credentials` (same message for unknown user and wrong password)
* `403 banned`
* `429 rate_limited` — 8 attempts / IP, slow refill

### `POST /api/auth/logout`
Auth required. Invalidates the presented session token. → `{ "ok": true }`

### `GET /api/profile`
Auth required. Full server-side profile:

```json
{
  "userId": 1, "username": "NovaStrike", "displayName": "NovaStrike",
  "level": 3, "xp": 425, "xpToNext": 644, "totalXp": 1218, "credits": 431,
  "stats": { "missionsCompleted": 1, "bossKills": 1, "enemiesDefeated": 9,
             "deaths": 0, "playtimeSeconds": 214 },
  "heroes": [ { "heroId": "vector_warden", "level": 2, "xp": 120, "unlocked": true,
                "skillPoints": 2, "unlockedSkills": ["power"], "activeSkills": [] } ],
  "achievements": [ { "id": "titan_felled", "unlockedAt": 1796990000 } ],
  "missions": [ { "missionId": "hollow_signal", "clears": 1, "attempts": 1,
                  "bestTimeMs": 192000 } ],
  "cosmetics": [ { "id": "warden_pristine", "name": "Pristine Alloy",
                   "heroId": "vector_warden", "unlocked": true } ]
}
```

### `GET /api/match-history`
Auth required. Last 20 matches:
```json
[ { "id": 4, "mission_id": "hollow_signal", "mode": "coop", "result": "victory",
    "duration_ms": 192000, "squad_size": 2, "xp_awarded": 1078,
    "created_at": 1796990000, "stats": { "kills": 9, "damageDealt": 4210 } } ]
```

### `GET /api/leaderboard`
Public. Top 20 by total XP:
```json
[ { "username": "NovaStrike", "level": 3, "total_xp": 1218,
    "missions_completed": 1, "boss_kills": 1 } ]
```

### `POST /api/skills/unlock`
Auth required. Server validates the hero is owned, the node exists, it isn't already
unlocked, and the player has enough points.
```json
{ "heroId": "vector_warden", "skillId": "power" }
```
→ `{ "unlockedSkills": ["power"], "skillPoints": 1, "profile": { ... } }`
* `403 hero_locked`, `400 unknown_skill`, `400 already_unlocked`, `400 insufficient_points`

### `GET /api/lobbies/public`
Public. Public lobbies in `forming` state with free slots.

### Static
| Path | Serves |
|---|---|
| `/` | `client/index.html` (SPA fallback) |
| `/js/*`, `/css/*` | client source |
| `/shared/*` | the shared content/world modules |
| `/vendor/three/*` | three.js build |

---

## WebSocket protocol (v3)

Message envelope: `{ "type": "<name>", ...payload }`.
Protocol version is exchanged in `welcome`; mismatched clients should be rejected.

### Server → client

| type | payload | when |
|---|---|---|
| `welcome` | `userId, username, displayName, protocol, gameVersion, profile, online` | on connect |
| `lobby_state` | `lobby: { id, code, hostId, hostName, missionId, visibility, state, roomId, maxSquad, members[] }` | on any lobby change |
| `match_found` | `roomId, lobby, missionId, joinInProgress?` | room created / joined |
| `snapshot` | `snapshot: {...}, events: [...]` | 20 Hz while in a room |
| `result` | `result: { missionId, result, durationMs, squadSize, results[], bossKilled, wavesCleared }` | mission end |
| `progression` | `skill, profile` | after a skill unlock |
| `chat` | `username, text` | lobby chat |
| `pong` | `t, serverTime` | reply to `ping` |
| `error` | `error, message?` | validation/authority failures |
| `left_lobby` | — | after leaving |

### Client → server

| type | payload | notes |
|---|---|---|
| `ping` | `t` | latency probe (client sends at 3 Hz) |
| `lobby_create` | `missionId, visibility: "private"\|"public"` | replaces any existing lobby |
| `lobby_join` | `code` | joins by invite code; attaches to a live room if the lobby is in-mission |
| `lobby_leave` | — | leaves lobby and detaches from room |
| `pick_hero` | `heroId` | rejected if hero not owned |
| `ready` | `ready` | cosmetic readiness flag |
| `lobby_start` | — | **host only**; requires every member to have picked a hero |
| `matchmake` | `missionId` | public queue; pairs players, auto-assigns starter heroes |
| `cancel_matchmake` | — | leaves queue |
| `input` | `input: { mx, mz, yaw, sprint?, jump?, dodge? }, seq` | ≤20 Hz; `mx/mz` are normalised |
| `action` | `action: { type, ... }` | see below |
| `respawn_request` | — | requests respawn when the timer has elapsed |
| `emote` | `emote` | broadcast to room |
| `chat` | `text` | ≤200 chars, angle brackets stripped |
| `skill_unlock` | `heroId, skillId` | |

### `action.type` values

| type | extra fields | server validation |
|---|---|---|
| `light` | — | alive, light cooldown, not dashing |
| `heavy` | — | alive, heavy cooldown, not dashing |
| `block` | `value: bool` | alive |
| `parry` | — | alive; opens a 320 ms parry window |
| `ability` | `slot: ability1\|ability2\|ability3\|ultimate` | alive, slot exists, cooldown ≤0, ultimate requires meter = 100 |
| `interact` | — | an alive pylon within 4.2 units |
| `respawn` | — | dead and respawn timer elapsed |
| `revive` | `targetId` | target downed and within 3.5 units |

### Error codes

| code | meaning |
|---|---|
| `unauthorized` | missing/expired session (socket closes 4001) |
| `rate_limited` | >120 messages/sec on a socket, or REST bucket empty |
| `lobby_not_found` / `lobby_full` / `lobby_in_mission` | lobby join failures |
| `no_lobby` / `not_host` / `heroes_not_picked` | deploy failures |
| `hero_locked` | hero not owned by the account |
| `unknown_hero` / `unknown_skill` / `already_unlocked` / `insufficient_points` | skill ops |
| `bad_json` / `unknown_message` | malformed traffic |
| `internal_error` | unexpected server fault (logged) |

### Sequence — a co-op mission

```
client A                          server                           client B
   │ register/login ──────────────►│                                   │
   │ ◄──────────── token+profile ──│                                   │
   │ WS /ws?token=… ──────────────►│◄────────── WS /ws?token=… ────────│
   │ ◄──────────── welcome ────────│◄────────────── welcome ──────────►│
   │ lobby_create ────────────────►│                                   │
   │ ◄──────── lobby_state (code) ─│                                   │
   │                               │◄───────── lobby_join {code} ───────│
   │ ◄──────── lobby_state (2) ────├─────────── lobby_state (2) ───────►│
   │ pick_hero ───────────────────►│◄───────────── pick_hero ──────────│
   │ lobby_start ─────────────────►│                                   │
   │ ◄──────── match_found ────────├──────────── match_found ──────────►│
   │ ◄────── snapshot @20Hz ───────├──────────── snapshot @20Hz ───────►│
   │ input/action ────────────────►│  (server validates + simulates)    │
   │                               │◄───────────── input/action ────────│
   │ ◄──── events (damage, ...) ───├────────── events (damage, ...) ───►│
   │ ◄──────────── result ─────────├─────────────── result ────────────►│
```

### Versioning

`welcome.protocol` carries the protocol version (currently `3`). Breaking changes to
message shapes must bump `PROTOCOL.version` in `shared/content.js`. The client should
refuse to play against a server whose protocol differs.
