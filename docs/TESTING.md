# Testing — inventory, results and what each test proves

> Every result in this document was produced by **running the suite**, not by inspection.
> Command: `./tests/run-all.sh` (server must be running).

## Final result

```
── UNIT TESTS ──────────────────────────     75 tests   ✅ 75 pass / 0 fail
   combat.test.js ................ 16
   realmgen.test.js .............. 17
   realmroom.test.js ............. 23
   registry.test.js .............. 11
   world-collision.test.js ........ 8
── INTEGRATION TESTS (real websockets) ─      8 tests   ✅  8 pass / 0 fail
── BROWSER / RENDER TESTS ──────────────      2 flows   ✅ PASS (0 page errors)
   render.test.mjs ............... co-op UI boots, logs in, renders a match
   realm-ui.test.mjs ............. walks all 3 seals, breaks one through the UI
```

Unit suite verified stable across **8 consecutive runs** (this mattered — see §7).

---

## 1. Unit tests — `tests/unit/combat.test.js`

No network, no DB, pure logic.

| # | Test | Proves |
|---|---|---|
| 1 | `computeDamage` ordering | Armor and damage-reduction are multiplicative and **capped** (85% / 90%); crit applies **before** mitigation; damage never drops below 1 |
| 2 | `computeHeroStats` merging | Skill-tree nodes actually change HP, ability damage and cooldowns; unknown hero throws |
| 3 | `inCone` | Melee cone correctly rejects targets behind the attacker and out of range |
| 4 | world collision | Walkable platform returns its height; solid cover collides; open floor does not |
| 5 | `moveEntity` clamping | Entities cannot leave the arena bounds |
| 6 | gravity | An entity in the air settles exactly on the floor with zero residual velocity |
| 7 | hero kit completeness | 4 heroes, unique names, **unique ability ids**, 4 abilities each, ≥2 skill-tree nodes, a passive, and **≥3 distinct max-HP values** (i.e. not recolours) |
| 8 | enemy archetypes | ≥5 classes, ≥4 distinct AI behaviours, includes flying, stealth and armoured variants |
| 9 | progression curve | XP-to-next-level is strictly increasing for 20 levels |
| 10 | ultimate charge | Damage dealt charges the meter; it never exceeds 100 |
| 11 | ultimate gating | Cast is **rejected below 100%**, consumes the meter at 100%, and sets a cooldown |
| 12 | downed vs dead | Solo player dies outright and schedules respawn; in a squad the player is **downed** and a teammate revive restores HP and is credited |
| 13 | blocking directionality | A blocked frontal hit deals less than the same hit from behind |
| 14 | solo squad-size scaling | A solo wave is strictly **smaller** than a four-player wave |
| 15 | solo death is a setback | A solo death schedules a respawn, consumes one life, and **leaves the mission running** |
| 16 | solo lives budget | Spending the last life ends the mission in defeat |

## 2. Integration tests — real WebSocket clients

These use **actual sockets** and **actual HTTP registration**. No mocks, no simulated players.

### `tests/integration/multiplayer.test.js`

| # | Test | Proves |
|---|---|---|
| 1 | Two real clients, full co-op flow | Two independently registered accounts connect, form a squad by invite code, pick **different heroes**, and land in the **same `roomId`**. Both snapshots contain both players; the hero list is `['bulwark_seven','vector_warden']`. A is walked right; B's snapshot shows A's position changed by **>0.5 units**. A casts an ability; B receives the `ability_cast` event. A teammate disconnecting does **not** stop the mission. |
| 2 | Cooldown-spam abuse | 40 ability casts fired in 300 ms against a 6 s cooldown result in **≤2 accepted casts** — the server is authoritative over ability usage |
| 3 | Auth security | Duplicate username → `409 username_taken`; wrong password → `401`; short username/password → `400`; unauthenticated `/api/profile` → `401` |

### `tests/integration/squad4.test.js`

