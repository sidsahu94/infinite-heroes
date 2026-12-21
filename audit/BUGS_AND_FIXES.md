# BUGS AND FIXES

Every entry below is a defect I found *and repaired* in this project, with the root cause and the verification. Ordered newest first.

---

## B1 — Hints charged the squad for repeated text (found session 2)

**Symptom:** at `initiate` difficulty the hint budget is 2. A circuit board can generate with a single live conduit. Hint 1 and hint 2 then produced the identical sentence, and the budget still decremented.

**Root cause:** hint text was computed as a slice of a revealable subset:

```js
const on = pz.solution.map((v, i) => (v ? pz.public.labels[i] : null)).filter(Boolean);
return `Conduits ${on.slice(0, index + 1).join(', ')} must be live.`;
```

When `on.length === 1`, every index yields the same string. `memory` and `coordination` were worse — both ignored `index` entirely, so every hint after the first was a repeat.

**Why it survived:** no test had ever asked "does hint 2 differ from hint 1?" The feature was marked implemented on the strength of a screenshot showing a HINT button.

**Fix:** `buildHint()` now indexes into an explicit per-kind tier list (`hintTiers(pz)`), deduplicated and clamped. Two tiers cannot be equal because they are constructed, not sliced.

**Verification:** 10,800 generated puzzles (600 seeds × 3 difficulties × 3 squad sizes) → 0 duplicate, 0 empty hints. Two unit tests added. The suite then passed 8 consecutive runs (it had been flaky, which is what exposed the bug).

**Files:** `server/game/realmroom.js`, `tests/unit/realmroom.test.js`

---

## B2 — Dependency cycle in the feature registry (session 2)

**Symptom:** the registry integrity test refused to run.

**Root cause:** `RLM-001` (Realm loop) declared a dependency on `PZL-001` (puzzle engine), while `PZL-001` declared one on `RLM-001`. The real relationship is that puzzles plug *into* the loop; the stage machine does not need them to exist.

**Fix:** removed `PZL-001` from `RLM-001`'s dependencies. Modelling it the wrong way round implied the Realm could not ship without 23 puzzle categories, which is false.

**Verification:** `tests/unit/registry.test.js` cycle detector passes.

**Files:** `shared/registry.js`

---

## B3 — Four "implemented" claims with no citable proof (session 2)

**Symptom:** the registry's evidence rule rejected `AI-001`, `PROG-001`, `PROG-002`, `WLD-001`.

**Root cause:** the claims were **true** — `tests/integration/squad4.test.js` already proves XP, achievements and match history in one real 4-player victory — but the evidence fields cited nothing checkable. Under-evidenced, not false.

**Fix:** evidence rewritten to name the specific test and the specific assertion.

**Why it matters:** this is the failure mode that eventually becomes a lie. Nobody re-checks a claim nobody can find the proof for.

**Files:** `shared/registry.js`

---

## B4 — Matchmaking was pure join order (session 3)

**Symptom:** a brand-new player could be placed in a lobby of veterans purely because they clicked at the same moment. There was no rating system anywhere in the codebase.

**Root cause:** `tryMatchmake()` did `waiting.slice(0, GAME.maxSquad)` on an append-ordered array.

**Fix:** full skill-rating system (see `shared/rating.js`, migration v3, `accounts.applyMatchRating`) plus proximity-based grouping in `lobby.js`.

**Verification:** 44 new tests. End-to-end: a real two-client Verdict moved ratings 1000/1000 → 1020/980 and persisted to `rating_history`.

**Files:** `shared/rating.js` (new), `server/db.js`, `server/lobby.js`, `server/accounts.js`, `server/index.js`, `server/game/realmroom.js`

---

## B5 — Team rating flattened individual skill (session 3)

**Symptom:** my own test `a carried player gains the same as their carrier` failed 2 !== 14.

**Root cause:** this was a **design bug in code I had just written**, not a broken test. `rateTeamMatch` was returning one shared delta per team by rating everyone against a team mean *and* using the team mean as their reference too.

**Why it's wrong:** a 1000-rated player winning alongside a 1600-rated teammate against a 1300 mean is a genuine upset and must gain more than the 1600 player, who was expected to win. Sharing one delta makes every squad member identical on paper, which is not what happened in the match.

**Fix:** each player is now rated against the opposing team's **mean** but using **their own rating** as the reference.

**Verification:** test rewritten to assert the correct property (`weak.delta > strong.delta`), plus a new symmetry test (equal ratings ⇒ mirrored deltas).

**Files:** `shared/rating.js`, `tests/unit/rating.test.js`

---

## B6 — Matchmaking could deadlock (session 3)

**Symptom:** with six players queued, one lobby formed and the queue then stalled. A 1900-rated outlier sitting at the head of the queue prevented the two 1000-rated players behind them from ever being considered.

