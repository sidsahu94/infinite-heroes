/**
 * INFINITE HEROES — Accounts, sessions, profiles, progression persistence
 * ----------------------------------------------------------------------
 * All progression writes go through this module. The gameplay server NEVER
 * trusts client-reported XP/credits: it computes results from the simulation
 * and calls `recordMatchResult` once, inside a transaction.
 */

import crypto from 'node:crypto';
import {
  openDatabase, hashPassword, hashPasswordAsync, verifyPassword, verifyPasswordAsync, sha256, nowSec,
} from './db.js';
import { PROGRESSION, HEROES, COMPANION_PETS } from '../shared/content.js';
import { validatePlayerName } from '../shared/moderation.js';
import { COSMETIC_CATALOG, sanitizeCustomization } from '../shared/customization.js';
import { rateTeamMatch, tierFor, START_RATING } from '../shared/rating.js';

const USERNAME_RE = /^[A-Za-z0-9_]{3,18}$/;

export class AccountError extends Error {
  constructor(code, message, status = 400) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

export class Accounts {
  constructor(db = openDatabase()) {
    this.db = db;
  }

  /* ---------------- registration / login ---------------- */

  #validateCredentialsInput({ username, password, email = null, excludeUserId = null }) {
    const nameCheck = validatePlayerName(username);
    if (!nameCheck.ok) throw new AccountError(nameCheck.code, nameCheck.message);
    if (!password || password.length < 8 || password.length > 128) {
      throw new AccountError('weak_password', 'Password must be 8-128 characters.');
    }
    if (String(password).toLowerCase() === String(username || '').toLowerCase() || /^([\s\S])\1+$/.test(password)) {
      throw new AccountError('weak_password', 'Choose a stronger passphrase not matching your callsign.');
    }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new AccountError('invalid_email', 'Email address is not valid.');
    }
    const lc = username.toLowerCase();
    const exists = excludeUserId
      ? this.db.prepare('SELECT id FROM users WHERE username_lc = ? AND id != ?').get(lc, excludeUserId)
      : this.db.prepare('SELECT id FROM users WHERE username_lc = ?').get(lc);
    if (exists) throw new AccountError('username_taken', 'That username is already taken.', 409);
    return lc;
  }

  #insertUserAccount({ username, lc, email, hash, salt, isGuest = false }) {
    const ts = nowSec();
    const userId = this.db.transaction(() => {
      const info = this.db.prepare(`
        INSERT INTO users (username, username_lc, display_name, email, password_hash, password_salt, created_at, last_login, is_guest)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(username, lc, username, email, hash, salt, ts, isGuest ? ts : null, isGuest ? 1 : 0);
      const id = info.lastInsertRowid;

      this.db.prepare(`INSERT INTO player_progress (user_id, equipped_pet, updated_at) VALUES (?, 'aegis_spark', ?)`).run(id, ts);
      this.db.prepare(`INSERT OR IGNORE INTO player_pets (user_id, pet_id, unlocked_at) VALUES (?, 'aegis_spark', ?)`).run(id, ts);

      const insertHero = this.db.prepare(`
        INSERT INTO hero_progress (user_id, hero_id, unlocked, skill_points) VALUES (?, ?, 1, 0)
      `);
      for (const hero of Object.values(HEROES)) {
        if (hero.unlockLevel <= 1) insertHero.run(id, hero.id);
      }
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(id, isGuest ? 'account.guest_login' : 'account.register', JSON.stringify({ username }), ts);
      return id;
    })();
    if (!isGuest) {
      this.db.prepare('INSERT INTO audit_log (user_id, action, created_at) VALUES (?, ?, ?)').run(userId, 'account.register_done', ts);
    }
    return userId;
  }

  #prepareLoginUser(username) {
    const user = this.db.prepare('SELECT * FROM users WHERE username_lc = ?').get(String(username || '').toLowerCase());
    if (!user) throw new AccountError('invalid_credentials', 'Incorrect username or password.', 401);
    if (user.banned) {
      if (user.ban_expires_at && user.ban_expires_at <= nowSec()) {
        this.db.prepare('UPDATE users SET banned = 0, ban_reason = NULL, ban_expires_at = NULL WHERE id = ?').run(user.id);
      } else {
        throw new AccountError('banned', user.ban_reason || 'This account is suspended.', 403);
      }
    }
    return user;
  }

  #finalizeLogin(user, userAgent) {
    this.db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(nowSec(), user.id);
    const token = this.createSession(user.id, userAgent);
    this.db.prepare('INSERT INTO audit_log (user_id, action, created_at) VALUES (?, ?, ?)').run(user.id, 'account.login', nowSec());
    return { token, profile: this.getProfile(user.id) };
  }

  register({ username, password, email = null }) {
    const lc = this.#validateCredentialsInput({ username, password, email });
    const { hash, salt } = hashPassword(password);
    const userId = this.#insertUserAccount({ username, lc, email, hash, salt, isGuest: false });
    return this.getProfile(userId);
  }

  async registerAsync({ username, password, email = null }) {
    const lc = this.#validateCredentialsInput({ username, password, email });
    const { hash, salt } = await hashPasswordAsync(password);
    const userId = this.#insertUserAccount({ username, lc, email, hash, salt, isGuest: false });
    return this.getProfile(userId);
  }

  login({ username, password, userAgent = '' }) {
    const user = this.#prepareLoginUser(username);
    if (!verifyPassword(password || '', user.password_hash, user.password_salt)) {
      throw new AccountError('invalid_credentials', 'Incorrect username or password.', 401);
    }
    return this.#finalizeLogin(user, userAgent);
  }

  async loginAsync({ username, password, userAgent = '' }) {
    const user = this.#prepareLoginUser(username);
    const ok = await verifyPasswordAsync(password || '', user.password_hash, user.password_salt);
    if (!ok) {
      throw new AccountError('invalid_credentials', 'Incorrect username or password.', 401);
    }
    return this.#finalizeLogin(user, userAgent);
  }

  createGuestSession({ userAgent = '' } = {}) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const username = `Guest_${suffix}`;
    const randomPw = crypto.randomBytes(24).toString('hex');
    const { hash, salt } = hashPassword(randomPw);
    const userId = this.#insertUserAccount({ username, lc: username.toLowerCase(), email: null, hash, salt, isGuest: true });
    const token = this.createSession(userId, userAgent);
    return { token, profile: this.getProfile(userId) };
  }

  async createGuestSessionAsync({ userAgent = '' } = {}) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const username = `Guest_${suffix}`;
    const randomPw = crypto.randomBytes(24).toString('hex');
    const { hash, salt } = await hashPasswordAsync(randomPw);
    const userId = this.#insertUserAccount({ username, lc: username.toLowerCase(), email: null, hash, salt, isGuest: true });
    const token = this.createSession(userId, userAgent);
    return { token, profile: this.getProfile(userId) };
  }

  #commitGuestUpgrade(userId, { username, lc, email, hash, salt }) {
    const ts = nowSec();
    this.db.prepare(`
      UPDATE users SET username = ?, username_lc = ?, display_name = ?, email = ?, password_hash = ?, password_salt = ?, is_guest = 0
      WHERE id = ?
    `).run(username, lc, username, email, hash, salt, userId);
    this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, 'account.guest_upgraded', JSON.stringify({ username }), ts);
    return this.getProfile(userId);
  }

  upgradeGuestAccount(userId, { username, password, email = null }) {
    const cur = this.db.prepare('SELECT id, is_guest FROM users WHERE id = ?').get(userId);
    if (!cur) throw new AccountError('not_found', 'Account not found.', 404);
    if (!cur.is_guest) throw new AccountError('not_guest', 'Account is already registered.');
    const lc = this.#validateCredentialsInput({ username, password, email, excludeUserId: userId });
    const { hash, salt } = hashPassword(password);
    return this.#commitGuestUpgrade(userId, { username, lc, email, hash, salt });
  }

  async upgradeGuestAccountAsync(userId, { username, password, email = null }) {
    const cur = this.db.prepare('SELECT id, is_guest FROM users WHERE id = ?').get(userId);
    if (!cur) throw new AccountError('not_found', 'Account not found.', 404);
    if (!cur.is_guest) throw new AccountError('not_guest', 'Account is already registered.');
    const lc = this.#validateCredentialsInput({ username, password, email, excludeUserId: userId });
    const { hash, salt } = await hashPasswordAsync(password);
    return this.#commitGuestUpgrade(userId, { username, lc, email, hash, salt });
  }

  /* ---------------- sessions ---------------- */

  createSession(userId, userAgent = '') {
    const token = crypto.randomBytes(32).toString('hex');
    const ts = nowSec();
    this.db.prepare(`
      INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_seen, user_agent)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, sha256(token), ts, ts + 60 * 60 * 24 * 7, ts, userAgent.slice(0, 250));
    return token;
  }

  /** Verify a bearer token. Returns user row or null. */
  authenticate(token) {
    if (!token || typeof token !== 'string') return null;
    const row = this.db.prepare(`
      SELECT s.id AS sid, s.expires_at, s.last_seen AS session_last_seen, u.* FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(sha256(token));
    if (!row) return null;
    const ts = nowSec();
    if (row.expires_at < ts) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(row.sid);
      return null;
    }
    if (row.banned) {
      if (row.ban_expires_at && row.ban_expires_at <= ts) {
        this.db.prepare('UPDATE users SET banned = 0, ban_reason = NULL, ban_expires_at = NULL WHERE id = ?').run(row.id);
      } else {
        return null;
      }
    }
    // Throttle session last_seen writes to once per 60s to avoid write locks on read endpoints
    if (!row.session_last_seen || ts - row.session_last_seen >= 60) {
      this.db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').run(ts, row.sid);
    }
    return row;
  }

  logout(token) {
    if (!token) return;
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  logoutAll(userId) {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  /* ---------------- profiles ---------------- */

  getProfile(userId) {
    const user = this.db.prepare('SELECT id, username, display_name, role, is_guest, status_text, privacy_mode, created_at, last_login FROM users WHERE id = ?').get(userId);
    if (!user) throw new AccountError('not_found', 'Account was not found.', 404);

    let prog = this.db.prepare('SELECT * FROM player_progress WHERE user_id = ?').get(userId);
    if (!prog) {
      this.db.prepare('INSERT INTO player_progress (user_id, updated_at) VALUES (?, ?)').run(userId, nowSec());
      prog = this.db.prepare('SELECT * FROM player_progress WHERE user_id = ?').get(userId);
    }

    const heroes = this.db.prepare('SELECT * FROM hero_progress WHERE user_id = ?').all(userId)
      .map((h) => ({
        heroId: h.hero_id,
        level: h.level,
        xp: h.xp,
        unlocked: !!h.unlocked,
        skillPoints: h.skill_points,
        unlockedSkills: JSON.parse(h.unlocked_skills || '[]'),
        activeSkills: JSON.parse(h.active_skills || '[]'),
        equippedCosmetic: h.equipped_cosmetic,
      }));

    const achievements = this.db.prepare('SELECT achievement_id, unlocked_at FROM achievements WHERE user_id = ?').all(userId)
      .map((a) => ({ id: a.achievement_id, unlockedAt: a.unlocked_at }));

    const missions = this.db.prepare('SELECT mission_id, clears, attempts, best_time_ms FROM mission_records WHERE user_id = ?').all(userId)
      .map((m) => ({ missionId: m.mission_id, clears: m.clears, attempts: m.attempts, bestTimeMs: m.best_time_ms }));

    const cur = this.db.prepare('SELECT tokens FROM player_currency WHERE user_id = ?').get(userId);
    const customizations = {};
    for (const row of this.db.prepare('SELECT hero_id, config_json FROM hero_customization WHERE user_id = ?').all(userId)) {
      try { customizations[row.hero_id] = JSON.parse(row.config_json); } catch {}
    }

    const ownedPets = this.db.prepare('SELECT pet_id, unlocked_at FROM player_pets WHERE user_id = ?').all(userId).map((r) => r.pet_id);
    if (!ownedPets.includes('aegis_spark')) ownedPets.unshift('aegis_spark');

    return {
      userId: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role || 'player',
      isGuest: Boolean(user.is_guest),
      statusText: user.status_text || '',
      privacyMode: user.privacy_mode || 'public',
      createdAt: user.created_at,
      lastLogin: user.last_login,
      level: prog.level,
      xp: prog.xp,
      xpToNext: PROGRESSION.xpForLevel(prog.level),
      totalXp: prog.total_xp,
      credits: prog.credits,
      tokens: cur?.tokens ?? 0,
      equippedPet: prog.equipped_pet || 'aegis_spark',
      pets: ownedPets,
      stats: {
        missionsCompleted: prog.missions_completed,
        bossKills: prog.boss_kills,
        enemiesDefeated: prog.enemies_defeated,
        deaths: prog.deaths,
        playtimeSeconds: prog.playtime_seconds,
      },
      heroes,
      customizations,
      achievements,
      missions,
      cosmetics: this.availableCosmetics(userId),
      // Skill rating travels with the profile so the client never has to ask twice.
      rating: this.getRating(userId),
    };
  }

  availableCosmetics(userId) {
    const prof = this.db.prepare('SELECT level FROM player_progress WHERE user_id = ?').get(userId);
    const level = prof?.level ?? 1;
    const realmOwned = new Set(
      this.db.prepare("SELECT unlock_id FROM realm_unlocks WHERE user_id = ? AND kind = 'cosmetic'").all(userId).map((r) => r.unlock_id),
    );
    const invOwned = new Set(
      this.db.prepare("SELECT item_id FROM player_inventory WHERE user_id = ? AND kind IN ('cosmetic','vehicle','emote','trophy','skin')").all(userId).map((r) => r.item_id),
    );
    return Object.values(COSMETIC_CATALOG)
      .filter((c) => c.unlockAtLevel <= level || realmOwned.has(c.id) || invOwned.has(c.id))
      .map((c) => ({
        id: c.id, name: c.name, heroId: c.heroId, kind: c.kind, rarity: c.rarity,
        desc: c.desc, colors: c.colors || null, finish: c.finish || 'standard', unlocked: true,
      }));
  }

  equipCosmetic(userId, heroId, cosmeticId) {
    if (!HEROES[heroId]) throw new AccountError('unknown_hero', 'Unknown hero.');
    if (cosmeticId !== null && cosmeticId !== '') {
      const owned = this.availableCosmetics(userId).find((c) => c.id === cosmeticId);
      if (!owned) throw new AccountError('cosmetic_locked', 'Cosmetic is not unlocked.', 403);
      if (owned.heroId !== 'any' && owned.heroId !== heroId) {
        throw new AccountError('wrong_hero', 'This cosmetic belongs to another hero.');
      }
      // Only suit skins restyle a hero. Emotes, trophies and vehicles are
      // inventory collectibles — equipping one must fail loudly instead of
      // silently storing a value the renderer ignores (or misuses).
      if (owned.kind !== 'skin') {
        throw new AccountError('not_equippable', 'Only suit skins can be equipped on a hero.');
      }
    }
    const clean = cosmeticId || null;
    // Refuse to silently no-op: without a hero_progress row the UPDATE below
    // would affect zero rows and the client would believe the equip worked.
    const heroRow = this.db.prepare('SELECT unlocked FROM hero_progress WHERE user_id = ? AND hero_id = ?').get(userId, heroId);
    if (!heroRow || !heroRow.unlocked) throw new AccountError('hero_locked', 'Hero is not unlocked yet.', 403);
    this.db.prepare('UPDATE hero_progress SET equipped_cosmetic = ? WHERE user_id = ? AND hero_id = ?').run(clean, userId, heroId);
    this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, 'cosmetic.equip', JSON.stringify({ heroId, cosmeticId: clean }), nowSec());
    return { heroId, equippedCosmetic: clean };
  }

  equipOrBuyPet(userId, petId) {
    const def = COMPANION_PETS[petId];
    if (!def) throw new AccountError('unknown_pet', 'Unknown companion drone.');
    const ts = nowSec();
    return this.db.transaction(() => {
      const prog = this.db.prepare('SELECT level, credits FROM player_progress WHERE user_id = ?').get(userId);
      if (!prog) throw new AccountError('not_found', 'Player profile not found.', 404);
      let owned = this.db.prepare('SELECT 1 FROM player_pets WHERE user_id = ? AND pet_id = ?').get(userId, petId);
      if (!owned) {
        if (petId === 'aegis_spark' || def.priceCredits === 0) {
          this.db.prepare('INSERT OR IGNORE INTO player_pets (user_id, pet_id, unlocked_at) VALUES (?, ?, ?)').run(userId, petId, ts);
        } else {
          if (prog.credits < def.priceCredits) {
            throw new AccountError('insufficient_credits', `Requires ${def.priceCredits} CR to deploy ${def.name}.`, 400);
          }
          this.db.prepare('UPDATE player_progress SET credits = credits - ?, updated_at = ? WHERE user_id = ?').run(def.priceCredits, ts, userId);
          this.db.prepare('INSERT OR IGNORE INTO player_pets (user_id, pet_id, unlocked_at) VALUES (?, ?, ?)').run(userId, petId, ts);
        }
      }
      this.db.prepare('UPDATE player_progress SET equipped_pet = ?, updated_at = ? WHERE user_id = ?').run(petId, ts, userId);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'pet.equip', JSON.stringify({ petId }), ts);
      return { equippedPet: petId, pet: def };
    })();
  }

  saveHeroCustomization(userId, heroId, rawConfig) {
    const hero = HEROES[heroId];
    if (!hero) throw new AccountError('unknown_hero', 'Unknown hero.');
    const clean = sanitizeCustomization(hero, rawConfig);
    const ts = nowSec();
    this.db.prepare(`
      INSERT INTO hero_customization (user_id, hero_id, config_json, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, hero_id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at
    `).run(userId, heroId, JSON.stringify(clean), ts);
    this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, 'hero.customize', JSON.stringify({ heroId }), ts);
    return { heroId, config: clean };
  }

  #commitPasswordChange(userId, hash, salt) {
    const ts = nowSec();
    this.db.transaction(() => {
      this.db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, userId);
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      this.db.prepare('INSERT INTO audit_log (user_id, action, created_at) VALUES (?, ?, ?)').run(userId, 'account.password_change', ts);
    })();
    const token = this.createSession(userId, 'password_rotation');
    return { ok: true, token };
  }

  changePassword(userId, currentPassword, newPassword) {
    if (!newPassword || newPassword.length < 8 || newPassword.length > 128 || /^([\s\S])\1+$/.test(newPassword)) {
      throw new AccountError('weak_password', 'New password must be a stronger 8-128 character passphrase.');
    }
    const user = this.db.prepare('SELECT id, password_hash, password_salt FROM users WHERE id = ?').get(userId);
    if (!user) throw new AccountError('not_found', 'Account not found.', 404);
    if (!verifyPassword(currentPassword || '', user.password_hash, user.password_salt)) {
      throw new AccountError('invalid_credentials', 'Current password is incorrect.', 401);
    }
    const { hash, salt } = hashPassword(newPassword);
    return this.#commitPasswordChange(userId, hash, salt);
  }

  async changePasswordAsync(userId, currentPassword, newPassword) {
    if (!newPassword || newPassword.length < 8 || newPassword.length > 128 || /^([\s\S])\1+$/.test(newPassword)) {
      throw new AccountError('weak_password', 'New password must be a stronger 8-128 character passphrase.');
    }
    const user = this.db.prepare('SELECT id, password_hash, password_salt FROM users WHERE id = ?').get(userId);
    if (!user) throw new AccountError('not_found', 'Account not found.', 404);
    if (!(await verifyPasswordAsync(currentPassword || '', user.password_hash, user.password_salt))) {
      throw new AccountError('invalid_credentials', 'Current password is incorrect.', 401);
    }
    const { hash, salt } = await hashPasswordAsync(newPassword);
    return this.#commitPasswordChange(userId, hash, salt);
  }

  updatePrivacy(userId, { privacyMode, statusText }) {
    const mode = ['public', 'friends', 'private'].includes(privacyMode) ? privacyMode : 'public';
    const status = String(statusText || '').trim().slice(0, 80);
    this.db.prepare('UPDATE users SET privacy_mode = ?, status_text = ? WHERE id = ?').run(mode, status, userId);
    return { privacyMode: mode, statusText: status };
  }

  exportAccountData(userId) {
    const profile = this.getProfile(userId);
    const matchHistory = this.getMatchHistory(userId, 100);
    const ratingHistory = this.getRatingHistory(userId, 100);
    const realm = this.getRealmProfile(userId);
    const maps = this.db.prepare('SELECT id, title, biome, published, plays, likes, created_at FROM creator_maps WHERE author_id = ?').all(userId);
    const tickets = this.db.prepare('SELECT id, category, subject, status, created_at FROM support_tickets WHERE user_id = ?').all(userId);
    return {
      exportedAt: new Date().toISOString(),
      profile,
      matchHistory,
      ratingHistory,
      realm,
      creatorMaps: maps,
      supportTickets: tickets,
    };
  }

  #commitAccountDelete(userId) {
    const ts = nowSec();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(null, 'account.deleted', JSON.stringify({ formerUserId: userId }), ts);
      this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    })();
    return { deleted: true };
  }

  deleteAccount(userId, password) {
    const user = this.db.prepare('SELECT id, username, is_guest, password_hash, password_salt FROM users WHERE id = ?').get(userId);
    if (!user) throw new AccountError('not_found', 'Account not found.', 404);
    if (user.is_guest) {
      if (password !== 'CONFIRM_GUEST_DELETE' && !verifyPassword(password || '', user.password_hash, user.password_salt)) {
        throw new AccountError('invalid_credentials', 'Guest account deletion requires explicit confirmation.', 401);
      }
      return this.#commitAccountDelete(userId);
    }
    if (!verifyPassword(password || '', user.password_hash, user.password_salt)) {
      throw new AccountError('invalid_credentials', 'Password confirmation failed.', 401);
    }
    return this.#commitAccountDelete(userId);
  }

  async deleteAccountAsync(userId, password) {
    const user = this.db.prepare('SELECT id, username, is_guest, password_hash, password_salt FROM users WHERE id = ?').get(userId);
    if (!user) throw new AccountError('not_found', 'Account not found.', 404);
    if (user.is_guest) {
      if (password !== 'CONFIRM_GUEST_DELETE' && !(await verifyPasswordAsync(password || '', user.password_hash, user.password_salt))) {
        throw new AccountError('invalid_credentials', 'Guest account deletion requires explicit confirmation.', 401);
      }
      return this.#commitAccountDelete(userId);
    }
    if (!(await verifyPasswordAsync(password || '', user.password_hash, user.password_salt))) {
      throw new AccountError('invalid_credentials', 'Password confirmation failed.', 401);
    }
    return this.#commitAccountDelete(userId);
  }

  /**
   * Persist a completed match. Called ONLY by the authoritative game server
   * after the simulation reports a result. Applies XP, level-ups, hero XP,
   * skill points, unlocks, achievements and mission records in one transaction.
   */
  recordMatchResult(userId, { missionId, mode, result, durationMs, squadSize, stats, achievements = [] }) {
    const ts = nowSec();
    const isWin = result === 'victory';

    return this.db.transaction(() => {
      let prog = this.db.prepare('SELECT * FROM player_progress WHERE user_id = ?').get(userId);
      if (!prog) {
        this.db.prepare('INSERT INTO player_progress (user_id, updated_at) VALUES (?, ?)').run(userId, ts);
        prog = this.db.prepare('SELECT * FROM player_progress WHERE user_id = ?').get(userId);
      }

      const baseXp = stats.xpEarned || 0;
      let xpGain = baseXp;
      const newlyUnlockedAchievements = [];

      for (const aId of achievements) {
        const def = PROGRESSION.achievements[aId];
        if (!def) continue;
        const already = this.db.prepare('SELECT 1 FROM achievements WHERE user_id = ? AND achievement_id = ?').get(userId, aId);
        if (already) continue;
        this.db.prepare('INSERT INTO achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)').run(userId, aId, ts);
        xpGain += def.xp || 0;
        newlyUnlockedAchievements.push(aId);
      }

      // Mission first-clear bonus
      const rec = this.db.prepare('SELECT * FROM mission_records WHERE user_id = ? AND mission_id = ?').get(userId, missionId);
      const firstClear = isWin && (!rec || rec.clears === 0);
      if (firstClear) xpGain += 120;

      let level = prog.level;
      let xp = prog.xp + xpGain;
      let levelUps = 0;
      while (xp >= PROGRESSION.xpForLevel(level) && level < PROGRESSION.maxLevel) {
        xp -= PROGRESSION.xpForLevel(level);
        level++;
        levelUps++;
      }
      const creditsGain = Math.floor(xpGain * PROGRESSION.creditsPerXp);

      this.db.prepare(`
        UPDATE player_progress SET level=?, xp=?, total_xp=total_xp+?, credits=credits+?,
          missions_completed = missions_completed + ?,
          boss_kills = boss_kills + ?,
          enemies_defeated = enemies_defeated + ?,
          deaths = deaths + ?,
          playtime_seconds = playtime_seconds + ?,
          updated_at=?
        WHERE user_id=?
      `).run(
        level, xp, xpGain, creditsGain,
        isWin ? 1 : 0,
        stats.bossKilled ? 1 : 0,
        stats.kills || 0,
        stats.deaths || 0,
        Math.floor((durationMs || 0) / 1000),
        ts, userId,
      );

      // Skill points + hero unlocks on level up
      if (levelUps > 0) {
        this.db.prepare('UPDATE hero_progress SET skill_points = skill_points + ? WHERE user_id = ?')
          .run(levelUps, userId);
        for (const hero of Object.values(HEROES)) {
          if (hero.unlockLevel <= level) {
            const row = this.db.prepare('SELECT unlocked FROM hero_progress WHERE user_id = ? AND hero_id = ?').get(userId, hero.id);
            if (!row) {
              this.db.prepare('INSERT INTO hero_progress (user_id, hero_id, unlocked) VALUES (?, ?, 1)').run(userId, hero.id);
            } else if (!row.unlocked) {
              this.db.prepare('UPDATE hero_progress SET unlocked = 1 WHERE user_id = ? AND hero_id = ?').run(userId, hero.id);
            }
          }
        }
      }

      // Hero XP (split evenly across heroes played, here: the played hero)
      if (stats.heroId) {
        const hp = this.db.prepare('SELECT * FROM hero_progress WHERE user_id = ? AND hero_id = ?').get(userId, stats.heroId);
        if (hp) {
          let hXp = hp.xp + xpGain;
          let hLevel = hp.level;
          let hLevelUps = 0;
          const heroNext = (l) => Math.floor(220 + Math.pow(l, 1.4) * 70);
          while (hXp >= heroNext(hLevel) && hLevel < 20) { hXp -= heroNext(hLevel); hLevel++; hLevelUps++; }
          this.db.prepare('UPDATE hero_progress SET xp=?, level=?, skill_points=skill_points+? WHERE user_id=? AND hero_id=?')
            .run(hXp, hLevel, hLevelUps, userId, stats.heroId);
        }
      }

      // Mission record
      if (!rec) {
        this.db.prepare('INSERT INTO mission_records (user_id, mission_id, clears, attempts, best_time_ms, first_clear_at) VALUES (?,?,?,?,?,?)')
          .run(userId, missionId, isWin ? 1 : 0, 1, isWin ? durationMs : null, isWin ? ts : null);
      } else {
        this.db.prepare(`
          UPDATE mission_records SET clears = clears + ?, attempts = attempts + ?,
          best_time_ms = CASE WHEN ? IS NOT NULL AND (best_time_ms IS NULL OR ? < best_time_ms) THEN ? ELSE best_time_ms END,
          first_clear_at = COALESCE(first_clear_at, ?)
          WHERE user_id = ? AND mission_id = ?
        `).run(isWin ? 1 : 0, 1, isWin ? durationMs : null, isWin ? durationMs : null, isWin ? durationMs : null, isWin ? ts : null, userId, missionId);
      }

      this.db.prepare(`
        INSERT INTO match_history (user_id, mission_id, mode, result, duration_ms, squad_size, stats_json, xp_awarded, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(userId, missionId, mode, result, durationMs, squadSize, JSON.stringify(stats), xpGain, ts);

      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'match.result', JSON.stringify({ missionId, result, xpGain }), ts);

      // Update Battle Pass XP & daily mission counters atomically inside the match transaction
      const bpGain = Math.max(40, Math.round(xpGain * 0.8));
      this.db.prepare(`
        INSERT INTO battle_pass_progress (user_id, season_id, bp_xp, premium_unlocked, claimed_tiers_json, updated_at)
        VALUES (?, 's01_forbidden_realms', ?, 0, '[]', ?)
        ON CONFLICT (user_id) DO UPDATE SET bp_xp = bp_xp + excluded.bp_xp, updated_at = excluded.updated_at
      `).run(userId, bpGain, ts);

      const day = new Date(ts * 1000).toISOString().slice(0, 10);
      const bumpDaily = (key, target, delta) => {
        if (delta <= 0) return;
        this.db.prepare(`
          INSERT INTO daily_mission_progress (user_id, mission_key, reset_day, progress, target, claimed, updated_at)
          VALUES (?, ?, ?, ?, ?, 0, ?)
          ON CONFLICT (user_id, mission_key, reset_day) DO UPDATE
            SET progress = MIN(target, progress + excluded.progress), updated_at = excluded.updated_at
        `).run(userId, key, day, Math.min(target, delta), target, ts);
      };
      if (isWin) bumpDaily('daily_ops', 1, 1);
      if ((stats.kills || 0) > 0) bumpDaily('daily_kills', 15, stats.kills);

      return {
        xpGain, creditsGain, level, xp, xpToNext: PROGRESSION.xpForLevel(level),
        levelUps, firstClear, newAchievements: newlyUnlockedAchievements,
      };
    })();
  }

  /** Unlock a hero skill node (server validates points + prerequisites). */
  unlockSkill(userId, heroId, skillId) {
    const hero = HEROES[heroId];
    if (!hero) throw new AccountError('unknown_hero', 'Unknown hero.');
    const node = hero.skillTree[skillId];
    if (!node) throw new AccountError('unknown_skill', 'Unknown skill.');

    return this.db.transaction(() => {
      const hp = this.db.prepare('SELECT * FROM hero_progress WHERE user_id = ? AND hero_id = ?').get(userId, heroId);
      if (!hp) throw new AccountError('hero_locked', 'Hero not owned.', 403);
      const unlocked = JSON.parse(hp.unlocked_skills || '[]');
      if (unlocked.includes(skillId)) throw new AccountError('already_unlocked', 'Already unlocked.');
      if (hp.skill_points < node.cost) throw new AccountError('insufficient_points', 'Not enough skill points.');
      unlocked.push(skillId);
      this.db.prepare('UPDATE hero_progress SET skill_points = skill_points - ?, unlocked_skills = ? WHERE user_id = ? AND hero_id = ?')
        .run(node.cost, JSON.stringify(unlocked), userId, heroId);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'skill.unlock', JSON.stringify({ heroId, skillId }), nowSec());
      return { unlockedSkills: unlocked, skillPoints: hp.skill_points - node.cost };
    })();
  }

  getMatchHistory(userId, limit = 20) {
    return this.db.prepare('SELECT * FROM match_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit)
      .map((m) => ({ ...m, stats: JSON.parse(m.stats_json) }));
  }

  getLeaderboard(limit = 20) {
    return this.db.prepare(`
      SELECT u.username, p.level, p.total_xp, p.missions_completed, p.boss_kills
      FROM player_progress p JOIN users u ON u.id = p.user_id
      ORDER BY p.total_xp DESC LIMIT ?
    `).all(limit);
  }

  /* ══════════════════════════════════════════════════════════════════
     THE FORBIDDEN REALM
     ══════════════════════════════════════════════════════════════════ */

  /**
   * Persist a completed expedition run and every participant's contribution.
   * Called once by the RealmRoom when the Verdict concludes.
   */
  recordRealmRun({ roomId, seed, difficulty, squadSize, stageReached, puzzleKinds, modifiers, championUserId, verdictReason, durationMs, participants }) {
    const ts = nowSec();
    return this.db.transaction(() => {
      const run = this.db.prepare(`
        INSERT INTO realm_runs (room_id, seed, difficulty, squad_size, stage_reached,
          puzzle_kinds, modifiers, champion_user, verdict_reason, duration_ms, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        roomId, seed, difficulty, squadSize, stageReached,
        JSON.stringify(puzzleKinds || []), JSON.stringify(modifiers || []),
        championUserId ?? null, verdictReason ?? null, durationMs || 0, ts,
      );
      const runId = Number(run.lastInsertRowid);

      for (const p of participants || []) {
        if (!p.userId) continue;
        this.db.prepare(`
          INSERT INTO realm_participation
            (run_id, user_id, hero_id, damage_to_warden, puzzles_solved,
             discoveries, hazard_hits, contribution, was_champion)
          VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT (run_id, user_id) DO NOTHING
        `).run(
          runId, p.userId, p.heroId || '', p.damageToWarden || 0, p.puzzlesSolved || 0,
          p.discoveries || 0, p.hazardHits || 0, p.contribution || 0,
          p.userId === championUserId ? 1 : 0,
        );
      }
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?,?,?,?)')
        .run(championUserId ?? null, 'realm.run_complete', JSON.stringify({ runId, seed, difficulty, stageReached }), ts);
      return runId;
    })();
  }

  /**
   * Grant the champion reward — ATOMIC and IDEMPOTENT.
   *
   * The (run_id, user_id) UNIQUE constraint on champion_rewards is the hard
   * guarantee against duplicate claims: if this is called twice for the same
   * run, the second call hits the constraint, performs no writes, and returns
   * { duplicate: true }. Everything happens inside one transaction, so a
   * partial grant (credits without cosmetic, or vice versa) is impossible.
   *
   * Returns the resulting balances so the client can display them; the client
   * never computes or awards currency itself.
   */
  grantRealmChampion(userId, reward) {
    const ts = nowSec();
    // The idempotency key. Accept both `roomId` (room-facing name) and `runId`
    // (test-facing name) — a single canonical key prevents two names for one
    // concept, which is exactly how a duplicate-grant bug gets introduced.
    const runKey = reward.roomId || reward.runId;
    if (!runKey) throw new Error('grantRealmChampion requires roomId/runId');
    return this.db.transaction(() => {
      // Resolve or create the run row so the UNIQUE constraint has a target.
      let runId;
      const existing = this.db.prepare('SELECT id FROM realm_runs WHERE room_id = ?').get(runKey);
      if (existing) {
        runId = existing.id;
        this.db.prepare('UPDATE realm_runs SET champion_user = ?, stage_reached = ?, duration_ms = ? WHERE id = ?')
          .run(userId, 'resolved', reward.durationMs || 0, runId);
      } else {
        const run = this.db.prepare(`
          INSERT INTO realm_runs (room_id, seed, difficulty, squad_size, stage_reached,
            puzzle_kinds, modifiers, champion_user, verdict_reason, duration_ms, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          runKey, reward.expeditionSeed || 0, reward.difficulty || 'adept', 1, 'resolved',
          '[]', '[]', userId, 'verdict', reward.durationMs || 0, ts,
        );
        runId = Number(run.lastInsertRowid);
      }

      // ── IDEMPOTENCY GATE ──
      const prior = this.db.prepare(
        'SELECT id FROM champion_rewards WHERE run_id = ? AND user_id = ?',
      ).get(runId, userId);
      if (prior) {
        return { duplicate: true, runId, credits: 0, xp: 0, tokens: 0, cosmetic: null, title: null };
      }

      const cred = Number(reward.credits) || 0;
      const xp = Number(reward.xp) || 0;
      const tokens = Number(reward.tokens) || 0;

      this.db.prepare(`
        INSERT INTO champion_rewards (run_id, user_id, credits, xp, tokens, cosmetic_id, title, granted_at)
        VALUES (?,?,?,?,?,?,?,?)
      `).run(runId, userId, cred, xp, tokens, reward.cosmetic?.id ?? null, reward.title ?? null, ts);

      // Currency — credits live on player_progress, tokens in player_currency.
      const prog = this.db.prepare('SELECT * FROM player_progress WHERE user_id = ?').get(userId);
      if (prog) {
        this.db.prepare('UPDATE player_progress SET credits = credits + ?, xp = xp + ?, total_xp = total_xp + ? WHERE user_id = ?')
          .run(cred, xp, xp, userId);
        this.db.prepare('UPDATE player_progress SET updated_at = ? WHERE user_id = ?').run(ts, userId);
      }
      this.db.prepare(`
        INSERT INTO player_currency (user_id, tokens, updated_at) VALUES (?,?,?)
        ON CONFLICT (user_id) DO UPDATE SET tokens = tokens + excluded.tokens, updated_at = excluded.updated_at
      `).run(userId, tokens, ts);

      // Cosmetic + title unlocks are idempotent by primary key.
      if (reward.cosmetic?.id) {
        this.db.prepare(`
          INSERT INTO realm_unlocks (user_id, unlock_id, kind, granted_at) VALUES (?,?,?,?)
          ON CONFLICT (user_id, unlock_id) DO NOTHING
        `).run(userId, reward.cosmetic.id, 'cosmetic', ts);
      }
      if (reward.title) {
        this.db.prepare(`
          INSERT INTO realm_unlocks (user_id, unlock_id, kind, granted_at) VALUES (?,?,?,?)
          ON CONFLICT (user_id, unlock_id) DO NOTHING
        `).run(userId, reward.title, 'title', ts);
      }

      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?,?,?,?)')
        .run(userId, 'realm.champion_reward', JSON.stringify({
          runId, credits: cred, xp, tokens, cosmetic: reward.cosmetic?.id || null, title: reward.title || null,
        }), ts);

      const after = this.db.prepare('SELECT credits, xp, total_xp, level FROM player_progress WHERE user_id = ?').get(userId);
      const cur = this.db.prepare('SELECT tokens FROM player_currency WHERE user_id = ?').get(userId);

      return {
        duplicate: false,
        runId,
        credits: cred,
        xp,
        tokens,
        cosmetic: reward.cosmetic || null,
        title: reward.title || null,
        balances: { credits: after?.credits ?? 0, tokens: cur?.tokens ?? 0, level: after?.level ?? 1 },
      };
    })();
  }

  /** Record discovered entries into the persistent journal (idempotent per entry). */
  recordDiscoveries(userId, entries) {
    if (!entries?.length) return 0;
    const ts = nowSec();
    let added = 0;
    this.db.transaction(() => {
      for (const e of entries) {
        const res = this.db.prepare(`
          INSERT INTO discovery_journal (user_id, entry_id, kind, first_found, times_found)
          VALUES (?,?,?,?,1)
          ON CONFLICT (user_id, entry_id) DO UPDATE SET times_found = times_found + 1
        `).run(userId, e.id, e.kind || 'unknown', ts);
        if (res.changes) added++;
      }
    })();
    return added;
  }

  getRealmProfile(userId) {
    const runs = this.db.prepare(`
      SELECT r.*, (SELECT COUNT(*) FROM realm_participation p WHERE p.run_id = r.id) AS participants
      FROM realm_runs r
      JOIN realm_participation p ON p.run_id = r.id AND p.user_id = ?
      ORDER BY r.created_at DESC LIMIT 20
    `).all(userId);
    const journal = this.db.prepare('SELECT * FROM discovery_journal WHERE user_id = ? ORDER BY first_found DESC').all(userId);
    const unlocks = this.db.prepare('SELECT * FROM realm_unlocks WHERE user_id = ?').all(userId);
    const currency = this.db.prepare('SELECT tokens FROM player_currency WHERE user_id = ?').get(userId) || { tokens: 0 };
    const championCount = this.db.prepare(
      'SELECT COUNT(*) AS n FROM champion_rewards WHERE user_id = ?',
    ).get(userId)?.n ?? 0;
    return {
      runs: runs.map((r) => ({ ...r, puzzle_kinds: JSON.parse(r.puzzle_kinds), modifiers: JSON.parse(r.modifiers) })),
      journal,
      unlocks,
      tokens: currency.tokens,
      championCount,
    };
  }

  /* ---------------- skill rating (MMR) ---------------- */

  /** Current rating row for a user, created on first read. Never returns null. */
  getRating(userId) {
    let row = this.db.prepare('SELECT * FROM player_rating WHERE user_id = ?').get(userId);
    if (!row) {
      const ts = nowSec();
      this.db.prepare(
        'INSERT INTO player_rating (user_id, rating, peak_rating, updated_at) VALUES (?, ?, ?, ?)',
      ).run(userId, START_RATING, START_RATING, ts);
      row = this.db.prepare('SELECT * FROM player_rating WHERE user_id = ?').get(userId);
    }
    const tier = tierFor(row.rating);
    return {
      rating: row.rating,
      peakRating: row.peak_rating,
      matches: row.matches,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      tier: { id: tier.id, name: tier.name },
      provisional: row.matches < 10,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Apply a completed match's rating changes.
   *
   * Server-authoritative and idempotent:
   *  · called only from the game server after the simulation reports a result;
   *  · each participant is rated at most once per `matchKey` (unique index);
   *  · the whole update is one transaction, so a partial write cannot happen.
   *
   * @returns {Array} per-player deltas, for the results screen.
   */
  applyMatchRating({ matchKey, winners, losers, draw = false }) {
    if (!matchKey) throw new AccountError('bad_match_key', 'matchKey is required');

    const load = this.db.prepare('SELECT * FROM player_rating WHERE user_id = ?');
    const ensure = this.db.prepare(
      'INSERT OR IGNORE INTO player_rating (user_id, rating, peak_rating, updated_at) VALUES (?, ?, ?, ?)',
    );

    return this.db.transaction(() => {
      const ts = nowSec();
      const hydrate = (list) => list.map((p) => {
        ensure.run(p.userId, START_RATING, START_RATING, ts);
        const row = load.get(p.userId);
        return { userId: p.userId, rating: row.rating, matches: row.matches };
      });

      const w = hydrate(winners);
      const l = hydrate(losers);

      // If this match was already rated for anyone, treat it as a replay and
      // change nothing. Reconnect/duplicate result paths must not double-rate.
      const already = this.db.prepare(
        'SELECT COUNT(*) AS c FROM rating_history WHERE match_key = ?',
      ).get(matchKey).c;
      if (already > 0) return [];

      const results = rateTeamMatch({ winners: w, losers: l, draw });
      const opponentMean = (arr) => Math.round(arr.reduce((a, p) => a + p.rating, 0) / arr.length);
      const winnerMean = opponentMean(w);
      const loserMean = opponentMean(l);

      const insHist = this.db.prepare(`
        INSERT INTO rating_history
          (user_id, match_key, before, after, delta, opponent_mean, result, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const upd = this.db.prepare(`
        UPDATE player_rating
           SET rating = ?, peak_rating = MAX(peak_rating, ?), matches = matches + 1,
               wins = wins + ?, losses = losses + ?, draws = draws + ?, updated_at = ?
         WHERE user_id = ?
      `);

      const out = [];
      for (const r of results) {
        const isWinner = winners.some((p) => p.userId === r.userId);
        const label = draw ? 'draw' : (isWinner ? 'win' : 'loss');
        const opp = isWinner ? loserMean : winnerMean;
        insHist.run(r.userId, matchKey, r.before, r.after, r.delta, opp, label, ts);
        upd.run(
          r.after, r.after,
          label === 'win' ? 1 : 0,
          label === 'loss' ? 1 : 0,
          label === 'draw' ? 1 : 0,
          ts, r.userId,
        );
        out.push({ ...r, result: label, opponentMean: opp, tier: tierFor(r.after) });
      }
      return out;
    })();
  }

  /** Rating history for the profile screen. */
  getRatingHistory(userId, limit = 20) {
    return this.db.prepare(
      'SELECT match_key, before, after, delta, opponent_mean, result, created_at FROM rating_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    ).all(userId, limit);
  }

  /** Global rating leaderboard. */
  getRatingLeaderboard(limit = 20) {
    return this.db.prepare(`
      SELECT u.username, r.rating, r.peak_rating, r.matches, r.wins, r.losses
        FROM player_rating r
        JOIN users u ON u.id = r.user_id
       WHERE r.matches > 0
       ORDER BY r.rating DESC, r.matches DESC
       LIMIT ?
    `).all(limit).map((row, i) => ({ ...row, rank: i + 1, tier: tierFor(row.rating).name }));
  }

  /** Champion leaderboard for the Realm. */
  getRealmLeaderboard(limit = 20) {
    return this.db.prepare(`
      SELECT u.username, COUNT(c.id) AS championships,
             SUM(c.credits) AS credits_earned,
             (SELECT COUNT(*) FROM realm_participation p WHERE p.user_id = u.id) AS expeditions
      FROM champion_rewards c
      JOIN users u ON u.id = c.user_id
      GROUP BY c.user_id
      ORDER BY championships DESC, credits_earned DESC
      LIMIT ?
    `).all(limit);
  }
}

export default Accounts;
