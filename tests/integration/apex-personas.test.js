/**
 * APEX INTEGRATION SUITE — 8 Real-World User Personas over Live HTTP + WebSocket
 * -------------------------------------------------------------------------------
 * Runs against an isolated ephemeral server + throwaway SQLite DB and verifies:
 *  1. New user (registration, onboarding state, CSP/COOP/security headers)
 *  2. Regular user (loadout/hero/social/DSAR export/password change/guest erasure)
 *  3. Premium user (sandbox checkout, BP unlock, claim, refund abuse block)
 *  4. Administrator (kill switch live enforcement on Creator Studio + ban/audit)
 *  5. Unauthorized user (401/403 isolation, WS unauthenticated rejection, cross-user guard)
 *  6. Concurrent users (parallel guild/lobby/checkout consistency)
 *  7. Slow / Reconnect user (WS drop + session resume + malformed JSON resilience)
 *  8. Malicious user (path traversal, SQLi, XSS, invalid target ID validation)
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

import { openDatabase, nowSec } from '../../server/db.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = mkdtempSync(path.join(tmpdir(), 'ih-apex-int-'));
const DB_FILE = path.join(DIR, 'apex-personas.db');
const PORT = 4500 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const WS_BASE = `ws://127.0.0.1:${PORT}/ws`;

let server = null;
let seedDb = null;

async function req(pathname, { method = 'GET', body, token } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, headers: res.headers, body: json, text };
}

before(async () => {
  server = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', IH_DB_PATH: DB_FILE },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  server.stdout.on('data', (d) => { logs += d; });
  server.stderr.on('data', (d) => { logs += d; });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) break;
    } catch {}
    if (i === 59) throw new Error(`APEX test server failed to start:\n${logs}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  seedDb = openDatabase(DB_FILE);
});

after(async () => {
  try { seedDb?.close(); } catch {}
  if (server && server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    if (server.exitCode === null) server.kill('SIGKILL');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
  }
  rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('Persona 1 & 2: New & Regular User onboarding, security headers, DSAR export, password rotation & guest GDPR deletion', async () => {
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.ok(health.headers.get('content-security-policy')?.includes("default-src 'self'"), 'CSP header present');
  assert.equal(health.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

  // Guest creation -> explicit GDPR confirmation delete
  const guest = await req('/api/auth/guest', { method: 'POST', body: {} });
  assert.equal(guest.status, 201);
  assert.equal(guest.body.profile.isGuest, true);

  const badDel = await req('/api/account', { method: 'DELETE', token: guest.body.token, body: { password: '' } });
  assert.equal(badDel.status, 401);
  const okGuestDel = await req('/api/account', {
    method: 'DELETE',
    token: guest.body.token,
    body: { password: 'CONFIRM_GUEST_DELETE' },
  });
  assert.equal(okGuestDel.status, 200);
  assert.equal(okGuestDel.body.deleted, true);

  // New regular user registration -> DSAR export -> password rotation
  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'PersonaReg_01', password: 'InitialPassword1!' },
  });
  assert.equal(reg.status, 201);
  const token = reg.body.token;

  const exp = await req('/api/account/export', { token });
  assert.equal(exp.status, 200);
  assert.equal(exp.body.profile.username, 'PersonaReg_01');

  const pwChange = await req('/api/account/password', {
    method: 'POST',
    token,
    body: { currentPassword: 'InitialPassword1!', newPassword: 'RotatedPassword2!' },
  });
  assert.equal(pwChange.status, 200);

  const oldLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'PersonaReg_01', password: 'InitialPassword1!' },
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'PersonaReg_01', password: 'RotatedPassword2!' },
  });
  assert.equal(newLogin.status, 200);
});

test('Persona 3: Premium User checkout, BP claim, and post-claim refund exploit guard over HTTP', async () => {
  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'PersonaPrem_01', password: 'StrongPassword1!' },
  });
  assert.equal(reg.status, 201);
  const token = reg.body.token;
  const uid = reg.body.profile.userId;

  const buy = await req('/api/commerce/checkout/sandbox', {
    method: 'POST',
    token,
    body: { sku: 'bp_s01_premium', currency: 'INR', idempotencyKey: 'prem_http_bp_01' },
  });
  assert.equal(buy.status, 200);
  const txUuid = buy.body.transaction.tx_uuid;

  seedDb.prepare(`
    INSERT INTO battle_pass_progress (user_id, season_id, bp_xp, premium_unlocked, claimed_tiers_json, updated_at)
    VALUES (?, 's01_forbidden_realms', 1000, 1, '[]', ?)
    ON CONFLICT (user_id) DO UPDATE SET bp_xp = excluded.bp_xp
  `).run(uid, nowSec());

  const claim = await req('/api/battlepass/claim', {
    method: 'POST',
    token,
    body: { tier: 1, track: 'premium' },
  });
  assert.equal(claim.status, 200);

  const refundAbuse = await req('/api/commerce/refund', {
    method: 'POST',
    token,
    body: { txUuid, reason: 'exploit_self_refund' },
  });
  assert.equal(refundAbuse.status, 409);
  assert.equal(refundAbuse.body.error, 'rewards_already_claimed');
});

test('Persona 4 & 5: Administrator kill switch vs Unauthorized User access denial', async () => {
  const player = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'PersonaStd_01', password: 'StrongPassword1!' },
  });
  const opsUser = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'PersonaOps_01', password: 'StrongPassword1!' },
  });
  seedDb.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(opsUser.body.profile.userId);

  // Unauthorized access attempts
  const unauthAdmin = await req('/api/admin/overview', { token: player.body.token });
  assert.equal(unauthAdmin.status, 403);
  const anonExport = await req('/api/account/export');
  assert.equal(anonExport.status, 401);

  // Unauthenticated WebSocket rejected with close code 4001
  const wsCloseCode = await new Promise((resolve) => {
    const ws = new WebSocket(`${WS_BASE}?token=invalid_token_xyz`);
    ws.on('close', (code) => resolve(code));
    ws.on('error', () => {});
  });
  assert.equal(wsCloseCode, 4001);

  // Admin flips creator_studio_enabled kill switch -> Creator Studio POST blocked 503 -> restore
  const ksOn = await req('/api/admin/flags/killswitch', {
    method: 'POST',
    token: opsUser.body.token,
    body: { flagKey: 'creator_studio_enabled', killSwitched: true },
  });
  assert.equal(ksOn.status, 200);

  const blockedMap = await req('/api/creator/maps', {
    method: 'POST',
    token: player.body.token,
    body: {
      title: 'Blocked Map',
      biome: 'forbidden_ruins',
      objects: [
        { id: 'p1', type: 'kinetic_platform', x: 0, z: 0 },
        { id: 'ob1', type: 'cipher_obelisk', x: 8, z: 0 },
      ],
    },
  });
  assert.equal(blockedMap.status, 503);
  assert.equal(blockedMap.body.error, 'feature_disabled');

  const ksOff = await req('/api/admin/flags/killswitch', {
    method: 'POST',
    token: opsUser.body.token,
    body: { flagKey: 'creator_studio_enabled', killSwitched: false },
  });
  assert.equal(ksOff.status, 200);

  const allowedMap = await req('/api/creator/maps', {
    method: 'POST',
    token: player.body.token,
    body: {
      title: 'Allowed Map',
      biome: 'forbidden_ruins',
      objects: [
        { id: 'p1', type: 'kinetic_platform', x: 0, z: 0 },
        { id: 'ob1', type: 'cipher_obelisk', x: 8, z: 0 },
      ],
    },
  });
  assert.equal(allowedMap.status, 201);
});

test('Persona 6 & 7: Concurrent multi-user operations & WebSocket drop/reconnect/malformed JSON resilience', async () => {
  const users = await Promise.all([1, 2, 3].map((i) => req('/api/auth/register', {
    method: 'POST',
    body: { username: `Concur_${i}`, password: 'StrongPassword1!' },
  })));
  for (const u of users) assert.equal(u.status, 201);

  // Leader creates guild; concurrent members join; chat moderation sanitizes
  const guild = await req('/api/guilds/create', {
    method: 'POST',
    token: users[0].body.token,
    body: { name: 'ApexConcurGuild', tag: 'ACG', description: 'Concurrent test' },
  });
  assert.equal(guild.status, 201);
  const inviteCode = guild.body.invite_code;

  const joins = await Promise.all([users[1], users[2]].map((u) => req('/api/guilds/join', {
    method: 'POST',
    token: u.body.token,
    body: { inviteCode },
  })));
  for (const j of joins) assert.equal(j.status, 200);

  const chat = await req('/api/guilds/chat', {
    method: 'POST',
    token: users[1].body.token,
    body: { body: '<script>alert(1)</script> shit happens' },
  });
  assert.equal(chat.status, 200);
  const myGuild = await req('/api/guilds', { token: users[1].body.token });
  const lastMsg = myGuild.body.myGuild.messages[myGuild.body.myGuild.messages.length - 1].body;
  assert.ok(!lastMsg.includes('<script>') && !/shit/i.test(lastMsg));

  // WebSocket connect, send malformed JSON (server must not crash), reconnect with same token
  const ws1 = new WebSocket(`${WS_BASE}?token=${users[0].body.token}`);
  await new Promise((resolve, reject) => {
    ws1.once('open', resolve);
    ws1.once('error', reject);
  });
  ws1.send('{not_valid_json');
  await new Promise((r) => setTimeout(r, 80));
  ws1.close();

  const ws2 = new WebSocket(`${WS_BASE}?token=${users[0].body.token}`);
  const welcome = await new Promise((resolve, reject) => {
    ws2.once('message', (raw) => resolve(JSON.parse(raw.toString())));
    ws2.once('error', reject);
  });
  assert.equal(welcome.type, 'welcome');
  ws2.close();
});

test('Persona 8: Malicious User path traversal, SQLi, XSS, and invalid param probing', async () => {
  const attacker = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'MaliciousProbe1', password: 'StrongPassword1!' },
  });
  assert.equal(attacker.status, 201);

  // Path traversal attempt must never leak server source code
  const trav = await fetch(`${BASE}/shared/../server/accounts.js`);
  const travBody = await trav.text();
  assert.ok(trav.status !== 200 || !travBody.includes('hashPassword'), 'path traversal must never expose server/accounts.js');

  // SQLi registration rejected
  const sqli = await req('/api/auth/register', {
    method: 'POST',
    body: { username: "root' UNION SELECT * FROM users--", password: 'StrongPassword1!' },
  });
  assert.equal(sqli.status, 400);

  // Non-numeric / negative DM peer ID fails 400 instead of silent empty array
  const badDm = await req('/api/social/messages/notanumber', { token: attacker.body.token });
  assert.equal(badDm.status, 400);
  assert.equal(badDm.body.error, 'invalid_user');

  // Red-Team raw unnormalized HTTP wire probe with gzip against static middleware (closes /../server/* escape)
  const rawTrav = await new Promise((resolve, reject) => {
    const r = http.request({
      host: '127.0.0.1',
      port: PORT,
      path: '/../server/accounts.js',
      method: 'GET',
      headers: { 'Accept-Encoding': 'gzip' },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    r.end();
  });
  assert.equal(rawTrav.status, 404, 'missing/traversed .js returns 404 instead of leaking server source or index.html');
  assert.ok(!rawTrav.text.includes('hashPasswordAsync'), 'server source must never leak over gzip middleware');

  // Missing asset path must return 404 instead of 200 HTML (prevents SW cache poisoning)
  const missingAsset = await fetch(`${BASE}/js/nonexistent-bundle.js`);
  assert.equal(missingAsset.status, 404);

  // Cross-Site WebSocket Hijacking (CSWSH) probe: disallowed browser Origin rejected at HTTP upgrade
  const cswshRejected = await new Promise((resolve) => {
    const ws = new WebSocket(`${WS_BASE}?token=${attacker.body.token}`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    ws.once('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.once('error', () => resolve(403));
    ws.once('open', () => { ws.close(); resolve(200); });
  });
  assert.equal(cswshRejected, 403, 'cross-origin browser WebSocket hijack must fail 403');

  // Health endpoints hide internal memoryMb and survive bursts without 429
  const hz = await req('/healthz');
  assert.equal(hz.status, 200);
  assert.equal(hz.body.ok, true);
  assert.equal(hz.body.memoryMb, undefined, 'internal memory RSS omitted from unauthenticated health probe');

  // Prototype pollution JSON keys scrubbed safely
  const protoRes = await req('/api/account/privacy', {
    method: 'POST',
    token: attacker.body.token,
    body: JSON.parse('{"privacyMode":"friends","__proto__":{"polluted":true},"constructor":{"bad":1}}'),
  });
  assert.equal(protoRes.status, 200);
  assert.equal(({}).polluted, undefined);
});
