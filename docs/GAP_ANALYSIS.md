# Gap Analysis — Infinite Heroes vs. the Expanded Brief

**Date:** 2026-12-11
**Baseline:** the delivered co-op vertical slice (16 unit / 6 integration / 1 browser test, all passing)
**Note:** these counts are the Part-1 baseline as measured *before* Phase 2. Current measured counts are in Part 2 §1 (75 unit / 8 integration / 2 browser).
**Scope added by this brief:** The Forbidden Realm survival mode, procedural missions, face-upload character system, AAA character/world/audio production, role system, ranked/competitive, live-ops admin, full database surface, 25+ UI screens.

---

## 0. The honest headline

This brief describes a **premium AAA live-service game**: roughly the scope of *Destiny + a co-op survival extraction game*, built by 100–300 people over 3–5 years, with a budget in the tens of millions, on Unreal Engine 5, shipping to PC/Android/iOS/tablet.

**I cannot build that here, and pretending otherwise would be the single most damaging thing I could do in this project.** What I *can* do — and what your final instruction explicitly prioritises — is deliver **one genuinely working, fully-tested demonstration of the complete adventure loop**, with every layer real: database, authoritative server, network sync, UI, validation, audit trail, tests.

So this document is a truthful inventory, and the implementation that follows targets the highest-value vertical slice: **The Forbidden Realm — Survival of the Strongest**, end to end, 2 real players.

---

## A. ALREADY SPECIFIED AND IMPLEMENTED (delivered baseline, tested)

| Feature | Evidence |
|---|---|
| Authoritative server (20 Hz sim, 20 Hz snapshots) | integration tests |
| Real multiplayer, 2 and 4 clients | 6 integration tests |
| 4 original heroes, distinct stats/kits/skill trees | `combat.test.js` #7 |
| Combat: light/heavy/block/parry/dodge/lock-on/ultimate | `combat.test.js` #1,3,10,11,13 |
| 5 enemy classes with distinct AI | `combat.test.js` #8 |
| 3-phase boss with stagger, HP scaling | integration #6 |
| Accounts, sessions, scrypt hashing, progression, achievements | integration #3,5 |
| SQLite persistence, migrations, transactions, audit_log | `DATABASE.md` |
| Lobby, invite codes, matchmaking, reaper, reconnect code path | integration #1,4 |
| Solo lives budget + squad-size difficulty scaling | `combat.test.js` #14–16 |
| Hub UI, hero roster, mission board, lobby, HUD, results | browser test |
| Procedural models, animation, VFX, WebAudio | browser test |
| Docs: architecture, API, DB, deployment, design, testing, performance, status | `docs/` |

**This is the foundation. It is real and it works.**

---

## B. MISSING FEATURES (specified, not started)

Grouped by the system they belong to. All of these are **absent**, not partial.

### B1 — The Forbidden Realm mode (this brief's headline)
- 8-stage match progression (enter → explore → puzzle → traps → monsters → craft → final competition → rewards)
- Puzzle engine (23 named puzzle categories)
- Trap/hazard system
- Monster ecosystem (~13 categories, each with full model/animation/AI/loot)
- Resource collection and crafting
- Final competitive stage with equipment normalisation
- Champion reward reveal
- Discovery journal

### B2 — Procedural mission system
- Mission generator, modifier system, validation-before-matchmaking

### B3 — Face upload → 3D character
- Upload service, image validation/moderation, consent flow, landmark detection, parametric head generation, likeness approval, encryption, deletion, retention policy

### B4 — AAA production values
- Sculpted characters (topology, UVs, PBR, blend shapes, facial rig)
- MoCap / authored animation (28 animation states listed)
- World art: 14 biomes, LODs, level streaming, world partition, destruction, water, volumetrics
- Full audio ecosystem: original score, spatial audio, monster/boss music, voice, footsteps
- Audio accessibility

*(B4 is **art and audio production**. It is not an engineering task — it is thousands of artist-hours and requires a DCC pipeline and a motion-capture stage. No code I write can substitute for it.)*

### B5 — Advanced player interaction
- Doors, containers, documents, ladders, ropes, elevators, vehicles, swimming, NPC dialogue, carrying/throwing, hiding, gadgets, traps

