/**
 * INFINITE HEROES — Commerce, Multi-Wallet Ledger, Monetization & Analytics
 * -------------------------------------------------------------------------
 * Zero-budget, compliant-by-design monetization foundation:
 *  - Default mode: SANDBOX only (IH_PAYMENT_MODE=sandbox). Real-money payment
 *    providers are never activated without explicit operator configuration and
 *    legal/tax readiness.
 *  - Strict fair-play rules: competitive_advantage MUST equal 0 on all products;
 *    no wagering, no paid lootboxes, no withdrawable virtual currency.
 *  - Atomic & idempotent: unique idempotency keys, HMAC receipt signatures,
 *    wallet ledger rows, and atomic entitlement + refund state transitions.
 */

import crypto from 'node:crypto';
import { nowSec } from './db.js';
import { AccountError } from './accounts.js';
import { COSMETIC_CATALOG } from '../shared/customization.js';

const DEV_SANDBOX_SECRET = 'ih-sandbox-dev-secret-not-for-live-billing';
const RECEIPT_SECRET = process.env.IH_RECEIPT_SECRET || DEV_SANDBOX_SECRET;

export const PRODUCT_DEFINITIONS = [
  {
    sku: 'bp_s01_premium',
    name: 'Season 01 Battle Pass (Cosmetic Track)',
    kind: 'battle_pass_premium',
    cosmeticId: null,
    heroId: 'any',
    prices: [
      { currency: 'INR', amountMinor: 29900, region: 'IN' },
      { currency: 'USD', amountMinor: 499, region: 'GLOBAL' },
    ],
  },
  {
    sku: 'skin_warden_chronos',
    name: 'Chronos Vanguard Legendary Suit',
    kind: 'cosmetic',
    cosmeticId: 'warden_chronos',
    heroId: 'vector_warden',
    prices: [
      { currency: 'INR', amountMinor: 19900, region: 'IN' },
      { currency: 'USD', amountMinor: 349, region: 'GLOBAL' },
    ],
  },
  {
    sku: 'bike_neoshadow_bundle',
    name: 'Neo-Shadow Hover-Bike Skin',
    kind: 'cosmetic',
    cosmeticId: 'bike_neoshadow',
    heroId: 'any',
    prices: [
      { currency: 'INR', amountMinor: 24900, region: 'IN' },
      { currency: 'USD', amountMinor: 399, region: 'GLOBAL' },
    ],
  },
  {
    sku: 'bundle_founder_cosmetic',
    name: 'Sector 9 Vanguard Cosmetic Pack',
    kind: 'bundle',
    cosmeticId: 'warden_ion',
    heroId: 'vector_warden',
    bonusShards: 300,
    prices: [
      { currency: 'INR', amountMinor: 39900, region: 'IN' },
      { currency: 'USD', amountMinor: 599, region: 'GLOBAL' },
    ],
  },
];

export class CommerceService {
  constructor(db, accounts, ecosystem = null) {
    this.db = db;
    this.accounts = accounts;
    this.ecosystem = ecosystem;
    this.paymentMode = process.env.IH_PAYMENT_MODE || 'sandbox';
    if (this.paymentMode !== 'sandbox' && RECEIPT_SECRET === DEV_SANDBOX_SECRET) {
      throw new Error('IH_RECEIPT_SECRET must be set when IH_PAYMENT_MODE is not sandbox.');
    }
    this.seedCatalog();
  }

