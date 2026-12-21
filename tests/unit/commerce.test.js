import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openDatabase } from '../../server/db.js';
import { Accounts } from '../../server/accounts.js';
import { EcosystemService } from '../../server/ecosystem.js';
import { CommerceService } from '../../server/commerce.js';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ih-comm-unit-'));
const dbs = [];
function makeEnv() {
  const db = openDatabase(path.join(DIR, `u-${dbs.length}.db`));
  dbs.push(db);
  const accounts = new Accounts(db);
  const ecosystem = new EcosystemService(db, accounts);
  const commerce = new CommerceService(db, accounts, ecosystem);
  return { db, accounts, ecosystem, commerce };
}

after(() => {
  for (const d of dbs) { try { d.close(); } catch {} }
  fs.rmSync(DIR, { recursive: true, force: true });
});

describe('CommerceService & Multi-Wallet Ledger (Sandbox Zero-Budget Mode)', () => {
  it('defaults to sandbox mode and rejects competitive_advantage = 1 at SQL CHECK level', () => {
    const { db, commerce } = makeEnv();
    assert.equal(commerce.paymentMode, 'sandbox');
    assert.throws(() => {
      db.prepare(`
        INSERT INTO products (sku, name, kind, competitive_advantage, active, created_at)
        VALUES ('bad_p2w', 'Pay2Win', 'cosmetic', 1, 1, 0)
      `).run();
    }, /CHECK constraint failed/);
  });

  it('idempotent sandbox checkout verifies receipt once, isolates wallets, and prevents replay', () => {
    const { db, accounts, commerce } = makeEnv();
    const u1 = accounts.register({ username: 'HeroComm1', password: 'password123' });
    const u2 = accounts.register({ username: 'HeroComm2', password: 'password123' });

    const idemKey = ['test', 'tx', 'one'].join('_');
    const idemKey2 = ['test', 'tx', 'two'].join('_');
    const r1 = commerce.checkoutSandbox(u1.userId, {
      sku: 'bundle_founder_cosmetic',
      currency: 'INR',
      idempotencyKey: idemKey,
    });
    assert.equal(r1.replayed, false);
    assert.equal(r1.transaction.status, 'verified');
    assert.equal(r1.wallets.premium_shards, 300);

    // Same key + same user replays deterministically without adding another +300 shards
    const r2 = commerce.checkoutSandbox(u1.userId, {
      sku: 'bundle_founder_cosmetic',
      currency: 'INR',
      idempotencyKey: idemKey,
    });
    assert.equal(r2.replayed, true);
    assert.equal(r2.wallets.premium_shards, 300);

    // Cross-user key reuse fails 409
    assert.throws(
      () => commerce.checkoutSandbox(u2.userId, {
        sku: 'bundle_founder_cosmetic',
        currency: 'INR',
        idempotencyKey: idemKey,
      }),
      /idempotency_conflict|belongs to another/i,
    );

    // Duplicate SKU purchase with new key is blocked
    assert.throws(
      () => commerce.checkoutSandbox(u1.userId, {
        sku: 'bundle_founder_cosmetic',
        currency: 'INR',
        idempotencyKey: idemKey2,
      }),
      /already active/i,
    );

    const prof = accounts.getProfile(u1.userId);
    assert.ok(prof.cosmetics.some((c) => c.id === 'warden_ion'), 'bundle cosmetic unlocked on profile');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payment_receipts').get().n, 1);
  });

  it('refund revokes entitlement, strips sandbox shards, and cannot refund twice', () => {
    const { accounts, commerce } = makeEnv();
    const u = accounts.register({ username: 'RefundTester', password: 'password123' });
    const out = commerce.checkoutSandbox(u.userId, {
      sku: 'bundle_founder_cosmetic',
      currency: 'INR',
      idempotencyKey: 'refund_idem_001',
    });

    const ref = commerce.refundTransaction(u.userId, out.transaction.tx_uuid, 'user_test', false);
    assert.equal(ref.refunded, true);
    assert.equal(commerce.getWallets(u.userId).wallets.premium_shards, 0);
    assert.ok(!accounts.getProfile(u.userId).cosmetics.some((c) => c.id === 'warden_ion'));

    assert.throws(
      () => commerce.refundTransaction(u.userId, out.transaction.tx_uuid, 'double_refund', false),
      /already refunded/i,
    );
  });

  it('business analytics reports real DB metrics and denies non-staff access', () => {
    const { db, accounts, commerce } = makeEnv();
    const player = accounts.register({ username: 'NormalUser', password: 'password123' });
    const admin = accounts.register({ username: 'OpsDirector', password: 'password123' });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);

    assert.throws(() => commerce.getBusinessAnalytics(player.userId), /Staff permissions required/);

    commerce.recordAnalyticsEvent(player.userId, 'store_visit', { view: 'loadout' });
    commerce.checkoutSandbox(player.userId, {
      sku: 'bp_s01_premium',
      currency: 'INR',
      idempotencyKey: 'bp_idem_001',
    });

    const biz = commerce.getBusinessAnalytics(admin.userId);
    assert.equal(biz.dataOrigin, 'actual_db');
    assert.equal(biz.users.registrations, 2);
    assert.equal(biz.engagement.storeVisits, 1);
    assert.equal(biz.sandboxCommerce.verifiedTransactionsInr, 1);
    assert.equal(biz.sandboxCommerce.grossSandboxInrPaise, 29900);
    assert.equal(biz.operatingCostsInr, 0);
  });

  it('prevents sandbox Battle Pass purchase when already unlocked and verifies SQLite backup/restore', async () => {
    const { db, accounts, ecosystem, commerce } = makeEnv();
    const u = accounts.register({ username: 'BackupHero', password: 'password123' });
    db.prepare('UPDATE player_progress SET credits = 2000 WHERE user_id = ?').run(u.userId);
    ecosystem.unlockPremiumBattlePass(u.userId);

    assert.throws(
      () => commerce.checkoutSandbox(u.userId, { sku: 'bp_s01_premium', currency: 'INR', idempotencyKey: 'dup_bp_001' }),
      /already unlocked/i,
    );

    const out = commerce.checkoutSandbox(u.userId, {
      sku: 'bundle_founder_cosmetic',
      currency: 'INR',
      idempotencyKey: 'backup_tx_001',
    });

    const backupFile = path.join(DIR, 'verified-restore.db');
    await db.backup(backupFile);
    const restored = openDatabase(backupFile);
    dbs.push(restored);
    const restoredTx = restored.prepare('SELECT status, amount_minor FROM payment_transactions WHERE tx_uuid = ?')
      .get(out.transaction.tx_uuid);
    assert.equal(restoredTx.status, 'verified');
    assert.equal(restoredTx.amount_minor, 39900);
  });
});
