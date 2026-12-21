# Database — schema, migrations, and PostgreSQL path

Engine: **SQLite** (`better-sqlite3`), WAL mode, foreign keys ON, 5 s busy timeout.

SQLite was chosen for the slice because it requires no external service, ships as a
single file, and supports the transactions this game needs. The schema below is written
to port to PostgreSQL without structural change — every type used has a direct PG
equivalent (see §4).

---

## 1. Entity relationships

```
users ──1:1── player_progress
  │
  ├──1:N── sessions ──────────── (opaque token, stored as SHA-256 hash)
  ├──1:N── hero_progress ─────── (PK: user_id + hero_id)
  ├──1:N── mission_records ───── (PK: user_id + mission_id)
  ├──1:N── achievements ──────── (PK: user_id + achievement_id)
  ├──1:N── match_history
  └──1:N── audit_log
```

No cross-user references yet (no friends/guilds in the slice); those tables are listed as
planned in `docs/STATUS.md`.

---

## 2. Schema (migration v1)

```sql
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  username_lc   TEXT NOT NULL UNIQUE,        -- case-insensitive uniqueness
  display_name  TEXT NOT NULL,
  email         TEXT UNIQUE,
  password_hash TEXT NOT NULL,               -- scrypt hex, never plaintext
  password_salt TEXT NOT NULL,               -- 16 random bytes, hex
  created_at    INTEGER NOT NULL,            -- unix seconds
  last_login    INTEGER,
  banned        INTEGER NOT NULL DEFAULT 0,
  ban_reason    TEXT
);

CREATE TABLE sessions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,           -- SHA-256 of the bearer token
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE player_progress (
  user_id            INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level              INTEGER NOT NULL DEFAULT 1,
  xp                 INTEGER NOT NULL DEFAULT 0,
  total_xp           INTEGER NOT NULL DEFAULT 0,
  credits            INTEGER NOT NULL DEFAULT 0,
  missions_completed INTEGER NOT NULL DEFAULT 0,
  boss_kills         INTEGER NOT NULL DEFAULT 0,
  enemies_defeated   INTEGER NOT NULL DEFAULT 0,
  deaths             INTEGER NOT NULL DEFAULT 0,
  playtime_seconds   INTEGER NOT NULL DEFAULT 0,
  updated_at         INTEGER NOT NULL
);

CREATE TABLE hero_progress (
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hero_id           TEXT NOT NULL,
  level             INTEGER NOT NULL DEFAULT 1,
  xp                INTEGER NOT NULL DEFAULT 0,
  unlocked          INTEGER NOT NULL DEFAULT 1,
  skill_points      INTEGER NOT NULL DEFAULT 0,
  unlocked_skills   TEXT NOT NULL DEFAULT '[]',  -- JSON array of skill ids
  active_skills     TEXT NOT NULL DEFAULT '[]',  -- JSON array (loadout)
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
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mission_id  TEXT NOT NULL,
  mode        TEXT NOT NULL,
  result      TEXT NOT NULL,          -- victory | defeat
  duration_ms INTEGER NOT NULL,
  squad_size  INTEGER NOT NULL,
  stats_json  TEXT NOT NULL,          -- per-player combat stats snapshot
  xp_awarded  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_match_user ON match_history(user_id, created_at DESC);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER,
  action     TEXT NOT NULL,           -- account.register, account.login,
                                       -- skill.unlock, match.result
  meta_json  TEXT,
  created_at INTEGER NOT NULL
);
```

---

## 3. Migration system

Migrations are an ordered array in `server/db.js`:

```js
const MIGRATIONS = [ { version: 1, up: `...sql...` } ];
```

`openDatabase()` reads `PRAGMA user_version`, then applies every migration with a higher
version inside a transaction, setting `user_version` at the end. This is idempotent and
safe to run on every boot. To add a migration, append `{ version: 2, up: '...' }` — never
edit a shipped migration.

---

## 4. PostgreSQL porting notes

| SQLite (used) | PostgreSQL |
|---|---|
| `INTEGER PRIMARY KEY AUTOINCREMENT` | `GENERATED ALWAYS AS IDENTITY PRIMARY KEY` |
| `INTEGER` for booleans (`banned`, `unlocked`) | `BOOLEAN` |
| `TEXT` for JSON | `JSONB` (enables indexed queries) |
| `INTEGER` unix seconds | `TIMESTAMPTZ` (`to_timestamp()`) |
| `better-sqlite3` sync API | `pg` pool, `await`/transactions |
| `PRAGMA user_version` | a `schema_migrations(version, applied_at)` table |
| `INSERT OR IGNORE` | `ON CONFLICT DO NOTHING` |

Recommended additions when moving to a real population:

```sql
-- hot path: session lookups
CREATE INDEX CONCURRENTLY idx_sessions_expiry ON sessions(expires_at);
-- leaderboard without a full scan
CREATE INDEX CONCURRENTLY idx_progress_total_xp ON player_progress(total_xp DESC);
-- analytics
CREATE TABLE match_events (id BIGSERIAL PRIMARY KEY, match_id BIGINT,
  event_type TEXT, payload JSONB, created_at TIMESTAMPTZ DEFAULT now());
```

---

## 5. Data integrity rules enforced in code

* **XP/credits/rewards** are written only by `Accounts.recordMatchResult()`, inside one
  transaction, using values computed from the authoritative simulation.
* **Mission results are idempotent**: `endMission` refuses to run once the room state has
  left `running`, so a result cannot be recorded twice. Verified by test.
* **Achievements are deduped** by primary key before granting their XP bonus.
* **Skill unlocks** are validated (owned hero, known node, not already unlocked, enough
  points) inside a transaction and written to `audit_log`.
* **Level-ups** grant skill points to *all* owned heroes and unlock heroes whose
  `unlockLevel` is now reached — done inside the same transaction as the XP write.
* **Passwords** are never stored or logged in plaintext; only the scrypt hash + salt.
* **Session tokens** are never stored; only their SHA-256 hash.

---

## 6. Backup & retention (production guidance, not implemented in the slice)

* SQLite: `sqlite3 file.db ".backup 'backup.db'"` on a schedule; WAL makes hot backups safe.
* PostgreSQL: `pg_dump` nightly + PITR via WAL archiving.
* Retention: `audit_log` 180 days; `match_history` 1 year; expired `sessions` purged daily.
* Not implemented here: automated backups, replay/event tables, PII export/delete
  workflows. See `docs/STATUS.md`.
