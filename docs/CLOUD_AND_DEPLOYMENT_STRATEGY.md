# INFINITE HEROES — Zero-Budget Cloud Architecture, Deployment & Local Optimization

**Constraint enforced:** ₹0 upfront spend, lightweight laptop (~8 GB RAM detected locally), zero background Docker/Postgres/AI daemons on the developer machine, and honest documentation of free-tier limits.

---

## 1. Detected Current Hosting & Compute Separation

| Layer | Where It Runs Locally Today | Target Free-Tier Cloud Home | Important Constraints / Warnings |
|---|---|---|---|
| **Static SPA & WebGL2 Client** | Express static (`client/`, `shared/`, `node_modules/three/build`) | **Cloudflare Pages** | Free unlimited bandwidth & requests; 500 builds/mo; 25 MiB max single file (`dist-cdn/` currently 29 files, **8.76 MB** total). |
| **Downloadable Assets & Packs** | Local files served over Express | **Cloudflare R2** (`cloud/cloudflare-worker/worker.js`) | 10 GB-month free storage, 1M Class A ops, 10M Class B reads, **₹0 egress fees**. No paid Cloudflare plan required. Supports `ETag` + HTTP `206` `Range` resumable fetches. |
| **Stateless Edge Gateway** | Express `/api/*` | **Cloudflare Workers** (`cloud/cloudflare-worker/wrangler.toml`) | 100,000 req/day free, **10 ms CPU time cap**, 128 MB RAM. **Never** run 20 Hz rooms or WebSocket game loops inside Workers. |
| **Persistent Database** | Local SQLite (`better-sqlite3`, WAL, migrations v1–v5, 52 tables) | **Supabase Free PostgreSQL** (`cloud/supabase/migrations/001_infinite_heroes.sql`) | 500 MB DB, 50,000 MAU, 5 GB egress, **auto-pauses after 7 days of inactivity** (Pro is $25/mo — do not auto-enable). |
| **Authoritative 20 Hz Multiplayer** | Local Node.js + `ws` (`server/index.js`) | **Oracle Cloud Always Free** (`cloud/oracle/systemd-infinite-heroes.service` + `Caddyfile`) | ARM Ampere A1 (up to 2 OCPUs / 12 GB RAM free quota) or AMD Micro VMs + 200 GB block + 10 TB egress/mo. **Idle reclamation policy:** VMs below 20% 95th-pct CPU/network/memory over 7 days can be reclaimed. |
| **Online Services (Optional Future)** | Built-in auth/friends/achievements | **Epic Online Services (EOS)** | Free across engines for auth/friends/voice/EAC; **does NOT host unlimited dedicated game servers.** |
| **Automated CI / Asset Manifests** | `node tools/run-all.mjs` | **GitHub Actions** (`.github/workflows/ci.yml`) | Runs unit tests, WebSocket integration tests, registry check, and R2 manifest build remotely for ₹0 on Ubuntu runners. |

---

## 2. Database Migration & Portability Plan

1. **Current Active Engine:** SQLite (`better-sqlite3`, WAL mode, `PRAGMA foreign_keys = ON`, migrations v1–v5 = 52 tables) at `data/infinite-heroes.db`.
2. **Real-Time Simulation Separation:** All 20 Hz physics/combat movement stays in `server/game/room.js` in memory. Neither SQLite nor Supabase receives per-tick movement rows — only match outcomes, progression, inventories, social records, creator blueprints, and commerce ledgers are persisted.
3. **Cloud Postgres Migration Ready:** `cloud/supabase/migrations/001_infinite_heroes.sql` mirrors core player, realm, creator, wallet, receipt, refund, analytics, and audit tables with Row-Level Security (`ENABLE ROW LEVEL SECURITY`) enabled so client code never holds a privileged service-role key.
4. **Pending Adapter Work:** `server/db.js` currently targets SQLite directly; deploying against Supabase Postgres requires either keeping SQLite on the Oracle VM persistent block volume with scheduled `db.backup()` exports, or writing a lightweight `pg` driver adapter in `server/db.js`. **Claiming live Supabase writes before adding that `pg` adapter would be false, so it is explicitly flagged.**

---

## 3. Asset Delivery & Integrity Pipeline

- **Manifest generator:** `node cloud/r2/manifest-builder.mjs` scans `client/`, `shared/`, and `node_modules/three/build/` and writes `dist-cdn/manifest.json` (verified output: **29 files, 8,759.9 KB** total) with per-file SHA-256 digests.
- **Runtime endpoint:** `GET /api/assets/manifest` exposes version, `cdnBase` (`process.env.IH_CDN_URL`), `supportsRangeRequests: true`, byte sizes, and SHA-256 checksums.
- **Worker CDN handler:** `cloud/cloudflare-worker/worker.js` serves `/cdn/*` directly from R2 with `Cache-Control: public, max-age=31536000, immutable`, `ETag`, and `206 Partial Content` range responses for interrupted download resumption.

---

## 4. Security & Secrets Hygiene

- **Verified Safe:** Zero API keys, service-role secrets, payment keys, or passwords exist in git source files. `.gitignore` excludes `data/*.db*`, `*.log`, and `dist-cdn/`.
- **Password Storage:** `scrypt` (`N=16384, r=8, p=1`, 16-byte random salt, 64-byte key).
- **Sessions:** Opaque tokens hashed via SHA-256 at rest; `POST /api/auth/password` atomically revokes existing sessions; `IH_ALLOWED_ORIGINS` restricts CORS in production.
- **Proxy Readiness:** `IH_TRUST_PROXY=1` or `NODE_ENV=production` enables `app.set('trust proxy', 1)` in `server/index.js` so Express rate-limiters inspect client IPs behind Caddy / Cloudflare rather than throttling the proxy itself.
- **Sandbox Receipt Verification:** `server/commerce.js` uses HMAC-SHA256 (`IH_RECEIPT_SECRET` env var) and `crypto.timingSafeEqual` for sandbox receipts. Production secrets must live exclusively in `/etc/infinite-heroes.env` (Oracle VM), Cloudflare Secrets, or GitHub Actions Secrets.

---

## 5. Local Laptop Resource Optimization Guide

To keep the user's Windows 8 GB laptop cool and responsive:
1. **No Docker / Postgres / Redis locally:** Run `npm start` cleanly (SQLite + Express in one ~60 MB Node process).
2. **Offload heavy CI remotely:** Push changes to GitHub so `.github/workflows/ci.yml` executes unit + integration + manifest builds on GitHub's free Ubuntu runner instead of locally.
3. **Adaptive WebGL Software Rendering:** `client/js/game.js` automatically detects software rasterizers (`SwiftShader` / `llvmpipe` / `Basic Render`), caps render scale to `0.65x`, disables expensive dual-pass shadow maps, and yields between frames so even low-spec laptops and headless checks stay responsive, while hardware GPUs receive full quality presets.
4. **Idle Loop Shutdown:** Leaving a match via `stopMission()` cancels `requestAnimationFrame` cleanly so hub UI menus consume zero 3D render cycles.

---

## 6. Deployment Audit Status (Honest Ledger)

- **Code & Configs Ready:** Express + WS server, R2 Worker script, Supabase Postgres SQL schema, Oracle Always Free `systemd` unit + `Caddyfile`, GitHub Actions workflow, CDN manifest builder.
- **Not Yet Provisioned (Requires User Cloud Accounts):** No external DNS, Cloudflare account, Supabase project, or Oracle Cloud tenancy is connected from this sandbox, so **no live public URL exists yet**.
