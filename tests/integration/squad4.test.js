/**
 * INTEGRATION TEST — 4-player squad cap, mission completion, rewards persistence
 * -----------------------------------------------------------------------------
 * Verifies the hard requirement: support up to 4 players in co-op and award
 * synchronised, server-authoritative rewards on mission completion.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import Room from '../../server/game/room.js';
import { Accounts } from '../../server/accounts.js';
import { openDatabase } from '../../server/db.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';

function tmpDb() {
  const f = path.join(os.tmpdir(), `ih-4p-${Date.now()}-${Math.floor(Math.random() * 1e6)}.db`);
  const db = openDatabase(f);
  return { accounts: new Accounts(db), db, file: f };
}

/* ------------------------------------------------------------------ */
/* 1. Four real clients in one squad                                   */
/* ------------------------------------------------------------------ */

class Client {
  constructor(tag) { this.tag = tag; this.msgs = []; }
  async register() {
    const uname = `sq4_${this.tag}_${Math.floor(Math.random() * 99999)}`;
    const res = await fetch(BASE + '/api/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: uname, password: 'squadpass123' }),
    });
    const body = await res.json();
    this.token = body.token; this.profile = body.profile; this.username = uname;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const proto = BASE.replace('http', 'ws');
      this.ws = new WebSocket(`${proto}/ws?token=${this.token}`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString());
        this.msgs.push(m);
        if (m.type === 'snapshot') this.snapshots = (this.snapshots || 0) + 1;
      });
    });
  }
  send(t, d = {}) { this.ws.send(JSON.stringify({ type: t, ...d })); }
  find(type) { return this.msgs.filter((m) => m.type === type); }
  last(type) { const a = this.find(type); return a[a.length - 1]; }
  async wait(type, pred, timeout = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const hit = this.msgs.find((m) => m.type === type && (!pred || pred(m)));
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 60));
    }
    throw new Error(`${this.tag}: timeout for ${type}`);
  }
  close() { this.ws?.close(); }
}

test('4 real players fill a squad; a 5th is rejected', async () => {
  const clients = [new Client('a'), new Client('b'), new Client('c'), new Client('d'), new Client('e')];
  for (const c of clients) await c.register();
  for (const c of clients) await c.connect();
  await clients[0].wait('welcome');

  clients[0].send('lobby_create', { missionId: 'hollow_signal' });
  const lobby = await clients[0].wait('lobby_state');
  const code = lobby.lobby.code;

  // Players 2-4 join successfully
  for (let i = 1; i < 4; i++) {
    clients[i].send('lobby_join', { code });
    await clients[i].wait('lobby_state', (m) => m.lobby.members.length >= i + 1);
  }
  const full = await clients[0].wait('lobby_state', (m) => m.lobby.members.length === 4);
  assert.equal(full.lobby.members.length, 4, 'squad holds 4 real players');

  // 5th player must be rejected as lobby_full
  clients[4].send('lobby_join', { code });
  const err = await clients[4].wait('error');
  assert.equal(err.error, 'lobby_full', '5th player rejected with lobby_full');

  // Assign heroes and deploy
  const heroIds = ['vector_warden', 'bulwark_seven', 'voltgar', 'whisper'];
  for (let i = 0; i < 4; i++) clients[i].send('pick_hero', { heroId: heroIds[i] });
  await new Promise((r) => setTimeout(r, 400));
  clients[0].send('lobby_start');

  const found = await Promise.all(clients.slice(0, 4).map((c) => c.wait('match_found')));
  const roomIds = new Set(found.map((f) => f.roomId));
  assert.equal(roomIds.size, 1, 'all four players share ONE authoritative room');

  // Every client sees all four heroes
  await clients[0].wait('snapshot', (m) => m.snapshot.players.length === 4);
  for (const c of clients.slice(1, 4)) {
    await c.wait('snapshot', (m) => m.snapshot.players.length === 4);
  }
  const snap = clients[2].last('snapshot').snapshot;
  const heroes = snap.players.map((p) => p.heroId).sort();
  assert.deepEqual(heroes, ['bulwark_seven', 'vector_warden', 'voltgar', 'whisper'], 'all four hero selections synchronised');

  clients.forEach((c) => c.close());
});

/* ------------------------------------------------------------------ */
/* 2. Full mission completion awards XP to every player               */
/* ------------------------------------------------------------------ */

