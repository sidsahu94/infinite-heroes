/**
 * INFINITE HEROES — Database layer (SQLite + versioned migrations)
 * -----------------------------------------------------------------
 * Production would run PostgreSQL; the schema below is written to port
 * cleanly (no SQLite-only types, explicit FKs, indexes, JSON as TEXT).
 * A drop-in note for each table is in docs/DATABASE.md.
 *
 * Security: passwords are hashed with scrypt (N=16384,r=8,p=1) + per-user
 * 16-byte salt. Session tokens are stored only as SHA-256 hashes.
 */

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const req = createRequire(import.meta.url);
let NativeDatabase = null;
try {
  const Candidate = req('better-sqlite3');
  const probe = new Candidate(':memory:');
  probe.close();
  NativeDatabase = Candidate;
} catch {
  // Node.js 24+/26+ fallback using built-in node:sqlite when native ABI is unavailable
  const { DatabaseSync, backup: sqliteBackup } = req('node:sqlite');
  function wrapNodeSqlite(file) {
    const raw = new DatabaseSync(file);
    let txDepth = 0;
    const normArg = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
    const normArgs = (args) => {
      if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) && !Buffer.isBuffer(args[0]) && !(args[0] instanceof Uint8Array)) {
        const obj = {};
        for (const [k, v] of Object.entries(args[0])) obj[k] = normArg(v);
        return [obj];
      }
      return args.map(normArg);
    };
    const toPlain = (row) => (row && typeof row === 'object' ? { ...row } : row);
    return {
      exec: (sql) => raw.exec(sql),
      close: () => raw.close(),
      backup: (dest) => sqliteBackup(raw, dest),
      pragma(str, opts) {
        const stmt = raw.prepare(`PRAGMA ${str}`);
        if (/=/.test(str) && !opts?.simple) {
          stmt.run();
          return [];
        }
        const rows = stmt.all().map(toPlain);
        if (opts?.simple) {
          if (!rows.length) return undefined;
          const first = rows[0];
          const k = Object.keys(first)[0];
          return first[k];
        }
        return rows;
      },
      prepare(sql) {
        const stmt = raw.prepare(sql);
        return {
          run: (...args) => {
            const r = stmt.run(...normArgs(args));
            return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
          },
          get: (...args) => toPlain(stmt.get(...normArgs(args))),
          all: (...args) => stmt.all(...normArgs(args)).map(toPlain),
        };
      },
      transaction(fn) {
        return (...args) => {
          const depth = txDepth++;
          const sp = `ih_sp_${depth}`;
          raw.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
          try {
            const res = fn(...args);
            raw.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
            return res;
          } catch (err) {
            try { raw.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}`); } catch {}
            throw err;
          } finally {
            txDepth--;
          }
        };
      },
    };
  }
  NativeDatabase = function NodeSqliteAdapter(file) {
    return wrapNodeSqlite(file);
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.IH_DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = process.env.IH_DB_PATH || path.join(DATA_DIR, 'infinite-heroes.db');

/* ------------------------------------------------------------------ */
/* MIGRATIONS                                                          */
/* ------------------------------------------------------------------ */

const MIGRATIONS = [
  {
    version: 1,
    up: `
      CREATE TABLE users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        username      TEXT NOT NULL UNIQUE,
        username_lc   TEXT NOT NULL UNIQUE,
        display_name  TEXT NOT NULL,
        email         TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at    INTEGER NOT NULL,
        last_login    INTEGER,
        banned        INTEGER NOT NULL DEFAULT 0,
        ban_reason    TEXT
      );

      CREATE TABLE sessions (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash  TEXT NOT NULL UNIQUE,
        created_at  INTEGER NOT NULL,
        expires_at  INTEGER NOT NULL,
        last_seen   INTEGER NOT NULL,
        user_agent  TEXT
      );
      CREATE INDEX idx_sessions_user ON sessions(user_id);

      CREATE TABLE player_progress (
        user_id          INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        level            INTEGER NOT NULL DEFAULT 1,
        xp               INTEGER NOT NULL DEFAULT 0,
        total_xp         INTEGER NOT NULL DEFAULT 0,
        credits          INTEGER NOT NULL DEFAULT 0,
        missions_completed INTEGER NOT NULL DEFAULT 0,
        boss_kills       INTEGER NOT NULL DEFAULT 0,
        enemies_defeated INTEGER NOT NULL DEFAULT 0,
        deaths           INTEGER NOT NULL DEFAULT 0,
        playtime_seconds INTEGER NOT NULL DEFAULT 0,
        updated_at       INTEGER NOT NULL
      );

      CREATE TABLE hero_progress (
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        hero_id         TEXT NOT NULL,
        level           INTEGER NOT NULL DEFAULT 1,
        xp              INTEGER NOT NULL DEFAULT 0,
        unlocked        INTEGER NOT NULL DEFAULT 1,
        skill_points    INTEGER NOT NULL DEFAULT 0,
        unlocked_skills TEXT NOT NULL DEFAULT '[]',
        active_skills   TEXT NOT NULL DEFAULT '[]',
        equipped_cosmetic TEXT,
        PRIMARY KEY (user_id, hero_id)
      );

      CREATE TABLE mission_records (
        user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mission_id     TEXT NOT NULL,
        clears         INTEGER NOT NULL DEFAULT 0,
        attempts       INTEGER NOT NULL DEFAULT 0,
        best_time_ms   INTEGER,
        first_clear_at INTEGER,
        PRIMARY KEY (user_id, mission_id)
      );

      CREATE TABLE achievements (
        user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        achievement_id TEXT NOT NULL,
        unlocked_at    INTEGER NOT NULL,
        PRIMARY KEY (user_id, achievement_id)
      );

      CREATE TABLE match_history (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mission_id   TEXT NOT NULL,
        mode         TEXT NOT NULL,
        result       TEXT NOT NULL,
        duration_ms  INTEGER NOT NULL,
        squad_size   INTEGER NOT NULL,
        stats_json   TEXT NOT NULL,
        xp_awarded   INTEGER NOT NULL DEFAULT 0,
        created_at   INTEGER NOT NULL
      );
      CREATE INDEX idx_match_user ON match_history(user_id, created_at DESC);

      CREATE TABLE audit_log (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER,
        action     TEXT NOT NULL,
        meta_json  TEXT,
        created_at INTEGER NOT NULL
      );
    `,
  },

  /* ── v2: THE FORBIDDEN REALM ───────────────────────────────────────── */
  {
    version: 2,
    up: `
      -- One row per expedition run (a Forbidden Realm match).
      CREATE TABLE realm_runs (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id        TEXT NOT NULL,
        seed           INTEGER NOT NULL,
        difficulty     TEXT NOT NULL,
        squad_size     INTEGER NOT NULL,
        stage_reached  TEXT NOT NULL,
        puzzle_kinds   TEXT NOT NULL DEFAULT '[]',   -- JSON array
        modifiers      TEXT NOT NULL DEFAULT '[]',   -- JSON array
        champion_user  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        verdict_reason TEXT,
        duration_ms    INTEGER NOT NULL DEFAULT 0,
        created_at     INTEGER NOT NULL
      );
      CREATE INDEX idx_realm_runs_champion ON realm_runs(champion_user);

      -- Per-player participation + contribution, one row per player per run.
      CREATE TABLE realm_participation (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id          INTEGER NOT NULL REFERENCES realm_runs(id) ON DELETE CASCADE,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        hero_id         TEXT NOT NULL,
        damage_to_warden INTEGER NOT NULL DEFAULT 0,
        puzzles_solved  INTEGER NOT NULL DEFAULT 0,
        discoveries     INTEGER NOT NULL DEFAULT 0,
        hazard_hits     INTEGER NOT NULL DEFAULT 0,
        contribution    INTEGER NOT NULL DEFAULT 0,
        was_champion    INTEGER NOT NULL DEFAULT 0,
        UNIQUE (run_id, user_id)
      );
      CREATE INDEX idx_realm_part_user ON realm_participation(user_id);

      -- Champion rewards. The UNIQUE constraint is the anti-duplication guarantee:
      -- a replayed verdict for the same run cannot insert a second reward.
      CREATE TABLE champion_rewards (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id       INTEGER NOT NULL REFERENCES realm_runs(id) ON DELETE CASCADE,
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        credits      INTEGER NOT NULL,
        xp           INTEGER NOT NULL,
        tokens       INTEGER NOT NULL,
        cosmetic_id  TEXT,
        title        TEXT,
        granted_at   INTEGER NOT NULL,
        UNIQUE (run_id, user_id)
      );

      -- Per-player realm cosmetic unlocks (champion cosmetics + titles).
      CREATE TABLE realm_unlocks (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        unlock_id   TEXT NOT NULL,
        kind        TEXT NOT NULL,           -- cosmetic | title
        granted_at  INTEGER NOT NULL,
        PRIMARY KEY (user_id, unlock_id)
      );

      -- Event tokens are a separate currency from credits.
      CREATE TABLE player_currency (
        user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        tokens   INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      -- Discovery journal: persists what a player has found across runs.
      CREATE TABLE discovery_journal (
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        entry_id     TEXT NOT NULL,
        kind         TEXT NOT NULL,
        first_found  INTEGER NOT NULL,
        times_found  INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (user_id, entry_id)
      );
    `,
  },

  /* ------------------------------------------------------------------ */
  /* v3 — skill rating (MMR)                                            */
  /* ------------------------------------------------------------------ */
  {
    version: 3,
    up: `
      CREATE TABLE player_rating (
        user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        rating        INTEGER NOT NULL DEFAULT 1000,
        peak_rating   INTEGER NOT NULL DEFAULT 1000,
        matches       INTEGER NOT NULL DEFAULT 0,
        wins          INTEGER NOT NULL DEFAULT 0,
        losses        INTEGER NOT NULL DEFAULT 0,
        draws         INTEGER NOT NULL DEFAULT 0,
        updated_at    INTEGER NOT NULL
      );
      CREATE INDEX idx_rating_value ON player_rating(rating DESC);

      -- Append-only history. A rating you cannot explain is a rating players
      -- will not trust, and a disputed rating cannot be audited or reversed.
      CREATE TABLE rating_history (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        match_key     TEXT NOT NULL,
        before        INTEGER NOT NULL,
        after         INTEGER NOT NULL,
        delta         INTEGER NOT NULL,
        opponent_mean INTEGER NOT NULL,
        result        TEXT NOT NULL,
        created_at    INTEGER NOT NULL
      );
      CREATE INDEX idx_rating_history_user ON rating_history(user_id, created_at DESC);
      -- Idempotency: the same match can never rate the same player twice.
      CREATE UNIQUE INDEX idx_rating_history_once ON rating_history(user_id, match_key);
    `,
  },

  /* ------------------------------------------------------------------ */
  /* v4 — Customization, Armory, Battle Pass, Social, Guilds, Creator,  */
  /*      HQ, Quizzes, Support & Live-Ops Admin                         */
  /* ------------------------------------------------------------------ */
  {
    version: 4,
    up: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'player';
      ALTER TABLE users ADD COLUMN status_text TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN privacy_mode TEXT NOT NULL DEFAULT 'public';

      CREATE TABLE hero_customization (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        hero_id     TEXT NOT NULL,
        config_json TEXT NOT NULL,
        updated_at  INTEGER NOT NULL,
        PRIMARY KEY (user_id, hero_id)
      );

      CREATE TABLE player_inventory (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id     TEXT NOT NULL,
        kind        TEXT NOT NULL,
        quantity    INTEGER NOT NULL DEFAULT 1,
        acquired_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, item_id)
      );

      CREATE TABLE player_loadouts (
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        hero_id      TEXT NOT NULL,
        primary_id   TEXT NOT NULL DEFAULT 'vx9_plasma',
        secondary_id TEXT NOT NULL DEFAULT 'arc_blade_x1',
        gadget_id    TEXT NOT NULL DEFAULT 'emp_matrix',
        armor_mod_id TEXT NOT NULL DEFAULT 'chrono_chestplate',
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY (user_id, hero_id)
      );

      CREATE TABLE daily_mission_progress (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mission_key TEXT NOT NULL,
        reset_day   TEXT NOT NULL,
        progress    INTEGER NOT NULL DEFAULT 0,
        target      INTEGER NOT NULL,
        claimed     INTEGER NOT NULL DEFAULT 0,
        updated_at  INTEGER NOT NULL,
        PRIMARY KEY (user_id, mission_key, reset_day)
      );

      CREATE TABLE battle_pass_progress (
        user_id            INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        season_id          TEXT NOT NULL DEFAULT 's01_forbidden_realms',
        bp_xp              INTEGER NOT NULL DEFAULT 0,
        premium_unlocked   INTEGER NOT NULL DEFAULT 0,
        claimed_tiers_json TEXT NOT NULL DEFAULT '[]',
        updated_at         INTEGER NOT NULL
      );

      CREATE TABLE quiz_attempts (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL,
        attempt_day TEXT NOT NULL,
        correct     INTEGER NOT NULL DEFAULT 0,
        answered_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, question_id, attempt_day)
      );

      CREATE TABLE friendships (
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        friend_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status       TEXT NOT NULL DEFAULT 'pending',
        requester_id INTEGER NOT NULL,
        created_at   INTEGER NOT NULL,
        PRIMARY KEY (user_id, friend_id)
      );
      CREATE INDEX idx_friendships_friend ON friendships(friend_id, status);

      CREATE TABLE player_blocks (
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, blocked_id)
      );

      CREATE TABLE player_reports (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reason      TEXT NOT NULL,
        details     TEXT NOT NULL DEFAULT '',
        status      TEXT NOT NULL DEFAULT 'open',
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at  INTEGER NOT NULL
      );
      CREATE INDEX idx_reports_status ON player_reports(status, created_at DESC);

      CREATE TABLE direct_messages (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body         TEXT NOT NULL,
        created_at   INTEGER NOT NULL,
        read_at      INTEGER
      );
      CREATE INDEX idx_dm_pair ON direct_messages(sender_id, recipient_id, created_at DESC);
      CREATE INDEX idx_dm_recip ON direct_messages(recipient_id, created_at DESC);

      CREATE TABLE guilds (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL UNIQUE,
        tag         TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        leader_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        level       INTEGER NOT NULL DEFAULT 1,
        xp          INTEGER NOT NULL DEFAULT 0,
        invite_code TEXT NOT NULL UNIQUE,
        created_at  INTEGER NOT NULL
      );

      CREATE TABLE guild_members (
        guild_id  INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        user_id   INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        role      TEXT NOT NULL DEFAULT 'member',
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );

      CREATE TABLE guild_messages (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id   INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body       TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_guild_msg ON guild_messages(guild_id, created_at DESC);

      CREATE TABLE hq_layout (
        user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        theme         TEXT NOT NULL DEFAULT 'penthouse_skyline',
        displays_json TEXT NOT NULL DEFAULT '["vector_warden","bulwark_seven","voltgar"]',
        trophies_json TEXT NOT NULL DEFAULT '[]',
        updated_at    INTEGER NOT NULL
      );

      CREATE TABLE creator_maps (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title       TEXT NOT NULL,
        biome       TEXT NOT NULL DEFAULT 'forbidden_ruins',
        description TEXT NOT NULL DEFAULT '',
        map_json    TEXT NOT NULL,
        published   INTEGER NOT NULL DEFAULT 0,
        plays       INTEGER NOT NULL DEFAULT 0,
        likes       INTEGER NOT NULL DEFAULT 0,
        status      TEXT NOT NULL DEFAULT 'draft',
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );
      CREATE INDEX idx_creator_pub ON creator_maps(published, likes DESC);

      CREATE TABLE creator_map_votes (
        map_id     INTEGER NOT NULL REFERENCES creator_maps(id) ON DELETE CASCADE,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (map_id, user_id)
      );

      CREATE TABLE notifications (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind       TEXT NOT NULL,
        title      TEXT NOT NULL,
        body       TEXT NOT NULL,
        read       INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_notif_user ON notifications(user_id, read, created_at DESC);

      CREATE TABLE feature_flags (
        flag_key    TEXT PRIMARY KEY,
        enabled     INTEGER NOT NULL DEFAULT 1,
        description TEXT NOT NULL DEFAULT '',
        updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at  INTEGER NOT NULL
      );

      CREATE TABLE support_tickets (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category    TEXT NOT NULL,
        subject     TEXT NOT NULL,
        message     TEXT NOT NULL,
        status      TEXT NOT NULL DEFAULT 'open',
        admin_reply TEXT,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );
      CREATE INDEX idx_tickets_user ON support_tickets(user_id, created_at DESC);
    `,
  },
  {
    version: 5,
    up: `
      CREATE TABLE products (
        sku         TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        kind        TEXT NOT NULL, -- cosmetic | battle_pass_premium | bundle | subscription
        cosmetic_id TEXT,
        hero_id     TEXT,
        competitive_advantage INTEGER NOT NULL DEFAULT 0 CHECK (competitive_advantage = 0),
        active      INTEGER NOT NULL DEFAULT 1,
        created_at  INTEGER NOT NULL
      );

      CREATE TABLE product_prices (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        sku            TEXT NOT NULL REFERENCES products(sku) ON DELETE CASCADE,
        currency       TEXT NOT NULL, -- INR | USD
        amount_minor   INTEGER NOT NULL CHECK (amount_minor >= 0),
        region         TEXT NOT NULL DEFAULT 'GLOBAL',
        active         INTEGER NOT NULL DEFAULT 1,
        UNIQUE (sku, currency, region)
      );

      CREATE TABLE virtual_currency_wallets (
        user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        currency_kind    TEXT NOT NULL, -- gameplay_credits | premium_shards | event_tokens | creator_earnings
        balance          INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
        updated_at       INTEGER NOT NULL,
        PRIMARY KEY (user_id, currency_kind)
      );

      CREATE TABLE currency_ledger (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        currency_kind   TEXT NOT NULL,
        delta           INTEGER NOT NULL,
        balance_after   INTEGER NOT NULL,
        reason          TEXT NOT NULL,
        ref_id          TEXT,
        created_at      INTEGER NOT NULL
      );
      CREATE INDEX idx_ledger_user ON currency_ledger(user_id, created_at DESC);

      CREATE TABLE payment_transactions (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        tx_uuid          TEXT NOT NULL UNIQUE,
        idempotency_key  TEXT NOT NULL UNIQUE,
        user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sku              TEXT NOT NULL REFERENCES products(sku),
        provider         TEXT NOT NULL DEFAULT 'sandbox', -- sandbox only until live gateway approved
        currency         TEXT NOT NULL,
        amount_minor     INTEGER NOT NULL CHECK (amount_minor >= 0),
        status           TEXT NOT NULL DEFAULT 'pending', -- pending | verified | refunded | failed
        created_at       INTEGER NOT NULL,
        updated_at       INTEGER NOT NULL
      );
      CREATE INDEX idx_tx_user ON payment_transactions(user_id, created_at DESC);

      CREATE TABLE payment_receipts (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        tx_id           INTEGER NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE CASCADE,
        provider_ref    TEXT NOT NULL UNIQUE,
        signature_sha   TEXT NOT NULL,
        payload_json    TEXT NOT NULL,
        verified_at     INTEGER NOT NULL
      );

      CREATE TABLE refunds (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        tx_id           INTEGER NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE CASCADE,
        reason          TEXT NOT NULL,
        amount_minor    INTEGER NOT NULL,
        processed_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE player_entitlements (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sku             TEXT NOT NULL REFERENCES products(sku),
        source_tx_id    INTEGER REFERENCES payment_transactions(id) ON DELETE SET NULL,
        status          TEXT NOT NULL DEFAULT 'active', -- active | revoked | expired
        granted_at      INTEGER NOT NULL,
        revoked_at      INTEGER,
        UNIQUE (user_id, sku)
      );

      CREATE TABLE battle_pass_seasons (
        season_id        TEXT PRIMARY KEY,
        title            TEXT NOT NULL,
        starts_at        INTEGER NOT NULL,
        ends_at          INTEGER NOT NULL,
        xp_per_tier      INTEGER NOT NULL DEFAULT 250,
        active           INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE subscriptions (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        plan_sku        TEXT NOT NULL REFERENCES products(sku),
        status          TEXT NOT NULL DEFAULT 'inactive', -- active | cancelled | expired | inactive
        provider        TEXT NOT NULL DEFAULT 'sandbox',
        expires_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL
      );

      CREATE TABLE ad_impressions (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
        placement       TEXT NOT NULL,
        network         TEXT NOT NULL DEFAULT 'unconfigured',
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE ad_reward_claims (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        impression_id   INTEGER NOT NULL UNIQUE REFERENCES ad_impressions(id) ON DELETE CASCADE,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reward_credits  INTEGER NOT NULL DEFAULT 0,
        claimed_at      INTEGER NOT NULL
      );

      CREATE TABLE creator_accounts (
        user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        status          TEXT NOT NULL DEFAULT 'applicant', -- applicant | approved | suspended
        payout_eligible INTEGER NOT NULL DEFAULT 0 CHECK (payout_eligible IN (0, 1)),
        tax_country     TEXT NOT NULL DEFAULT 'IN',
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE creator_content (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        author_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        map_id          INTEGER REFERENCES creator_maps(id) ON DELETE SET NULL,
        title           TEXT NOT NULL,
        moderation_state TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
        originality_sha TEXT NOT NULL,
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE creator_sales (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        content_id      INTEGER NOT NULL REFERENCES creator_content(id) ON DELETE CASCADE,
        buyer_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tx_id           INTEGER REFERENCES payment_transactions(id) ON DELETE SET NULL,
        gross_minor     INTEGER NOT NULL DEFAULT 0,
        creator_share_minor INTEGER NOT NULL DEFAULT 0,
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE creator_payouts (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        creator_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount_minor    INTEGER NOT NULL,
        status          TEXT NOT NULL DEFAULT 'deferred_legal', -- deferred_legal | pending | paid | rejected
        note            TEXT NOT NULL DEFAULT 'Payouts disabled until legal & payment KYC operational',
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE sponsorship_campaigns (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        sponsor_name    TEXT NOT NULL,
        campaign_title  TEXT NOT NULL,
        biome_id        TEXT,
        status          TEXT NOT NULL DEFAULT 'draft',
        starts_at       INTEGER NOT NULL,
        ends_at         INTEGER NOT NULL
      );

      CREATE TABLE admin_audit_logs (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        role            TEXT NOT NULL,
        action          TEXT NOT NULL,
        target_ref      TEXT NOT NULL DEFAULT '',
        meta_json       TEXT NOT NULL DEFAULT '{}',
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE analytics_events (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
        event_name      TEXT NOT NULL,
        meta_json       TEXT NOT NULL DEFAULT '{}',
        created_at      INTEGER NOT NULL
      );
      CREATE INDEX idx_analytics_name ON analytics_events(event_name, created_at DESC);
    `,
  },
  {
    version: 6,
    name: 'guest_accounts_companion_pets_redeem_codes',
    up: `
      ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE player_progress ADD COLUMN equipped_pet TEXT;

      CREATE TABLE player_pets (
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        pet_id          TEXT NOT NULL,
        unlocked_at     INTEGER NOT NULL,
        PRIMARY KEY (user_id, pet_id)
      );

      CREATE TABLE redeem_codes (
        code            TEXT PRIMARY KEY,
        reward_credits  INTEGER NOT NULL DEFAULT 0,
        reward_tokens   INTEGER NOT NULL DEFAULT 0,
        reward_pet_id   TEXT,
        max_uses        INTEGER NOT NULL DEFAULT 100000,
        used_count      INTEGER NOT NULL DEFAULT 0,
        active          INTEGER NOT NULL DEFAULT 1,
        description     TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE redeem_claims (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        code            TEXT NOT NULL REFERENCES redeem_codes(code) ON DELETE CASCADE,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        claimed_at      INTEGER NOT NULL,
        UNIQUE (code, user_id)
      );

      INSERT OR IGNORE INTO redeem_codes (code, reward_credits, reward_tokens, reward_pet_id, description)
      VALUES
        ('HEROES2026', 500, 0, NULL, 'Launch Welcome Supply Drop (+500 CR)'),
        ('SOVEREIGN100', 250, 100, NULL, 'Sovereign Tribute Bundle (+250 CR, +100 TKN)'),
        ('CYBERDRONE', 150, 50, 'emerald_wisp', 'Companion Gift (+150 CR, +50 TKN, Sylph Bio-Drone)');
    `,
  },
  {
    version: 7,
    name: 'internal_os_flags_config_mail_telemetry',
    up: `
      ALTER TABLE users ADD COLUMN ban_expires_at INTEGER;

      CREATE TABLE remote_config (
        key             TEXT PRIMARY KEY,
        value_json      TEXT NOT NULL,
        description     TEXT NOT NULL DEFAULT '',
        updated_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at      INTEGER NOT NULL
      );

      ALTER TABLE feature_flags ADD COLUMN rollout_pct INTEGER NOT NULL DEFAULT 100;
      ALTER TABLE feature_flags ADD COLUMN region TEXT NOT NULL DEFAULT 'global';
      ALTER TABLE feature_flags ADD COLUMN kill_switched INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE player_mail (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title           TEXT NOT NULL,
        body            TEXT NOT NULL,
        reward_credits  INTEGER NOT NULL DEFAULT 0,
        reward_tokens   INTEGER NOT NULL DEFAULT 0,
        reward_pet_id   TEXT,
        sender_name     TEXT NOT NULL DEFAULT 'SYSTEM',
        expires_at      INTEGER,
        claimed_at      INTEGER,
        created_at      INTEGER NOT NULL
      );
      CREATE INDEX idx_mail_user ON player_mail(user_id, created_at DESC);

      CREATE TABLE announcements (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        title           TEXT NOT NULL,
        body            TEXT NOT NULL,
        severity        TEXT NOT NULL DEFAULT 'info', -- info | warn | critical
        active          INTEGER NOT NULL DEFAULT 1,
        starts_at       INTEGER NOT NULL,
        ends_at         INTEGER,
        created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at      INTEGER NOT NULL
      );

      CREATE TABLE client_telemetry (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
        event_kind      TEXT NOT NULL,
        app_version     TEXT NOT NULL DEFAULT '0.1.0',
        payload_json    TEXT NOT NULL DEFAULT '{}',
        created_at      INTEGER NOT NULL
      );
      CREATE INDEX idx_client_telemetry_kind ON client_telemetry(event_kind, created_at DESC);

      INSERT OR IGNORE INTO remote_config (key, value_json, description, updated_at) VALUES
        ('min_client_version', '"0.1.0"', 'Minimum compatible client semver', 0),
        ('maintenance_mode', 'false', 'Global maintenance gate', 0),
        ('zone_shrink_dps', '24', 'Base Void Storm tick DPS', 0),
        ('cover_cooldown_sec', '14', 'Aegis tactical cover wall cooldown', 0);

      INSERT OR IGNORE INTO feature_flags (flag_key, enabled, rollout_pct, region, kill_switched, description, updated_at) VALUES
        ('battle_royale_enabled', 1, 100, 'global', 0, 'Allow Battle Royale matchmaking & rooms', 0),
        ('forbidden_realm_enabled', 1, 100, 'global', 0, 'Allow Forbidden Realm expeditions', 0),
        ('creator_studio_enabled', 1, 100, 'global', 0, 'Allow Creator Studio publishing', 0),
        ('redeem_codes_enabled', 1, 100, 'global', 0, 'Allow promo code redemption', 0),
        ('guest_play_enabled', 1, 100, 'global', 0, 'Allow instant guest account creation', 0);
    `,
  },
  {
    version: 8,
    name: 'performance_audit_and_session_indexes',
    up: `
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_last_seen ON sessions(last_seen);
      CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_logs(actor_user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_redeem_claims_user ON redeem_claims(user_id);
    `,
  },
];

/* ------------------------------------------------------------------ */
/* CONNECTION + MIGRATOR                                               */
/* ------------------------------------------------------------------ */

export function openDatabase(file = DB_PATH) {
  if (file && file !== ':memory:' && !String(file).startsWith('file:')) {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  const db = new NativeDatabase(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -16000');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  const current = db.pragma('user_version', { simple: true });
  for (const m of MIGRATIONS) {
    if (m.version > current) {
      db.transaction(() => {
        db.exec(m.up);
        db.pragma(`user_version = ${m.version}`);
      })();
      console.log(`[db] migrated to v${m.version}`);
    }
  }
  return db;
}

/* ------------------------------------------------------------------ */
/* PASSWORD HASHING                                                    */
/* ------------------------------------------------------------------ */

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString('hex');
  return { hash, salt };
}

export function hashPasswordAsync(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (err, derived) => {
      if (err) return reject(err);
      resolve({ hash: derived.toString('hex'), salt });
    });
  });
}

export function verifyPassword(password, hash, salt) {
  const candidate = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== candidate.length) return false;
  return crypto.timingSafeEqual(expected, candidate);
}

export function verifyPasswordAsync(password, hash, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (err, candidate) => {
      if (err) return reject(err);
      const expected = Buffer.from(hash, 'hex');
      if (expected.length !== candidate.length) return resolve(false);
      resolve(crypto.timingSafeEqual(expected, candidate));
    });
  });
}

export function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

export default {
  openDatabase, hashPassword, hashPasswordAsync, verifyPassword, verifyPasswordAsync,
  sha256, nowSec, DB_PATH,
};