**Root cause:** seeding only by the oldest waiting player. If that player can never be matched, nobody behind them is ever tried.

**Fix:** try **each** waiting player as a seed, oldest first, and take the first that builds a group of ≥2. The outlier keeps waiting while compatible players match.

**Verification:** `tests/unit/matchmaking.test.js` asserts the two beginners pair and the veteran stays queued; a second test asserts the queue still drains after a long wait.

**Files:** `server/lobby.js`

---

## B7 — Rating window cap was too tight for a co-op game (session 3)

**Symptom:** a 900-point gap never matched, even after 2 minutes of waiting, because I had capped the widening window at 600.

**Root cause:** I copied a ranked-PvP assumption into a co-op PvE game. In co-op, a veteran and a beginner in one squad is a **good** outcome — the beginner gets carried and learns the map. Deadlocking a small population is worse than a loose match.

**Fix:** cap raised to 1200, with the reasoning recorded in code. A note is left that ranked PvP, when it exists, must use its own far tighter window.

**Verification:** `tests/unit/rating.test.js` pin updated; the drain test passes.

**Files:** `shared/rating.js`

---

## B8 — Screenshot/animation accessibility absent entirely (session 3)

**Symptom:** `grep` for `aria-`, `role=`, `tabindex`, `prefers-reduced-motion` across `client/index.html` and `client/css/main.css` returned **zero**.

**Root cause:** the client was built mouse-first with visual state conveyed only by CSS classes.

**Fix:** full accessibility layer — landmarks, `aria-current`, accessible names on all 34 buttons, two live regions, working reduce-motion/high-contrast/text-size preferences that persist.

**Verification:** `tests/ui/a11y.test.mjs`, 18 real-browser checks, all passing. Includes proof that reduce-motion reaches `app.game.reduceMotion` and that a view change announces "Hero Roster" into the live region.

**Files:** `client/index.html`, `client/css/main.css`, `client/js/a11y.js` (new), `client/js/ui.js`, `client/js/main.js`, `client/js/game.js`

---

## Known issues NOT fixed

| Issue | Why not fixed |
|---|---|
| Mobile touch overlay never run on a physical device | No device available in this environment. Stays `partial`. |
| No i18n | Not attempted; would touch every string in the client and is lower value than the gaps above. |
| Battle Royale, open world, vehicles, housing, guilds | Large features, `planned`, not started. |
| `RLM-004` Verdict marked partial | Unit-proven but no completed full-length human run. |


---

## B9 — Test suites wrote to the PRODUCTION database (session 3) — DATA INCIDENT

**This one is a process failure of mine, not a code defect, and it must be recorded in full.**

### Symptom

After adding the accessibility suite I noticed the live database held far more accounts than expected. Investigation found 44 accounts created by test runs, and the true count was much higher once I looked properly.

### Root cause

The browser and integration suites need a live server, and they register real accounts. They all default to `http://127.0.0.1:3000` — **the production server**. There was no isolation.

This was compounded by **env-var drift**: different suites read different names for the same value.

| File | Env var |
|---|---|
| `multiplayer.test.js`, `squad4.test.js`, `render.test.mjs` | `TEST_BASE` |
| `realm.test.js`, `realm-ui.test.mjs` | `IH_HTTP` |
| `a11y.test.mjs` | `IH_URL` |

When I added an isolated server and exported `TEST_BASE`/`IH_URL`, two suites **silently fell back to :3000** and kept writing to production while reading an empty isolated DB. That fallback produced the confusing `FOREIGN KEY constraint failed` — the accounts existed in production, not in the database the test was inspecting. The FK error was the symptom of the routing bug, not of a broken reward path.

### What I did wrong

I deleted users twice using `LIKE` patterns that were broader than the recent set:

1. First `DELETE ... LIKE 'a11y%'` etc. removed **187** accounts (expected ~44), leaving 4.
2. After restoring from backup, a second attempt removed **161**, leaving 30.

Both times I had a backup and restored immediately, but the correct behaviour was to **count before deleting**, which I eventually did. Final cleanup deleted exactly 143 accounts, verified by an exact-match list, keeping the 4 genuine accounts (`dc41498`, `cr71763`, `cr37487`, `GUI22239`).

### Fix

- `tests/run-all.sh` now **starts its own server** on port 3123 backed by a `mktemp -d` database, exports **all three** env var names, runs every suite against it, and deletes the database on exit via a `trap`.
- The two suites that read `IH_HTTP` now also accept `TEST_BASE`, so no suite can silently fall back to production.
- `realm.test.js` now opens `IH_DB_PATH` instead of the default path — it was inspecting the wrong database entirely.

### Verification

