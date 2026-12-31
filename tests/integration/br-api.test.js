import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

describe('Guest Play, Companion Pets & Redeem Codes HTTP API', () => {
  it('supports guest login, code redemption, pet deployment and permanent guest upgrade', async () => {
    const guest = await api('/api/auth/guest', { method: 'POST' });
    assert.equal(guest.status, 201);
    assert.ok(guest.json.token);
    assert.equal(guest.json.profile.isGuest, true);

    const token = guest.json.token;

    // Redeem welcome supply drop (+500 CR) & Cyberdrone (+150 CR) -> 650 CR
    const r1 = await api('/api/commerce/redeem', {
      method: 'POST', token, body: { code: 'HEROES2026' },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.credits, 500);

    const rCyber = await api('/api/commerce/redeem', {
      method: 'POST', token, body: { code: 'CYBERDRONE' },
    });
    assert.equal(rCyber.status, 200);
    assert.equal(rCyber.json.credits, 150);

    // Duplicate redemption must be blocked
    const r2 = await api('/api/commerce/redeem', {
      method: 'POST', token, body: { code: 'HEROES2026' },
    });
    assert.equal(r2.status, 409);

    // Buy + equip Solar Kite drone (520 CR) using redeemed credits (650 CR >= 520 CR)
    const petRes = await api('/api/pets/equip', {
      method: 'POST', token, body: { petId: 'solar_kite' },
    });
    assert.equal(petRes.status, 200);
    assert.equal(petRes.json.equippedPet, 'solar_kite');

    // Upgrade guest account to permanent registered account
    const upgName = `PERM${Math.floor(Math.random() * 900000 + 100000)}`;
    const upg = await api('/api/auth/upgrade-guest', {
      method: 'POST', token, body: { username: upgName, password: 'SecurePass99!' },
    });
    assert.equal(upg.status, 200);
    assert.equal(upg.json.profile.isGuest, false);
    assert.equal(upg.json.profile.username, upgName);
    assert.equal(upg.json.profile.equippedPet, 'solar_kite');

    // Verify Runtime Config, Client Telemetry & Mailbox APIs
    const rt = await api('/api/config/runtime', { token });
    assert.equal(rt.status, 200);
    assert.equal(rt.json.clientCompatible, true);
    assert.ok(rt.json.flags?.battle_royale_enabled);

    const mail = await api('/api/mail', { token });
    assert.equal(mail.status, 200);
    assert.ok(Array.isArray(mail.json.messages));

    const tel = await api('/api/telemetry/client', {
      method: 'POST', token, body: { eventKind: 'fps_sample', appVersion: '0.1.0', payload: { fps: 60 } },
    });
    assert.equal(tel.status, 201);
    assert.equal(tel.json.ok, true);

    // Verify first-frame WebSocket { type: 'auth', token } handshake (no ?token= query leak)
    const wsWelcome = await new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      const timer = setTimeout(() => { ws.terminate(); reject(new Error('WS first-frame auth timed out')); }, 5000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'welcome') {
          clearTimeout(timer);
          ws.close();
          resolve(msg);
        }
      });
      ws.on('error', (err) => { clearTimeout(timer); reject(err); });
    });
    assert.equal(wsWelcome.username, upgName);

    // Verify unauthenticated first-frame rejection closes socket with 4001
    const badClose = await new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      const timer = setTimeout(() => { ws.terminate(); reject(new Error('Bad WS close timed out')); }, 5000);
      ws.on('open', () => ws.send(JSON.stringify({ type: 'hello' })));
      ws.on('close', (code) => { clearTimeout(timer); resolve(code); });
    });
    assert.equal(badClose, 4001);

    // Verify health DB probe + PWA install manifest & service worker
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.dbOk, true);
    assert.ok(health.json.memoryMb > 0);

    const mfRes = await fetch(`${BASE}/manifest.webmanifest`);
    assert.equal(mfRes.status, 200);
    const mf = await mfRes.json();
    assert.equal(mf.name, 'Infinite Heroes');
    assert.equal(mf.display, 'fullscreen');

    const swRes = await fetch(`${BASE}/sw.js`);
    assert.equal(swRes.status, 200);
  });
});