test('Co-op mission completion awards server-side XP to all 4 players', async () => {
  const { accounts, db, file } = tmpDb();
  const users = [];
  for (let i = 0; i < 4; i++) {
    users.push(accounts.register({ username: `clear4_${i}_${Math.floor(Math.random() * 9999)}`, password: 'clearpass123' }));
  }

  const results = [];
  const room = new Room({ missionId: 'hollow_signal', accounts, onEnd: (p) => results.push(p) });
  const heroes = ['vector_warden', 'bulwark_seven', 'voltgar', 'whisper'];
  const players = users.map((u, i) => room.addPlayer({ userId: u.userId, username: u.username }, heroes[i], []));
  room.start();

  const tick = (n) => { for (let i = 0; i < n; i++) { room.lastTick = Date.now() - 50; room.tick(); } };
  tick(5);

  // Drive the mission to victory: sever every pylon, clear the response, fell the titan
  for (const p of players) {
    for (const py of room.pylons) if (py.alive) room.damagePylon(p, py, 800);
  }
  for (const e of [...room.enemies.values()]) room.applyDamage(players[0], e, 99999, { source: 'test' });
  tick(60);
  assert.ok(room.boss, 'titan spawned after the relay was severed');
  // Boss HP scales with squad size
  assert.ok(room.boss.maxHp > 9000, `boss HP scales with 4 players (${room.boss.maxHp})`);

  // Each player lands a hit so all receive boss damage/kill credit
  for (const p of players) room.applyDamage(p, room.boss, 500, { source: 'test' });
  room.applyDamage(players[0], room.boss, room.boss.maxHp + 100, { source: 'test' });
  tick(5);

  assert.equal(room.state, 'won', 'mission ends in victory');
  assert.equal(results.length, 1, 'one shared mission result');
  const payload = results[0];
  assert.equal(payload.result, 'victory');
  assert.equal(payload.squadSize, 4);
  assert.equal(payload.results.length, 4, 'all four players appear in the result');

  // Rewards persisted per player
  for (const u of users) {
    const prof = accounts.getProfile(u.userId);
    assert.ok(prof.totalXp > 0, `${u.username} earned XP`);
    assert.ok(prof.stats.missionsCompleted >= 1, `${u.username} mission counted`);
    assert.ok(prof.stats.bossKills >= 1, `${u.username} titan kill counted`);
    assert.ok(prof.achievements.some((a) => a.id === 'titan_felled'), `${u.username} unlocked titan_felled`);
    const hist = accounts.getMatchHistory(u.userId);
    assert.equal(hist.length, 1, `${u.username} has a match history row`);
    assert.equal(hist[0].squad_size, 4);
  }

  // No player can be double-rewarded for the same result call
  const before = accounts.getProfile(users[0].userId).totalXp;
  room.endMission('victory'); // should be a no-op, state already won
  const after = accounts.getProfile(users[0].userId).totalXp;
  assert.equal(before, after, 'mission end is idempotent — no duplicate rewards');

  room.dispose();
  try { db.close(); } catch {}
  try { fs.unlinkSync(file); } catch {}
});

/* ------------------------------------------------------------------ */
/* 3. Boss phase progression + stagger                                 */
/* ------------------------------------------------------------------ */

test('Boss advances through all three phases and can be staggered', async () => {
  const { accounts, db, file } = tmpDb();
  const u = accounts.register({ username: `boss_${Math.floor(Math.random() * 9999)}`, password: 'bosspass123' });
  const room = new Room({ missionId: 'hollow_signal', accounts });
  const p = room.addPlayer({ userId: u.userId, username: u.username }, 'vector_warden', []);
  room.start();
  const tick = (n) => { for (let i = 0; i < n; i++) { room.lastTick = Date.now() - 50; room.tick(); } };
  tick(3);
  for (const py of room.pylons) room.damagePylon(p, py, 800);
  for (const e of [...room.enemies.values()]) room.applyDamage(p, e, 99999, { source: 't' });
  tick(60);
  assert.ok(room.boss, 'boss present');

  const seenPhases = new Set([room.boss.phase]);
  // Damage the boss down through its phase thresholds
  const steps = [0.25, 0.25, 0.25];
  for (const s of steps) {
    room.applyDamage(p, room.boss, Math.floor(room.boss.maxHp * s), { source: 't' });
    tick(2);
    seenPhases.add(room.boss.phase);
  }
  assert.deepEqual([...seenPhases].sort(), [1, 2, 3], `boss passed through phases 1-3 (saw ${[...seenPhases]})`);

  // Stagger: repeated hits accumulate into a stagger window
  const healthy = new Room({ missionId: 'hollow_signal' });
  const p2 = healthy.addPlayer({ userId: 999, username: 's' }, 'vector_warden', []);
  healthy.start();
  for (let i = 0; i < 3; i++) { healthy.lastTick = Date.now() - 50; healthy.tick(); }
  for (const py of healthy.pylons) healthy.damagePylon(p2, py, 800);
  for (const e of [...healthy.enemies.values()]) healthy.applyDamage(p2, e, 99999, { source: 't' });
  for (let i = 0; i < 60; i++) { healthy.lastTick = Date.now() - 50; healthy.tick(); }
  if (healthy.boss) {
    let staggered = false;
    for (let i = 0; i < 15; i++) {
      healthy.applyDamage(p2, healthy.boss, 200, { source: 't' });
      if (healthy.boss.staggeredUntil > healthy.now) { staggered = true; break; }
      healthy.lastTick = Date.now() - 50; healthy.tick();
    }
    assert.ok(staggered, 'sustained damage staggers the titan (exposes the weak core)');
  }
  healthy.dispose();
  room.dispose();
  try { db.close(); } catch {}
  try { fs.unlinkSync(file); } catch {}
});
