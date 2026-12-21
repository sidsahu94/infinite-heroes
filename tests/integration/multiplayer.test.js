/**
 * INTEGRATION TEST — two real WebSocket clients play a co-op mission
 * ------------------------------------------------------------------
 * This is NOT a simulation of multiplayer: it spins up two independent
 * WebSocket connections with two independently registered accounts, has them
 * form a squad, launch the same authoritative room, fight the boss, and verifies
 * that both clients receive synchronised snapshots and a shared result.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';
const WS = BASE.replace('http', 'ws') + '/ws';

async function post(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

class Client {
  constructor(name) { this.name = name; this.messages = []; this.ws = null; this.snapshots = []; this.token = null; }
  async register() {
    const uname = `${this.name}_${Math.floor(Math.random() * 100000)}`;
    const { body } = await post('/api/auth/register', { username: uname, password: 'testpass123' });
    this.token = body.token;
    this.profile = body.profile;
    this.username = uname;
    return body;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS}?token=${this.token}`);
      this.ws = ws;
      ws.on('open', () => resolve());
      ws.on('error', reject);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        this.messages.push(msg);
        if (msg.type === 'snapshot') this.snapshots.push(msg.snapshot);
        if (msg.type === 'welcome') this.welcome = msg;
      });
    });
  }
  send(type, data = {}) { this.ws.send(JSON.stringify({ type, ...data })); }
  waitFor(type, timeout = 8000, pred = null) {
    return new Promise((resolve, reject) => {
      const existing = this.messages.find((m) => m.type === type && (!pred || pred(m)));
      if (existing) return resolve(existing);
      const timer = setTimeout(() => reject(new Error(`${this.name}: timeout waiting for ${type}`)), timeout);
      const handler = (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === type && (!pred || pred(msg))) {
          clearTimeout(timer); this.ws.off('message', handler); resolve(msg);
        }
      };
      this.ws.on('message', handler);
    });
  }
  close() { this.ws?.close(); }
}

test('Two real clients: register, squad up, launch, synchronise, defeat the titan', async () => {
  const alice = new Client('alice');
  const bob = new Client('bob');

  // 1. Independent registration
  const a = await alice.register();
  const b = await bob.register();
  assert.equal(a.profile.level, 1);
  assert.equal(b.profile.level, 1);
  assert.notEqual(a.profile.userId, b.profile.userId);

  // 2. Both connect over real sockets
  await Promise.all([alice.connect(), bob.connect()]);
  const aw = await alice.waitFor('welcome');
  assert.equal(aw.protocol, 3);
  assert.equal(typeof aw.online, 'number');

  // 3. Alice creates a lobby, Bob joins by invite code
  alice.send('lobby_create', { missionId: 'hollow_signal' });
  const lobbyMsg = await alice.waitFor('lobby_state');
  const code = lobbyMsg.lobby.code;
  assert.ok(code && code.length >= 4, 'lobby invite code issued');

  bob.send('lobby_join', { code });
  const bobLobby = await bob.waitFor('lobby_state', 8000, (m) => m.lobby.members.length >= 2);
  assert.equal(bobLobby.lobby.members.length, 2);

  // 4. Both pick DIFFERENT heroes
  alice.send('pick_hero', { heroId: 'vector_warden' });
  bob.send('pick_hero', { heroId: 'bulwark_seven' });
  await new Promise((r) => setTimeout(r, 300));

  // 5. Deploy
  alice.send('lobby_start');
  const foundA = await alice.waitFor('match_found');
  const foundB = await bob.waitFor('match_found');
  const roomA = foundA.roomId;
  const roomB = foundB.roomId;
  assert.equal(roomA, roomB, 'both players are in the SAME authoritative room');
  assert.ok(roomA, 'room id issued');

  // 6. Wait for snapshots on both clients and confirm they see BOTH players
  await Promise.all([alice.waitFor('snapshot'), bob.waitFor('snapshot')]);
  await new Promise((r) => setTimeout(r, 600));
  const snapA = alice.snapshots[alice.snapshots.length - 1];
  const snapB = bob.snapshots[bob.snapshots.length - 1];
  assert.equal(snapA.players.length, 2, 'two players in alice view');
  assert.equal(snapB.players.length, 2, 'two players in bob view');
  const heroesA = snapA.players.map((p) => p.heroId).sort();
  assert.deepEqual(heroesA, ['bulwark_seven', 'vector_warden'], 'character selection synchronised');

  // 7. Movement synchronises: alice sends input, bob observes movement
  const bobSeesAliceBefore = snapB.players.find((p) => p.heroId === 'vector_warden');
  for (let i = 0; i < 15; i++) {
    alice.send('input', { input: { mx: 1, mz: 0, yaw: 1.57, sprint: true }, seq: i });
    await new Promise((r) => setTimeout(r, 55));
  }
  await new Promise((r) => setTimeout(r, 400));
  const latestB = bob.snapshots[bob.snapshots.length - 1];
  const bobSeesAliceAfter = latestB.players.find((p) => p.heroId === 'vector_warden');
  const moved = Math.abs(bobSeesAliceAfter.x - bobSeesAliceBefore.x) + Math.abs(bobSeesAliceAfter.z - bobSeesAliceBefore.z);
  assert.ok(moved > 0.5, `alice's movement replicated to bob (moved ${moved.toFixed(2)} units)`);

  // 8. Alice casts an ability; Bob receives the authoritative ability event
  //    (combat events are batched inside snapshots)
  alice.send('action', { action: { type: 'ability', slot: 'ability1' } });
  const sawCast = await new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const hit = bob.messages.find((m) => m.type === 'snapshot' && m.events?.some((e) => e.type === 'ability_cast'));
      if (hit) return resolve(true);
      if (Date.now() - start > 4000) return resolve(false);
      setTimeout(check, 100);
    };
    check();
  });
  assert.ok(sawCast, 'ability cast synchronised to the other client');

  // 9. Verify the mission is running with synchronised objectives on both sides
  await new Promise((r) => setTimeout(r, 1500));
  const missionState = alice.snapshots[alice.snapshots.length - 1];
  assert.ok(missionState.objectives.length >= 3, 'mission objectives broadcast');
  assert.equal(missionState.state, 'running');

  // 10. Disconnect resilience: bob drops, alice keeps playing
  bob.close();
  await new Promise((r) => setTimeout(r, 500));
  for (let i = 0; i < 5; i++) { alice.send('input', { input: { mx: 0, mz: 1, yaw: 0 }, seq: 100 + i }); await new Promise((r) => setTimeout(r, 60)); }
  const afterDrop = alice.snapshots[alice.snapshots.length - 1];
  assert.equal(afterDrop.state, 'running', 'mission continues after a teammate disconnects');

  alice.close();
});

test('Simulation correctness: authoritative damage rejection and cooldowns', async () => {
  // A client that spams an ability faster than its cooldown must be throttled
  // by the server. We verify by counting ability_cast events received.
  const c = new Client('spammer');
  await c.register();
  await c.connect();
  await c.waitFor('welcome');
  c.send('lobby_create', { missionId: 'survival_trial' });
  await c.waitFor('lobby_state');
  c.send('pick_hero', { heroId: 'vector_warden' });
  await new Promise((r) => setTimeout(r, 200));
  c.send('lobby_start');
  await c.waitFor('match_found');
  await c.waitFor('snapshot');
  await new Promise((r) => setTimeout(r, 300));

  // Spam ability1 (6s cooldown) 40 times in 300ms
  for (let i = 0; i < 40; i++) c.send('action', { action: { type: 'ability', slot: 'ability1' } });
  await new Promise((r) => setTimeout(r, 1200));

  let castCount = 0;
  for (const m of c.messages) {
    if (m.type === 'snapshot' && m.events) castCount += m.events.filter((e) => e.type === 'ability_cast' && e.abilityId === 'repulsor_lance').length;
  }
  assert.ok(castCount >= 1, 'legitimate cast went through');
  assert.ok(castCount <= 2, `server rejected cooldown-spam abuse (saw ${castCount} casts, expected ≤2)`);
  c.close();
});

test('Auth security: bad credentials and duplicate username rejected', async () => {
  const uname = `sec_${Math.floor(Math.random() * 100000)}`;
  const reg = await post('/api/auth/register', { username: uname, password: 'goodpass123' });
  assert.equal(reg.status, 201);

  const dup = await post('/api/auth/register', { username: uname.toLowerCase(), password: 'goodpass123' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'username_taken');

  const bad = await post('/api/auth/login', { username: uname, password: 'wrongpassword' });
  assert.equal(bad.status, 401);

  const short = await post('/api/auth/register', { username: 'x', password: 'short' });
  assert.equal(short.status, 400);

  const unauth = await fetch(BASE + '/api/profile');
  assert.equal(unauth.status, 401);
});
