# PERFORMANCE AUDIT

**Principle applied:** measure, do not guess. Where I have not measured something, this document says so rather than inventing a number.

---

## 1. What was measured this session

| Metric | Value | Method |
|---|---|---|
| Unit suite wall time | ~2.4 s | `node --test tests/unit`, 110 tests |
| Full suite wall time | ~460 s | `./tests/run-all.sh` (dominated by 3 browser suites) |
| Realm browser test | ~200 s | Playwright, software rendering |
| Accessibility test | ~21 s | Playwright, 18 checks |
| Server boot | < 1 s | logs to listening |
| A* pathfinding, cross-arena | **9 ms** | measured in a prior session |
| DB backup (147 users, 376 KB) | < 200 ms | `db.backup()` |
| Migration v3 apply | < 50 ms | logs `[db] migrated to v3` |

## 2. Architectural limits already known and enclosed

These are design facts, not bugs:

- **20 Hz simulation, 20 Hz snapshot broadcast.** Every connected client in a room receives one snapshot per tick from a single `setInterval`. Bandwidth therefore scales **linearly** with clients per room.
- **`maxPayload 64 KiB`** on the WebSocket server caps any single inbound message.
- **Database writes are per-match, not per-frame.** No real-time movement is persisted. This is correct: the brief explicitly warns against storing movement updates in the relational DB.
- **Rating is O(n²) over the waiting queue**, with n ≤ 4 per attempted group. Negligible.

## 3. What was NOT measured (and is therefore not claimed)

| Question | Status |
|---|---|
| Frame rate on real hardware | **Not measured.** Runs under SwiftShader software rendering, which is not representative. |
| Concurrent player capacity | **Not measured.** Never load-tested beyond a handful of clients. No capacity number is claimed anywhere. |
| Memory over a long session | **Not measured.** No leak found, but no soak test run. |
| Mobile battery / thermal | **Not measured.** No device. |
| DB performance at scale | **Not measured.** 147 users is not a scale test. |
| Shader compilation stalls | **Not measured.** |

The brief says "do not promise fixed FPS or player capacity without measurements". I have not measured either, so this document promises neither.

## 4. Quality profiles

Only one profile is real: the in-game **graphics preset** (low/med/high/ultra) which adjusts shadows, effects and render-scale. There are no per-device tiers, because device detection has never been tested on a device.

The brief's six profiles (low/mid/high mobile, entry/mid/high PC) are **not implemented**. Claiming six profiles that have never been run on six kinds of hardware would be exactly the kind of fabrication the brief prohibits.

## 5. Where the real performance risk sits

If this game needed to scale, the first three things to break are, in order:

1. **Snapshot broadcast** — one JSON message per client per tick. First fix: delta snapshots and interest management (only send entities in view).
2. **Single Node process** — all rooms share one event loop. First fix: shard rooms across processes.
3. **SQLite single-writer** — fine to thousands of players at this write rate (one write per match, not per frame), but it is a ceiling to know about.
