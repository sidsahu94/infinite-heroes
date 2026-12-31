-- INFINITE HEROES — Supabase PostgreSQL Sync Migration (v6 -> v8)
-- Aligns cloud Postgres schema with local SQLite Migrations v6, v7, and v8.

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_expires_at BIGINT;

ALTER TABLE player_progress ADD COLUMN IF NOT EXISTS equipped_pet TEXT;

CREATE TABLE IF NOT EXISTS player_pets (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id      TEXT NOT NULL,
  unlocked_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, pet_id)
);

CREATE TABLE IF NOT EXISTS redeem_codes (
  code           TEXT PRIMARY KEY,
  reward_credits INTEGER NOT NULL DEFAULT 0,
  reward_tokens  INTEGER NOT NULL DEFAULT 0,
  reward_pet_id  TEXT,
  max_uses       INTEGER NOT NULL DEFAULT 100000,
  used_count     INTEGER NOT NULL DEFAULT 0,
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  description    TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS redeem_claims (
  id         BIGSERIAL PRIMARY KEY,
  code       TEXT NOT NULL REFERENCES redeem_codes(code) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claimed_at BIGINT NOT NULL,
  UNIQUE (code, user_id)
);
CREATE INDEX IF NOT EXISTS idx_redeem_claims_user ON redeem_claims(user_id);

CREATE TABLE IF NOT EXISTS remote_config (
  key         TEXT PRIMARY KEY,
  value_json  JSONB NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  updated_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS feature_flags (
  flag_key      TEXT PRIMARY KEY,
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  rollout_pct   INTEGER NOT NULL DEFAULT 100,
  region        TEXT NOT NULL DEFAULT 'global',
  kill_switched BOOLEAN NOT NULL DEFAULT FALSE,
  description   TEXT NOT NULL DEFAULT '',
  updated_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at    BIGINT NOT NULL
);

ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS rollout_pct INTEGER NOT NULL DEFAULT 100;
ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS region TEXT NOT NULL DEFAULT 'global';
ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS kill_switched BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS player_mail (
  id             BIGSERIAL PRIMARY KEY,
  user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  reward_credits INTEGER NOT NULL DEFAULT 0,
  reward_tokens  INTEGER NOT NULL DEFAULT 0,
  reward_pet_id  TEXT,
  sender_name    TEXT NOT NULL DEFAULT 'SYSTEM',
  expires_at     BIGINT,
  claimed_at     BIGINT,
  created_at     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mail_user ON player_mail(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS announcements (
  id         BIGSERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  severity   TEXT NOT NULL DEFAULT 'info',
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at  BIGINT NOT NULL,
  ends_at    BIGINT,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_telemetry (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
  event_kind   TEXT NOT NULL,
  app_version  TEXT NOT NULL DEFAULT '0.1.0',
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_telemetry_kind ON client_telemetry(event_kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_logs(actor_user_id, created_at DESC);

INSERT INTO redeem_codes (code, reward_credits, reward_tokens, reward_pet_id, description)
VALUES
  ('HEROES2026', 500, 0, NULL, 'Launch Welcome Supply Drop (+500 CR)'),
  ('SOVEREIGN100', 250, 100, NULL, 'Sovereign Tribute Bundle (+250 CR, +100 TKN)'),
  ('CYBERDRONE', 150, 50, 'emerald_wisp', 'Companion Gift (+150 CR, +50 TKN, Sylph Bio-Drone)')
ON CONFLICT (code) DO NOTHING;

INSERT INTO remote_config (key, value_json, description, updated_at)
VALUES
  ('min_client_version', '"0.1.0"'::jsonb, 'Minimum compatible client semver', 0),
  ('maintenance_mode', 'false'::jsonb, 'Global maintenance gate', 0),
  ('zone_shrink_dps', '24'::jsonb, 'Base Void Storm tick DPS', 0),
  ('cover_cooldown_sec', '14'::jsonb, 'Aegis tactical cover wall cooldown', 0)
ON CONFLICT (key) DO NOTHING;

INSERT INTO feature_flags (flag_key, enabled, rollout_pct, region, kill_switched, description, updated_at)
VALUES
  ('battle_royale_enabled', TRUE, 100, 'global', FALSE, 'Allow Battle Royale matchmaking & rooms', 0),
  ('forbidden_realm_enabled', TRUE, 100, 'global', FALSE, 'Allow Forbidden Realm expeditions', 0),
  ('creator_studio_enabled', TRUE, 100, 'global', FALSE, 'Allow Creator Studio publishing', 0),
  ('redeem_codes_enabled', TRUE, 100, 'global', FALSE, 'Allow promo code redemption', 0),
  ('guest_play_enabled', TRUE, 100, 'global', FALSE, 'Allow instant guest account creation', 0)
ON CONFLICT (flag_key) DO NOTHING;

ALTER TABLE player_mail ENABLE ROW LEVEL SECURITY;
ALTER TABLE redeem_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE remote_config ENABLE ROW LEVEL SECURITY;