| # | Test | Proves |
|---|---|---|
| 4 | 4-player squad cap | Four real clients join; the lobby holds exactly 4; the **5th is rejected with `lobby_full`**; all four are placed in **one** room; all four hero selections synchronise |
| 5 | 4-player rewards | A 4-player mission driven to victory awards XP, credits, mission counts, boss kills, the `titan_felled` achievement and a match-history row **to every player**; the result payload contains all four players; boss HP scaled above the solo value; **calling `endMission` again does not duplicate rewards** |
| 6 | Boss phases + stagger | The titan passes through phases 1→2→3 as HP crosses its thresholds, and sustained damage produces a stagger window (weak-point exposure) |

## 3. Browser / render test — `tests/ui/render.test.mjs`

Drives a **real headless Chromium with WebGL2** (SwiftShader) against the live server.

Assertions:

* Client loads; splash renders; **zero uncaught page errors**.
* Registration succeeds and the hub renders with the **username returned by the server**.
* The hero-showcase canvas holds a live WebGL context.
* Hero roster renders **4 cards**; mission board renders **2 missions**.
* Deploying a mission activates the HUD, creates a renderer, spawns a player actor and
  enemies, and receives snapshots.
* The scene draws **>5,000 triangles** (~14,700 observed).
* The **captured screenshot** is analysed by decoding the PNG (IHDR/IDAT + `inflate`) and
  sampling pixels: **185 distinct colours, 59% lit pixels, average luminance 31** — proving
  real imagery rather than a blank canvas.
* Real keyboard input moves the hero **>1.0 units** on the authoritative server
  (observed 5.6–6.6 units).
* Ability casts are **accepted by the server** (`ability_cast` events observed) and
  **cooldowns engage**.
* HUD is populated: health text, 3 objectives, 4 ability names, minimap present.

Screenshots written to `tests/screenshots/`.

### Evidence captures — `tools/capture-coop.mjs`

Produces `01-hub`, `02-lobby-two-players`, `03-coop-both-heroes`, `04-combat`,
`05-objective`, `06-skills|cosmetics|records|settings`. It uses **one browser client and
one genuine second account over a raw WebSocket**, and logs both clients' view of the
snapshot — proof both see both heroes:

```
players visible in host HUD snapshot: [{"name":"NOVA_359","hero":"vector_warden"},
                                       {"name":"RONIN_9465","hero":"bulwark_seven"}]
players visible to the ally client:   [{"name":"NOVA_359","hero":"vector_warden"},
                                       {"name":"RONIN_9465","hero":"bulwark_seven"}]
```

---

## 4. Defects found by the suite and fixed

| # | Defect | Symptom | Fix |
|---|---|---|---|
| 1 | `TypeError` in `lobbyBroadcast` | **Server crash** when a lobby member had no live connection | Compare against `WebSocket.OPEN`; resilient teardown; process-level safety nets |
| 2 | Lobby leak | 22 stale lobbies accumulated in memory | Added a 60 s reaper (idle/empty/orphaned lobbies, stale queue) |
| 3 | Input starvation | Hero moved only 0.32 units in 1.5 s on a slow renderer | Decoupled the input pump from `requestAnimationFrame` (3 → 26 sends / 2 s) |
| 4 | HUD never activated | `stopMission()` ran after the HUD class was added | Reordered start sequence |
| 5 | Ultimate no cooldown | Ultimates could be re-cast instantly | 2 s post-cast lockout |
| 6 | Squad view ejected teammates | `showView('lobby')` always created a new lobby | See #15 |
| 7 | Broken module import | Blank page (`GAME` imported from the wrong module) | Corrected imports |
| 8 | Blown-out lighting | White ground; black metallic models | Retuned lighting rig; added a PMREM environment probe |
| 9 | Giant glowing slab | Platform edge glow was one solid emissive box | Four thin inlay strips positioned correctly |
| 10 | Titan never spawned | Destroying the last pylon didn't re-evaluate flow | Re-evaluation hook in `damagePylon` |
| 11 | Wave data shape | Crash on first tick (flat vs grouped spawn table) | Corrected `WAVES.ambush` |
| 12 | Ult meter trickle | Meter barely moved per hit | Retuned gain coefficients |
| 13 | **Solo missions unwinnable** | A lone hero was overwhelmed in ~15 s because enemy volume never shrank for one player | Wave size now scales with squad size |
| 14 | **Solo respawn unreachable** | `checkDefeat()` ended the mission on the first solo death, contradicting the documented solo respawn | 3-life budget with auto-respawn; co-op still ends on a full wipe |
| 15 | Squad view ejected teammates | Navigating to Squad re-created the lobby | Only create when the player has none |

