/**
 * INTEGRATION — Battle Pass / Daily Missions / cosmetic equip over real HTTP.
 *
 * Spawns its own server on a throwaway database (never the live one), then
 * drives the public REST API exactly as the browser client does. Balance and
 * BP-XP seeding writes go straight to that throwaway DB — the thing under
 * test is that every CLAIM path is server-authoritative, priced once, and
 * impossible to double-claim through the API.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase, nowSec } from '../../server/db.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = mkdtempSync(path.join(tmpdir(), 'ih-bpapi-'));
const DB_FILE = path.join(DIR, 'test.db');
const PORT = 4000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;

let server = null;
let seedDb = null;
let token = null;
let userId = null;

async function api(pathname, { method = 'GET', body, auth = true } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, body: json };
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
    if (i === 59) throw new Error(`test server did not start:\n${logs}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  seedDb = openDatabase(DB_FILE);
});

after(async () => {
  try { seedDb?.close(); } catch {}
  if (server && server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    // On Windows the child holds the DB file until it is actually gone.
    await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    if (server.exitCode === null) server.kill('SIGKILL');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
  }
  rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

function seedBpAndCredits(bpXp, credits) {
  seedDb.prepare(`
    INSERT INTO battle_pass_progress (user_id, season_id, bp_xp, premium_unlocked, claimed_tiers_json, updated_at)
    VALUES (?, 's01_forbidden_realms', ?, 0, '[]', ?)
    ON CONFLICT (user_id) DO UPDATE SET bp_xp = excluded.bp_xp
  `).run(userId, bpXp, nowSec());
  seedDb.prepare('UPDATE player_progress SET credits = ? WHERE user_id = ?').run(credits, userId);
}

test('Battle Pass endpoints require auth and describe the season', async () => {
  const anon = await api('/api/battlepass', { auth: false });
  assert.equal(anon.status, 401);

  const reg = await api('/api/auth/register', {
    method: 'POST', auth: false,
    body: { username: `bpapi${Math.floor(Math.random() * 1e6)}`, password: 'correct-horse-battery-staple' },
  });
  assert.equal(reg.status, 201);
  token = reg.body.token;
  userId = reg.body.profile.userId;

  const bp = await api('/api/battlepass');
  assert.equal(bp.status, 200);
  assert.equal(bp.body.seasonId, 's01_forbidden_realms');
  assert.equal(bp.body.tiers.length, 10);
  assert.equal(bp.body.premiumUnlocked, false);
  assert.equal(bp.body.tiers[0].free.label, '150 Credits');
});

test('premium claim is gated, the pass is charged exactly once, tiers cannot double-claim', async () => {
  seedBpAndCredits(1000, 1200);

  const gated = await api('/api/battlepass/claim', { method: 'POST', body: { tier: 1, track: 'premium' } });
  assert.equal(gated.status, 403);
  assert.equal(gated.body.error, 'premium_required');

  const lockedTier = await api('/api/battlepass/claim', { method: 'POST', body: { tier: 9, track: 'free' } });
  assert.equal(lockedTier.status, 400);
  assert.equal(lockedTier.body.error, 'tier_locked');

  const buy = await api('/api/battlepass/unlock', { method: 'POST', body: {} });
  assert.equal(buy.status, 200);
  assert.equal(buy.body.battlePass.premiumUnlocked, true);
  assert.equal(buy.body.profile.credits, 0, 'premium price deducted exactly once');

  const rebuy = await api('/api/battlepass/unlock', { method: 'POST', body: {} });
  assert.equal(rebuy.status, 409);
  assert.equal(rebuy.body.profile, undefined, 'a failed rebuy returns no fresh profile to misread');

  const claim = await api('/api/battlepass/claim', { method: 'POST', body: { tier: 1, track: 'premium' } });
  assert.equal(claim.status, 200);
  assert.equal(claim.body.reward.id, 'emote_salute');

  const dupe = await api('/api/battlepass/claim', { method: 'POST', body: { tier: 1, track: 'premium' } });
  assert.equal(dupe.status, 409);
  assert.equal(dupe.body.error, 'already_claimed');
});

test('daily mission claim requires completion and pays exactly once', async () => {
  const early = await api('/api/missions/daily/claim', { method: 'POST', body: { missionKey: 'daily_ops' } });
  assert.equal(early.status, 400);
  assert.equal(early.body.error, 'not_complete');

  const day = new Date(nowSec() * 1000).toISOString().slice(0, 10);
  seedDb.prepare(`
    INSERT INTO daily_mission_progress (user_id, mission_key, reset_day, progress, target, claimed, updated_at)
    VALUES (?, 'daily_ops', ?, 1, 1, 0, ?)
    ON CONFLICT (user_id, mission_key, reset_day) DO UPDATE SET progress = 1
  `).run(userId, day, nowSec());

  const list = await api('/api/missions/daily');
  const ops = list.body.missions.find((m) => m.id === 'daily_ops');
  assert.equal(ops.complete, true);
  assert.equal(ops.claimed, false);

  const creditsBefore = (await api('/api/profile')).body.credits;
  const claim = await api('/api/missions/daily/claim', { method: 'POST', body: { missionKey: 'daily_ops' } });
  assert.equal(claim.status, 200);
  assert.equal(claim.body.rewardCredits, 150);
  assert.equal(claim.body.profile.credits, creditsBefore + 150);

  const dupe = await api('/api/missions/daily/claim', { method: 'POST', body: { missionKey: 'daily_ops' } });
  assert.equal(dupe.status, 409);
  assert.equal(dupe.body.error, 'already_claimed');
});

test('Claim All over HTTP sweeps both tracks once; equip validation holds over HTTP', async () => {
  seedDb.prepare('UPDATE battle_pass_progress SET bp_xp = 2500 WHERE user_id = ?').run(userId);

  const all = await api('/api/battlepass/claim-all', { method: 'POST', body: {} });
  assert.equal(all.status, 200);
  // tiers 1-6 unlocked; premium_1 and daily already claimed separately.
  // free 1-6 (6) + premium 2-6 (5) = 11
  assert.equal(all.body.claimedCount, 11);
  const again = await api('/api/battlepass/claim-all', { method: 'POST', body: {} });
  assert.equal(again.body.claimedCount, 0);

  // warden_pristine arrived via tier-3 premium — equippable on vector_warden only
  const wrongHero = await api('/api/heroes/cosmetic', { method: 'POST', body: { heroId: 'voltgar', cosmeticId: 'warden_pristine' } });
  assert.equal(wrongHero.status, 400);
  assert.equal(wrongHero.body.error, 'wrong_hero');

  const emote = await api('/api/heroes/cosmetic', { method: 'POST', body: { heroId: 'vector_warden', cosmeticId: 'emote_salute' } });
  assert.equal(emote.status, 400);
  assert.equal(emote.body.error, 'not_equippable');

  const ok = await api('/api/heroes/cosmetic', { method: 'POST', body: { heroId: 'vector_warden', cosmeticId: 'warden_pristine' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.profile.heroes.find((h) => h.heroId === 'vector_warden').equippedCosmetic, 'warden_pristine');
});