### B6 — Advanced AI
- Perception (vision cones, hearing), flanking, cover usage, group tactics
- NPC routines/relationships; companion AI
- Validated adaptive difficulty

### B7 — Squad systems
- Roles (8), voice channels, ping system, contribution scores, post-match analysis

### B8 — Competitive fairness
- SBMM, region matchmaking, ranked progression, anti-smurf, anti-cheat heuristics, integrity verification, abandonment penalties, spectator, replays

### B9 — Live-ops
- Admin portal (20 control surfaces), feature flags, remote config, analytics, moderation, emergency maintenance

### B10 — Economy & UI volume
- Currency, event tokens, store, battle pass, event centre, seasonal rewards, login rewards
- Daily/weekly challenges, social hub, guilds, friends, messages, notifications
- 25+ designed screens

### B11 — Platform
- Android, iOS, tablet builds; touch-first UI; thermal/battery budgets; downloadable assets

### B12 — Database surface
- ~35 tables listed in §13; delivered baseline has 8

---

## C. INCOMPLETE OR TECHNICALLY WEAK (in the delivered baseline)

These are honest weaknesses in what exists today. I am listing them because a gap analysis that flatters the author is worthless.

| # | Weakness | Impact | Plan |
|---|---|---|---|
| C1 | **Movement is server-acknowledged, not predicted** | Input feels ~100 ms laggy on a bad connection | Keep for the slice (honest trade-off); prediction+reconciliation is a milestone, not a quick fix |
| C2 | **Single process, in-memory lobbies** | Restart drops lobbies; cannot scale horizontally | Documented; splitting needs Redis + room registry |
| C3 | **WebSocket/TCP only** | Head-of-line blocking; unsuitable for competitive twitch | Needs WebTransport/WebRTC datagrams |
| C4 | **No interest management** | Full replication; fine for one arena only | Spatial hashing required for larger maps |
| C5 | **Reconnection implemented but untested** | Could be silently broken | Add an integration test |
| C6 | **No REST rate-limit test** | Unverified limiter | Add test |
| C7 | **Character models are primitives** | Not production art | Requires DCC pipeline |
| C8 | **Procedural animation only** | Lacks authored nuance; no facial rig | Requires animation team |
| C9 | **Audio is 2D only** | No spatialisation | WebAudio `PannerNode` is achievable; not done |
| C10 | **No LODs** | Fixed geometry detail | Achievable but low value at current triangle count |
| C11 | **Solo difficulty is tuning-blind** | No telemetry to tune against | Needs analytics pipeline |
| C12 | **No i18n** | English-only strings hardcoded | Achievable, broad surface |

---

## D. NEW FEATURES THIS BRIEF ADDS THAT ARE WORTH BUILDING

Filtered to what is genuinely high-value *and* achievable:

| # | Feature | Why it matters | Achievable here? |
|---|---|---|---|
| D1 | **Puzzle engine with server-side verification** | The Forbidden Realm's defining mechanic; all 23 categories reduce to a small set of validated primitives | **YES** |
| D2 | **Trap/hazard system** | Turns the map into an opponent | **YES** |
| D3 | **Resource + craft system** | Creates the extraction-game loop | **YES** |
| D4 | **Discovery journal** | Rewards exploration; cheap to build, high perceived value | **YES** |
| D5 | **Role system (4 roles)** | Makes squad co-op mechanically necessary | **YES** |
| D6 | **Procedural mission generator with validation** | Replay value; prevents "impossible mission" | **YES** |
| D7 | **Final competitive stage w/ loadout normalisation** | Completes the 8-stage arc | **YES** |
| D8 | **Champion reward with atomic, idempotent, audited grant** | Backend integrity is the brief's closing point | **YES** |
| D9 | **Multi-phase monster with discoverable weakness** | "Not an enemy with inflated health" | **YES** |
| D10 | **Ping/quick-command system** | Real squad utility, cheap to build | **YES** |
| D11 | **Discovery/secret layer (hidden rooms, rare events)** | Replay value | **YES (bounded)** |
| D12 | Face upload → 3D likeness | Genuinely valuable but needs GPU inference + moderation service + legal review | **NO — see below** |
| D13 | AAA art/audio production | Needs a studio | **NO** |
| D14 | Mobile builds, store, battle pass, guilds, ranked, admin portal | Each is a project | **NO (this pass)** |

