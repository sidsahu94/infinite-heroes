/**
 * The Verdict moves MMR — end-to-end through the real rooms and the real database.
 *
 * This is the only place in the game where a rating can honestly move: one champion,
 * everyone else contested. Co-op mission completion must NOT touch rating.
 *
 * Runs against a throwaway database; never the live one.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openDatabase } from '../../server/db.js';
import Accounts from '../../server/accounts.js';
import RealmRoom from '../../server/game/realmroom.js';
import Room from '../../server/game/room.js';
import { WARDEN, VERDICT } from '../../shared/realm.js';
import { START_RATING } from '../../shared/rating.js';

const DIR = mkdtempSync(path.join(tmpdir(), 'ih-verdict-'));
const DB_FILE = path.join(DIR, 'test.db');
const OPEN_ROOMS = [];
const db = openDatabase(DB_FILE);

after(() => {
  for (const r of OPEN_ROOMS) { try { r.stop(); } catch {} }
  try { db.close(); } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

const accounts = new Accounts(db);
let seq = 0;
function user() {
  seq += 1;
  const p = accounts.register({
    username: `verdict${seq}`,
    password: 'correct-horse-battery-staple',
    email: `verdict${seq}@example.test`,
  });
  return p.userId;
}

/** Advance a room's simulation without waiting in real time. */
function tick(room, ms) {
  const step = 100;
  for (let i = 0; i < Math.ceil(ms / step); i++) {
    room.lastTick = Date.now() - step;
    room.tick();
  }
}

function makeRealm(squad) {
  const room = new RealmRoom({ missionId: 'forbidden_realm', seed: 4242, difficulty: 'adept', accounts });
  OPEN_ROOMS.push(room);
  const players = [];
  for (let i = 0; i < squad; i++) {
    players.push(room.addPlayer({ userId: squad === 1 ? undefined : undefined, username: `hero${i}`, displayName: `hero${i}` }, 'voltgar'));
  }
  return { room, players };
}

test('a Verdict between two real accounts moves MMR and persists', () => {
  const a = user();
  const b = user();
  assert.equal(accounts.getRating(a).rating, START_RATING);
  assert.equal(accounts.getRating(b).rating, START_RATING);

  const room = new RealmRoom({ missionId: 'forbidden_realm', seed: 7, difficulty: 'adept', accounts });
  OPEN_ROOMS.push(room);
  const pa = room.addPlayer({ userId: a, username: 'alpha', displayName: 'alpha' }, 'voltgar');
  const pb = room.addPlayer({ userId: b, username: 'beta', displayName: 'beta' }, 'vector_warden');
  room.start();
  tick(room, 6500); // clear the briefing beat

  // Drive to the Verdict honestly: clear the Warden, then let the countdown run.
  room.enterStage('guardian');
  room.warden.hp = 1;
  room.warden.armor = 0;
  room.damageWarden(pa, 500, { source: 'heavy' });
  tick(room, 2500);
  assert.equal(room.realmStage, 'verdict', 'clearing the Warden must open the Verdict');

  // Both heroes are contenders. Eliminate one so the other is last standing.
  assert.ok(room.verdict, 'a verdict state must exist');
  room.verdict.phase = 'duel';
  pb.state = 'dead';
  pb.hp = 0;
  tick(room, 1200);

  assert.equal(room.verdict.phase, 'concluded', 'the Verdict must conclude once one hero stands');
  assert.ok(room.champion, 'a champion must be named');

  // The champion reward (and the rating that rides with it) is granted on a
  // 1200 ms scheduler beat INSIDE the room, so the room's clock must advance past
  // that beat before the rating exists. Ticking exactly 1200 ms lands on the
  // boundary and can miss it.
  tick(room, 2500);
  assert.equal(room.rewardGranted, true, 'the champion reward beat must have fired');

  const champId = room.champion === pa.id ? a : b;
  const loserId = champId === a ? b : a;

  const champ = accounts.getRating(champId);
  const loser = accounts.getRating(loserId);

  assert.ok(champ.rating > START_RATING, `champion must gain (got ${champ.rating})`);
  assert.ok(loser.rating < START_RATING, `contender must lose (got ${loser.rating})`);
  assert.equal(champ.wins, 1);
  assert.equal(loser.losses, 1);
  assert.equal(champ.matches, 1);
  assert.equal(loser.matches, 1);

  // Durable in the database, and auditable.
  assert.equal(accounts.getRatingHistory(champId).length, 1);
  assert.equal(accounts.getRatingHistory(champId)[0].result, 'win');
  assert.equal(accounts.getRatingHistory(loserId)[0].result, 'loss');
});

test('a solo expedition never moves rating (nobody to be rated against)', () => {
  const solo = user();
  const before = accounts.getRating(solo);

  const room = new RealmRoom({ missionId: 'forbidden_realm', seed: 11, difficulty: 'adept', accounts });
  OPEN_ROOMS.push(room);
  const p = room.addPlayer({ userId: solo, username: 'lone', displayName: 'lone' }, 'voltgar');
  room.start();
  tick(room, 6500);

  room.enterStage('guardian');
  room.warden.hp = 1;
  room.warden.armor = 0;
  room.damageWarden(p, 500, { source: 'heavy' });
  tick(room, 2600);

  const afterRating = accounts.getRating(solo);
  assert.equal(afterRating.rating, before.rating, 'a solo champion must not gain rating from nobody');
  assert.equal(afterRating.matches, before.matches, 'no rated match should be recorded');
});

test('a co-op mission result does not touch rating', () => {
  // Elo requires an opponent. A 4-player PvE victory has no loser.
  const ids = [user(), user(), user(), user()];
  const before = ids.map((id) => accounts.getRating(id).rating);

  const room = new Room({
    missionId: 'hollow_signal',
    mode: 'coop',
    accounts,
    onEnd: () => {},
  });
  OPEN_ROOMS.push(room);
  for (const id of ids) {
    room.addPlayer({ userId: id, username: `co${id}`, displayName: `co${id}` }, 'voltgar');
  }
  // Force a victory result through the real endMission path.
  room.endMission('victory');

  const after = ids.map((id) => accounts.getRating(id).rating);
  assert.deepEqual(after, before, 'co-op completion must not move skill rating');
  for (const id of ids) {
    assert.equal(accounts.getRating(id).matches, 0, 'co-op results must not count as rated matches');
  }
  // But it MUST still grant progression — that part is unchanged and real.
  for (const id of ids) {
    assert.ok(accounts.getProfile(id).totalXp > 0, 'co-op victory must still award XP');
  }
});

test('a replayed Verdict cannot double-rate', () => {
  const a = user();
  const b = user();
  const before = accounts.getRating(a).rating;

  accounts.applyMatchRating({ matchKey: 'realm:dup-room', winners: [{ userId: a }], losers: [{ userId: b }] });
  const once = accounts.getRating(a);
  accounts.applyMatchRating({ matchKey: 'realm:dup-room', winners: [{ userId: a }], losers: [{ userId: b }] });
  const twice = accounts.getRating(a);

  assert.equal(twice.rating, once.rating, 'the same Verdict must not rate twice');
  assert.equal(twice.matches, 1, 'matches played must not double-count');
  assert.ok(once.rating > before);
});