  seedCatalog() {
    const ts = nowSec();
    const insProd = this.db.prepare(`
      INSERT INTO products (sku, name, kind, cosmetic_id, hero_id, competitive_advantage, active, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 1, ?)
      ON CONFLICT (sku) DO UPDATE SET name = excluded.name, cosmetic_id = excluded.cosmetic_id, active = 1
    `);
    const insPrice = this.db.prepare(`
      INSERT INTO product_prices (sku, currency, amount_minor, region, active)
      VALUES (?, ?, ?, ?, 1)
      ON CONFLICT (sku, currency, region) DO UPDATE SET amount_minor = excluded.amount_minor, active = 1
    `);

    this.db.transaction(() => {
      for (const p of PRODUCT_DEFINITIONS) {
        insProd.run(p.sku, p.name, p.kind, p.cosmeticId || null, p.heroId || 'any', ts);
        for (const pr of p.prices) {
          insPrice.run(p.sku, pr.currency, pr.amountMinor, pr.region);
        }
      }
      this.db.prepare(`
        INSERT INTO battle_pass_seasons (season_id, title, starts_at, ends_at, xp_per_tier, active)
        VALUES ('s01_forbidden_realms', 'Season 01: Forbidden Realms', ?, ?, 250, 1)
        ON CONFLICT (season_id) DO NOTHING
      `).run(ts, ts + 90 * 86400);
    })();
  }

  getCatalog(userId = null) {
    const prods = this.db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY created_at ASC, sku ASC').all();
    const prices = this.db.prepare('SELECT * FROM product_prices WHERE active = 1').all();
    const entSet = new Set();
    if (userId) {
      const ents = this.db.prepare("SELECT sku FROM player_entitlements WHERE user_id = ? AND status = 'active'").all(userId);
      for (const e of ents) entSet.add(e.sku);
    }
    return {
      paymentMode: this.paymentMode,
      complianceNotice: 'Cosmetic and convenience only. Zero pay-to-win stats. Zero wagering or paid lootboxes.',
      products: prods.map((p) => ({
        sku: p.sku,
        name: p.name,
        kind: p.kind,
        cosmeticId: p.cosmetic_id,
        heroId: p.hero_id,
        competitiveAdvantage: !!p.competitive_advantage,
        owned: entSet.has(p.sku),
        prices: prices
          .filter((pr) => pr.sku === p.sku)
          .map((pr) => ({ currency: pr.currency, amountMinor: pr.amount_minor, region: pr.region })),
      })),
    };
  }

  getWallets(userId) {
    const ts = nowSec();
    const prog = this.db.prepare('SELECT credits FROM player_progress WHERE user_id = ?').get(userId);
    const gameplayCredits = prog ? prog.credits : 0;

    // Keep synced mirrors in virtual_currency_wallets alongside independent shard/creator ledgers
    const kinds = ['gameplay_credits', 'premium_shards', 'event_tokens', 'creator_earnings'];
    const rows = this.db.prepare('SELECT currency_kind, balance FROM virtual_currency_wallets WHERE user_id = ?').all(userId);
    const byKind = new Map(rows.map((r) => [r.currency_kind, r.balance]));
    const balances = {};
    for (const k of kinds) {
      balances[k] = k === 'gameplay_credits' ? gameplayCredits : (byKind.get(k) || 0);
    }

    const ledger = this.db.prepare(`
      SELECT id, currency_kind, delta, balance_after, reason, ref_id, created_at
      FROM currency_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 30
    `).all(userId);

    const transactions = this.db.prepare(`
      SELECT t.tx_uuid, t.sku, p.name AS productName, t.provider, t.currency, t.amount_minor, t.status, t.created_at
      FROM payment_transactions t
      JOIN products p ON p.sku = t.sku
      WHERE t.user_id = ?
      ORDER BY t.id DESC LIMIT 20
    `).all(userId);

    return {
      paymentMode: this.paymentMode,
      wallets: balances,
      ledger,
      transactions,
      serverTime: ts,
    };
  }