Full suite run **against the isolated server**: **110 unit / 12 integration / 3 browser suites — ALL PASSED**, and the production database afterwards held **exactly the same 4 users** it held before the run. The leak is closed and proven closed.

### Lesson

A test suite that touches production data is not a test suite, it is an incident waiting for a trigger. Isolation has to be the default, not an option someone remembers to pass.

---

## B10 — Windows SQLite temp cleanup `EBUSY` + `/tmp` hardcoded paths (session 4)

**Symptom:** Running integration/unit suites on Windows threw `EBUSY` on `rmSync` of temporary DBs, and `tests/integration/squad4.test.js` wrote to POSIX `/tmp`.

**Fix:** Closed SQLite handles in `after()` hooks cleanly across `rating-persistence.test.js`, `verdict-rating.test.js`, `squad4.test.js`, `ecosystem.test.js`, and `commerce.test.js`; switched `/tmp` to `os.tmpdir()`; introduced cross-platform `tools/run-all.mjs` + `tests/ui/_browser.mjs`.

---

## B11 — SwiftShader frame saturation & main-thread starvation on in-game deployment (session 4)

**Symptom:** On headless Chromium SwiftShader CPU rendering, `GameClient.loop()` queued `requestAnimationFrame` *before* `renderer.render()` with `shadowMap.enabled = true` and `1.5x` DPR, dropping to 10–13 FPS, starving `setInterval(..., 50)` movement updates (causing heroes to move < 1 unit/sec during `realm-ui.test.mjs`), stalling `page.screenshot()`, and wasting frames after returning to Hub.

**Fix:** Added software rasterizer capability detection (`initRenderer()` / `setGraphics()`), cancelled `_rafId` on `stopMission()`, moved `requestAnimationFrame` scheduling to the end of `loop()` with a brief yield under software rasterizers, and avoided eager hub `initRenderer()` freeze via a single offscreen `_thumbRenderer`.

---

## B12 — Mobile `375x812` nav hidden, `.daily-row` selector clash, and Hub scroll carry-over (session 4)

**Symptom:** `@media (max-width: 760px) { .hub-nav { display: none; } }` hid hub navigation completely on mobile; `#home-daily-missions` reused `.daily-row`, breaking `rewards.test.mjs` (`6` instead of `3`); and switching from a scrolled hero page left `.hub-main` scrolled past the top of shorter views (`10-loadout.png` appeared blank).

**Fix:** Removed `.hub-nav { display: none; }` so `@media (max-width: 780px)` renders the horizontal touch nav bar cleanly (`scrollWidth === 375`), scoped Home daily rows to `.home-daily-row`, and reset `.hub-main.scrollTop = 0` on `UI.showView()`.

---

## B13 — Devil's Lawyer Adversarial Audit Fixes (`DL-01`–`DL-10`, session 4)

1. **`DL-01` Stored XSS across `ecosystem_ui.js` & `ui.js`:** Escaped every user/DB field (`esc()`) in DMs, Guilds, Creator Studio maps, Lobby members, Notifications, and Support Tickets; verified in Chromium with a `<img src=x onerror=...>` guild name payload.
2. **`DL-02` Banned Users Retained Live WebSockets (`server/index.js`):** `/api/admin/ban` now immediately removes the banned user from active rooms/lobbies and closes their live WebSocket (`4003 banned`), verified over live WS.
3. **`DL-03` Malformed `Origin` Header 500 (`server/index.js`):** Wrapped `new URL(origin)` inside safe `isOriginAllowed()`, returning `200` safely on malformed headers.
4. **`DL-04` Missing Per-Account Brute-Force Lockout (`server/index.js`):** Added per-account `login:user:<name>` bucket alongside per-IP rate limiting; verified `429` trigger under password brute-force.
5. **`DL-05` Duplicate Battle Pass Unlock via Sandbox Checkout (`server/commerce.js`):** Blocked `bp_s01_premium` sandbox checkout (`409`) when already unlocked via earned Credits.
6. **`DL-06`/`DL-07` Creator Unsaved Publish/Playtest 404 + Uncaught UI Promises (`client/js/ecosystem_ui.js`):** Auto-saved valid draft before Publish/Playtest, showed Loading overlay on custom playtest, and wrapped all social/creator clicks in `try/catch`.
7. **`DL-08` Security Response Headers (`server/index.js`):** Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy`.
8. **`DL-09` Untested SQLite Backup/Restore (`tests/unit/commerce.test.js`):** Added automated `await db.backup(...)` + reopen & row verification test.
9. **`DL-10` Browser E2E Coverage Expansion (`tests/ui/ecosystem-ui.test.mjs`):** Added live Chromium clicks for `[data-sbx-buy]` + `[data-sbx-refund]` + Guild XSS test.
