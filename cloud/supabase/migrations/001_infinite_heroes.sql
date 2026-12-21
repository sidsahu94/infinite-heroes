-- INFINITE HEROES — Hosted PostgreSQL (Supabase Free Tier) Schema v1..v5
-- Designed for 500 MB free Postgres storage limit; zero real-time movement
-- rows are written here (20 Hz simulation stays in memory on the game server).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id             BIGSERIAL PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE,
  username_lc    TEXT NOT NULL UNIQUE,
  display_name   TEXT NOT NULL,
  email          TEXT,
  password_hash  TEXT NOT NULL,
  password_salt  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'player',
  status_text    TEXT NOT NULL DEFAULT 'Ready for deployment',
  privacy_mode   TEXT NOT NULL DEFAULT 'public',
  created_at     BIGINT NOT NULL,
  last_login     BIGINT,
  banned         BOOLEAN NOT NULL DEFAULT FALSE,
  ban_reason     TEXT
);

CREATE TABLE IF NOT EXISTS player_progress (
  user_id            BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level              INTEGER NOT NULL DEFAULT 1,
  xp                 INTEGER NOT NULL DEFAULT 0,
  total_xp           INTEGER NOT NULL DEFAULT 0,
  credits            INTEGER NOT NULL DEFAULT 0,
  tokens             INTEGER NOT NULL DEFAULT 0,
  missions_completed INTEGER NOT NULL DEFAULT 0,
  boss_kills         INTEGER NOT NULL DEFAULT 0,
  enemies_defeated   INTEGER NOT NULL DEFAULT 0,
  deaths             INTEGER NOT NULL DEFAULT 0,
  playtime_seconds   INTEGER NOT NULL DEFAULT 0,
  rating             INTEGER NOT NULL DEFAULT 1000,
  rating_games       INTEGER NOT NULL DEFAULT 0,
  updated_at         BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hero_progress (
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hero_id           TEXT NOT NULL,
  level             INTEGER NOT NULL DEFAULT 1,
  xp                INTEGER NOT NULL DEFAULT 0,
  unlocked          BOOLEAN NOT NULL DEFAULT TRUE,
  skill_points      INTEGER NOT NULL DEFAULT 0,
  unlocked_skills   JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_skills     JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipped_cosmetic TEXT,
  PRIMARY KEY (user_id, hero_id)
);

CREATE TABLE IF NOT EXISTS products (
  sku                   TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  kind                  TEXT NOT NULL,
  cosmetic_id           TEXT,
  hero_id               TEXT,
  competitive_advantage INTEGER NOT NULL DEFAULT 0 CHECK (competitive_advantage = 0),
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_prices (
  id           BIGSERIAL PRIMARY KEY,
  sku          TEXT NOT NULL REFERENCES products(sku) ON DELETE CASCADE,
  currency     TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  region       TEXT NOT NULL DEFAULT 'GLOBAL',
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (sku, currency, region)
);

CREATE TABLE IF NOT EXISTS virtual_currency_wallets (
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency_kind TEXT NOT NULL,
  balance       INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at    BIGINT NOT NULL,
  PRIMARY KEY (user_id, currency_kind)
);

CREATE TABLE IF NOT EXISTS currency_ledger (
  id            BIGSERIAL PRIMARY KEY,
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency_kind TEXT NOT NULL,
  delta         INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason        TEXT NOT NULL,
  ref_id        TEXT,
  created_at    BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id              BIGSERIAL PRIMARY KEY,
  tx_uuid         TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sku             TEXT NOT NULL REFERENCES products(sku),
  provider        TEXT NOT NULL DEFAULT 'sandbox',
  currency        TEXT NOT NULL,
  amount_minor    INTEGER NOT NULL CHECK (amount_minor >= 0),
  status          TEXT NOT NULL DEFAULT 'pending',
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_receipts (
  id            BIGSERIAL PRIMARY KEY,
  tx_id         BIGINT NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE CASCADE,
  provider_ref  TEXT NOT NULL UNIQUE,
  signature_sha TEXT NOT NULL,
  payload_json  JSONB NOT NULL,
  verified_at   BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS refunds (
  id           BIGSERIAL PRIMARY KEY,
  tx_id        BIGINT NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE CASCADE,
  reason       TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  processed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at   BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS player_entitlements (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sku          TEXT NOT NULL REFERENCES products(sku),
  source_tx_id BIGINT REFERENCES payment_transactions(id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'active',
  granted_at   BIGINT NOT NULL,
  revoked_at   BIGINT,
  UNIQUE (user_id, sku)
);

CREATE TABLE IF NOT EXISTS battle_pass_seasons (
  season_id   TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  starts_at   BIGINT NOT NULL,
  ends_at     BIGINT NOT NULL,
  xp_per_tier INTEGER NOT NULL DEFAULT 250,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS battle_pass_progress (
  user_id            BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  season_id          TEXT NOT NULL DEFAULT 's01_forbidden_realms',
  bp_xp              INTEGER NOT NULL DEFAULT 0,
  premium_unlocked   BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_tiers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at         BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_sku   TEXT NOT NULL REFERENCES products(sku),
  status     TEXT NOT NULL DEFAULT 'inactive',
  provider   TEXT NOT NULL DEFAULT 'sandbox',
  expires_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_impressions (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  placement  TEXT NOT NULL,
  network    TEXT NOT NULL DEFAULT 'unconfigured',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_reward_claims (
  id             BIGSERIAL PRIMARY KEY,
  impression_id  BIGINT NOT NULL UNIQUE REFERENCES ad_impressions(id) ON DELETE CASCADE,
  user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_credits INTEGER NOT NULL DEFAULT 0,
  claimed_at     BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS creator_accounts (
  user_id         BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'applicant',
  payout_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  tax_country     TEXT NOT NULL DEFAULT 'IN',
  created_at      BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS creator_maps (
  id          BIGSERIAL PRIMARY KEY,
  author_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  biome       TEXT NOT NULL DEFAULT 'forbidden_ruins',
  description TEXT NOT NULL DEFAULT '',
  map_json    JSONB NOT NULL,
  published   BOOLEAN NOT NULL DEFAULT FALSE,
  plays       INTEGER NOT NULL DEFAULT 0,
  likes       INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'draft',
  created_at  BIGINT NOT NULL,
  updated_at  BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS creator_content (
  id               BIGSERIAL PRIMARY KEY,
  author_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  map_id           BIGINT REFERENCES creator_maps(id) ON DELETE SET NULL,
  title            TEXT NOT NULL,
  moderation_state TEXT NOT NULL DEFAULT 'pending',
  originality_sha  TEXT NOT NULL,
  created_at       BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS creator_sales (
  id                  BIGSERIAL PRIMARY KEY,
  content_id          BIGINT NOT NULL REFERENCES creator_content(id) ON DELETE CASCADE,
  buyer_id            BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tx_id               BIGINT REFERENCES payment_transactions(id) ON DELETE SET NULL,
  gross_minor         INTEGER NOT NULL DEFAULT 0,
  creator_share_minor INTEGER NOT NULL DEFAULT 0,
  created_at          BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS creator_payouts (
  id           BIGSERIAL PRIMARY KEY,
  creator_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'deferred_legal',
  note         TEXT NOT NULL,
  created_at   BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS sponsorship_campaigns (
  id             BIGSERIAL PRIMARY KEY,
  sponsor_name   TEXT NOT NULL,
  campaign_title TEXT NOT NULL,
  biome_id       TEXT,
  status         TEXT NOT NULL DEFAULT 'draft',
  starts_at      BIGINT NOT NULL,
  ends_at        BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id            BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  role          TEXT NOT NULL,
  action        TEXT NOT NULL,
  target_ref    TEXT NOT NULL DEFAULT '',
  meta_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  event_name TEXT NOT NULL,
  meta_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at BIGINT NOT NULL
);

-- Enable Row-Level Security on sensitive financial & player tables (service-role key server-only)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_currency_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE currency_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
