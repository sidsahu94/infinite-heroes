/**
 * INFINITE HEROES — Internal Platform, Live-Ops & Operations Service
 * -------------------------------------------------------------------
 * Houses the non-player-facing "operating system":
 *   - Remote Config & Feature Flags with deterministic cohort rollouts + Emergency Kill Switches
 *   - Client version compatibility checks (minClientVersion)
 *   - Idempotent Player Reward Mailbox & Mass/Single GM Compensation
 *   - Live-Ops Global Announcements
 *   - GM Account Inspection & Expiring Suspension State Machine
 *   - Client Runtime Telemetry & Server Room Diagnostics aggregation
 */

import crypto from 'node:crypto';
import { nowSec } from './db.js';
import { AccountError } from './accounts.js';
import { GAME, PROTOCOL, COMPANION_PETS } from '../shared/content.js';

function semverCompare(a = '0.0.0', b = '0.0.0') {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

export class InternalsService {
  constructor(db, accounts, ecosystem = null) {
    this.db = db;
    this.accounts = accounts;
    this.ecosystem = ecosystem;
  }

  requireStaff(userId) {
    if (this.ecosystem) return this.ecosystem.requireStaff(userId);
    const u = this.db.prepare('SELECT role FROM users WHERE id = ?').get(userId);
    if (!u || (u.role !== 'admin' && u.role !== 'moderator')) {
      throw new AccountError('forbidden', 'Staff permissions required.', 403);
    }
    return u.role;
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 1. REMOTE CONFIG, FEATURE FLAGS & KILL SWITCHES                    */
  /* ══════════════════════════════════════════════════════════════════ */

  getConfigValue(key, fallback = null) {
    const row = this.db.prepare('SELECT value_json FROM remote_config WHERE key = ?').get(key);
    if (!row) return fallback;
    try { return JSON.parse(row.value_json); } catch { return fallback; }
  }

  isFeatureEnabled(flagKey, { userId = 0, region = 'global' } = {}) {
    const row = this.db.prepare('SELECT * FROM feature_flags WHERE flag_key = ?').get(flagKey);
    if (!row) return true; // unconfigured defaults open
    if (row.kill_switched || !row.enabled) return false;
    if (row.region !== 'global' && row.region !== region) return false;
    if (row.rollout_pct >= 100) return true;
    if (row.rollout_pct <= 0) return false;
    const digest = crypto.createHash('sha256').update(`${userId}:${flagKey}`).digest();
    const bucket = digest.readUInt16BE(0) % 100;
    return bucket < row.rollout_pct;
  }

  getRuntimeConfig({ userId = 0, region = 'global', clientVersion = GAME.version } = {}) {
    const cfgRows = this.db.prepare('SELECT key, value_json, description FROM remote_config ORDER BY key ASC').all();
    const remoteConfig = {};
    for (const r of cfgRows) {
      try { remoteConfig[r.key] = JSON.parse(r.value_json); } catch { remoteConfig[r.key] = r.value_json; }
    }
    const flagsRows = this.db.prepare('SELECT * FROM feature_flags ORDER BY flag_key ASC').all();
    const flags = {};
    for (const f of flagsRows) {
      flags[f.flag_key] = {
        enabled: this.isFeatureEnabled(f.flag_key, { userId, region }),
        killSwitched: !!f.kill_switched,
        rolloutPct: f.rollout_pct,
        region: f.region,
        description: f.description,
      };
    }
    const minVer = String(remoteConfig.min_client_version || GAME.version);
    const compatible = semverCompare(clientVersion, minVer) >= 0;
    return {
      serverVersion: GAME.version,
      protocolVersion: PROTOCOL.version,
      minClientVersion: minVer,
      clientCompatible: compatible,
      maintenanceMode: !!remoteConfig.maintenance_mode,
      remoteConfig,
      flags,
      announcements: this.listAnnouncements(true),
    };
  }

  setKillSwitch(staffUserId, flagKey, killSwitched) {
    const role = this.requireStaff(staffUserId);
    const flag = this.db.prepare('SELECT flag_key FROM feature_flags WHERE flag_key = ?').get(flagKey);
    if (!flag) throw new AccountError('not_found', 'Feature flag not found.', 404);
    const ts = nowSec();
    this.db.prepare('UPDATE feature_flags SET kill_switched = ?, updated_at = ? WHERE flag_key = ?')
      .run(killSwitched ? 1 : 0, ts, flagKey);
    this.db.prepare(`
      INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
      VALUES (?, ?, 'internals.kill_switch', ?, ?, ?)
    `).run(staffUserId, role, flagKey, JSON.stringify({ killSwitched: !!killSwitched }), ts);
    return this.db.prepare('SELECT * FROM feature_flags WHERE flag_key = ?').get(flagKey);
  }

  updateRemoteConfig(staffUserId, key, value, description = '') {
    const role = this.requireStaff(staffUserId);
    const cleanKey = String(key || '').trim().replace(/[^a-z0-9_]/gi, '').slice(0, 48);
    if (!cleanKey) throw new AccountError('invalid_key', 'Invalid config key.');
    const ts = nowSec();
    const jsonVal = JSON.stringify(value);
    this.db.prepare(`
      INSERT INTO remote_config (key, value_json, description, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `).run(cleanKey, jsonVal, String(description).slice(0, 200), staffUserId, ts);
    this.db.prepare(`
      INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
      VALUES (?, ?, 'internals.remote_config', ?, ?, ?)
    `).run(staffUserId, role, cleanKey, jsonVal, ts);
    return { key: cleanKey, value };
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 2. REWARD MAILBOX & COMPENSATION PIPELINE                          */
  /* ══════════════════════════════════════════════════════════════════ */

  listMailbox(userId) {
    const ts = nowSec();
    return this.db.prepare(`
      SELECT id, title, body, reward_credits, reward_tokens, reward_pet_id, sender_name, expires_at, claimed_at, created_at
      FROM player_mail
      WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY id DESC LIMIT 30
    `).all(userId, ts);
  }

  claimMail(userId, mailId) {
    const ts = nowSec();
    return this.db.transaction(() => {
      const m = this.db.prepare('SELECT * FROM player_mail WHERE id = ? AND user_id = ?').get(Number(mailId), userId);
      if (!m) throw new AccountError('not_found', 'Mail message not found.', 404);
      if (m.expires_at && m.expires_at <= ts) throw new AccountError('mail_expired', 'Reward attachment has expired.', 410);
      if (m.claimed_at) throw new AccountError('already_claimed', 'Attachment already claimed.', 409);

      const hasRewards = m.reward_credits > 0 || m.reward_tokens > 0 || !!m.reward_pet_id;
      const upd = this.db.prepare('UPDATE player_mail SET claimed_at = ? WHERE id = ? AND claimed_at IS NULL').run(ts, m.id);
      if (upd.changes !== 1) throw new AccountError('already_claimed', 'Attachment already claimed.', 409);

      if (m.reward_credits > 0) {
        this.db.prepare('UPDATE player_progress SET credits = credits + ?, updated_at = ? WHERE user_id = ?')
          .run(m.reward_credits, ts, userId);
        const prog = this.db.prepare('SELECT credits FROM player_progress WHERE user_id = ?').get(userId);
        this.db.prepare(`
          INSERT INTO currency_ledger (user_id, currency_kind, delta, balance_after, reason, ref_id, created_at)
          VALUES (?, 'gameplay_credits', ?, ?, 'mail_claim', ?, ?)
        `).run(userId, m.reward_credits, prog?.credits || 0, `mail:${m.id}`, ts);
      }

      if (m.reward_tokens > 0) {
        this.db.prepare(`
          INSERT INTO player_currency (user_id, tokens, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (user_id) DO UPDATE SET tokens = tokens + excluded.tokens, updated_at = excluded.updated_at
        `).run(userId, m.reward_tokens, ts);
        const cur = this.db.prepare('SELECT tokens FROM player_currency WHERE user_id = ?').get(userId);
        this.db.prepare(`
          INSERT INTO currency_ledger (user_id, currency_kind, delta, balance_after, reason, ref_id, created_at)
          VALUES (?, 'event_tokens', ?, ?, 'mail_claim', ?, ?)
        `).run(userId, m.reward_tokens, cur?.tokens || 0, `mail:${m.id}`, ts);
      }

      if (m.reward_pet_id) {
        this.db.prepare('INSERT OR IGNORE INTO player_pets (user_id, pet_id, unlocked_at) VALUES (?, ?, ?)')
          .run(userId, m.reward_pet_id, ts);
      }

      return {
        claimed: true,
        mailId: m.id,
        hasRewards,
        credits: m.reward_credits,
        tokens: m.reward_tokens,
        petId: m.reward_pet_id,
      };
    })();
  }

  sendCompensation(staffUserId, { targetUserId = 'all', title, body, rewardCredits = 0, rewardTokens = 0, rewardPetId = null, expiresDays = 30 }) {
    const role = this.requireStaff(staffUserId);
    const cleanTitle = String(title || '').trim().slice(0, 80);
    const cleanBody = String(body || '').trim().slice(0, 500);
    if (!cleanTitle || !cleanBody) throw new AccountError('invalid_mail', 'Title and message body are required.');
    const cr = Math.max(0, Math.min(50000, Math.floor(Number(rewardCredits) || 0)));
    const tk = Math.max(0, Math.min(10000, Math.floor(Number(rewardTokens) || 0)));
    let cleanPetId = null;
    if (rewardPetId !== null && rewardPetId !== undefined && rewardPetId !== '') {
      cleanPetId = String(rewardPetId).trim();
      if (!COMPANION_PETS[cleanPetId]) {
        throw new AccountError('unknown_pet', `Unknown companion drone: ${cleanPetId}`, 400);
      }
    }
    const ts = nowSec();
    const expiresAt = expiresDays > 0 ? ts + Math.floor(expiresDays) * 86400 : null;

    return this.db.transaction(() => {
      const targets = targetUserId === 'all'
        ? this.db.prepare('SELECT id FROM users WHERE banned = 0').all().map((u) => u.id)
        : [Number(targetUserId)];

      const ins = this.db.prepare(`
        INSERT INTO player_mail (user_id, title, body, reward_credits, reward_tokens, reward_pet_id, sender_name, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'INFINITE HEROES OPS', ?, ?)
      `);
      let count = 0;
      for (const uid of targets) {
        const exists = this.db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid);
        if (!exists) {
          if (targetUserId !== 'all') throw new AccountError('not_found', 'Target player not found.', 404);
          continue;
        }
        ins.run(uid, cleanTitle, cleanBody, cr, tk, cleanPetId, expiresAt, ts);
        count++;
      }

      this.db.prepare(`
        INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
        VALUES (?, ?, 'internals.compensate', ?, ?, ?)
      `).run(staffUserId, role, String(targetUserId), JSON.stringify({ title: cleanTitle, cr, tk, recipients: count }), ts);
      return { sentCount: count, credits: cr, tokens: tk };
    })();
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 3. LIVE-OPS ANNOUNCEMENTS & GM SUPPORT INSPECTION                  */
  /* ══════════════════════════════════════════════════════════════════ */

  listAnnouncements(activeOnly = true) {
    const ts = nowSec();
    if (activeOnly) {
      return this.db.prepare(`
        SELECT id, title, body, severity, starts_at, ends_at FROM announcements
        WHERE active = 1 AND starts_at <= ? AND (ends_at IS NULL OR ends_at >= ?)
        ORDER BY id DESC LIMIT 10
      `).all(ts, ts);
    }
    return this.db.prepare('SELECT * FROM announcements ORDER BY id DESC LIMIT 30').all();
  }

  createAnnouncement(staffUserId, { title, body, severity = 'info', durationHours = 72 }) {
    const role = this.requireStaff(staffUserId);
    const cleanTitle = String(title || '').trim().slice(0, 80);
    const cleanBody = String(body || '').trim().slice(0, 300);
    if (!cleanTitle || !cleanBody) throw new AccountError('invalid_announcement', 'Title and body required.');
    const sev = ['info', 'warn', 'critical'].includes(severity) ? severity : 'info';
    const ts = nowSec();
    const endsAt = durationHours > 0 ? ts + Math.floor(durationHours) * 3600 : null;
    const info = this.db.prepare(`
      INSERT INTO announcements (title, body, severity, active, starts_at, ends_at, created_by, created_at)
      VALUES (?, ?, ?, 1, ?, ?, ?, ?)
    `).run(cleanTitle, cleanBody, sev, ts, endsAt, staffUserId, ts);
    return { id: Number(info.lastInsertRowid), title: cleanTitle, body: cleanBody, severity: sev, endsAt };
  }

  inspectPlayer(staffUserId, targetUserId) {
    const role = this.requireStaff(staffUserId);
    const uid = Number(targetUserId);
    const profile = this.accounts.getProfile(uid);
    const userRow = this.db.prepare('SELECT id, username, is_guest, role, banned, ban_reason, ban_expires_at, created_at, last_login FROM users WHERE id = ?').get(uid);
    const recentMatches = this.accounts.getMatchHistory(uid, 10);
    const transactions = this.db.prepare('SELECT tx_uuid, sku, currency, amount_minor, status, created_at FROM payment_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 15').all(uid);
    const mailbox = this.listMailbox(uid);
    const reportsAgainst = this.db.prepare('SELECT id, reason, details, status, created_at FROM player_reports WHERE target_id = ? ORDER BY id DESC LIMIT 10').all(uid);
    const ts = nowSec();
    this.db.prepare(`
      INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
      VALUES (?, ?, 'gm.inspect_player', ?, '{}', ?)
    `).run(staffUserId, role, String(uid), ts);
    return { account: userRow, profile, recentMatches, transactions, mailbox, reportsAgainst };
  }

  setAccountBan(staffUserId, targetUserId, { banned, reason = '', durationHours = 0 }) {
    const role = this.requireStaff(staffUserId);
    const uid = Number(targetUserId);
    if (uid === staffUserId) throw new AccountError('cannot_ban_self', 'Cannot suspend your own staff account.', 400);
    const ts = nowSec();
    const expiresAt = banned && durationHours > 0 ? ts + Math.floor(durationHours) * 3600 : null;
    this.db.prepare('UPDATE users SET banned = ?, ban_reason = ?, ban_expires_at = ? WHERE id = ?')
      .run(banned ? 1 : 0, String(reason || '').slice(0, 200), expiresAt, uid);
    if (banned) this.accounts.logoutAll(uid);
    this.db.prepare(`
      INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(staffUserId, role, banned ? 'gm.ban' : 'gm.unban', String(uid), JSON.stringify({ reason, durationHours, expiresAt }), ts);
    return { userId: uid, banned: !!banned, banExpiresAt: expiresAt };
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 4. CLIENT TELEMETRY & ENGINE ROOM DIAGNOSTICS                      */
  /* ══════════════════════════════════════════════════════════════════ */

  recordClientTelemetry(userId, { eventKind, appVersion = GAME.version, payload = {} }) {
    const cleanKind = String(eventKind || '').trim().replace(/[^a-z0-9_.-]/gi, '').slice(0, 48);
    if (!cleanKind) return { ok: false };
    this.db.prepare('INSERT INTO client_telemetry (user_id, event_kind, app_version, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId || null, cleanKind, String(appVersion).slice(0, 24), JSON.stringify(payload || {}).slice(0, 600), nowSec());
    return { ok: true };
  }

  getSystemDiagnostics(staffUserId, roomsMap) {
    this.requireStaff(staffUserId);
    const rooms = [];
    for (const r of roomsMap.values()) {
      rooms.push(typeof r.getDiagnostics === 'function' ? r.getDiagnostics() : { roomId: r.id, state: r.state });
    }
    const recentTelemetry = this.db.prepare('SELECT event_kind, COUNT(*) AS n FROM client_telemetry GROUP BY event_kind ORDER BY n DESC LIMIT 10').all();
    return {
      measuredAt: nowSec(),
      uptimeSec: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      activeRooms: rooms,
      telemetrySummary: recentTelemetry,
    };
  }
}

export default InternalsService;
