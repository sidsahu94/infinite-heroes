# INFINITE HEROES — Monetization Architecture, Revenue Model & Legal Compliance

**Strict Policy:** ₹0 upfront spend, **no live payment provider credentials activated without explicit user approval**, strict fair-play economy (zero pay-to-win stats, zero paid lootboxes, zero wagering or real-money cash payouts), and zero fabricated analytics or user counts.

---

## 1. Monetization Roadmap & Revenue Streams

| Phase | Stream | Implementation Status | Fair-Play Rule |
|---|---|---|---|
| **Phase 1 (Live Slice)** | Earned Credits Cosmetic Store (`POST /api/store/buy`) | **Implemented & Tested** (`server/ecosystem.js`) | Earned in-game Credits unlock skins/vehicles/trophies (`competitiveAdvantage: false`). |
| **Phase 1 (Sandbox)** | Season 01 Battle Pass (10 tiers Free + Premium cosmetic track) | **Implemented & Tested** (`server/ecosystem.js` + `server/commerce.js`) | Premium track adds cosmetics/emotes/credits only. |
| **Phase 2 (Gateway Ready)** | Direct Digital Cosmetic Catalog (`POST /api/commerce/checkout/sandbox`) | **Sandbox Implemented & Tested** (`server/commerce.js`) | Multi-currency SKUs (`INR` paise / `USD` cents), unique `idempotency_key`, HMAC receipt table, `player_entitlements`, full `refunds` revocation, SQLite `CHECK (competitive_advantage = 0)`. **Live mode blocked until user + legal approval.** |
| **Phase 3 (Post-Traction)** | Optional Cosmetic Club / Creator Revenue Share / Rewarded Ads | **Schema Only** (`subscriptions`, `creator_accounts`, `creator_sales`, `creator_payouts`, `ad_impressions`, `ad_reward_claims`, `sponsorship_campaigns`) | `creator_payouts` defaults to `deferred_legal` until GST, tax KYC, and payment gateway agreements are operational. |

---

## 2. Database & Payment Security Architecture

Migration v5 (`server/db.js`) & `cloud/supabase/migrations/001_infinite_heroes.sql` enforce strict separation:
- **`products` & `product_prices`**: Multi-region cosmetic SKUs (`CHECK (competitive_advantage = 0)` prevents pay-to-win insertion at the database level).
- **`virtual_currency_wallets` & `currency_ledger`**: Four isolated ledgers — `gameplay_credits` (earned), `premium_shards` (purchased/sandbox cosmetic), `event_tokens` (event rewards), and `creator_earnings` (deferred accounting only, **not withdrawable**).
- **`payment_transactions`, `payment_receipts`, `refunds`, `player_entitlements`**: Atomic transaction pipeline:
  `Checkout Request (Idempotency-Key)` → `Pending Tx` → `Server HMAC / Gateway Receipt Verification` → `payment_receipts` → `Status = Verified` → `player_entitlements` + `player_inventory` → `admin_audit_logs`.
- **Anti-Fraud & Refund Safety**:
  - Cross-user or cross-SKU `idempotency_key` reuse throws `409 Conflict`.
  - Replay of same `idempotency_key` returns cached receipt without granting duplicate items/shards.
  - Refunds insert a unique row in `refunds`, flip `payment_transactions.status = 'refunded'`, mark `player_entitlements.status = 'revoked'`, and strip delivered cosmetics/BP unlock cleanly.

---

## 3. Business Intelligence & Cost vs. Revenue Reality

- **Actual Telemetry Implemented:** `POST /api/analytics/event` + Staff-only `GET /api/admin/business-analytics` (`server/commerce.js`).
- **Metrics Computed Strictly From Real DB Rows (`dataOrigin: 'actual_db'`):** Registrations, DAU (24h active sessions), MAU (30d active sessions), victories completed, store visits, paying user count, verified sandbox transactions (INR paise), refunds, ARPPU, and published creator maps.
- **Operating Costs Today:** ₹0 (runs locally or on Oracle Always Free + Cloudflare Free + Supabase Free + GitHub Actions Free within verified quotas). Live payment revenue is ₹0 until real-money checkout is legally approved and launched.

---

## 4. Launch & Growth Execution Funnel (Zero-Budget)

1. **Stage 1 (Current — Playable Vertical Slice):** Four heroes, Suit Lab customization, Forbidden Realm 6-act co-op/puzzles/Warden + Verdict, Armory & Battle Pass, Creator Studio grid, Sandbox Store, Desktop + Mobile WebGL responsive client.
2. **Stage 2 (₹0 Public Presence):** Deploy static client to **Cloudflare Pages** (`infiniteheroes.pages.dev`) + backend to **Oracle Always Free** behind **Caddy** auto-TLS; publish rules/FAQ/support portal in-app.
3. **Stage 3 (Organic Acquisition):** Short YouTube/Shorts gameplay clips showcasing Forbidden Realm team puzzle clears, Warden armor-seam breaks, and custom Creator Studio maps; host weekend community playtests using private/public Lobby codes.
4. **Stage 4 (First Legitimate Revenue):** Enable real INR/USD checkout only after registering GST / tax compliance and approved Play/Razorpay/Stripe/Web checkout, starting purely with Season Battle Pass cosmetics and hero skin bundles.

---

## 5. India & International Legal Compliance Ledger

1. **Promotion and Regulation of Online Gaming Act, 2025 & Promotion and Regulation of Online Gaming Rules, 2026** *(notified by MeitY, effective May 1, 2026)*:
   - Establishes the **Online Gaming Authority of India (OGAI)** and cleanly separates permissible **e-sports and online social games** from **prohibited online money games** (betting, staking, wagering, cash-prize gambling — punishable up to ₹1 crore fine / 3 years imprisonment).
   - **INFINITE HEROES Classification Posture:** Purely skill/co-op action + social/educational quiz gameplay with **zero entry stakes, zero cash wagering, zero withdrawable currency, and zero randomized paid lootboxes**.
   - Creator cash payouts remain **disabled by architecture** (`deferred_legal`) until formal entity registration, TDS/GST workflow, and qualified legal counsel sign-off.
2. **Privacy & Data Protection (India DPDP Act & GDPR Principles):**
   - Biometric face-photo-to-3D reconstruction (`AUTH-003`) remains **explicitly refused** to avoid unlawful collection of sensitive biometric personal data.
   - Users already have **Self-Service JSON Data Export** (`GET /api/auth/export`), **Account Deletion** (`DELETE /api/auth/account`), **Social Privacy Modes** (`public`/`friends`/`private`), **Player Blocking**, and **Moderation Reporting**.
   - Before public launch, appoint/publish a **Grievance Redressal Officer contact**, Terms of Service, Refund Policy (digital goods cooling-off vs immediate consumption rules), and age-gate guidance.
3. **GST & Platform Distribution Policies (Google Play / Apple App Store / Web):**
   - **Google Play / Apple:** Both charge store fees (one-time $25 USD Google Play developer fee; $99/yr Apple Developer Program) AND enforce Play Billing / In-App Purchase rules for digital goods inside native wrappers. Under strict **₹0 upfront constraint**, launch first as an **open cross-platform Web / Mobile-Browser experience (Cloudflare Pages)** before funding mobile store developer accounts out of initial legitimate web revenue.
   - **GST (India):** Once real-money INR checkout is activated, consult a Chartered Accountant for GST applicability (standard rate on digital OIDAR/online gaming entertainment services vs prohibited money-gaming tax regimes) and issue compliant tax invoices.