  #adjustWallet(userId, currencyKind, delta, reason, refId = null, ts = nowSec()) {
    const row = this.db.prepare('SELECT balance FROM virtual_currency_wallets WHERE user_id = ? AND currency_kind = ?').get(userId, currencyKind);
    const cur = row ? row.balance : 0;
    const next = cur + delta;
    if (next < 0) throw new AccountError('insufficient_wallet', `Insufficient ${currencyKind} balance.`, 400);
    this.db.prepare(`
      INSERT INTO virtual_currency_wallets (user_id, currency_kind, balance, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, currency_kind) DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at
    `).run(userId, currencyKind, next, ts);
    this.db.prepare(`
      INSERT INTO currency_ledger (user_id, currency_kind, delta, balance_after, reason, ref_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(userId, currencyKind, delta, next, reason, refId, ts);
    return next;
  }

  #signReceipt(payloadStr) {
    return crypto.createHmac('sha256', RECEIPT_SECRET).update(payloadStr).digest('hex');
  }

  verifyReceiptSignature(payloadJson, signatureSha) {
    const expected = this.#signReceipt(payloadJson);
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(signatureSha || ''), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  checkoutSandbox(userId, { sku, currency = 'INR', idempotencyKey }) {
    if (this.paymentMode !== 'sandbox') {
      throw new AccountError('live_billing_disabled', 'Live payment gateway is disabled until legal/tax approval.', 403);
    }
    const cleanKey = String(idempotencyKey || '').trim().slice(0, 96);
    if (cleanKey.length < 8) {
      throw new AccountError('invalid_idempotency', 'A unique idempotencyKey (>= 8 chars) is required.');
    }

    const prod = this.db.prepare('SELECT * FROM products WHERE sku = ? AND active = 1').get(sku);
    if (!prod) throw new AccountError('unknown_product', 'Product SKU not found.', 404);
    if (prod.competitive_advantage !== 0) throw new AccountError('policy_violation', 'Competitive advantage products are prohibited.', 403);

    const price = this.db.prepare('SELECT * FROM product_prices WHERE sku = ? AND currency = ? AND active = 1').get(sku, String(currency).toUpperCase());
    if (!price) throw new AccountError('invalid_currency', 'Product price not configured for requested currency.');

    return this.db.transaction(() => {
      const existingTx = this.db.prepare('SELECT * FROM payment_transactions WHERE idempotency_key = ?').get(cleanKey);
      if (existingTx) {
        if (existingTx.user_id !== userId || existingTx.sku !== sku) {
          throw new AccountError('idempotency_conflict', 'Idempotency key already belongs to another transaction.', 409);
        }
        const rec = this.db.prepare('SELECT provider_ref, signature_sha, verified_at FROM payment_receipts WHERE tx_id = ?').get(existingTx.id);
        return {
          replayed: true,
          transaction: existingTx,
          receipt: rec || null,
          wallets: this.getWallets(userId).wallets,
        };
      }

      const existingEnt = this.db.prepare("SELECT 1 FROM player_entitlements WHERE user_id = ? AND sku = ? AND status = 'active'").get(userId, sku);
      if (existingEnt) throw new AccountError('already_owned', 'Entitlement already active on this account.', 409);

      if (prod.kind === 'battle_pass_premium') {
        const bp = this.db.prepare('SELECT premium_unlocked FROM battle_pass_progress WHERE user_id = ?').get(userId);
        if (bp?.premium_unlocked) {
          throw new AccountError('already_owned', 'Battle Pass Premium is already unlocked on this account.', 409);
        }
      }

      const ts = nowSec();
      const txUuid = `sbx_${crypto.randomUUID()}`;
      const info = this.db.prepare(`
        INSERT INTO payment_transactions (tx_uuid, idempotency_key, user_id, sku, provider, currency, amount_minor, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'sandbox', ?, ?, 'pending', ?, ?)
      `).run(txUuid, cleanKey, userId, sku, price.currency, price.amount_minor, ts, ts);
      const txId = Number(info.lastInsertRowid);

      const providerRef = `sbx_rcpt_${crypto.randomBytes(8).toString('hex')}`;
      const payloadJson = JSON.stringify({ txUuid, providerRef, userId, sku, currency: price.currency, amountMinor: price.amount_minor, ts });
      const signatureSha = this.#signReceipt(payloadJson);

      if (!this.verifyReceiptSignature(payloadJson, signatureSha)) {
        throw new AccountError('receipt_verification_failed', 'Sandbox receipt verification failed.', 500);
      }

      this.db.prepare(`
        INSERT INTO payment_receipts (tx_id, provider_ref, signature_sha, payload_json, verified_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(txId, providerRef, signatureSha, payloadJson, ts);

      this.db.prepare(`
        UPDATE payment_transactions SET status = 'verified', updated_at = ? WHERE id = ?
      `).run(ts, txId);

      this.db.prepare(`
        INSERT INTO player_entitlements (user_id, sku, source_tx_id, status, granted_at)
        VALUES (?, ?, ?, 'active', ?)
        ON CONFLICT (user_id, sku) DO UPDATE SET source_tx_id = excluded.source_tx_id, status = 'active', granted_at = excluded.granted_at, revoked_at = NULL
      `).run(userId, sku, txId, ts);

      // Deliver digital goods atomically
      if (prod.kind === 'battle_pass_premium') {
        this.db.prepare(`
          INSERT INTO battle_pass_progress (user_id, bp_xp, premium_unlocked, claimed_tiers_json, updated_at)
          VALUES (?, 0, 1, '[]', ?)
          ON CONFLICT (user_id) DO UPDATE SET premium_unlocked = 1, updated_at = excluded.updated_at
        `).run(userId, ts);
      }
      if (prod.cosmetic_id && COSMETIC_CATALOG[prod.cosmetic_id]) {
        const c = COSMETIC_CATALOG[prod.cosmetic_id];
        this.db.prepare(`
          INSERT OR IGNORE INTO player_inventory (user_id, item_id, kind, quantity, acquired_at)
          VALUES (?, ?, ?, 1, ?)
        `).run(userId, c.id, c.kind || 'skin', ts);
      }
      const def = PRODUCT_DEFINITIONS.find((d) => d.sku === sku);
      if (def?.bonusShards) {
        this.#adjustWallet(userId, 'premium_shards', def.bonusShards, `sandbox_purchase:${sku}`, txUuid, ts);
      }

      this.db.prepare(`
        INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
        VALUES (?, 'system', 'commerce.sandbox_verified', ?, ?, ?)
      `).run(userId, txUuid, JSON.stringify({ sku, amountMinor: price.amount_minor, currency: price.currency }), ts);

      const verifiedTx = this.db.prepare('SELECT * FROM payment_transactions WHERE id = ?').get(txId);
      return {
        replayed: false,
        transaction: verifiedTx,
        receipt: { provider_ref: providerRef, signature_sha: signatureSha, verified_at: ts },
        wallets: this.getWallets(userId).wallets,
      };
    })();
  }

  refundTransaction(actorUserId, txUuid, reason = 'requested_refund', allowOwnerSelfSandbox = false) {
    const tx = this.db.prepare('SELECT * FROM payment_transactions WHERE tx_uuid = ?').get(String(txUuid || ''));
    if (!tx) throw new AccountError('tx_not_found', 'Transaction not found.', 404);
    if (!allowOwnerSelfSandbox && tx.user_id !== actorUserId) {
      // Caller route enforces staff permission for cross-account refunds
      throw new AccountError('forbidden', 'Staff permission required for cross-account refunds.', 403);
    }
    if (tx.provider !== 'sandbox' && this.paymentMode === 'sandbox') {
      throw new AccountError('invalid_provider', 'Cannot process non-sandbox refund here.', 400);
    }

    return this.db.transaction(() => {
      if (tx.status === 'refunded') throw new AccountError('already_refunded', 'Transaction is already refunded.', 409);
      if (tx.status !== 'verified') throw new AccountError('not_refundable', 'Only verified transactions can be refunded.', 400);

      const ts = nowSec();
      const prod = this.db.prepare('SELECT * FROM products WHERE sku = ?').get(tx.sku);
      if (!allowOwnerSelfSandbox && prod?.kind === 'battle_pass_premium') {
        const bp = this.db.prepare('SELECT claimed_tiers_json FROM battle_pass_progress WHERE user_id = ?').get(tx.user_id);
        const claimed = JSON.parse(bp?.claimed_tiers_json || '[]');
        if (claimed.some((k) => String(k).startsWith('premium_'))) {
          throw new AccountError('rewards_already_claimed', 'Cannot self-refund Battle Pass after claiming premium rewards.', 409);
        }
      }
      this.db.prepare(`
        INSERT INTO refunds (tx_id, reason, amount_minor, processed_by, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(tx.id, String(reason).slice(0, 160), tx.amount_minor, actorUserId, ts);

      this.db.prepare("UPDATE payment_transactions SET status = 'refunded', updated_at = ? WHERE id = ?").run(ts, tx.id);
      this.db.prepare("UPDATE player_entitlements SET status = 'revoked', revoked_at = ? WHERE user_id = ? AND sku = ? AND source_tx_id = ?")
        .run(ts, tx.user_id, tx.sku, tx.id);

      if (prod?.kind === 'battle_pass_premium') {
        this.db.prepare('UPDATE battle_pass_progress SET premium_unlocked = 0, updated_at = ? WHERE user_id = ?').run(ts, tx.user_id);
      }
      if (prod?.cosmetic_id) {
        this.db.prepare('DELETE FROM player_inventory WHERE user_id = ? AND item_id = ?').run(tx.user_id, prod.cosmetic_id);
        this.db.prepare('UPDATE hero_progress SET equipped_cosmetic = NULL WHERE user_id = ? AND equipped_cosmetic = ?')
          .run(tx.user_id, prod.cosmetic_id);
      }
      const def = PRODUCT_DEFINITIONS.find((d) => d.sku === tx.sku);
      if (def?.bonusShards) {
        const w = this.db.prepare("SELECT balance FROM virtual_currency_wallets WHERE user_id = ? AND currency_kind = 'premium_shards'").get(tx.user_id);
        const deduct = Math.min(w?.balance || 0, def.bonusShards);
        if (deduct > 0) this.#adjustWallet(tx.user_id, 'premium_shards', -deduct, `sandbox_refund:${tx.sku}`, tx.tx_uuid, ts);
      }

      this.db.prepare(`
        INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
        VALUES (?, 'operator', 'commerce.refunded', ?, ?, ?)
      `).run(actorUserId, tx.tx_uuid, JSON.stringify({ sku: tx.sku, reason }), ts);

      return { refunded: true, txUuid: tx.tx_uuid, amountMinor: tx.amount_minor, currency: tx.currency };
    })();
  }

  redeemPromoCode(userId, rawCode) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code || code.length < 3 || code.length > 32) {
      throw new AccountError('invalid_code', 'Enter a valid redeem code (3-32 characters).', 400);
    }
    const ts = nowSec();
    return this.db.transaction(() => {
      const def = this.db.prepare('SELECT * FROM redeem_codes WHERE code = ? AND active = 1').get(code);
      if (!def) throw new AccountError('code_not_found', 'Redeem code not recognized or expired.', 404);
      if (def.used_count >= def.max_uses) throw new AccountError('code_exhausted', 'Redeem code limit reached.', 410);

      const claimed = this.db.prepare('SELECT 1 FROM redeem_claims WHERE code = ? AND user_id = ?').get(code, userId);
      if (claimed) throw new AccountError('already_claimed', 'You have already redeemed this code.', 409);

      this.db.prepare('INSERT INTO redeem_claims (code, user_id, claimed_at) VALUES (?, ?, ?)').run(code, userId, ts);
      this.db.prepare('UPDATE redeem_codes SET used_count = used_count + 1 WHERE code = ?').run(code);

      if (def.reward_credits > 0) {
        this.db.prepare('UPDATE player_progress SET credits = credits + ?, updated_at = ? WHERE user_id = ?')
          .run(def.reward_credits, ts, userId);
        const prog = this.db.prepare('SELECT credits FROM player_progress WHERE user_id = ?').get(userId);
        this.db.prepare(`
          INSERT INTO currency_ledger (user_id, currency_kind, delta, balance_after, reason, ref_id, created_at)
          VALUES (?, 'gameplay_credits', ?, ?, ?, ?, ?)
        `).run(userId, def.reward_credits, prog?.credits || 0, `redeem:${code}`, code, ts);
      }

      if (def.reward_tokens > 0) {
        this.db.prepare(`
          INSERT INTO player_currency (user_id, tokens, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (user_id) DO UPDATE SET tokens = tokens + excluded.tokens, updated_at = excluded.updated_at
        `).run(userId, def.reward_tokens, ts);
        const cur = this.db.prepare('SELECT tokens FROM player_currency WHERE user_id = ?').get(userId);
        this.db.prepare(`
          INSERT INTO currency_ledger (user_id, currency_kind, delta, balance_after, reason, ref_id, created_at)
          VALUES (?, 'event_tokens', ?, ?, ?, ?, ?)
        `).run(userId, def.reward_tokens, cur?.tokens || 0, `redeem:${code}`, code, ts);
      }

      if (def.reward_pet_id) {
        this.db.prepare('INSERT OR IGNORE INTO player_pets (user_id, pet_id, unlocked_at) VALUES (?, ?, ?)')
          .run(userId, def.reward_pet_id, ts);
      }

      this.db.prepare(`
        INSERT INTO admin_audit_logs (actor_user_id, role, action, target_ref, meta_json, created_at)
        VALUES (?, 'system', 'commerce.redeem_code', ?, ?, ?)
      `).run(userId, code, JSON.stringify({ credits: def.reward_credits, tokens: def.reward_tokens, petId: def.reward_pet_id }), ts);

      return {
        code,
        credits: def.reward_credits,
        tokens: def.reward_tokens,
        petId: def.reward_pet_id || null,
        description: def.description,
      };
    })();
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* ANALYTICS & BUSINESS INTELLIGENCE (ACTUAL DB ONLY, NO FAKES)      */
  /* ══════════════════════════════════════════════════════════════════ */

  recordAnalyticsEvent(userId, eventName, meta = {}) {
    const cleanName = String(eventName || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 48);
    if (!cleanName) return;
    this.db.prepare('INSERT INTO analytics_events (user_id, event_name, meta_json, created_at) VALUES (?, ?, ?, ?)')
      .run(userId || null, cleanName, JSON.stringify(meta || {}).slice(0, 500), nowSec());
  }

  getBusinessAnalytics(staffUserId) {
    if (this.ecosystem) this.ecosystem.requireStaff(staffUserId);
    const ts = nowSec();
    const dayAgo = ts - 86400;
    const monthAgo = ts - 30 * 86400;

    const registrations = this.db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    const dau = this.db.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen >= ?').get(dayAgo).n;
    const mau = this.db.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen >= ?').get(monthAgo).n;
    const missionsCompleted = this.db.prepare("SELECT COUNT(*) AS n FROM match_history WHERE result = 'victory'").get().n;
    const storeVisits = this.db.prepare("SELECT COUNT(*) AS n FROM analytics_events WHERE event_name = 'store_visit'").get().n;

    const verifiedTx = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_minor), 0) AS total FROM payment_transactions WHERE status = 'verified' AND currency = 'INR'").get();
    const refundedTx = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_minor), 0) AS total FROM refunds").get();
    const payingUsers = this.db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM payment_transactions WHERE status = 'verified'").get().n;
    const creatorMapsPublished = this.db.prepare('SELECT COUNT(*) AS n FROM creator_maps WHERE published = 1').get().n;

    return {
      dataOrigin: 'actual_db',
      paymentMode: this.paymentMode,
      measuredAt: ts,
      users: { registrations, dau, mau, payingUsers },
      engagement: { missionsCompleted, storeVisits, creatorMapsPublished },
      sandboxCommerce: {
        verifiedTransactionsInr: verifiedTx.n,
        grossSandboxInrPaise: verifiedTx.total,
        refundsCount: refundedTx.n,
        refundsTotalMinor: refundedTx.total,
        arppuInrPaise: payingUsers > 0 ? Math.round(verifiedTx.total / payingUsers) : 0,
      },
      operatingCostsInr: 0,
    };
  }
}

export default CommerceService;
