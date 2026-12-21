# Performance — measurements and honest limits

## 1. The measurement environment (important context)

| Property | Value |
|---|---|
| CPU | 2 vCPU |
| RAM | 1.9 GB |
| **GPU** | **none** |
| Display | headless |
| Browser GL | ANGLE / **SwiftShader** (software rasterisation) |
| Node | 20.x |

There is **no GPU in this environment**. Chromium therefore rasterises every frame on the
CPU. Any FPS number measured here is a *floor imposed by software rendering*, not an
indication of real-hardware performance.

## 2. What was actually measured

| Metric | Measured | Notes |
|---|---|---|
| Scene triangles (1440×900, shadows on) | **~14,700** | `renderer.info.render.triangles` in-game |
| Frame capacity | **12–18 FPS** | SwiftShader software rasterisation, 2 vCPU |
| `renderer.render()` CPU cost | **~4.5 ms** | measured by instrumenting the call; the remainder is GPU-side work that blocks the compositor |
| Snapshot cadence | **20 Hz** | server broadcast timer |
| Snapshot payload | ~4–8 KB | 1–4 players, up to ~20 enemies, events |
| Simulation tick | **20 Hz**, dt clamped to 100 ms | `room.tick()` |
| Input send rate | **20 Hz** | decoupled `setInterval(50)` |
| HUD refresh | **~15 Hz** (`16 ms`→`66 ms` timer) | minimap internally throttled to ~6 Hz |
| Server memory | ~60–90 MB | Node + SQLite + in-memory rooms |
| DB file (WAL) | ~2.9 MB after ~20 test accounts + matches | |
| Server boot | < 1 s | migrations applied idempotently |
| Max players per room | 4 (enforced) | fifth join rejected `lobby_full` |

## 3. Optimisations that were implemented *and measured*

1. **Skyline instancing** — 60 separate `Mesh` boxes (60 draw calls) replaced with one
   `InstancedMesh` (1 draw call) plus one instanced window cluster.
2. **Input decoupling** — control was previously pumped inside `requestAnimationFrame`.
   On the software renderer the loop ran at ~3 FPS, so the hero received ~2 inputs per
   2 s. Moving the pump to a 20 Hz timer raised this to **26 sends per 2 s** and movement
   from **0.32 → 6.08 units**. On real hardware this also protects control authority
   during frame hitches.
3. **Minimap throttling** — canvas 2D redraw reduced from per-frame to ~6 Hz.
4. **HUD throttling** — DOM writes batched to ~15 Hz with cached keys (objectives/team
   lists only re-render when their content hash changes).
5. **Shadow map** reduced from 2048² to 1024² and shadow camera tightened to 150 units.
6. **Graphics presets** — Low/Medium/High/Ultra adjust pixel ratio (0.6 → 1.75×DPR) and
   shadow enablement; the render buffer is sized independently of CSS
   (`setSize(w, h, false)`) so the HUD stays crisp at low render scale.
7. **Damage-number pooling path** — DOM numbers are removed on expiry and the layer is
   null-guarded (a missing HUD no longer throws during teardown).
8. **Lobby reaper** — prevents unbounded in-memory growth over a long-running process.

## 4. What was NOT measured (stated plainly)

These are unverified in this environment and must not be assumed:

* **Real-GPU frame rate at 60 FPS.** Expected on desktop GPUs given the triangle count and
  draw-call budget, but **not measured**.
* **Mobile / tablet performance.** No mobile hardware was available.
* **Network latency and bandwidth under load**, packet loss, or jitter (no `netem`).
* **Concurrent room scaling** — validated at 1–2 simultaneous rooms, not hundreds.
* **Memory growth over multi-hour sessions.**
* **Texture/asset streaming** — there are no external textures; all materials are
  procedural and shaders are compiled at load.
* **Battery/thermal behaviour** on laptops and phones.

## 5. Scaling path (design intent, not implemented)

The slice is single-process. To scale:

* **Split the room host out.** `Room` has no dependency on `express` or the WS gateway's
  internals beyond a client list, so it can be moved into a dedicated game-server process
  (or one process per CPU core) that the gateway routes to. This is the intended split;
  it has not been implemented.
* **Horizontal gateway.** Lobby/matchmaking state is currently in-memory; moving it to
  Redis is the prerequisite for running more than one gateway instance.
* **Interest management.** All entities are replicated to all clients. For larger arenas,
  add spatial hashing and per-client relevance filtering to cut bandwidth.
* **Snapshot delta compression.** Full snapshots are sent each tick; delta encoding and
  quantised transforms (16-bit positions/angles) would cut payload size substantially.
* **Transports.** WebSockets run over TCP, which introduces head-of-line blocking. The
  100 ms interpolation window absorbs it at this scale; competitive play would want
  WebTransport/WebRTC datagrams.
