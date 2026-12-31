# SECURITY AUDIT — INFINITE HEROES

**Scope:** Node.js + Express + WebSocket (`ws`) + SQLite (`better-sqlite3`, WAL, v5 schema) + Three.js WebGL2 client, plus cloud/PostgreSQL readiness configs (`cloud/supabase/migrations/001_infinite_heroes.sql`).

---

## 1. Security Controls Verified

| Control | Status | Evidence |
|---|---|---|
| Server-authoritative simulation | ✅ | 20 Hz tick in `server/game/room.js`; movement speed/bounds clamped; abilities/cooldowns/damage resolved server-side |
| Puzzle & Verdict authority | ✅ | Proximity, stage, answer keys, boss seams, and Verdict winners stay server-side |
| Password hashing & session revocation | ✅ | `scrypt` (`N=16384, r=8, p=1`), random 16B salt; SHA-256 session tokens; `changePassword` revokes all old sessions transactionally |
| Economy & reward idempotency | ✅ | Unique indexes on `champion_rewards` & `rating_history`; SQL `CHECK (competitive_advantage = 0)` on `products`; idempotency keys + HMAC receipts in `server/commerce.js` |
| Account lifecycle & GDPR/DPDP | ✅ | Self-service `GET /api/auth/export`, `DELETE /api/auth/account`, social privacy modes, blocking, moderation reporting |
| Staff RBAC & admin isolation | ✅ | `/api/admin/*` and `/api/admin/business-analytics` require `role` in `('admin','moderator')` (`403` for normal users); bans strictly `admin`-only |
| Rate limiting & WS payload cap | ✅ | Per-IP HTTP bucket (`60` cap, `6/s`), per-socket WS cap (`120 msg/s`), `maxPayload: 64 KiB`, `IH_TRUST_PROXY` support |
| Secrets hygiene | ✅ | Zero production keys/passwords in repo; `.gitignore` excludes `*.db*`, `*.log`, `dist-cdn/` |

---

## 2. Resolved Since Previous Audit

- **S3 (Password change session revocation):** Fixed — `POST /api/auth/password` now validates the current password, updates `password_hash`, deletes prior `sessions` rows, and issues a fresh token inside one atomic transaction.
- **S4 (Per-account brute-force throttling):** Fixed — `POST /api/auth/login` now enforces per-username rate limiting (`login:user:<name>`) in addition to per-IP limiting, verified (`429`) in `tests/integration/commerce-api.test.js`.
- **Client Stored XSS & Security Headers (`DL-01` / `DL-08`):** Fixed — Added `esc()` HTML escaping across social/guild/creator/lobby UIs, plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and safe malformed `Origin` handling.
- **Live Ban Enforcement (`DL-02`):** Fixed — `POST /api/admin/ban` now immediately kicks active rooms/lobbies and closes open WebSockets (`4003 banned`).
- **Commerce & Anti-Pay-to-Win Guardrail:** Added `server/commerce.js` defaulting strictly to `IH_PAYMENT_MODE=sandbox` (live gateway disabled until legal/tax clearance), enforcing `competitive_advantage = 0` at the DB schema level and verifying sandbox receipts via HMAC-SHA256.

---

## 3. Open Findings & Honest Boundaries

1. **HTTPS / TLS in deployment (INFRASTRUCTURE):** Local dev uses plaintext HTTP/WS; production Oracle VM config (`cloud/oracle/Caddyfile`) enforces automatic Let's Encrypt TLS + WSS upgrade.
2. **Photo-to-3D biometric upload (`AUTH-003`):** Explicitly **refused** for legal/DPDP/GDPR biometric compliance. Client offers a local privacy-safe CSS/Canvas palette sampler (`createHeroPalette` or client-only color swatch extraction) with zero image upload to the server.
3. **Statistical anti-cheat / replay review:** Beyond full server authority, anomaly heuristics and observer replay tools remain `planned`.
