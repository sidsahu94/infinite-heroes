import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openDatabase } from '../../server/db.js';
import { Accounts } from '../../server/accounts.js';
import { EcosystemService } from '../../server/ecosystem.js';
import { CommerceService } from '../../server/commerce.js';
import { InternalsService } from '../../server/internals.js';
import { validatePlayerName, sanitizeChatText } from '../../shared/moderation.js';
import Room from '../../server/game/room.js';

describe('Internal Systems: Moderation, Remote Config, Kill Switches, Mailbox, Bans & Telemetry', () => {
  const dbFile = path.join(os.tmpdir(), `ih-internals-${Date.now()}.sqlite`);
  const db = openDatabase(dbFile);
  const accounts = new Accounts(db);
  const ecosystem = new EcosystemService(db, accounts);
  const internals = new InternalsService(db, accounts, ecosystem);

  after(() => {
    try { db.close(); } catch {}
    for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) {
      try { fs.unlinkSync(f); } catch {}
    }
  });

  it('rejects reserved, homoglyph-spoofed and toxic names while sanitizing chat Zalgo/profanity', () => {
    assert.equal(validatePlayerName('AdminRoot').ok, false);
    assert.equal(validatePlayerName('4dm1nHero').ok, false);
    assert.equal(validatePlayerName('Guest_99').ok, false);
    assert.equal(validatePlayerName('NovaVanguard_07').ok, true);

    const cleaned = sanitizeChatText('Hello\u0301\u0308 <script> shit squad!');
    assert.equal(cleaned.includes('<'), false);
    assert.equal(cleaned.includes('shit'), false);
  });

  it('evaluates runtime config, enforces emergency kill switches & handles idempotent GM compensation mail', () => {
    const staff = accounts.register({ username: 'DirectorOne', password: 'Password123!' });
    const player = accounts.register({ username: 'MailReceiver', password: 'Password123!' });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(staff.userId);

    const rtOld = internals.getRuntimeConfig({ userId: player.userId, clientVersion: '0.0.1' });
    assert.equal(rtOld.clientCompatible, false);
    const rtOk = internals.getRuntimeConfig({ userId: player.userId, clientVersion: '0.1.0' });
    assert.equal(rtOk.clientCompatible, true);
    assert.equal(rtOk.flags.battle_royale_enabled.enabled, true);

    // Non-staff blocked from kill switches & compensation
    assert.throws(() => internals.setKillSwitch(player.userId, 'battle_royale_enabled', true), /Staff permissions required/);

    // Staff kills battle_royale_enabled
    internals.setKillSwitch(staff.userId, 'battle_royale_enabled', true);
    assert.equal(internals.isFeatureEnabled('battle_royale_enabled', { userId: player.userId }), false);
    internals.setKillSwitch(staff.userId, 'battle_royale_enabled', false);
    assert.equal(internals.isFeatureEnabled('battle_royale_enabled', { userId: player.userId }), true);

    // Compensation mail & claim-once idempotency
    const sent = internals.sendCompensation(staff.userId, {
      targetUserId: player.userId,
      title: 'Server Outage Apology',
      body: 'Thank you for holding Sector 9.',
      rewardCredits: 300,
      rewardTokens: 40,
    });
    assert.equal(sent.sentCount, 1);

    const box = internals.listMailbox(player.userId);
    assert.equal(box.length, 1);
    const claim = internals.claimMail(player.userId, box[0].id);
    assert.equal(claim.credits, 300);
    assert.equal(claim.tokens, 40);
    assert.throws(() => internals.claimMail(player.userId, box[0].id), /already claimed/i);

    const profAfter = accounts.getProfile(player.userId);
    assert.equal(profAfter.credits, 300);
    assert.equal(profAfter.tokens, 40);

    // GM inspect bundle & expiring ban lifecycle
    const dossier = internals.inspectPlayer(staff.userId, player.userId);
    assert.equal(dossier.account.username, 'MailReceiver');
    internals.setAccountBan(staff.userId, player.userId, { banned: true, reason: 'temp_timeout', durationHours: 24 });
    assert.throws(() => accounts.login({ username: 'MailReceiver', password: 'Password123!' }), /temp_timeout/);
    // Simulate expired ban window
    db.prepare('UPDATE users SET ban_expires_at = 1 WHERE id = ?').run(player.userId);
    const relog = accounts.login({ username: 'MailReceiver', password: 'Password123!' });
    assert.ok(relog.token, 'expired suspension automatically cleared on login');
  });

  it('tracks room simulation tick duration and input desync anomalies', () => {
    const room = new Room({ missionId: 'hollow_signal' });
    const p = room.addPlayer({ userId: 10, username: 'DiagHero' }, 'vector_warden');
    room.setInput(p.id, { mx: NaN, mz: 99, yaw: 0 }, 1);
    room.start();
    room.tick();
    const diag = room.getDiagnostics();
    assert.ok(diag.ticksTotal >= 1);
    assert.ok(diag.desyncAnomalies >= 1);
    room.dispose();
  });

  it('verifies DB v8 indexes, room snapshotTimer disposal, compensation pet guard, and async auth', async () => {
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name);
    for (const idx of [
      'idx_sessions_expires', 'idx_sessions_last_seen',
      'idx_admin_audit_created', 'idx_admin_audit_actor', 'idx_redeem_claims_user',
    ]) {
      assert.ok(indexes.includes(idx), `missing index ${idx}`);
    }

    const staff = accounts.register({ username: 'OpsCheckHero', password: 'Password123!' });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(staff.userId);
    assert.throws(
      () => internals.sendCompensation(staff.userId, { targetUserId: 'all', title: 'Bad', body: 'Bad', rewardPetId: 'fake_pet' }),
      /Unknown companion drone/,
    );

    const a = await accounts.registerAsync({ username: 'AsyncHero01', password: 'Password123!' });
    assert.equal(a.username, 'AsyncHero01');
    const l = await accounts.loginAsync({ username: 'AsyncHero01', password: 'Password123!' });
    assert.ok(l.token);
    const g = await accounts.createGuestSessionAsync();
    assert.equal(g.profile.isGuest, true);
    const up = await accounts.upgradeGuestAccountAsync(g.profile.userId, { username: 'AsyncUpgraded', password: 'Password123!' });
    assert.equal(up.isGuest, false);

    const commerce = new CommerceService(db, accounts, ecosystem);
    const wallets = commerce.getWallets(a.userId);
    assert.equal(wallets.wallets.gameplay_credits, 0);
    const armory = ecosystem.getArmory(a.userId);
    assert.ok(armory.loadouts.vector_warden?.primary);

    const room = new Room({ missionId: 'battle_royale' });
    let ticks = 0;
    room.snapshotTimer = setInterval(() => { ticks++; }, 20);
    room.start();
    room.dispose();
    assert.equal(room.snapshotTimer, null);
    assert.equal(room.loot.size, 0);
    assert.equal(room.barriers.length, 0);
    assert.equal(ticks, 0);

    // Nested custom DB_PATH directory creation for cloud/Docker mounts
    const nestedDir = path.join(os.tmpdir(), `ih-nested-${Date.now()}`, 'sub', 'prod.db');
    const nestedDb = openDatabase(nestedDir);
    assert.equal(nestedDb.prepare('SELECT 1 AS ok').get().ok, 1);
    nestedDb.close();
    fs.rmSync(path.dirname(path.dirname(nestedDir)), { recursive: true, force: true });
  });
});
