# Game Design — combat, balance and encounter design

## 1. Design pillars

1. **Read, react, punish.** Every enemy attack is telegraphed. Good players dodge, parry
   or block; the game never kills you with something you couldn't see coming.
2. **Distinct heroes, not skins.** Each hero has a different silhouette, stat profile,
   range band, mobility and role in a squad.
3. **Squad synergy over solo carry.** Downed-not-dead, taunts, barriers and revives make
   co-operation mechanically better than four individuals.
4. **Fair progression.** Everything is earned by playing. No purchases, no loot boxes, no
   power for money.

## 2. Damage pipeline (server-authoritative)

```
raw damage (from ability/attack def × skill-tree multipliers)
  → crit multiplier            (if the roll succeeds; Whisper: vs staggered/behind)
  → weak-point multiplier      (boss core: ×2.1)
  → armor                      (capped 85%)
  → damage reduction           (parry 100% · block 70% · Brace Wall 60% · low-HP passive 25%; capped 90%)
  → shield absorbs portion
  → HP
```

Ordering matters: crit multiplies **before** mitigation, so crits stay meaningful against
armored targets. Damage never drops below 1.

## 3. Hero balance table

| Hero | HP | Shield | Sprint | Light | Heavy | Armor | Ult gain (dealt) | Range band | Role |
|---|---|---|---|---|---|---|---|---|---|
| Vector Warden | 1150 | 300 | 9.4 | 46 | 104 | 6% | 16% | mid | ranged pressure, barrier |
| Bulwark Seven | 1520 | 120 | 8.8 | 54 | 126 | 14% | 15% | close | anchor, taunt, tank |
| Voltgar | 1240 | 200 | 9.2 | 50 | 112 | 8% | 17% | mid-wide | AoE, chain, zone control |
| Whisper | 940 | 220 | 10.6 | 38 | 88 | 3% | 20% | melee | burst, execute, mobility |

Whisper is deliberately the fastest and most fragile with the highest crit multiplier
(1.9×) — a high-skill, high-risk pick. Bulwark trades mobility for a 32% larger health pool
and armour. The spread is deliberate: **no two heroes share a stat row**, which is asserted
by a unit test.

### Cooldown design

| Ability class | Cooldown range | Rationale |
|---|---|---|
| Primary damage tool | 5–7 s | Should be available roughly every other engagement |
| Defensive tool | 15–18 s | Must be a decision, not a reflex |
| Utility / mobility | 9–12 s | Frequent enough to define movement |
| Ultimate | meter-gated + 2 s lockout | Cannot be spammed even if recharged |

## 4. Enemy design

| Enemy | HP | Speed | Damage | Armor | Role | Counterplay |
|---|---|---|---|---|---|---|
| Null Trooper | 240 | 3.9 | 46 | 0% | pressure | Any |
| Null Sentinel | 300 | 3.1 | 52 (ranged) | 0% | zoning | Close the gap; it backs off |
| Skitter Drone | 170 | 5.2 | 38 | 0% | harassment | Anti-air / AoE; it hovers high |
| Null Phantom | 260 | 4.6 | 88 | 5% | ambush | Watch the flicker; burst before it closes |
| Null Breaker | 620 | 2.7 | 96 (AoE) | 22% | area denial | Dodge the telegraphed slam; armor rewards heavy attacks |

Enemies share a focus map so they spread across the squad instead of stacking. Stealth
hides heroes from AI targeting (and Phantoms flicker in and out of visibility in return).

## 5. Boss: Grimslate, the Hollow Titan

* **9,000 HP**, **+55% per extra squadmate** (2P ≈ 13,950; 4P ≈ 22,950)
* **18% armor**; core weak point ×2.1 damage when exposed
* **Stagger** — sustained damage fills a meter (900) that opens a 2.6 s core window and
  **interrupts the boss's current attack**, rewarding focused fire

| Phase | Trigger | Effect |
|---|---|---|
| Foundation | 100% | Baseline move and attack rate |
| Fracture | ≤66% | +15% move speed, +25% attack rate |
| Hollow Rage | ≤33% | +30% move speed, +50% attack rate, unlocks Hollow Core |

**Attacks** (all telegraphed before executing):

| Attack | Telegraph | Damage | Notes |
|---|---|---|---|
| Tectonic Slam | circle, 1.15 s | 210 | Close-range AoE |
| Null Sweep | line, 1.4 s | 165 | Long beam; used when players spread out |
| Hollow Call | 1.6 s | — | Summons 3 Troopers/Drones |
| Resonance Ring | 1.2 s | 140 | Phase 2+; expanding shockwave |
| Hollow Core | 2.0 s | 260 | Phase 3; large burst |

Damage rises 15% per phase beyond the first. The fight is designed so that **splitting up
kills you** (the sweep beam punishes spread) but **stacking kills you** (slam and ring
punish clumping) — the squad must rotate around the telegraphed windows.

## 6. Mission structure — *Operation: Hollow Signal*

| Step | Objective | Design intent |
|---|---|---|
| 1 | Sever 4 relay pylons | Gives an objective to chase; Null keep spawning so you can't turtle |
| 2 | Survive the response | Teaches threat management against mixed enemy classes |
| 3 | Fell Grimslate | Climax: a phase-based boss on a shared health bar |

Pylons require either damage or the context interact — so both a fighter and a support
build can contribute. Victory triggers on the titan's death; leftover hostiles disperse
(the mission is about the titan, not cleanup).

## 6b. Solo vs squad difficulty

Hollow Signal is designed as a **co-op** mission, but it must remain playable solo. Two
mechanics handle that, both server-side:

**Enemy volume scales with squad size.** `spawnWave()` derives its count from the number of
players in the room:

```
scale = 1 + floor(waveIndex / 3) + (squadSize - 1) - soloOpeningTrim
```

A lone hero therefore faces a materially smaller wave than a full squad, and wave growth
over time is slow enough that a solo run is a real fight rather than a wall.

**Solo players get a lives budget instead of a wipe condition.** Co-op uses the
downed/revive loop — a squad wipe ends the mission. A solo hero has no one to revive them,
so they die outright (6 s respawn) and spend one of **three lives**. The mission ends in
defeat only when the last life is spent. Surviving `nulltrooper` spam with one life left is
the intended tension of a solo run.

The HUD shows the remaining lives in a pill above the squad panel, pulsing when only one
remains.

## 7. Progression

```
XP to next level = floor(150 + level^1.55 × 90)

Typical first clear of Hollow Signal: ~1,078 XP → account level 3, 2 level-ups,
2 skill points, 3 achievements, ~431 credits
```

* Levels grant **1 skill point per level** to every owned hero.
* Hero levels use a separate, gentler curve (`220 + level^1.4 × 70`) capped at 20.
* Cosmetics unlock at account levels 3–9.
* Rewards are computed from the authoritative simulation and recorded in one transaction.

## 8. Controls design notes

* `E` is context-sensitive (interact if an objective is in range, otherwise ability 2) to
  keep the ability bar complete without a 5th key. Documented as a known UX compromise.
* Dodge on **double-tap Space** avoids consuming another key and keeps the movement layer
  compact.
* Parry and block share `C` — hold to block, tap to parry — which expresses defence as one
  continuous intent.

## 9. Future design intent (not built)

Arena PvP on this combat foundation (team deathmatch → objective modes), then a competitive
mode, then broader modes. The combat, snapshot and lobby systems are designed to be reused
rather than replaced.