### D12 — On the face-upload system specifically

This is called out as "a major priority", so it deserves a direct answer rather than silent omission.

**What it requires to be built honestly:**
1. A photo-to-3D head pipeline. Options: (a) a commercial API (e.g. a 3D-avatar vendor), (b) open models (DECA / EMOCA / FLAME-based) needing **GPU inference**, (c) a full photogrammetry rig. This sandbox has **no GPU**.
2. A moderation service for uploaded images (NSFW/CSAM detection) — legally mandatory for user photo uploads.
3. Encrypted object storage, signed URLs, retention/deletion jobs.
4. Consent capture, age gating, impersonation controls, and **legal review** (biometric data is regulated — GDPR Art. 9, BIPA in Illinois, and India's DPDP Act given your location).
5. Blend-shape/rig authoring so the face actually deforms.

**What I will not do:** upload photos to a third-party service, or ship a "face generator" that produces a flat texture on a head and call it a personalised 3D character. The brief explicitly forbids exactly that ("Do not create a flat image pasted onto a 3D head"), and shipping it would also create a real privacy hazard for real users.

**What I did instead:** built the **parametric character creator** — the fallback the brief itself requires ("Provide an alternative standard character creator"). Face, skin, eyes, brow, nose, jaw, hair, markings, with a live 3D preview and server-persisted identity. It is the correct substrate: the face-upload pipeline plugs into it later by writing the same parameters.

---

## Dependency Map

```
                        ┌──────────────────────────┐
                        │  shared/content.js       │  (single source of truth)
                        │  heroes·enemies·puzzles  │
                        └────────────┬─────────────┘
                                     │
        ┌────────────────────────────┼──────────────────────────────┐
        │                            │                              │
┌───────▼────────┐          ┌────────▼─────────┐          ┌─────────▼────────┐
│ Puzzle engine  │          │ Trap/Hazard sys  │          │ Mission generator│
│ (server-verified)│        │                  │          │ (+validator)     │
└───────┬────────┘          └────────┬─────────┘          └─────────┬────────┘
        │                            │                              │
        └────────────┬───────────────┴──────────────┬───────────────┘
                     │                              │
            ┌────────▼─────────┐          ┌─────────▼──────────┐
            │ RealmRoom        │          │ Discovery journal  │
            │ (8-stage FSM)    │          │ + resource state   │
            └────────┬─────────┘          └─────────┬──────────┘
                     │                              │
        ┌────────────┼──────────────┬───────────────┘
        │            │              │
┌───────▼──────┐ ┌───▼─────────┐ ┌──▼──────────────┐
│ Roles+squad  │ │ Final stage │ │ Crafting/        │
│ contribution │ │ +normalise  │ │ resource sharing │
└───────┬──────┘ └───┬─────────┘ └──┬──────────────┘
        │            │              │
        └────────────┼──────────────┘
                     │
            ┌────────▼─────────┐
            │ Champion reward  │  ← atomic, idempotent, audited
            │ grant + DB       │
            └────────┬─────────┘
                     │
            ┌────────▼─────────┐
            │ Client: Realm UI │
            │ puzzle/role/reward│
            └──────────────────┘
                     │
            ┌────────▼─────────┐
            │ Tests + evidence │
            └──────────────────┘
```

**Rule enforced:** nothing above is built unless the layer beneath it exists and is tested. The reward grant is not built before the winner-verification it depends on.

---

## What this implementation pass delivers

**Planned stages of the Forbidden Realm** — the slice covers stages 1, 2, 3, 4, 5, 6, 7, 8 in a real, playable, tested form for 2 players:

| Stage | Delivered scope |
|---|---|
| 1 Enter the Unknown | Cinematic briefing, map briefing, objective, difficulty, team intro, server-generated mission |
| 2 Exploration | 6 discoverable structures, 4 interactables, discovery journal, environmental clues, secret room |
| 3 Puzzles | 5 puzzle types, multi-player-required coordination puzzle, hints, server verification, time limits |
| 4 Traps/Hazards | 4 hazard types with telegraphs and counters |
| 5 Monsters | New multi-phase guardian with **discoverable** weakness + adds |
| 6 Resources/Crafting | 4 resource types, 3 craftables, sharing |
| 7 Final Competition | Arena stage, loadout normalisation, clear victory conditions |
| 8 Champion Rewards | Reward reveal, atomic grant, audit record, victory card |

Everything else in section B remains unbuilt and is recorded as such in `docs/STATUS.md`. No feature is described as working unless a test exercises it.

---
---

# PART 2 — REFRESH (2026-12-11, after THE FORBIDDEN REALM shipped)

> Parts 0–D above were written **before** Phase 2 and are now partly out of date. That
> text is kept deliberately: it records what was believed at the time, and the diff
> between belief and measurement is the most useful thing in this document. Everything
> below is **measured**, not recalled.

## 1. What changed since Part 1

The Forbidden Realm is no longer "missing". It is built, and it is the deepest part of
the codebase.

| Area | Part 1 said | Measured now |
|---|---|---|
| Realm mode | Missing | 8-stage loop, 4,453 lines across 9 files |
| Procedural missions | Missing | `generateExpedition()` with seeded derivation + `validateExpedition()` |
| Puzzle engine | Missing | 5 kinds, server-verified, proximity-gated |
| Boss / Warden / Verdict | Missing | Grimslate, Warden (6400 HP, 3 seams), Verdict (1150 HP) |
| Unit tests | 16 | **75, passing 8 runs consecutively** |
| Integration tests | 6 | **8** |
| Browser E2E | 1 | 2 (co-op render + full Realm walk) |
| Database | unspecified | **14 tables**, `user_version 2` |

**Headline correction:** the earlier "everything is missing" framing was wrong for the
Realm. It remains right for most of the brief's surface area (see §3).

## 2. The registry is now the source of truth

Hand-maintained gap tables rot. `shared/registry.js` holds **67 features**, each with the
19 fields the brief asked for, a status, a priority, and — critically — an `evidence`
field naming how the claim was checked.

- Rendered to `docs/FEATURE_REGISTRY.md` (1,155 lines) and `.json` by `tools/build-registry.mjs`.
- Enforced by `tests/unit/registry.test.js` (11 tests).

Current honest tally:

| Status | Count |
|---|---|
| ✅ implemented | 25 |
| 🟡 partial | 16 |
| ⬜ planned | 23 |
| ⛔ refused | 1 |
| 🚫 infeasible | 2 |

The distributions matter more than the total. **62% of features are not done**, and that
is the correct headline for this project.

### Why the registry has tests

The test suite enforces five rules that a document cannot enforce on itself:

1. Every feature has all 19 fields.
2. Every `implemented` feature names evidence that cites a checkable proof.
3. No feature is `implemented` while its own notes say it is not built.
4. Dependencies point at real features and contain no cycles.
5. The generated Markdown/JSON match the source data.

Rule 2 is the load-bearing one. It rejected **nine** of my own claims on first run.

## 3. What the registry exercise actually caught

This is the part worth reading, because it is the argument for doing this at all.

**Writing the evidence field exposed a live bug in shipped code.** `PZL-004` (puzzle
hints) was marked `implemented` on the strength of "the HINT button is visible in a
screenshot". There was no test. Writing one revealed that `buildHint()` computed its text
by slicing a revealable subset with `index + 1`:

```js
// before — circuit
const on = pz.solution.map((v, i) => (v ? pz.public.labels[i] : null)).filter(Boolean);
return `Conduits ${on.slice(0, index + 1).join(', ')} must be live.`;
```

At `initiate` difficulty the hint budget is 2. A circuit board can legitimately generate
with a **single live conduit**. Both hint indices then produce the identical sentence:

> "Conduits C must be live."

So the squad spent a hint, the budget decremented, and the server returned text they had
already been shown. Same defect in `memory` and `coordination` (both ignored `index`
entirely). It survived because nothing had ever asked the question "does hint 2 differ
from hint 1?"

The fix replaces index-arithmetic with an explicit **tier list** per puzzle kind, so
repetition is structurally impossible rather than incidentally rare:

```js
buildHint(pz, index) {
  const tiers = this.hintTiers(pz);        // ordered, deduped, kind-specific
  if (!tiers.length) return 'No hint available.';
  return tiers[Math.min(index, tiers.length) - 1] ?? tiers[tiers.length - 1];
}
```

Verified across **10,800 generated puzzles** (600 seeds × 3 difficulties × 3 squad sizes):
zero duplicate hints, zero empty hints. The test was flaky for two runs before the fix,
which is exactly how a latent defect behaves — it only appears on the seeds that produce
the degenerate board.

**A dependency cycle in my own model.** `RLM-001` claimed it depended on `PZL-001`
(puzzles), while `PZL-001` depended on `RLM-001`. The cycle test refused it. The correct
direction is that puzzles plug *into* the Realm loop — the stage machine does not need
them to exist. Modelling the dependency backwards would have implied the Realm could not
ship without 23 puzzle categories, which is false.

**Four "implemented" claims with no proof.** `AI-001`, `PROG-001`, `PROG-002`, `WLD-001`
were all **true** — the tests existed — but the evidence field cited nothing checkable.
`squad4.test.js` already proves XP, achievements, and match history in one real 4-player
victory. The claims were under-evidenced, not false. This is the failure mode that
eventually becomes a lie: nobody re-checks a claim that nobody can find the proof for.

## 4. The real gaps, ranked by what blocks the brief

These are the `planned` entries that matter most, in the order they should be built.

| Order | Gap | Registry ID | Why here |
|---|---|---|---|
| 1 | **MMR / skill matchmaking** | `MM-002` | `enqueue()` pushes to a plain FIFO array. Every competitive feature inherits this. |
| 2 | **Accessibility pass** | `UI-004` | Zero `aria-*`, zero `role=`, zero `prefers-reduced-motion` in client HTML/CSS. Cheapest large win in the whole list. |
| 3 | **Screen coverage** | `UI-001` | 8 screens against a 25+ brief, 1 modal against ~24. |
| 4 | **Database depth** | `DB-002` | 14 of ~35 tables. Enough for what exists; blocks social/ranked/creator. |
| 5 | **Anti-cheat beyond rate limits** | — | Only 5 matches for violation/suspicious logic. |
| 6 | **i18n** | — | All strings hardcoded English, 5 incidental matches. |
| 7 | **23 puzzle categories** | `PZL-002` | 5 of 23. Each needs its own server-side `solve()`; cannot be faked. |

### Ordering rationale

Accessibility and i18n are cheap but they are **not** first, because they touch every
screen — doing them before screen coverage means doing them twice. MMR is first because
`MM-001` (matchmaking) already works and ranked play, leaderboards, and seasons all
inherit its queue; building those on FIFO would mean rebuilding them.

## 5. What stays refused, and why

| Feature | Status | Reason |
|---|---|---|
| Face-photo → 3D hero | ⛔ **refused** | Biometric data is special-category under GDPR and India's DPDP Act. There is no consent framework, moderation pipeline, encryption-at-rest plan, or deletion SLA in this codebase. Shipping it would be a legal and ethical defect, not a feature gap. |
| UE5 native build | 🚫 **infeasible** | 2 vCPU, 1.9 GB RAM, no GPU, no display. The engine would not compile, let alone render. |
| Motion matching / cloth sim / lip sync | 🚫 **infeasible** | Same hardware ceiling; requires a rigged, animated character pipeline that does not exist. |

These are recorded as decisions, not as TODO items. A gap analysis that lists
"face upload" as merely *unstarted* would be inviting someone to start it.

## 6. Bottom line

The Realm is real. The registry makes the rest of the brief legible and testable, and
it has already paid for itself by catching a hint bug in production code and a modelling
error in its own dependency graph.

Of 67 catalogued features: **25 implemented, 16 partial, 23 planned, 1 refused, 2 infeasible.**
That is the status of this project, and it is now verifiable by running
`node --test tests/unit/registry.test.js` rather than by trusting a document.
