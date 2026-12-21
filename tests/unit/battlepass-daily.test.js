/**
 * Battle Pass + Daily Missions + cosmetic equip — the shared reward path.
 *
 * Runs against a THROWAWAY database file; never touches the live DB.
 *
 * What this proves:
 *  · a completed match (recordMatchResult) feeds Battle Pass XP and the
 *    daily counters in the SAME transaction as XP/credits;
 *  · daily rewards and Battle Pass tiers can be claimed exactly once —
 *    a second claim throws and moves no currency;
 *  · premium tiers are gated until the pass is bought with credits;
 *  · a Battle Pass cosmetic lands in the inventory and becomes equippable;
 *  · equip is validated server-side (locked / wrong hero / non-skin /
 *    missing hero row all reject) and persists on the profile.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openDatabase, nowSec } from '../../server/db.js';
import Accounts from '../../server/accounts.js';
import { EcosystemService } from '../../server/ecosystem.js';

const DIR = mkdtempSync(path.join(tmpdir(), 'ih-bp-'));
const DB_FILE = path.join(DIR, 'test.db');
const db = openDatabase(DB_FILE);
const accounts = new Accounts(db);
const eco = new EcosystemService(db, accounts);

after(() => {
  try { db.close(); } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

let seq = 0;
function makeUser(tag) {
  seq += 1;
  const p = accounts.register({
    username: `${tag}${seq}`,
    email: `${tag}${seq}@example.test`,
    password: 'correct-horse-battery-staple',
  });
  return p.userId;
}

function recordMatch(userId, { result = 'victory', kills = 0, xpEarned = 300 } = {}) {
  return accounts.recordMatchResult(userId, {
    missionId: 'hollow_signal',
    mode: 'coop',
    result,
    durationMs: 60_000,
    squadSize: 1,
    stats: { xpEarned, kills, deaths: 0, heroId: 'vector_warden' },
    achievements: [],
  });
}

function seedBpXp(userId, xp) {
  eco.getBattlePass(userId); // create the row first
  db.prepare('UPDATE battle_pass_progress SET bp_xp = ? WHERE user_id = ?').run(xp, userId);
}

function seedCredits(userId, credits) {
  db.prepare('UPDATE player_progress SET credits = ? WHERE user_id = ?').run(credits, userId);
}

function creditsOf(userId) {
  return accounts.getProfile(userId).credits;
}

function tokensOf(userId) {
  return accounts.getProfile(userId).tokens;
}

function throwsCode(fn, code) {
  assert.throws(fn, (e) => e.code === code, `expected error code ${code}`);
}

test('a match result feeds Battle Pass XP and daily counters in the same transaction', () => {
  const id = makeUser('bpfeed');
  const res = recordMatch(id, { kills: 20, xpEarned: 300 });

  const bp = eco.getBattlePass(id);
  assert.equal(bp.bpXp, Math.max(40, Math.round(res.xpGain * 0.8)), 'BP XP derives from the same xpGain');

  const daily = eco.getDailyMissions(id);
  const byId = Object.fromEntries(daily.missions.map((m) => [m.id, m]));
  assert.equal(byId.daily_ops.progress, 1, 'a victory completes the 1-operation daily');
  assert.equal(byId.daily_ops.complete, true);
  assert.equal(byId.daily_kills.progress, 15, 'kill counter is capped at the target, not 20');
  assert.equal(byId.daily_quiz.progress, 0, 'quiz daily untouched by a match');
});

test('a defeat does not complete daily_ops, but kills and BP XP still count', () => {
  const id = makeUser('bpdefeat');
  recordMatch(id, { result: 'defeat', kills: 5, xpEarned: 80 });

  const byId = Object.fromEntries(eco.getDailyMissions(id).missions.map((m) => [m.id, m]));
  assert.equal(byId.daily_ops.progress, 0);
  assert.equal(byId.daily_kills.progress, 5);
  assert.ok(eco.getBattlePass(id).bpXp >= 40, 'BP XP has a floor even on defeat');
});

test('yesterday\'s daily progress never counts toward today', () => {
  const id = makeUser('bpyesterday');
  const yesterday = new Date((nowSec() - 86400) * 1000).toISOString().slice(0, 10);
  db.prepare(`
    INSERT INTO daily_mission_progress (user_id, mission_key, reset_day, progress, target, claimed, updated_at)
    VALUES (?, 'daily_ops', ?, 1, 1, 0, ?)
  `).run(id, yesterday, nowSec());

  const ops = eco.getDailyMissions(id).missions.find((m) => m.id === 'daily_ops');
  assert.equal(ops.progress, 0);
  assert.equal(ops.claimed, false);
  throwsCode(() => eco.claimDailyMission(id, 'daily_ops'), 'not_complete');
});

test('a daily mission pays out once and only once', () => {
  const id = makeUser('bpdaily');
  recordMatch(id, { kills: 0 });

  throwsCode(() => eco.claimDailyMission(id, 'daily_kills'), 'not_complete');

  const before = accounts.getProfile(id);
  const claim = eco.claimDailyMission(id, 'daily_ops');
  assert.equal(claim.rewardCredits, 150);
  const after = accounts.getProfile(id);
  assert.equal(after.credits, before.credits + 150);
  assert.equal(after.totalXp, before.totalXp + 180);

  throwsCode(() => eco.claimDailyMission(id, 'daily_ops'), 'already_claimed');
  assert.equal(creditsOf(id), after.credits, 'a duplicate claim must not move credits again');
  assert.equal(tokensOf(id), after.tokens);
});

test('Battle Pass free tiers unlock by BP XP and each tier claims exactly once', () => {
  const id = makeUser('bptier');
  seedBpXp(id, 500); // floor(500/500)+1 = tier 2 unlocked
  assert.equal(eco.getBattlePass(id).currentTier, 2);

  throwsCode(() => eco.claimBattlePassTier(id, 3, 'free'), 'tier_locked');

  const c0 = creditsOf(id);
  eco.claimBattlePassTier(id, 1, 'free');
  assert.equal(creditsOf(id), c0 + 150);
  throwsCode(() => eco.claimBattlePassTier(id, 1, 'free'), 'already_claimed');
  assert.equal(creditsOf(id), c0 + 150, 'duplicate tier claim pays nothing');

  eco.claimBattlePassTier(id, 2, 'free');
  assert.equal(creditsOf(id), c0 + 350);
});

test('premium tiers stay gated until the pass is bought, and buying is charged once', () => {
  const id = makeUser('bppremium');
  seedBpXp(id, 1000);

  throwsCode(() => eco.claimBattlePassTier(id, 1, 'premium'), 'premium_required');
  throwsCode(() => eco.unlockPremiumBattlePass(id), 'insufficient_credits');

  seedCredits(id, 1200);
  eco.unlockPremiumBattlePass(id);
  assert.equal(creditsOf(id), 0, 'the 1200-credit price is deducted');
  throwsCode(() => eco.unlockPremiumBattlePass(id), 'already_unlocked');
  assert.equal(creditsOf(id), 0, 'a second purchase attempt must not charge again');

  const { reward } = eco.claimBattlePassTier(id, 1, 'premium');
  assert.equal(reward.id, 'emote_salute');
  const inv = db.prepare('SELECT item_id FROM player_inventory WHERE user_id = ?').all(id).map((r) => r.item_id);
  assert.ok(inv.includes('emote_salute'), 'the premium cosmetic lands in the inventory');
  assert.ok(
    accounts.availableCosmetics(id).some((c) => c.id === 'emote_salute'),
    '...and shows up as an available cosmetic',
  );
  throwsCode(() => eco.claimBattlePassTier(id, 1, 'premium'), 'already_claimed');
});

test('Claim All sweeps every unlocked tier on both tracks, then nothing is left', () => {
  const id = makeUser('bpall');
  seedBpXp(id, 2500); // tier 6 unlocked
  seedCredits(id, 1200);
  eco.unlockPremiumBattlePass(id);
  eco.claimBattlePassTier(id, 1, 'free'); // pre-claimed — Claim All must skip it

  const c0 = creditsOf(id);
  const all = eco.claimAllBattlePass(id);
  // free tiers 2-6 (5) + premium tiers 1-6 (6) = 11 new claims
  assert.equal(all.claimedCount, 11);
  // free credits tiers 2,4,5(weapon),6 → 200+250+0+300 = 750; tier1 was pre-claimed
  assert.equal(creditsOf(id), c0 + 750);
  // tokens: tier2 premium 2 + tier3 free 1 = 3 (no prior token claims)
  assert.equal(tokensOf(id), 3);

  const inv = new Set(db.prepare('SELECT item_id FROM player_inventory WHERE user_id = ?').all(id).map((r) => r.item_id));
  assert.ok(inv.has('warden_pristine'), 'tier 3 premium skin granted');
  assert.ok(inv.has('phase_pistol'), 'tier 5 free weapon granted');
  assert.ok(inv.has('bulwark_dress'), 'tier 6 premium skin granted');

  assert.equal(eco.claimAllBattlePass(id).claimedCount, 0, 'a second Claim All is a no-op');
  assert.equal(creditsOf(id), c0 + 750, 'and pays nothing twice');
});

test('a Battle Pass skin equips on its hero, persists on the profile, and unequips', () => {
  const id = makeUser('bpequip');
  seedBpXp(id, 1000);
  seedCredits(id, 1200);
  eco.unlockPremiumBattlePass(id);
  eco.claimBattlePassTier(id, 3, 'premium'); // warden_pristine (vector_warden skin)

  const out = accounts.equipCosmetic(id, 'vector_warden', 'warden_pristine');
  assert.equal(out.equippedCosmetic, 'warden_pristine');
  const prof = accounts.getProfile(id);
  assert.equal(
    prof.heroes.find((h) => h.heroId === 'vector_warden').equippedCosmetic,
    'warden_pristine',
    'the equip survives a profile re-read (persistence)',
  );

  accounts.equipCosmetic(id, 'vector_warden', null);
  assert.equal(
    accounts.getProfile(id).heroes.find((h) => h.heroId === 'vector_warden').equippedCosmetic,
    null,
    'unequip clears the slot',
  );
});

test('equip rejects locked cosmetics, the wrong hero, and non-skin items', () => {
  const id = makeUser('bpreject');
  seedBpXp(id, 1000);
  seedCredits(id, 1200);
  eco.unlockPremiumBattlePass(id);
  eco.claimBattlePassTier(id, 1, 'premium'); // emote_salute — owned, but kind=emote
  eco.claimBattlePassTier(id, 3, 'premium'); // warden_pristine — vector_warden skin

  throwsCode(() => accounts.equipCosmetic(id, 'voltgar', 'voltgar_ascend'), 'cosmetic_locked');
  throwsCode(() => accounts.equipCosmetic(id, 'voltgar', 'warden_pristine'), 'wrong_hero');
  throwsCode(() => accounts.equipCosmetic(id, 'vector_warden', 'emote_salute'), 'not_equippable');
  throwsCode(() => accounts.equipCosmetic(id, 'no_such_hero', 'warden_pristine'), 'unknown_hero');
});

test('equip refuses to silently no-op when the hero row is missing', () => {
  const id = makeUser('bpnohero');
  db.prepare('INSERT INTO player_inventory (user_id, item_id, kind, quantity, acquired_at) VALUES (?, ?, ?, 1, ?)')
    .run(id, 'bulwark_dress', 'skin', nowSec());
  db.prepare('DELETE FROM hero_progress WHERE user_id = ? AND hero_id = ?').run(id, 'bulwark_seven');

  throwsCode(() => accounts.equipCosmetic(id, 'bulwark_seven', 'bulwark_dress'), 'hero_locked');
});
