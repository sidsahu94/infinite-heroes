/**
 * UNIT & SERVICE TESTS — Expanded Ecosystem (Customization, Armory, Store,
 * Battle Pass, Quizzes, Social, Guilds, Creator Studio, Account Lifecycle, RBAC)
 */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openDatabase } from '../../server/db.js';
import Accounts from '../../server/accounts.js';
import EcosystemService from '../../server/ecosystem.js';
import { HEROES, QUIZ_BANK } from '../../shared/content.js';
import { sanitizeCustomization } from '../../shared/customization.js';
import { validateCustomMap } from '../../shared/creator.js';

const DIR = mkdtempSync(path.join(tmpdir(), 'ih-eco-'));
const DB_FILE = path.join(DIR, 'test.db');
const db = openDatabase(DB_FILE);
const accounts = new Accounts(db);
const eco = new EcosystemService(db, accounts);

after(() => {
  try { db.close(); } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

let seq = 0;
function makeUser(prefix = 'eco') {
  seq += 1;
  return accounts.register({
    username: `${prefix}_${seq}`,
    password: 'strong-test-password-123',
    email: `${prefix}${seq}@example.test`,
  });
}

test('sanitizeCustomization clamps scale and validates colors/enums', () => {
  const clean = sanitizeCustomization(HEROES.vector_warden, {
    helmetStyle: 'crest',
    backStyle: 'wings',
    materialFinish: 'chrome',
    armorScale: 99,
    primaryColor: '#ff00aa',
    secondaryColor: 'bad_hex',
  });
  assert.equal(clean.helmetStyle, 'crest');
  assert.equal(clean.backStyle, 'wings');
  assert.equal(clean.materialFinish, 'chrome');
  assert.equal(clean.armorScale, 1.18);
  assert.equal(clean.primaryColor, 0xff00aa);
  assert.equal(clean.secondaryColor, HEROES.vector_warden.colors.secondary);
});

test('validateCustomMap accepts valid maps and rejects out-of-bounds or broken links', () => {
  const valid = validateCustomMap({
    title: 'Vault Gauntlet',
    biome: 'forbidden_ruins',
    objects: [
      { id: 'p1', type: 'pressure_plate', x: 0, y: 0, z: 0 },
      { id: 'ob1', type: 'cipher_obelisk', x: 10, y: 0, z: 5 },
    ],
    links: [{ triggerId: 'p1', delaySec: 1, targetId: 'ob1', action: 'spawn_reward' }],
  });
  assert.equal(valid.ok, true);

  const badBounds = validateCustomMap({
    title: 'Too Far',
    objects: [{ id: 'ob1', type: 'cipher_obelisk', x: 200, y: 0, z: 0 }],
    links: [],
  });
  assert.equal(badBounds.ok, false);

  const badLink = validateCustomMap({
    title: 'Missing Target',
    objects: [{ id: 'ob1', type: 'cipher_obelisk', x: 0, y: 0, z: 0 }],
    links: [{ triggerId: 'ob1', targetId: 'ghost', action: 'open_door' }],
  });
  assert.equal(badLink.ok, false);
});

test('QUIZ_BANK questions all have valid options, answer key, and explanation', () => {
  assert.ok(QUIZ_BANK.length >= 10);
  for (const q of QUIZ_BANK) {
    assert.ok(q.id && q.question && q.explanation);
    assert.equal(q.options.length, 4);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < 4);
  }
});

test('hero customization + cosmetic equip persist and enforce ownership', () => {
  const u = makeUser('cust');
  const saved = accounts.saveHeroCustomization(u.userId, 'vector_warden', {
    helmetStyle: 'visor',
    backStyle: 'cape',
    materialFinish: 'plasma',
    primaryColor: '#112233',
  });
  assert.equal(saved.config.backStyle, 'cape');

  // Locked cosmetic refused
  assert.throws(() => accounts.equipCosmetic(u.userId, 'vector_warden', 'warden_chronos'), /not unlocked/i);

  const prof = accounts.getProfile(u.userId);
  assert.equal(prof.customizations.vector_warden.backStyle, 'cape');
  assert.equal(prof.customizations.vector_warden.primaryColor, 0x112233);
});

test('armory crafting & credit store enforce balances and prevent duplicate buys', () => {
  const u = makeUser('arm');
  // Seed earned credits + tokens directly as server progression would
  db.prepare('UPDATE player_progress SET credits = 2000 WHERE user_id = ?').run(u.userId);
  db.prepare('INSERT INTO player_currency (user_id, tokens, updated_at) VALUES (?, 3, 1)').run(u.userId);

  const crafted = eco.craftArmoryItem(u.userId, 'craft_volt_mk4');
  assert.equal(crafted.crafted, 'volt_mk4');
  assert.throws(() => eco.craftArmoryItem(u.userId, 'craft_volt_mk4'), /already crafted/i);

  const eq = eco.equipLoadout(u.userId, 'vector_warden', { primary: 'volt_mk4' });
  assert.equal(eq.loadout.primary, 'volt_mk4');

  const bought = eco.buyStoreItem(u.userId, 'warden_pristine');
  assert.equal(bought.purchased, 'warden_pristine');
  const equipSkin = accounts.equipCosmetic(u.userId, 'vector_warden', 'warden_pristine');
  assert.equal(equipSkin.equippedCosmetic, 'warden_pristine');
});

test('battle pass unlock + tier claims are atomic and idempotent', () => {
  const u = makeUser('bp');
  db.prepare('UPDATE player_progress SET credits = 2000 WHERE user_id = ?').run(u.userId);
  eco.unlockPremiumBattlePass(u.userId);
  const c1 = eco.claimBattlePassTier(u.userId, 1, 'free');
  assert.equal(c1.reward.kind, 'credits');
  assert.throws(() => eco.claimBattlePassTier(u.userId, 1, 'free'), /already claimed/i);

  const cPrem = eco.claimBattlePassTier(u.userId, 1, 'premium');
  assert.equal(cPrem.reward.id, 'emote_salute');
});

test('quizzes verify answers server-side and forbid double submission per day', () => {
  const u = makeUser('quiz');
  const list = eco.getQuizzes(u.userId);
  assert.equal(list.questions[0].correctIndex, undefined, 'correctIndex must never leak before submission');

  const q = QUIZ_BANK[0];
  const res = eco.submitQuizAnswer(u.userId, q.id, q.correctIndex);
  assert.equal(res.correct, true);
  assert.ok(res.xpGain > 0 && res.creditsGain > 0);
  assert.throws(() => eco.submitQuizAnswer(u.userId, q.id, q.correctIndex), /already attempted/i);
});

test('social friends, DM, blocking, reporting, and guilds enforce safety rules', () => {
  const a = makeUser('soca');
  const b = makeUser('socb');

  // Cannot DM before being friends
  assert.throws(() => eco.sendDirectMessage(a.userId, b.userId, 'hi'), /friends/i);

  eco.sendFriendRequest(a.userId, b.username);
  eco.respondFriendRequest(b.userId, a.userId, true);
  const dm = eco.sendDirectMessage(a.userId, b.userId, 'Ready for Sector 9?');
  assert.equal(dm.body, 'Ready for Sector 9?');

  // Report & block
  const rep = eco.reportPlayer(a.userId, { targetUsername: b.username, reason: 'spam' });
  assert.equal(rep.status, 'open');

  eco.blockPlayer(a.userId, b.username);
  assert.throws(() => eco.sendDirectMessage(b.userId, a.userId, 'still there?'), /cannot message/i);

  // Guild lifecycle
  const g = eco.createGuild(a.userId, { name: 'Vanguard Prime', tag: 'VGP' });
  eco.joinGuildByCode(b.userId, g.invite_code);
  eco.postGuildMessage(b.userId, 'Reporting for duty.');
  const myG = eco.getMyGuild(a.userId);
  assert.equal(myG.members.length, 2);
  assert.equal(myG.messages.length, 1);

  eco.leaveGuild(a.userId);
  const afterLeave = eco.getMyGuild(b.userId);
  assert.equal(afterLeave.myRole, 'leader', 'leadership transfers cleanly');
});

test('creator studio saves, publishes, and toggles likes', () => {
  const u = makeUser('cr');
  const saved = eco.saveCustomMap(u.userId, {
    title: 'Laser Gauntlet',
    biome: 'cosmic_rift',
    objects: [
      { id: 'pl1', type: 'pressure_plate', x: 0, y: 0, z: 0 },
      { id: 'rw1', type: 'reward_spawner', x: 12, y: 0, z: 0 },
    ],
    links: [{ triggerId: 'pl1', targetId: 'rw1', action: 'spawn_reward', delaySec: 0 }],
  });
  const pub = eco.publishCustomMap(u.userId, saved.id, true);
  assert.equal(pub.published, true);
  const liked = eco.toggleMapLike(u.userId, saved.id);
  assert.equal(liked.liked, true);
  assert.equal(liked.likes, 1);
});

test('account lifecycle (password change, export, delete) and RBAC admin enforcement', () => {
  const player = makeUser('acct');
  assert.throws(() => eco.adminOverview(player.userId), /Staff permissions required/i);

  // Promote to admin in DB and verify access
  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(player.userId);
  const ov = eco.adminOverview(player.userId);
  assert.ok(ov.totals.users >= 1);

  const exported = accounts.exportAccountData(player.userId);
  assert.equal(exported.profile.username, player.username);
  assert.equal(JSON.stringify(exported).includes('password_hash'), false);

  const rot = accounts.changePassword(player.userId, 'strong-test-password-123', 'new-strong-password-456');
  assert.equal(rot.ok, true);

  const del = accounts.deleteAccount(player.userId, 'new-strong-password-456');
  assert.equal(del.deleted, true);
  assert.throws(() => accounts.getProfile(player.userId), /not found/i);
});
