/**
 * INTEGRATION TEST — Expanded Ecosystem HTTP + Live WebSocket End-to-End
 * Exercises real HTTP APIs, SQLite persistence, and live WS lobby/room launch
 * with custom maps, biomes, hero customization, quizzes, friends, guilds, and
 * account lifecycle.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';

async function api(path, token, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { ...opts, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function registerUser(tag) {
  const username = `eco_${tag}_${Math.floor(Math.random() * 90000 + 10000)}`;
  const r = await api('/api/auth/register', null, {
    method: 'POST',
    body: JSON.stringify({ username, password: 'ecopassword123' }),
  });
  assert.equal(r.status, 201);
  return { username, token: r.body.token, profile: r.body.profile };
}

test('HTTP ecosystem flow: customization, armory, quizzes, friends, guilds, creator, account lifecycle', async () => {
  const a = await registerUser('a');
  const b = await registerUser('b');

  // 1. Hero customization + privacy
  const cust = await api('/api/heroes/customize', a.token, {
    method: 'POST',
    body: JSON.stringify({
      heroId: 'vector_warden',
      config: { helmetStyle: 'crest', backStyle: 'wings', materialFinish: 'chrome', primaryColor: '#123456' },
    }),
  });
  assert.equal(cust.status, 200);
  assert.equal(cust.body.config.backStyle, 'wings');

  // 2. Armory & Loadout
  const arm = await api('/api/armory', a.token);
  assert.equal(arm.status, 200);
  assert.ok(arm.body.weapons.length >= 6);
  const eq = await api('/api/armory/loadout', a.token, {
    method: 'POST',
    body: JSON.stringify({ heroId: 'vector_warden', loadout: { primary: 'vx9_plasma' } }),
  });
  assert.equal(eq.status, 200);

  // 3. Quizzes (verified server-side; correctIndex not leaked on GET)
  const qList = await api('/api/quizzes', a.token);
  assert.equal(qList.status, 200);
  assert.equal(qList.body.questions[0].correctIndex, undefined);
  const qAns = await api('/api/quizzes/answer', a.token, {
    method: 'POST',
    body: JSON.stringify({ questionId: qList.body.questions[0].id, choiceIndex: 1 }),
  });
  assert.equal(qAns.status, 200);
  assert.equal(typeof qAns.body.correct, 'boolean');

  // 4. Friends & DM
  const fr = await api('/api/social/friends/request', a.token, {
    method: 'POST',
    body: JSON.stringify({ username: b.username }),
  });
  assert.equal(fr.status, 200);
  const acc = await api('/api/social/friends/respond', b.token, {
    method: 'POST',
    body: JSON.stringify({ userId: a.profile.userId, accept: true }),
  });
  assert.equal(acc.status, 200);
  const dm = await api('/api/social/messages', a.token, {
    method: 'POST',
    body: JSON.stringify({ recipientId: b.profile.userId, body: 'Join my squad!' }),
  });
  assert.equal(dm.status, 201);

  // 5. Guild create + join + chat
  const gTag = `G${Math.floor(Math.random() * 900 + 100)}`;
  const g = await api('/api/guilds/create', a.token, {
    method: 'POST',
    body: JSON.stringify({ name: `Squad_${gTag}`, tag: gTag }),
  });
  assert.equal(g.status, 201);
  const jg = await api('/api/guilds/join', b.token, {
    method: 'POST',
    body: JSON.stringify({ inviteCode: g.body.invite_code }),
  });
  assert.equal(jg.status, 200);
  assert.equal(jg.body.members.length, 2);

  // 6. Creator Studio save -> publish -> playtest in real WS room
  const savedMap = await api('/api/creator/maps', a.token, {
    method: 'POST',
    body: JSON.stringify({
      title: 'Orbital Trial',
      biome: 'cosmic_rift',
      objects: [
        { id: 'pl1', type: 'pressure_plate', x: 0, y: 0, z: 0 },
        { id: 'ob1', type: 'cipher_obelisk', x: 10, y: 0, z: 0 },
      ],
      links: [{ triggerId: 'pl1', targetId: 'ob1', action: 'spawn_reward', delaySec: 0 }],
    }),
  });
  assert.equal(savedMap.status, 201);

  // Connect A via WebSocket and deploy onto custom map + biome
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws?token=${a.token}`);
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  const msgs = [];
  ws.on('message', (raw) => msgs.push(JSON.parse(raw.toString())));
  ws.send(JSON.stringify({ type: 'lobby_create', missionId: 'survival_trial', biome: 'cosmic_rift', customMapId: savedMap.body.id }));
  ws.send(JSON.stringify({ type: 'pick_hero', heroId: 'vector_warden' }));
  ws.send(JSON.stringify({ type: 'lobby_start' }));

  const startWait = Date.now();
  let snapMsg = null;
  while (Date.now() - startWait < 8000) {
    snapMsg = msgs.find((m) => m.type === 'snapshot');
    if (snapMsg) break;
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.ok(snapMsg, 'authoritative snapshot received for custom map playtest');
  assert.equal(snapMsg.snapshot.biome, 'cosmic_rift');
  assert.equal(snapMsg.snapshot.customMap.id, savedMap.body.id);
  assert.equal(snapMsg.snapshot.players[0].appearance.customization.backStyle, 'wings');
  ws.close();

  // 7. RBAC admin rejected for normal player + account export & delete
  const adm = await api('/api/admin/overview', a.token);
  assert.equal(adm.status, 403);

  const exp = await api('/api/account/export', a.token);
  assert.equal(exp.status, 200);
  assert.equal(exp.body.profile.username, a.username);

  const del = await api('/api/account', a.token, {
    method: 'DELETE',
    body: JSON.stringify({ password: 'ecopassword123' }),
  });
  assert.equal(del.status, 200);
  const afterDel = await api('/api/profile', a.token);
  assert.equal(afterDel.status, 401);
});
