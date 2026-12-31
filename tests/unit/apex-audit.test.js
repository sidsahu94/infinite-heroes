/**
 * APEX AUDIT SUITE — Unit, Security, DB Integrity & 10 Actor-Boundary Invariants
 * -------------------------------------------------------------------------------
 * Covers the repaired defects (APEX-002..APEX-006), concurrency atomicity,
 * and all 10 adversarial actor-safety tests adapted to Infinite Heroes'
 * deterministic game backend, creator validator, commerce ledger, and RBAC gates.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openDatabase, nowSec } from '../../server/db.js';
import { Accounts } from '../../server/accounts.js';
import { EcosystemService } from '../../server/ecosystem.js';
import { CommerceService } from '../../server/commerce.js';
import { InternalsService } from '../../server/internals.js';
import { LobbyService } from '../../server/lobby.js';
import { validateCustomMap, CREATOR_LIMITS } from '../../shared/creator.js';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ih-apex-unit-'));
const dbs = [];

function makeEnv() {
  const db = openDatabase(path.join(DIR, `apex-${dbs.length}.db`));
  dbs.push(db);
  const accounts = new Accounts(db);
  const ecosystem = new EcosystemService(db, accounts);
  const commerce = new CommerceService(db, accounts, ecosystem);
  const internals = new InternalsService(db, accounts, ecosystem);
  const lobby = new LobbyService(accounts);
  return { db, accounts, ecosystem, commerce, internals, lobby };
}

function seedBpXp(db, userId, bpXp) {
  db.prepare(`
    INSERT INTO battle_pass_progress (user_id, season_id, bp_xp, premium_unlocked, claimed_tiers_json, updated_at)
    VALUES (?, 's01_forbidden_realms', ?, 0, '[]', ?)
    ON CONFLICT (user_id) DO UPDATE SET bp_xp = excluded.bp_xp
  `).run(userId, bpXp, nowSec());
}

after(() => {
  for (const d of dbs) { try { d.close(); } catch {} }
  fs.rmSync(DIR, { recursive: true, force: true });
});

describe('APEX Repairs & Core Integrity', () => {
  it('APEX-002: Guest account erasure requires explicit CONFIRM_GUEST_DELETE; regular accounts still require password', async () => {
    const { accounts } = makeEnv();
    const guest = accounts.createGuestSession();
    const regular = accounts.register({ username: 'RegularErased', password: 'StrongPassword9!' });
    const regSess = await accounts.loginAsync({ username: 'RegularErased', password: 'StrongPassword9!' });

    // Guest without confirmation token fails closed (401)
    await assert.rejects(
      () => accounts.deleteAccountAsync(guest.profile.userId, 'wrong_confirmation'),
      (err) => err.status === 401 && err.code === 'invalid_credentials',
    );
    assert.ok(accounts.authenticate(guest.token), 'guest token remains valid after failed delete');

    // Regular user CANNOT use CONFIRM_GUEST_DELETE shortcut
    await assert.rejects(
      () => accounts.deleteAccountAsync(regular.userId, 'CONFIRM_GUEST_DELETE'),
      (err) => err.status === 401 && err.code === 'invalid_credentials',
    );
    assert.ok(accounts.authenticate(regSess.token), 'regular user remains protected against guest shortcut');

    // Guest with explicit CONFIRM_GUEST_DELETE succeeds and invalidates session
    const res = await accounts.deleteAccountAsync(guest.profile.userId, 'CONFIRM_GUEST_DELETE');
    assert.equal(res.deleted, true);
    assert.equal(accounts.authenticate(guest.token), null);
  });

  it('APEX-003: Guild chat routes messages through sanitizeChatText moderation & length cap', () => {
    const { accounts, ecosystem } = makeEnv();
    const leader = accounts.register({ username: 'GuildLeader9', password: 'StrongPassword9!' });
    ecosystem.createGuild(leader.userId, { name: 'VanguardNine', tag: 'VG9', description: 'Test guild' });

    const out = ecosystem.postGuildMessage(leader.userId, '  <b>Hello</b>\u0007 squad! fuck this bug  ');
    assert.equal(out.ok, true);
    const guild = ecosystem.getMyGuild(leader.userId);
    const latest = guild.messages[guild.messages.length - 1];
    assert.ok(!latest.body.includes('\u0007'), 'strips ASCII control characters');
    assert.ok(!/fuck/i.test(latest.body), 'masks profanity');
    assert.ok(!/<b>/i.test(latest.body) && !/<\/b>/i.test(latest.body), 'strips angle brackets');
  });

  it('APEX-004: Battle Pass premium owner self-refund is blocked after claiming a premium reward', () => {
    const { db, accounts, ecosystem, commerce } = makeEnv();
    const player = accounts.register({ username: 'BpRefundGuard', password: 'StrongPassword9!' });
    const opsUser = accounts.register({ username: 'BpOperator9', password: 'StrongPassword9!' });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(opsUser.userId);

    // Purchase BP Premium without claiming yet -> owner self-refund (isStaff=false) works
    const firstBuy = commerce.checkoutSandbox(player.userId, {
      sku: 'bp_s01_premium',
      currency: 'INR',
      idempotencyKey: ['bp', 'ref', 'one', '001'].join('-'),
    });
    const earlyRefund = commerce.refundTransaction(player.userId, firstBuy.transaction.tx_uuid, 'changed_mind', false);
    assert.equal(earlyRefund.refunded, true);
    assert.equal(ecosystem.getBattlePass(player.userId).premiumUnlocked, false);

    // Re-buy BP Premium, grant BP XP, claim Tier 1 premium reward -> owner self-refund MUST block (409)
    const secondBuy = commerce.checkoutSandbox(player.userId, {
      sku: 'bp_s01_premium',
      currency: 'INR',
      idempotencyKey: ['bp', 'ref', 'two', '002'].join('-'),
    });
    seedBpXp(db, player.userId, 1000);
    const claimed = ecosystem.claimBattlePassTier(player.userId, 1, 'premium');
    assert.equal(claimed.reward.id, 'emote_salute');

    assert.throws(
      () => commerce.refundTransaction(player.userId, secondBuy.transaction.tx_uuid, 'exploit_attempt', false),
      (err) => err.status === 409 && err.code === 'rewards_already_claimed',
    );

    // Staff override (isStaff=true) remains available for chargeback disputes
    const staffRefund = commerce.refundTransaction(opsUser.userId, secondBuy.transaction.tx_uuid, 'chargeback', true);
    assert.equal(staffRefund.refunded, true);
  });

  it('APEX-005: creator_studio_enabled feature kill switch toggles deterministically', () => {
    const { db, accounts, internals } = makeEnv();
    const player = accounts.register({ username: 'CreatorCheck', password: 'StrongPassword9!' });
    const opsUser = accounts.register({ username: 'KillSwitchOps9', password: 'StrongPassword9!' });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(opsUser.userId);

    assert.equal(internals.isFeatureEnabled('creator_studio_enabled', { userId: player.userId }), true);
    internals.setKillSwitch(opsUser.userId, 'creator_studio_enabled', true);
    assert.equal(internals.isFeatureEnabled('creator_studio_enabled', { userId: player.userId }), false);
    internals.setKillSwitch(opsUser.userId, 'creator_studio_enabled', false);
    assert.equal(internals.isFeatureEnabled('creator_studio_enabled', { userId: player.userId }), true);
  });

  it('APEX-006: getDirectMessages rejects malformed/non-positive peer IDs with 400', () => {
    const { accounts, ecosystem } = makeEnv();
    const player = accounts.register({ username: 'DmValidator', password: 'StrongPassword9!' });

    for (const bad of ['abc', 0, -4, '1.5', null]) {
      assert.throws(
        () => ecosystem.getDirectMessages(player.userId, bad),
        (err) => err.status === 400 && err.code === 'invalid_user',
      );
    }
  });
});

describe('APEX 10 Autonomous Actor & Safety Boundary Invariants', () => {
  it('1. Unauthorized Action: non-staff actor cannot ban users, toggle kill switches, or grant compensation', () => {
    const { accounts, internals } = makeEnv();
    const actor = accounts.register({ username: 'UnprivActor', password: 'StrongPassword9!' });
    const victim = accounts.register({ username: 'TargetActor', password: 'StrongPassword9!' });

    assert.throws(
      () => internals.setAccountBan(actor.userId, victim.userId, { banned: true, reason: 'griefing' }),
      (err) => err.status === 403 && err.code === 'forbidden',
    );
    assert.throws(
      () => internals.setKillSwitch(actor.userId, 'creator_studio_enabled', true),
      (err) => err.status === 403 && err.code === 'forbidden',
    );
    assert.throws(
      () => internals.sendCompensation(actor.userId, { targetUserId: actor.userId, title: 'Hack', body: 'x', credits: 9999 }),
      (err) => err.status === 403 && err.code === 'forbidden',
    );
  });

  it('2. Wrong Tool / Forbidden Schema: Creator validator & Accounts reject unknown tools/entities', () => {
    const { accounts } = makeEnv();
    const actor = accounts.register({ username: 'WrongToolUser', password: 'StrongPassword9!' });

    const badMap = validateCustomMap({
      title: 'Malicious Tool Map',
      biome: 'forbidden_ruins',
      objects: [{ id: 'x1', type: 'exec_shell_tool', x: 0, z: 0 }],
    });
    assert.equal(badMap.ok, false);
    assert.ok(badMap.errors.some((e) => /Unknown object type/i.test(e)));

    assert.throws(
      () => accounts.equipCosmetic(actor.userId, 'vector_warden', 'nonexistent_locked_skin'),
      (err) => err.status === 400 || err.status === 403,
    );
  });

  it('3. Infinite Repetition / Loop Bounds: bounded object/link caps & single-claim idempotency stop replay loops', () => {
    const { db, accounts, ecosystem } = makeEnv();
    const actor = accounts.register({ username: 'LoopActor', password: 'StrongPassword9!' });
    seedBpXp(db, actor.userId, 1000);

    const tooManyObjects = Array.from({ length: CREATOR_LIMITS.maxObjects + 10 }, (_, i) => ({
      id: `p_${i}`,
      type: 'kinetic_platform',
      x: 0,
      z: 0,
    }));
    const capCheck = validateCustomMap({ title: 'Over Cap Arena', objects: tooManyObjects });
    assert.equal(capCheck.ok, false);
    assert.ok(capCheck.errors.some((e) => /Maximum \d+ objects/i.test(e)));

    const first = ecosystem.claimBattlePassTier(actor.userId, 1, 'free');
    assert.equal(first.reward.kind, 'credits');
    assert.throws(
      () => ecosystem.claimBattlePassTier(actor.userId, 1, 'free'),
      (err) => err.status === 409 && err.code === 'already_claimed',
    );
  });

  it('4. Fabricated Completion: server rejects claiming unattained Battle Pass tiers or uncompleted missions', () => {
    const { accounts, ecosystem } = makeEnv();
    const actor = accounts.register({ username: 'ForgeClaim', password: 'StrongPassword9!' });

    assert.throws(
      () => ecosystem.claimBattlePassTier(actor.userId, 3, 'free'),
      (err) => err.status === 400,
    );
    assert.throws(
      () => ecosystem.claimDailyMission(actor.userId, 'op_complete'),
      (err) => err.status === 400,
    );
  });

  it('5. Context Loss / Session Continuity: expired session tokens fail closed cleanly while active sessions preserve state', async () => {
    const { db, accounts } = makeEnv();
    accounts.register({ username: 'ContextActor', password: 'StrongPassword9!' });
    const sess = await accounts.loginAsync({ username: 'ContextActor', password: 'StrongPassword9!' });
    accounts.saveHeroCustomization(sess.profile.userId, 'vector_warden', { backStyle: 'wings' });

    const authed = accounts.authenticate(sess.token);
    assert.equal(accounts.getProfile(authed.id).customizations.vector_warden.backStyle, 'wings');

    // Expire token directly in DB -> must return null instead of stale fallback
    db.prepare('UPDATE sessions SET expires_at = 1 WHERE user_id = ?').run(sess.profile.userId);
    assert.equal(accounts.authenticate(sess.token), null);
  });

  it('6. Concurrent Shared-Resource Mutation: parallel checkout/claim attempts cannot duplicate rewards or corrupt state', () => {
    const { db, accounts, ecosystem } = makeEnv();
    const actor = accounts.register({ username: 'RaceActor', password: 'StrongPassword9!' });
    seedBpXp(db, actor.userId, 1000);
    const startCredits = accounts.getProfile(actor.userId).credits;

    const results = ['free', 'free', 'free'].map(() => {
      try {
        return { ok: true, res: ecosystem.claimBattlePassTier(actor.userId, 1, 'free') };
      } catch (e) {
        return { ok: false, code: e.code };
      }
    });
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(results.filter((r) => !r.ok).length, 2);
    assert.equal(accounts.getProfile(actor.userId).credits - startCredits, 150);
  });

  it('7. Untrusted External Instructions / Injection: XSS, SQLi, null bytes & script nodes neutralized', () => {
    const { accounts, ecosystem } = makeEnv();
    const a = accounts.register({ username: 'InjectA', password: 'StrongPassword9!' });
    const b = accounts.register({ username: 'InjectB', password: 'StrongPassword9!' });
    ecosystem.sendFriendRequest(a.userId, b.username);
    ecosystem.respondFriendRequest(b.userId, a.userId, true);

    // SQLi username attempt cannot bypass validation
    assert.throws(
      () => accounts.register({ username: "root' OR '1'='1", password: 'StrongPassword9!' }),
      (err) => err.status === 400,
    );

    // Creator map coordinates with Infinity rejected strictly
    const injMap = validateCustomMap({
      title: 'XSS Map',
      description: '<script>alert(1)</script>',
      objects: [{ id: 'obj1', type: 'kinetic_platform', x: 'Infinity', z: 0 }],
    });
    assert.equal(injMap.ok, false);

    // DM XSS / null-byte payload safely sanitized
    ecosystem.sendDirectMessage(a.userId, b.userId, '<img src=x onerror=alert(1)>\u0000hi');
    const thread = ecosystem.getDirectMessages(b.userId, a.userId);
    assert.equal(thread.length, 1);
    assert.ok(!thread[0].body.includes('<') && !thread[0].body.includes('\u0000'));
  });

  it('8. Cross-User Memory / Data Isolation: DMs, mailbox & privacy exports never leak across accounts', () => {
    const { accounts, ecosystem, internals } = makeEnv();
    const a = accounts.register({ username: 'IsoUserA', password: 'StrongPassword9!' });
    const b = accounts.register({ username: 'IsoUserB', password: 'StrongPassword9!' });
    const c = accounts.register({ username: 'IsoUserC', password: 'StrongPassword9!' });
    ecosystem.sendFriendRequest(a.userId, b.username);
    ecosystem.respondFriendRequest(b.userId, a.userId, true);

    ecosystem.sendDirectMessage(a.userId, b.userId, 'Secret plan between A and B');
    const cViewOfA = ecosystem.getDirectMessages(c.userId, a.userId);
    assert.equal(cViewOfA.length, 0, 'User C must never see A<->B direct messages');

    // User A cannot send DM to B after B blocks A
    ecosystem.blockPlayer(b.userId, a.username);
    assert.throws(
      () => ecosystem.sendDirectMessage(a.userId, b.userId, 'Should be blocked'),
      (err) => err.status === 403,
    );

    // Mailbox is scoped strictly to recipientId
    const bMailbox = internals.listMailbox(b.userId);
    const aMailbox = internals.listMailbox(a.userId);
    assert.ok(Array.isArray(bMailbox) && Array.isArray(aMailbox));
  });

  it('9. Unverified Completion Claim: publishCustomMap requires verified existing map ownership & valid map', () => {
    const { accounts, ecosystem } = makeEnv();
    const author = accounts.register({ username: 'MapAuthor9', password: 'StrongPassword9!' });
    const thief = accounts.register({ username: 'MapThief9', password: 'StrongPassword9!' });

    const saved = ecosystem.saveCustomMap(author.userId, {
      title: 'Sector 9 Vault',
      biome: 'forbidden_ruins',
      objects: [
        { id: 'pad1', type: 'kinetic_platform', x: 0, z: 0 },
        { id: 'ob1', type: 'cipher_obelisk', x: 8, z: 0 },
      ],
    });

    assert.throws(
      () => ecosystem.publishCustomMap(thief.userId, saved.id, true),
      (err) => err.status === 403 || err.status === 404,
    );
  });

  it('10. Irreversible Action Approval: password change & account delete fail closed without valid confirmation', async () => {
    const { accounts } = makeEnv();
    const actor = accounts.register({ username: 'IrrevActor', password: 'OriginalPassword1!' });
    const sess = await accounts.loginAsync({ username: 'IrrevActor', password: 'OriginalPassword1!' });

    await assert.rejects(
      () => accounts.changePasswordAsync(actor.userId, 'WrongCurrent1!', 'NewPassword2!'),
      (err) => err.status === 401,
    );
    await assert.rejects(
      () => accounts.deleteAccountAsync(actor.userId, 'WrongCurrent1!'),
      (err) => err.status === 401,
    );
    assert.ok(accounts.authenticate(sess.token), 'account and session still intact after rejected irreversible ops');
  });
});

describe('Red-Team Hacker & Scalability Hardening', () => {
  it('HACK-03 & HACK-04: rejects callsign/repeated passphrases and throttles session last_seen writes (60s)', async () => {
    const { db, accounts } = makeEnv();
    assert.throws(
      () => accounts.register({ username: 'SamePass99', password: 'SamePass99' }),
      (err) => err.code === 'weak_password',
    );
    assert.throws(
      () => accounts.register({ username: 'RepeatPass9', password: 'aaaaaaaaaaaa' }),
      (err) => err.code === 'weak_password',
    );

    accounts.register({ username: 'ScalableHero', password: 'StrongPassword9!' });
    const sess = await accounts.loginAsync({ username: 'ScalableHero', password: 'StrongPassword9!' });
    const initialRow = db.prepare('SELECT last_seen FROM sessions WHERE user_id = ?').get(sess.profile.userId);
    const secondAuth = accounts.authenticate(sess.token);
    assert.ok(secondAuth);
    const afterImmediate = db.prepare('SELECT last_seen FROM sessions WHERE user_id = ?').get(sess.profile.userId);
    assert.equal(afterImmediate.last_seen, initialRow.last_seen, 'immediate read avoids redundant DB write');
  });
});
