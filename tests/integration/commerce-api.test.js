import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { openDatabase } from '../../server/db.js';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

describe('Commerce, Wallets, Manifest & Business Analytics REST API', () => {
  it('supports sandbox checkout, idempotency replay, refund, asset manifest, and RBAC analytics', async () => {
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.paymentMode, 'sandbox');

    const manifest = await api('/api/assets/manifest');
    assert.equal(manifest.status, 200);
    assert.ok(manifest.json.fileCount >= 10);
    assert.ok(manifest.json.files[0].sha256.length === 64);

    const uname = `COMM${Math.floor(Math.random() * 900000 + 100000)}`;
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: { username: uname, password: 'password123' },
    });
    assert.equal(reg.status, 201);
    const token = reg.json.token;

    const cat = await api('/api/commerce/catalog', { token });
    assert.equal(cat.status, 200);
    assert.ok(cat.json.products.length >= 4);
    assert.ok(cat.json.products.every((p) => p.competitiveAdvantage === false));

    const idem = `rest_idem_${uname}`;
    const buy1 = await api('/api/commerce/checkout/sandbox', {
      method: 'POST',
      token,
      headers: { 'idempotency-key': idem },
      body: { sku: 'skin_warden_chronos', currency: 'INR' },
    });
    assert.equal(buy1.status, 200);
    assert.equal(buy1.json.replayed, false);
    assert.equal(buy1.json.transaction.status, 'verified');

    const buy2 = await api('/api/commerce/checkout/sandbox', {
      method: 'POST',
      token,
      headers: { 'idempotency-key': idem },
      body: { sku: 'skin_warden_chronos', currency: 'INR' },
    });
    assert.equal(buy2.status, 200);
    assert.equal(buy2.json.replayed, true);

    const ref = await api('/api/commerce/refund', {
      method: 'POST',
      token,
      body: { txUuid: buy1.json.transaction.tx_uuid, reason: 'api_test' },
    });
    assert.equal(ref.status, 200);
    assert.equal(ref.json.refunded, true);

    const deniedAnalytics = await api('/api/admin/business-analytics', { token });
    assert.equal(deniedAnalytics.status, 403);

    // Security check: malformed Origin header must not trigger 500 uncaught error
    const badOrigin = await fetch(`${BASE}/api/health`, { headers: { Origin: 'not-a-valid-url' } });
    assert.equal(badOrigin.status, 200);
    assert.equal(badOrigin.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(badOrigin.headers.get('x-frame-options'), 'DENY');

    // Security check: per-account login brute-force throttling triggers 429
    const victimName = `LOCK${Math.floor(Math.random() * 900000 + 100000)}`;
    await api('/api/auth/register', { method: 'POST', body: { username: victimName, password: 'password123' } });
    let hit429 = false;
    for (let i = 0; i < 10; i++) {
      const attempt = await api('/api/auth/login', {
        method: 'POST',
        body: { username: victimName, password: `wrong_${i}_pass` },
      });
      if (attempt.status === 429) { hit429 = true; break; }
    }
    assert.equal(hit429, true, 'login endpoint enforces rate limit under brute-force');

    // Security check: banning an online user immediately terminates their active WebSocket
    if (process.env.IH_DB_PATH) {
      const admName = `ADM${Math.floor(Math.random() * 900000 + 100000)}`;
      const admReg = await api('/api/auth/register', { method: 'POST', body: { username: admName, password: 'password123' } });
      const db = openDatabase(process.env.IH_DB_PATH);
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admReg.json.profile.userId);
      db.close();

      const targetName = `BAN${Math.floor(Math.random() * 900000 + 100000)}`;
      const tReg = await api('/api/auth/register', { method: 'POST', body: { username: targetName, password: 'password123' } });

      const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(tReg.json.token)}`);
      await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
      const closedPromise = new Promise((res) => ws.once('close', (code) => res(code)));

      const banRes = await api('/api/admin/ban', {
        method: 'POST',
        token: admReg.json.token,
        body: { userId: tReg.json.profile.userId, banned: true, reason: 'devil_lawyer_test' },
      });
      assert.equal(banRes.status, 200);
      const closeCode = await closedPromise;
      assert.equal(closeCode, 4003, 'banned user WebSocket closed immediately with 4003');
    }
  });
});