---

## 5. Recommended next test work (not done)

Stated plainly so nothing is implied as covered:

* **Latency/jitter simulation** — bandwidth and packet-loss profiling with `tc netem`.
* **Load testing** — N concurrent rooms (the slice was validated at 1–2 rooms).
* **Reconnection integration test** — a socket-drop → reconnect → re-attach case is
  implemented in code (`tryReconnect`) but not asserted in a test.
* **Save/load across server restarts** — persistence is exercised within a process; a
  restart-and-verify test is not present.
* **Browser matrix** — only Chromium was exercised; Firefox/WebKit/mobile not tested.
* **Accessibility audit** — colour-contrast, screen-reader and keyboard-only traversal.

---

## 7. The Realm, registry, and how a flaky test found a real bug

### 7.1 Realm suites

| File | Tests | Proves |
|---|---|---|
| `unit/realmgen.test.js` | 17 | Seeded expeditions are deterministic and self-consistent; `validateExpedition()` rejects malformed runs; altars and puzzle anchors land on walkable floor |
| `unit/realmroom.test.js` | 23 | Stage machine, pacing, solo-vs-squad patrol density, server-verified puzzles, proximity gating, hint budget, Warden seams, Verdict, idempotent rewards |
| `ui/realm-ui.test.mjs` | 1 flow (326 lines) | A real browser walks to all three altars, opens the modal on proximity, is rejected on a wrong answer, and **breaks a seal through the actual UI** |

### 7.2 Registry integrity — `unit/registry.test.js` (11)

The tests in this file do not test game behaviour. They test **whether the project's
claims are true**, which is a different and more easily neglected thing.

| Rule | Why it exists |
|---|---|
| All 19 fields present | The brief specified them; a half-filled entry is not a registry |
| IDs unique and well-formed | Renders, cross-references and dependency edges depend on it |
| Status/priority use the declared vocabulary | Prevents an undocumented seventh status appearing |
| Every `implemented` feature names checkable evidence | **This rule rejected 9 of my own claims** |
| No feature is `implemented` while its notes say otherwise | Blocks the slide from honest to flattering |
| `refused`/`infeasible` carry a substantive reason | A refusal without a reason is just an omission |
| Dependencies point at real features, no self-reference | Caught `RLM-001 → PZL-001 → RLM-001` |
| No dependency cycles | Build order is derived from this graph, so a cycle is unbuildable |
| Summary counts match a fresh recount | Proves the summary is derived, not hardcoded |
| Generated docs match the source | The Markdown can never silently drift |
| The headline gaps stay pinned | MMR, creator tools, screen count, puzzle count, table count, UE5, biometrics |

### 7.3 The hint bug — why "stable" needed 8 runs

The hint tests failed on the *second* full-suite run after passing the first. That is the
signature of latent nondeterminism, not a broken test.

Cause: the expedition seed is derived per run, so `puzzles[0]` is a different puzzle
depending on when the suite executes. A circuit board generated with **one live conduit**
at `initiate` difficulty (hint budget 2) produced the same sentence for hint 1 and hint 2,
because the text was built with `slice(0, index + 1)` over a one-element array.

Consequence in play: the squad spends two hints, the budget reaches zero, and the second
hint is text they already saw. `memory` and `coordination` were worse — both ignored
`index` entirely, so *every* hint beyond the first was a repeat.

Fix: hints are now an explicit **tier list** returned by `hintTiers(pz)`, with `buildHint()`
selecting a tier and clamping. Two tiers can no longer be equal because the list is
deduplicated and built per kind.

Verification beyond the unit test: **10,800 puzzles** (600 seeds × 3 difficulties × 3 squad
sizes) checked for duplicate and empty hints → **0 duplicates, 0 starved**. The unit suite
then ran **8 consecutive clean passes**.

The generalisable lesson: *a passing test that has only run once has not been run.*
