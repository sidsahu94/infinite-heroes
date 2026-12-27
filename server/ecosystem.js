/**
 * INFINITE HEROES — Ecosystem Services
 * -------------------------------------
 * Server-authoritative services for Armory/Crafting, Store, Battle Pass,
 * Daily Missions, Quizzes, Friends/Social, Guilds, Hero HQ, Creator Studio,
 * Notifications, Support, and RBAC Live-Ops Admin.
 *
 * All currency/reward mutations happen inside SQLite transactions with
 * atomic guards against duplicate claims or negative balances.
 */

import crypto from 'node:crypto';
import { nowSec } from './db.js';
import { AccountError } from './accounts.js';
import {
  HEROES, PROGRESSION, WEAPONS_CATALOG, ARMORY_CRAFT_RECIPES,
  BATTLE_PASS_S1, DAILY_MISSION_DEFS, QUIZ_BANK,
} from '../shared/content.js';
import { COSMETIC_CATALOG } from '../shared/customization.js';
import { validateCustomMap } from '../shared/creator.js';
import { sanitizeChatText, validatePlayerName } from '../shared/moderation.js';

function todayKey(ts = nowSec()) {
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

export class EcosystemService {
  constructor(db, accounts) {
    this.db = db;
    this.accounts = accounts;
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 1. ARMORY, LOADOUTS, CRAFTING & STORE                             */
  /* ══════════════════════════════════════════════════════════════════ */

  getArmory(userId) {
    const prof = this.accounts.getProfile(userId);
    const invRows = this.db.prepare('SELECT item_id, kind, quantity FROM player_inventory WHERE user_id = ?').all(userId);
    const ownedIds = new Set(invRows.map((r) => r.item_id));
    for (const w of Object.values(WEAPONS_CATALOG)) {
      if (w.unlockAtLevel <= prof.level && w.priceCredits === 0) ownedIds.add(w.id);
    }

    const loadoutRows = this.db.prepare('SELECT * FROM player_loadouts WHERE user_id = ?').all(userId);
    const byHero = new Map(loadoutRows.map((r) => [r.hero_id, r]));
    const loadouts = {};
    for (const hId of Object.keys(HEROES)) {
      const row = byHero.get(hId);
      loadouts[hId] = row ? {
        primary: row.primary_id, secondary: row.secondary_id,
        gadget: row.gadget_id, armor_mod: row.armor_mod_id,
      } : {
        primary: 'vx9_plasma', secondary: 'arc_blade_x1',
        gadget: 'emp_matrix', armor_mod: 'chrono_chestplate',
      };
    }

    return {
      credits: prof.credits,
      tokens: prof.tokens,
      ownedItems: [...ownedIds],
      weapons: Object.values(WEAPONS_CATALOG).map((w) => ({ ...w, owned: ownedIds.has(w.id) })),
      recipes: Object.values(ARMORY_CRAFT_RECIPES),
      loadouts,
      store: Object.values(COSMETIC_CATALOG)
        .filter((c) => c.priceCredits > 0)
        .map((c) => ({
          ...c,
          owned: prof.cosmetics.some((x) => x.id === c.id) || ownedIds.has(c.id),
        })),
    };
  }

  equipLoadout(userId, heroId, slots = {}) {
    if (!HEROES[heroId]) throw new AccountError('unknown_hero', 'Unknown hero.');
    const armory = this.getArmory(userId);
    const owned = new Set(armory.ownedItems);
    const cur = armory.loadouts[heroId];

    const pick = (slotKey, expectedSlot, fallback) => {
      const id = slots[slotKey] || fallback;
      const def = WEAPONS_CATALOG[id];
      if (!def || def.slot !== expectedSlot) throw new AccountError('invalid_item', `Invalid item for ${slotKey}.`);
      if (!owned.has(id)) throw new AccountError('item_locked', `${def.name} is not owned yet.`, 403);
      return id;
    };

    const next = {
      primary: pick('primary', 'primary', cur.primary),
      secondary: pick('secondary', 'secondary', cur.secondary),
      gadget: pick('gadget', 'gadget', cur.gadget),
      armor_mod: pick('armor_mod', 'armor_mod', cur.armor_mod),
    };

    const ts = nowSec();
    this.db.prepare(`
      INSERT INTO player_loadouts (user_id, hero_id, primary_id, secondary_id, gadget_id, armor_mod_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, hero_id) DO UPDATE SET
        primary_id = excluded.primary_id, secondary_id = excluded.secondary_id,
        gadget_id = excluded.gadget_id, armor_mod_id = excluded.armor_mod_id, updated_at = excluded.updated_at
    `).run(userId, heroId, next.primary, next.secondary, next.gadget, next.armor_mod, ts);

    return { heroId, loadout: next };
  }

  craftArmoryItem(userId, recipeId) {
    const recipe = ARMORY_CRAFT_RECIPES[recipeId];
    if (!recipe) throw new AccountError('unknown_recipe', 'Unknown crafting recipe.');
    const ts = nowSec();

    return this.db.transaction(() => {
      const already = this.db.prepare('SELECT 1 FROM player_inventory WHERE user_id = ? AND item_id = ?').get(userId, recipe.itemId);
      if (already) throw new AccountError('already_owned', 'Item already crafted.', 409);

      const prog = this.db.prepare('SELECT credits FROM player_progress WHERE user_id = ?').get(userId);
      const cur = this.db.prepare('SELECT tokens FROM player_currency WHERE user_id = ?').get(userId) || { tokens: 0 };
      if ((prog?.credits ?? 0) < recipe.creditsCost) throw new AccountError('insufficient_credits', 'Not enough Credits.');
      if (cur.tokens < recipe.tokensCost) throw new AccountError('insufficient_tokens', 'Not enough Vault Tokens.');

      if (recipe.creditsCost > 0) {
        this.db.prepare('UPDATE player_progress SET credits = credits - ?, updated_at = ? WHERE user_id = ?')
          .run(recipe.creditsCost, ts, userId);
      }
      if (recipe.tokensCost > 0) {
        this.db.prepare('UPDATE player_currency SET tokens = tokens - ?, updated_at = ? WHERE user_id = ?')
          .run(recipe.tokensCost, ts, userId);
      }
      this.db.prepare('INSERT INTO player_inventory (user_id, item_id, kind, quantity, acquired_at) VALUES (?, ?, ?, 1, ?)')
        .run(userId, recipe.itemId, recipe.kind, ts);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'armory.craft', JSON.stringify({ recipeId, itemId: recipe.itemId }), ts);
      return { crafted: recipe.itemId, name: recipe.name };
    })();
  }

  buyStoreItem(userId, itemId) {
    const item = COSMETIC_CATALOG[itemId];
    if (!item || !item.priceCredits) throw new AccountError('not_for_sale', 'Item is not available in the Credit Store.');
    const ts = nowSec();

    return this.db.transaction(() => {
      const owned = this.accounts.availableCosmetics(userId).some((c) => c.id === itemId);
      if (owned) throw new AccountError('already_owned', 'You already own this item.', 409);

      const prog = this.db.prepare('SELECT credits FROM player_progress WHERE user_id = ?').get(userId);
      if ((prog?.credits ?? 0) < item.priceCredits) {
        throw new AccountError('insufficient_credits', `Need ${item.priceCredits} Credits.`);
      }
      this.db.prepare('UPDATE player_progress SET credits = credits - ?, updated_at = ? WHERE user_id = ?')
        .run(item.priceCredits, ts, userId);
      this.db.prepare('INSERT OR IGNORE INTO player_inventory (user_id, item_id, kind, quantity, acquired_at) VALUES (?, ?, ?, 1, ?)')
        .run(userId, itemId, item.kind || 'cosmetic', ts);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'store.purchase', JSON.stringify({ itemId, credits: item.priceCredits }), ts);
      return { purchased: itemId, name: item.name, priceCredits: item.priceCredits };
    })();
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 2. DAILY MISSIONS & BATTLE PASS                                   */
  /* ══════════════════════════════════════════════════════════════════ */

  getDailyMissions(userId) {
    const day = todayKey();
    const rows = this.db.prepare('SELECT * FROM daily_mission_progress WHERE user_id = ? AND reset_day = ?').all(userId, day);
    const byKey = new Map(rows.map((r) => [r.mission_key, r]));
    return {
      resetDay: day,
      missions: DAILY_MISSION_DEFS.map((d) => {
        const r = byKey.get(d.id);
        const progress = r?.progress ?? 0;
        const claimed = !!(r?.claimed);
        return { ...d, progress: Math.min(d.target, progress), claimed, complete: progress >= d.target };
      }),
    };
  }

  claimDailyMission(userId, missionKey) {
    const def = DAILY_MISSION_DEFS.find((d) => d.id === missionKey);
    if (!def) throw new AccountError('unknown_mission', 'Unknown daily mission.');
    const day = todayKey();
    const ts = nowSec();

    return this.db.transaction(() => {
      const row = this.db.prepare(
        'SELECT * FROM daily_mission_progress WHERE user_id = ? AND mission_key = ? AND reset_day = ?',
      ).get(userId, missionKey, day);
      if (!row || row.progress < def.target) throw new AccountError('not_complete', 'Mission objective is not complete yet.');
      if (row.claimed) throw new AccountError('already_claimed', 'Reward already claimed today.', 409);

      const upd = this.db.prepare(
        'UPDATE daily_mission_progress SET claimed = 1, updated_at = ? WHERE user_id = ? AND mission_key = ? AND reset_day = ? AND claimed = 0',
      ).run(ts, userId, missionKey, day);
      if (upd.changes === 0) throw new AccountError('already_claimed', 'Reward already claimed today.', 409);

      this.#grantXpAndCredits(userId, def.rewardXp, def.rewardCredits, ts);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'daily.claim', JSON.stringify({ missionKey, day }), ts);
      return { claimed: missionKey, rewardXp: def.rewardXp, rewardCredits: def.rewardCredits };
    })();
  }

  getBattlePass(userId) {
    let row = this.db.prepare('SELECT * FROM battle_pass_progress WHERE user_id = ?').get(userId);
    if (!row) {
      const ts = nowSec();
      this.db.prepare('INSERT INTO battle_pass_progress (user_id, season_id, bp_xp, premium_unlocked, claimed_tiers_json, updated_at) VALUES (?, ?, 0, 0, ?, ?)')
        .run(userId, BATTLE_PASS_S1.id, '[]', ts);
      row = this.db.prepare('SELECT * FROM battle_pass_progress WHERE user_id = ?').get(userId);
    }
    const unlockedTier = Math.min(BATTLE_PASS_S1.tiers.length, Math.floor(row.bp_xp / BATTLE_PASS_S1.xpPerTier) + 1);
    const claimed = new Set(JSON.parse(row.claimed_tiers_json || '[]'));
    return {
      seasonId: BATTLE_PASS_S1.id,
      seasonName: BATTLE_PASS_S1.name,
      bpXp: row.bp_xp,
      xpPerTier: BATTLE_PASS_S1.xpPerTier,
      currentTier: unlockedTier,
      tierXpProgress: row.bp_xp % BATTLE_PASS_S1.xpPerTier,
      premiumUnlocked: !!row.premium_unlocked,
      premiumPriceCredits: BATTLE_PASS_S1.premiumPriceCredits,
      tiers: BATTLE_PASS_S1.tiers.map((t) => ({
        ...t,
        unlocked: t.tier <= unlockedTier,
        freeClaimed: claimed.has(`free_${t.tier}`),
        premiumClaimed: claimed.has(`premium_${t.tier}`),
      })),
    };
  }

  unlockPremiumBattlePass(userId) {
    const ts = nowSec();
    return this.db.transaction(() => {
      const bp = this.getBattlePass(userId);
      if (bp.premiumUnlocked) throw new AccountError('already_unlocked', 'Premium Pass already unlocked.', 409);
      const prog = this.db.prepare('SELECT credits FROM player_progress WHERE user_id = ?').get(userId);
      if ((prog?.credits ?? 0) < BATTLE_PASS_S1.premiumPriceCredits) {
        throw new AccountError('insufficient_credits', `Need ${BATTLE_PASS_S1.premiumPriceCredits} Credits.`);
      }
      this.db.prepare('UPDATE player_progress SET credits = credits - ?, updated_at = ? WHERE user_id = ?')
        .run(BATTLE_PASS_S1.premiumPriceCredits, ts, userId);
      this.db.prepare('UPDATE battle_pass_progress SET premium_unlocked = 1, updated_at = ? WHERE user_id = ?').run(ts, userId);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'bp.unlock_premium', JSON.stringify({ season: BATTLE_PASS_S1.id }), ts);
      return { ok: true };
    })();
  }

  claimBattlePassTier(userId, tierNum, track = 'free') {
    const tNum = Number(tierNum);
    const tier = BATTLE_PASS_S1.tiers.find((t) => t.tier === tNum);
    if (!tier) throw new AccountError('invalid_tier', 'Unknown Battle Pass tier.');
    if (track !== 'free' && track !== 'premium') throw new AccountError('invalid_track', 'Invalid track.');
    const ts = nowSec();

    return this.db.transaction(() => {
      const bp = this.getBattlePass(userId);
      if (tNum > bp.currentTier) throw new AccountError('tier_locked', 'Tier not yet unlocked.');
      if (track === 'premium' && !bp.premiumUnlocked) throw new AccountError('premium_required', 'Premium Battle Pass required.', 403);

      const row = this.db.prepare('SELECT claimed_tiers_json FROM battle_pass_progress WHERE user_id = ?').get(userId);
      const claimed = JSON.parse(row.claimed_tiers_json || '[]');
      const key = `${track}_${tNum}`;
      if (claimed.includes(key)) throw new AccountError('already_claimed', 'Tier reward already claimed.', 409);

      const reward = tier[track];
      this.#grantBpReward(userId, reward, ts);
      claimed.push(key);
      this.db.prepare('UPDATE battle_pass_progress SET claimed_tiers_json = ?, updated_at = ? WHERE user_id = ?')
        .run(JSON.stringify(claimed), ts, userId);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'bp.claim', JSON.stringify({ tier: tNum, track, reward }), ts);
      return { key, reward };
    })();
  }

  claimAllBattlePass(userId) {
    // One transaction for the whole sweep (nested tier claims run as
    // savepoints): either every claimable tier is granted, or none are.
    return this.db.transaction(() => {
      const bp = this.getBattlePass(userId);
      const results = [];
      for (const t of bp.tiers) {
        if (!t.unlocked) continue;
        if (!t.freeClaimed) results.push(this.claimBattlePassTier(userId, t.tier, 'free'));
        if (bp.premiumUnlocked && !t.premiumClaimed) results.push(this.claimBattlePassTier(userId, t.tier, 'premium'));
      }
      return { claimedCount: results.length, results };
    })();
  }

  #grantBpReward(userId, reward, ts) {
    if (reward.kind === 'credits') this.#grantXpAndCredits(userId, 0, reward.amount, ts);
    else if (reward.kind === 'tokens') {
      this.db.prepare(`
        INSERT INTO player_currency (user_id, tokens, updated_at) VALUES (?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET tokens = tokens + excluded.tokens, updated_at = excluded.updated_at
      `).run(userId, reward.amount, ts);
    } else if (reward.kind === 'cosmetic' || reward.kind === 'weapon') {
      this.db.prepare('INSERT OR IGNORE INTO player_inventory (user_id, item_id, kind, quantity, acquired_at) VALUES (?, ?, ?, 1, ?)')
        .run(userId, reward.id, reward.kind, ts);
    }
  }

  #grantXpAndCredits(userId, xpGain, creditsGain, ts) {
    const prog = this.db.prepare('SELECT * FROM player_progress WHERE user_id = ?').get(userId);
    if (!prog) return;
    let level = prog.level;
    let xp = prog.xp + xpGain;
    let levelUps = 0;
    while (xp >= PROGRESSION.xpForLevel(level) && level < PROGRESSION.maxLevel) {
      xp -= PROGRESSION.xpForLevel(level);
      level++;
      levelUps++;
    }
    this.db.prepare('UPDATE player_progress SET level = ?, xp = ?, total_xp = total_xp + ?, credits = credits + ?, updated_at = ? WHERE user_id = ?')
      .run(level, xp, xpGain, creditsGain, ts, userId);
    if (levelUps > 0) {
      this.db.prepare('UPDATE hero_progress SET skill_points = skill_points + ? WHERE user_id = ?').run(levelUps, userId);
    }
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 3. INTELLIGENCE & LORE QUIZZES                                    */
  /* ══════════════════════════════════════════════════════════════════ */

  getQuizzes(userId) {
    const day = todayKey();
    const attempts = this.db.prepare('SELECT question_id, correct FROM quiz_attempts WHERE user_id = ? AND attempt_day = ?').all(userId, day);
    const map = new Map(attempts.map((a) => [a.question_id, !!a.correct]));
    return {
      day,
      questions: QUIZ_BANK.map((q) => ({
        id: q.id,
        category: q.category,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        answeredToday: map.has(q.id),
        wasCorrect: map.get(q.id) ?? null,
      })),
    };
  }

  submitQuizAnswer(userId, questionId, choiceIndex) {
    const q = QUIZ_BANK.find((x) => x.id === questionId);
    if (!q) throw new AccountError('unknown_question', 'Unknown quiz question.');
    const idx = Number(choiceIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) {
      throw new AccountError('invalid_choice', 'Select a valid option.');
    }
    const day = todayKey();
    const ts = nowSec();

    return this.db.transaction(() => {
      const prev = this.db.prepare('SELECT 1 FROM quiz_attempts WHERE user_id = ? AND question_id = ? AND attempt_day = ?').get(userId, questionId, day);
      if (prev) throw new AccountError('already_answered', 'You already attempted this question today.', 409);

      const correct = idx === q.correctIndex;
      this.db.prepare('INSERT INTO quiz_attempts (user_id, question_id, attempt_day, correct, answered_at) VALUES (?, ?, ?, ?, ?)')
        .run(userId, questionId, day, correct ? 1 : 0, ts);

      let xpGain = 0;
      let creditsGain = 0;
      if (correct) {
        xpGain = q.difficulty === 'Warden' ? 90 : q.difficulty === 'Adept' ? 65 : 45;
        creditsGain = q.difficulty === 'Warden' ? 75 : q.difficulty === 'Adept' ? 50 : 35;
        this.#grantXpAndCredits(userId, xpGain, creditsGain, ts);
        this.db.prepare(`
          INSERT INTO daily_mission_progress (user_id, mission_key, reset_day, progress, target, claimed, updated_at)
          VALUES (?, 'daily_quiz', ?, 1, 1, 0, ?)
          ON CONFLICT (user_id, mission_key, reset_day) DO UPDATE
            SET progress = MIN(target, progress + 1), updated_at = excluded.updated_at
        `).run(userId, day, ts);
      }

      return {
        correct,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        xpGain,
        creditsGain,
      };
    })();
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 4. SOCIAL: FRIENDS, BLOCKING, REPORTING, MESSAGING, NOTIFICATIONS */
  /* ══════════════════════════════════════════════════════════════════ */

  #pairKey(a, b) {
    return a < b ? [a, b] : [b, a];
  }

  #isBlocked(a, b) {
    return !!this.db.prepare(
      'SELECT 1 FROM player_blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)',
    ).get(a, b, b, a);
  }

  listSocial(userId, onlineUserIds = new Set()) {
    const rows = this.db.prepare(`
      SELECT f.user_id, f.friend_id, f.status, f.requester_id,
             u1.username AS u1_name, u1.status_text AS u1_status,
             u2.username AS u2_name, u2.status_text AS u2_status
      FROM friendships f
      JOIN users u1 ON u1.id = f.user_id
      JOIN users u2 ON u2.id = f.friend_id
      WHERE f.user_id = ? OR f.friend_id = ?
    `).all(userId, userId);

    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const r of rows) {
      const otherId = r.user_id === userId ? r.friend_id : r.user_id;
      const otherName = r.user_id === userId ? r.u2_name : r.u1_name;
      const otherStatus = r.user_id === userId ? r.u2_status : r.u1_status;
      if (this.#isBlocked(userId, otherId)) continue;
      const item = { userId: otherId, username: otherName, statusText: otherStatus, online: onlineUserIds.has(otherId) };
      if (r.status === 'accepted') friends.push(item);
      else if (r.requester_id === userId) outgoing.push(item);
      else incoming.push(item);
    }

    const blocked = this.db.prepare(`
      SELECT b.blocked_id AS userId, u.username
      FROM player_blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.user_id = ?
    `).all(userId);

    const notifications = this.db.prepare(
      'SELECT id, kind, title, body, read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
    ).all(userId);

    return { friends, incoming, outgoing, blocked, notifications };
  }

  sendFriendRequest(userId, targetUsername) {
    const target = this.db.prepare('SELECT id, username, privacy_mode FROM users WHERE username_lc = ?').get(String(targetUsername || '').trim().toLowerCase());
    if (!target) throw new AccountError('user_not_found', 'Hero callsign not found.', 404);
    if (target.id === userId) throw new AccountError('self_request', 'Cannot add yourself as a friend.');
    if (this.#isBlocked(userId, target.id)) throw new AccountError('blocked', 'Cannot send friend request.', 403);
    if (target.privacy_mode === 'private') throw new AccountError('privacy_restricted', 'This player does not accept friend requests.', 403);

    const [u1, u2] = this.#pairKey(userId, target.id);
    const existing = this.db.prepare('SELECT * FROM friendships WHERE user_id = ? AND friend_id = ?').get(u1, u2);
    if (existing) {
      if (existing.status === 'accepted') throw new AccountError('already_friends', 'Already friends.', 409);
      if (existing.requester_id !== userId) {
        // Mutual request auto-accepts
        this.db.prepare("UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?").run(u1, u2);
        return { status: 'accepted', target: target.username };
      }
      throw new AccountError('already_pending', 'Friend request already sent.', 409);
    }
    const ts = nowSec();
    const sender = this.db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
    this.db.prepare("INSERT INTO friendships (user_id, friend_id, status, requester_id, created_at) VALUES (?, ?, 'pending', ?, ?)")
      .run(u1, u2, userId, ts);
    this.addNotification(target.id, 'friend_request', 'Friend Request', `${sender.username} wants to join your squad roster.`);
    return { status: 'pending', target: target.username };
  }

  respondFriendRequest(userId, otherUserId, accept) {
    const otherId = Number(otherUserId);
    const [u1, u2] = this.#pairKey(userId, otherId);
    const row = this.db.prepare('SELECT * FROM friendships WHERE user_id = ? AND friend_id = ?').get(u1, u2);
    if (!row || row.status !== 'pending' || row.requester_id === userId) {
      throw new AccountError('not_found', 'No pending request from that player.', 404);
    }
    if (accept) {
      this.db.prepare("UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?").run(u1, u2);
      return { status: 'accepted' };
    }
    this.db.prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?').run(u1, u2);
    return { status: 'declined' };
  }

  blockPlayer(userId, targetUsername) {
    const target = this.db.prepare('SELECT id, username FROM users WHERE username_lc = ?').get(String(targetUsername || '').trim().toLowerCase());
    if (!target) throw new AccountError('user_not_found', 'User not found.', 404);
    if (target.id === userId) throw new AccountError('invalid_target', 'Cannot block yourself.');
    const ts = nowSec();
    const [u1, u2] = this.#pairKey(userId, target.id);
    this.db.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO player_blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(userId, target.id, ts);
      this.db.prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?').run(u1, u2);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(userId, 'social.block', JSON.stringify({ targetId: target.id }), ts);
    })();
    return { blocked: target.username };
  }

  unblockPlayer(userId, targetUserId) {
    this.db.prepare('DELETE FROM player_blocks WHERE user_id = ? AND blocked_id = ?').run(userId, Number(targetUserId));
    return { ok: true };
  }

  reportPlayer(userId, { targetUsername, reason, details }) {
    const target = this.db.prepare('SELECT id, username FROM users WHERE username_lc = ?').get(String(targetUsername || '').trim().toLowerCase());
    if (!target) throw new AccountError('user_not_found', 'Reported user not found.', 404);
    if (target.id === userId) throw new AccountError('invalid_target', 'Cannot report yourself.');
    const cleanReason = String(reason || '').trim().slice(0, 60);
    if (!cleanReason) throw new AccountError('invalid_reason', 'Report reason is required.');
    const cleanDetails = String(details || '').trim().slice(0, 400);
    const ts = nowSec();
    const info = this.db.prepare(
      'INSERT INTO player_reports (reporter_id, target_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(userId, target.id, cleanReason, cleanDetails, ts);
    this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, 'social.report', JSON.stringify({ reportId: Number(info.lastInsertRowid), targetId: target.id, reason: cleanReason }), ts);
    return { reportId: Number(info.lastInsertRowid), status: 'open' };
  }

  sendDirectMessage(userId, recipientId, body) {
    const rid = Number(recipientId);
    const text = sanitizeChatText(body, 400);
    if (!text) throw new AccountError('empty_message', 'Message cannot be empty.');
    if (this.#isBlocked(userId, rid)) throw new AccountError('blocked', 'Cannot message this player.', 403);
    const [u1, u2] = this.#pairKey(userId, rid);
    const fr = this.db.prepare("SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'accepted'").get(u1, u2);
    if (!fr) throw new AccountError('not_friends', 'You can only send direct messages to friends.', 403);
    const ts = nowSec();
    const info = this.db.prepare('INSERT INTO direct_messages (sender_id, recipient_id, body, created_at) VALUES (?, ?, ?, ?)').run(userId, rid, text, ts);
    return { id: Number(info.lastInsertRowid), senderId: userId, recipientId: rid, body: text, createdAt: ts };
  }

  getDirectMessages(userId, otherUserId) {
    const oid = Number(otherUserId);
    if (!Number.isInteger(oid) || oid <= 0) throw new AccountError('invalid_user', 'Valid user ID required.');
    if (this.#isBlocked(userId, oid)) return [];
    return this.db.prepare(`
      SELECT id, sender_id AS senderId, recipient_id AS recipientId, body, created_at AS createdAt
      FROM direct_messages
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
      ORDER BY created_at DESC, id DESC LIMIT 40
    `).all(userId, oid, oid, userId).reverse();
  }

  addNotification(userId, kind, title, body) {
    this.db.prepare('INSERT INTO notifications (user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, kind, String(title).slice(0, 80), String(body).slice(0, 240), nowSec());
  }

  markNotificationsRead(userId) {
    this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(userId);
    return { ok: true };
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 5. GUILDS / CLANS                                                 */
  /* ══════════════════════════════════════════════════════════════════ */

  getMyGuild(userId) {
    const membership = this.db.prepare('SELECT guild_id, role FROM guild_members WHERE user_id = ?').get(userId);
    if (!membership) return null;
    const guild = this.db.prepare('SELECT * FROM guilds WHERE id = ?').get(membership.guild_id);
    if (!guild) return null;
    const members = this.db.prepare(`
      SELECT gm.user_id AS userId, gm.role, gm.joined_at AS joinedAt, u.username, p.level
      FROM guild_members gm
      JOIN users u ON u.id = gm.user_id
      LEFT JOIN player_progress p ON p.user_id = gm.user_id
      WHERE gm.guild_id = ?
      ORDER BY CASE gm.role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END, p.level DESC
    `).all(guild.id);
    const messages = this.db.prepare(`
      SELECT m.id, m.body, m.created_at AS createdAt, u.username
      FROM guild_messages m JOIN users u ON u.id = m.user_id
      WHERE m.guild_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT 30
    `).all(guild.id).reverse();
    return { ...guild, myRole: membership.role, members, messages };
  }

  listGuilds() {
    return this.db.prepare(`
      SELECT g.id, g.name, g.tag, g.description, g.level, g.xp, g.invite_code AS inviteCode,
             (SELECT COUNT(*) FROM guild_members gm WHERE gm.guild_id = g.id) AS memberCount
      FROM guilds g ORDER BY g.level DESC, g.xp DESC LIMIT 20
    `).all();
  }

  createGuild(userId, { name, tag, description }) {
    const cleanName = String(name || '').trim().slice(0, 32);
    const cleanTag = String(tag || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (cleanName.length < 3) throw new AccountError('invalid_name', 'Guild name must be 3-32 characters.');
    if (cleanTag.length < 2) throw new AccountError('invalid_tag', 'Guild tag must be 2-5 alphanumeric characters.');
    const gCheck = validatePlayerName(cleanName.replace(/\s+/g, '_'), { allowGuestPrefix: true });
    if (!gCheck.ok && gCheck.code !== 'invalid_username') throw new AccountError(gCheck.code, gCheck.message);

    const existing = this.db.prepare('SELECT 1 FROM guild_members WHERE user_id = ?').get(userId);
    if (existing) throw new AccountError('already_in_guild', 'Leave your current guild first.', 409);

    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const ts = nowSec();
    try {
      const guildId = this.db.transaction(() => {
        const info = this.db.prepare(`
          INSERT INTO guilds (name, tag, description, leader_id, invite_code, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(cleanName, cleanTag, String(description || '').trim().slice(0, 160), userId, code, ts);
        const gid = Number(info.lastInsertRowid);
        this.db.prepare("INSERT INTO guild_members (guild_id, user_id, role, joined_at) VALUES (?, ?, 'leader', ?)").run(gid, userId, ts);
        return gid;
      })();
      return this.getMyGuild(userId) || { id: guildId };
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new AccountError('guild_exists', 'Guild name or tag already exists.', 409);
      throw e;
    }
  }

  joinGuildByCode(userId, inviteCode) {
    const code = String(inviteCode || '').trim().toUpperCase();
    const guild = this.db.prepare('SELECT * FROM guilds WHERE invite_code = ?').get(code);
    if (!guild) throw new AccountError('guild_not_found', 'Guild invite code not found.', 404);
    const existing = this.db.prepare('SELECT 1 FROM guild_members WHERE user_id = ?').get(userId);
    if (existing) throw new AccountError('already_in_guild', 'Leave your current guild first.', 409);
    const ts = nowSec();
    this.db.prepare("INSERT INTO guild_members (guild_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)").run(guild.id, userId, ts);
    return this.getMyGuild(userId);
  }

  leaveGuild(userId) {
    const gm = this.db.prepare('SELECT guild_id, role FROM guild_members WHERE user_id = ?').get(userId);
    if (!gm) throw new AccountError('not_in_guild', 'You are not in a guild.');
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM guild_members WHERE user_id = ?').run(userId);
      const remaining = this.db.prepare('SELECT user_id FROM guild_members WHERE guild_id = ? ORDER BY joined_at ASC').all(gm.guild_id);
      if (remaining.length === 0) {
        this.db.prepare('DELETE FROM guilds WHERE id = ?').run(gm.guild_id);
      } else if (gm.role === 'leader') {
        const nextLeader = remaining[0].user_id;
        this.db.prepare("UPDATE guild_members SET role = 'leader' WHERE guild_id = ? AND user_id = ?").run(gm.guild_id, nextLeader);
        this.db.prepare('UPDATE guilds SET leader_id = ? WHERE id = ?').run(nextLeader, gm.guild_id);
      }
    })();
    return { ok: true };
  }

  postGuildMessage(userId, body) {
    const gm = this.db.prepare('SELECT guild_id FROM guild_members WHERE user_id = ?').get(userId);
    if (!gm) throw new AccountError('not_in_guild', 'Join a guild first.', 403);
    const text = sanitizeChatText(body || '', 300);
    if (!text) throw new AccountError('empty_message', 'Message cannot be empty.');
    const ts = nowSec();
    this.db.prepare('INSERT INTO guild_messages (guild_id, user_id, body, created_at) VALUES (?, ?, ?, ?)').run(gm.guild_id, userId, text, ts);
    return { ok: true };
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 6. HERO HEADQUARTERS (PERSONAL SPACE)                             */
  /* ══════════════════════════════════════════════════════════════════ */

  getHqLayout(userId) {
    let row = this.db.prepare('SELECT * FROM hq_layout WHERE user_id = ?').get(userId);
    if (!row) {
      const ts = nowSec();
      this.db.prepare('INSERT INTO hq_layout (user_id, updated_at) VALUES (?, ?)').run(userId, ts);
      row = this.db.prepare('SELECT * FROM hq_layout WHERE user_id = ?').get(userId);
    }
    return {
      theme: row.theme,
      displays: JSON.parse(row.displays_json || '[]'),
      trophies: JSON.parse(row.trophies_json || '[]'),
    };
  }

  saveHqLayout(userId, { theme, displays, trophies }) {
    const validThemes = ['penthouse_skyline', 'orbital_command', 'vault_sanctuary'];
    const cleanTheme = validThemes.includes(theme) ? theme : 'penthouse_skyline';
    const cleanDisplays = (Array.isArray(displays) ? displays : [])
      .filter((h) => HEROES[h]).slice(0, 3);
    const cleanTrophies = (Array.isArray(trophies) ? trophies : [])
      .map((t) => String(t).slice(0, 40)).slice(0, 6);
    const ts = nowSec();
    this.db.prepare(`
      INSERT INTO hq_layout (user_id, theme, displays_json, trophies_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET
        theme = excluded.theme, displays_json = excluded.displays_json,
        trophies_json = excluded.trophies_json, updated_at = excluded.updated_at
    `).run(userId, cleanTheme, JSON.stringify(cleanDisplays), JSON.stringify(cleanTrophies), ts);
    return this.getHqLayout(userId);
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 7. CREATOR STUDIO (SANDBOXED USER MAPS)                           */
  /* ══════════════════════════════════════════════════════════════════ */

  saveCustomMap(userId, rawMap) {
    const check = validateCustomMap(rawMap);
    if (!check.ok) {
      throw new AccountError('invalid_map', check.errors.join(' '));
    }
    const ts = nowSec();
    const m = check.normalized;
    const mapId = rawMap.id ? Number(rawMap.id) : null;

    if (mapId) {
      const existing = this.db.prepare('SELECT author_id FROM creator_maps WHERE id = ?').get(mapId);
      if (!existing) throw new AccountError('not_found', 'Map not found.', 404);
      if (existing.author_id !== userId) throw new AccountError('forbidden', 'Only the creator can edit this map.', 403);
      this.db.prepare(`
        UPDATE creator_maps SET title = ?, biome = ?, description = ?, map_json = ?, updated_at = ?
        WHERE id = ?
      `).run(m.title, m.biome, m.description, JSON.stringify(m), ts, mapId);
      return this.getCustomMap(mapId, userId);
    }

    const info = this.db.prepare(`
      INSERT INTO creator_maps (author_id, title, biome, description, map_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(userId, m.title, m.biome, m.description, JSON.stringify(m), ts, ts);
    return this.getCustomMap(Number(info.lastInsertRowid), userId);
  }

  publishCustomMap(userId, mapId, publish = true) {
    const row = this.db.prepare('SELECT * FROM creator_maps WHERE id = ?').get(Number(mapId));
    if (!row) throw new AccountError('not_found', 'Map not found.', 404);
    if (row.author_id !== userId) throw new AccountError('forbidden', 'Only the creator can publish this map.', 403);
    const parsed = JSON.parse(row.map_json);
    const check = validateCustomMap(parsed);
    if (!check.ok) throw new AccountError('invalid_map', check.errors.join(' '));
    this.db.prepare("UPDATE creator_maps SET published = ?, status = ?, updated_at = ? WHERE id = ?")
      .run(publish ? 1 : 0, publish ? 'published' : 'draft', nowSec(), row.id);
    return this.getCustomMap(row.id, userId);
  }

  listCustomMaps(viewerId) {
    return this.db.prepare(`
      SELECT c.id, c.author_id AS authorId, u.username AS authorName, c.title, c.biome,
             c.description, c.published, c.plays, c.likes, c.status, c.updated_at AS updatedAt
      FROM creator_maps c JOIN users u ON u.id = c.author_id
      WHERE c.published = 1 OR c.author_id = ?
      ORDER BY c.likes DESC, c.updated_at DESC LIMIT 40
    `).all(viewerId);
  }

  getCustomMap(mapId, viewerId) {
    const row = this.db.prepare(`
      SELECT c.*, u.username AS authorName
      FROM creator_maps c JOIN users u ON u.id = c.author_id
      WHERE c.id = ?
    `).get(Number(mapId));
    if (!row) throw new AccountError('not_found', 'Map not found.', 404);
    if (!row.published && row.author_id !== viewerId) throw new AccountError('forbidden', 'Map is private.', 403);
    return {
      id: row.id, authorId: row.author_id, authorName: row.authorName,
      title: row.title, biome: row.biome, description: row.description,
      published: !!row.published, plays: row.plays, likes: row.likes,
      status: row.status, data: JSON.parse(row.map_json),
    };
  }

  toggleMapLike(userId, mapId) {
    const id = Number(mapId);
    const row = this.db.prepare('SELECT id FROM creator_maps WHERE id = ? AND published = 1').get(id);
    if (!row) throw new AccountError('not_found', 'Published map not found.', 404);
    return this.db.transaction(() => {
      const has = this.db.prepare('SELECT 1 FROM creator_map_votes WHERE map_id = ? AND user_id = ?').get(id, userId);
      if (has) {
        this.db.prepare('DELETE FROM creator_map_votes WHERE map_id = ? AND user_id = ?').run(id, userId);
        this.db.prepare('UPDATE creator_maps SET likes = MAX(0, likes - 1) WHERE id = ?').run(id);
      } else {
        this.db.prepare('INSERT INTO creator_map_votes (map_id, user_id, created_at) VALUES (?, ?, ?)').run(id, userId, nowSec());
        this.db.prepare('UPDATE creator_maps SET likes = likes + 1 WHERE id = ?').run(id);
      }
      const likes = this.db.prepare('SELECT likes FROM creator_maps WHERE id = ?').get(id).likes;
      return { liked: !has, likes };
    })();
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 8. SUPPORT & RBAC LIVE-OPS ADMIN                                  */
  /* ══════════════════════════════════════════════════════════════════ */

  createSupportTicket(userId, { category, subject, message }) {
    const cat = String(category || 'general').slice(0, 32);
    const subj = String(subject || '').trim().slice(0, 100);
    const msg = String(message || '').trim().slice(0, 1000);
    if (subj.length < 3 || msg.length < 5) throw new AccountError('invalid_ticket', 'Provide a subject and detailed message.');
    const ts = nowSec();
    const info = this.db.prepare(
      'INSERT INTO support_tickets (user_id, category, subject, message, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(userId, cat, subj, msg, ts, ts);
    return { id: Number(info.lastInsertRowid), status: 'open' };
  }

  listSupportTickets(userId) {
    return this.db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(userId);
  }

  requireStaff(userId) {
    const row = this.db.prepare('SELECT role FROM users WHERE id = ?').get(userId);
    if (!row || (row.role !== 'admin' && row.role !== 'moderator')) {
      throw new AccountError('forbidden', 'Staff permissions required.', 403);
    }
    return row.role;
  }

  getPublicFlags() {
    const rows = this.db.prepare('SELECT flag_key, enabled FROM feature_flags').all();
    const flags = {};
    for (const r of rows) flags[r.flag_key] = !!r.enabled;
    return flags;
  }

  adminOverview(staffUserId) {
    this.requireStaff(staffUserId);
    return {
      totals: {
        users: this.db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
        matches: this.db.prepare('SELECT COUNT(*) AS n FROM match_history').get().n,
        realmRuns: this.db.prepare('SELECT COUNT(*) AS n FROM realm_runs').get().n,
        guilds: this.db.prepare('SELECT COUNT(*) AS n FROM guilds').get().n,
        creatorMaps: this.db.prepare('SELECT COUNT(*) AS n FROM creator_maps').get().n,
        openReports: this.db.prepare("SELECT COUNT(*) AS n FROM player_reports WHERE status = 'open'").get().n,
        openTickets: this.db.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'").get().n,
      },
      reports: this.db.prepare(`
        SELECT r.*, u1.username AS reporterName, u2.username AS targetName
        FROM player_reports r
        JOIN users u1 ON u1.id = r.reporter_id
        JOIN users u2 ON u2.id = r.target_id
        ORDER BY r.created_at DESC LIMIT 30
      `).all(),
      tickets: this.db.prepare(`
        SELECT t.*, u.username FROM support_tickets t JOIN users u ON u.id = t.user_id
        ORDER BY t.created_at DESC LIMIT 30
      `).all(),
      flags: this.db.prepare('SELECT * FROM feature_flags ORDER BY flag_key').all(),
      recentAudit: this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 30').all(),
    };
  }

  adminSetFeatureFlag(staffUserId, flagKey, enabled, description = '') {
    this.requireStaff(staffUserId);
    const key = String(flagKey || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 48);
    if (!key) throw new AccountError('invalid_flag', 'Flag key is required.');
    const ts = nowSec();
    this.db.prepare(`
      INSERT INTO feature_flags (flag_key, enabled, description, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (flag_key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at
    `).run(key, enabled ? 1 : 0, String(description).slice(0, 140), staffUserId, ts);
    this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(staffUserId, 'admin.flag', JSON.stringify({ key, enabled: !!enabled }), ts);
    return { key, enabled: !!enabled };
  }

  adminReviewReport(staffUserId, reportId, status) {
    this.requireStaff(staffUserId);
    if (!['reviewed', 'dismissed'].includes(status)) throw new AccountError('invalid_status', 'Invalid report status.');
    this.db.prepare('UPDATE player_reports SET status = ?, reviewed_by = ? WHERE id = ?').run(status, staffUserId, Number(reportId));
    this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(staffUserId, 'admin.report_review', JSON.stringify({ reportId: Number(reportId), status }), nowSec());
    return { ok: true };
  }

  adminSetBan(staffUserId, targetUserId, banned, reason = '') {
    const role = this.requireStaff(staffUserId);
    if (role !== 'admin') throw new AccountError('forbidden', 'Admin role required for account bans.', 403);
    const tid = Number(targetUserId);
    if (tid === staffUserId) throw new AccountError('invalid_target', 'Cannot ban your own account.');
    this.db.transaction(() => {
      this.db.prepare('UPDATE users SET banned = ?, ban_reason = ? WHERE id = ?').run(banned ? 1 : 0, String(reason || '').slice(0, 160), tid);
      if (banned) this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(tid);
      this.db.prepare('INSERT INTO audit_log (user_id, action, meta_json, created_at) VALUES (?, ?, ?, ?)')
        .run(staffUserId, banned ? 'admin.ban' : 'admin.unban', JSON.stringify({ targetUserId: tid, reason }), nowSec());
    })();
    return { ok: true };
  }
}

export default EcosystemService;
