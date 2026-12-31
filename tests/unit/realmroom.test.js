/**
 * RealmRoom — server-side unit tests for THE FORBIDDEN REALM.
 *
 * These run the real room class with the real combat resolver, so they prove
 * behaviour rather than asserting on mocks.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import RealmRoom from '../../server/game/realmroom.js';
import { WARDEN, RADII, PUZZLE_KINDS } from '../../shared/realm.js';
import { generateExpedition, validateExpedition, isWalkable } from '../../server/game/realmgen.js';

/* ── helpers ─────────────────────────────────────────────────────────────── */

/** Rooms created by tests, stopped on teardown so no interval keeps node alive. */
const OPEN_ROOMS = [];
after(() => { for (const r of OPEN_ROOMS) r.stop(); });

function makeRoom({ seed = 42, difficulty = 'adept', squad = 1, heroId = 'voltgar' } = {}) {
  const room = new RealmRoom({ missionId: 'forbidden_realm', seed, difficulty });
  OPEN_ROOMS.push(room);
  const players = [];
  for (let i = 0; i < squad; i++) {
    players.push(room.addPlayer({ userId: 100 + i, username: `hero${i}` }, heroId));
  }
  room.start();
  // Briefing is a real 6 s beat; skip it by advancing the clock so the scheduled
  // transition has already fired. Tests then begin in 'exploration'.
  tick(room, 6500);
  return { room, players };
}

/**
 * Advance the room's simulation without waiting in real time.
 * Room.tick() derives dt from Date.now() and CLAMPS it to 0.1 s, so each call
 * advances the clock by at most 100 ms. We therefore backdate lastTick by the
 * step and loop enough times to cover the requested span.
 */
function tick(room, ms) {
  const step = 100;
  const n = Math.ceil(ms / step);
  for (let i = 0; i < n; i++) {
    room.lastTick = Date.now() - step;
    room.tick();
  }
}

// node --test runs these in-process; alias a plain tick call.
function _alias() {}


/* ── pacing ──────────────────────────────────────────────────────────────── */

test('a solo expedition faces no patrol during exploration', () => {
  const { room } = makeRoom({ squad: 1 });
  room.enterStage('exploration');
  tick(room, 500);
  const alive = [...room.enemies.values()].filter((e) => e.alive).length;
  assert.equal(alive, 0, 'exploration must not be a combat treadmill for one player');
});

test('a two-hero squad faces a light patrol during exploration', () => {
  const { room } = makeRoom({ squad: 2 });
  room.enterStage('exploration');
  tick(room, 500);
  const alive = [...room.enemies.values()].filter((e) => e.alive).length;
  assert.ok(alive >= 1 && alive <= 3, `expected a light patrol, got ${alive}`);
});

test('the patrol does not respawn endlessly', () => {
  const { room } = makeRoom({ squad: 2 });
  room.enterStage('exploration');
  tick(room, 500);
  for (const e of room.enemies.values()) { e.alive = false; e.hp = 0; }
  tick(room, 12000);
  const revived = [...room.enemies.values()].filter((e) => e.alive).length;
  assert.equal(revived, 0, 'cleared patrols must stay cleared');
});

test('a solo death costs a life and the hero can respawn', () => {
  const { room, players } = makeRoom({ squad: 1 });
  const before = room.lives;
  room.knockDownPlayer(players[0], 'test');
  assert.equal(players[0].state, 'dead');
  assert.equal(room.lives, before - 1, 'a death must cost exactly one life');

  // Wait out the respawn timer, then use the real respawn action.
  tick(room, 6000);
  room.handleAction(players[0].id, { type: 'respawn' });
  assert.equal(players[0].state, 'alive');
  assert.ok(players[0].hp > 0);
});

test('running out of lives in exploration never soft-locks the run', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.lives = 0;
  room.knockDownPlayer(players[0], 'test');
  tick(room, 500);
  // A dead hero with no lives must still be able to get back up in exploration.
  room.handleAction(players[0].id, { type: 'respawn' });
  assert.equal(players[0].state, 'alive', 'the adventure must remain playable at zero lives');
});

test('a squad wipe in exploration revives automatically', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.lives = 0;
  room.knockDownPlayer(players[0], 'test');
  tick(room, 4000);
  assert.equal(players[0].state, 'alive', 'a wipe during exploration auto-revives');
  assert.equal(room.state, 'running', 'the run is not over');
});

test('exploration does not end the run when a solo hero dies', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.knockDownPlayer(players[0], 'test');
  tick(room, 1000);
  assert.equal(room.state, 'running', 'exploration must not fail the run on a death');
  assert.notEqual(room.realmStage, 'defeat');
});

/* ── altar reachability ──────────────────────────────────────────────────── */

test('every generated altar is on walkable floor', () => {
  for (let seed = 0; seed < 120; seed++) {
    const exp = generateExpedition({ seed, squadSize: 1 + (seed % 4), difficulty: 'adept' });
    for (const pz of exp.puzzles) {
      assert.ok(isWalkable(pz.altar.x, pz.altar.z),
        `seed ${seed}: altar ${pz.id} at (${pz.altar.x},${pz.altar.z}) is inside geometry`);
    }
  }
});

test('walking to every altar opens the puzzle stage', () => {
  const { room, players } = makeRoom({ squad: 1 });
  assert.ok(reachPuzzleStage(room, players[0]));
  assert.equal(room.realmStage, 'puzzles');
});

/** Walk the solo hero to every altar so the room enters the puzzle stage. */
function reachPuzzleStage(room, player) {
  for (const pz of room.expedition.puzzles) {
    player.x = pz.altar.x; player.z = pz.altar.z;
    tick(room, 150);
  }
  return room.realmStage === 'puzzles';
}

/* ── puzzle verification ─────────────────────────────────────────────────── */

test('a correct answer is verified server-side', () => {
  const { room, players } = makeRoom({ squad: 1 });
  assert.ok(reachPuzzleStage(room, players[0]), 'hero should reach the puzzle stage');
  const pz = room.expedition.puzzles[0];
  players[0].x = pz.altar.x; players[0].z = pz.altar.z;   // stand at the seal

  const opened = room.beginPuzzle(players[0], pz.id);
  assert.ok(opened?.ok !== false, 'the seal should open at the altar');

  const answer = pz.solution;
  const res = room.submitPuzzleAnswer(players[0], pz.id, answer);
  assert.equal(res.correct, true);
  assert.equal(room.puzzleState[pz.id].state, 'solved');
});

test('a wrong answer is rejected and the seal stays open', () => {
  const { room, players } = makeRoom({ squad: 1 });
  assert.ok(reachPuzzleStage(room, players[0]));
  const pz = room.expedition.puzzles[0];
  players[0].x = pz.altar.x; players[0].z = pz.altar.z;   // stand at the seal
  room.beginPuzzle(players[0], pz.id);

  const wrong = pz.kind === 'decode'
    ? 'ZZZZZ'
    : pz.solution.map((v) => (typeof v === 'boolean' ? !v : (v + 1) % 4));
  const res = room.submitPuzzleAnswer(players[0], pz.id, wrong);
  assert.equal(res.correct, false);
  assert.equal(room.puzzleState[pz.id].state, 'active', 'a wrong answer must not close the seal');
});

test('answering from outside the altar radius is refused', () => {
  const { room, players } = makeRoom({ squad: 1 });
  assert.ok(reachPuzzleStage(room, players[0]));
  const pz = room.expedition.puzzles[0];

  // Standing at the altar and with the seal open, a far-away answer is refused.
  players[0].x = pz.altar.x; players[0].z = pz.altar.z;
  assert.ok(room.beginPuzzle(players[0], pz.id)?.ok);

  players[0].x = pz.altar.x + RADII.altarInteract + 12;
  const res = room.submitPuzzleAnswer(players[0], pz.id, pz.solution);
  assert.equal(res.error, 'too_far', `expected too_far, got ${JSON.stringify(res)}`);
});

test('the answer cannot be submitted before the puzzle stage opens', () => {
  const { room, players } = makeRoom({ squad: 1 });
  assert.equal(room.realmStage, 'exploration');
  const pz = room.expedition.puzzles[0];
  players[0].x = pz.altar.x; players[0].z = pz.altar.z;
  const res = room.submitPuzzleAnswer(players[0], pz.id, pz.solution);
  // Before the puzzle stage the seal is still locked, so it is not open for answers.
  assert.ok(['wrong_stage', 'puzzle_not_open'].includes(res.error),
    `answers in exploration must be refused (got ${res.error})`);
});

/* ── the Warden ──────────────────────────────────────────────────────────── */

test('the Warden is a damageable target (regression: it was invulnerable)', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('guardian');
  const w = room.warden;
  assert.ok(w && w.alive);
  const before = w.hp;

  // Any damage path must reach it.
  room.applyDamage(players[0], w, 500, { source: 'light' });
  assert.ok(w.hp < before, 'Warden must lose HP when damaged');
  assert.ok(w.hp < before, `expected hp < ${before}, got ${w.hp}`);
});

test('the Warden takes real melee damage through resolveMelee', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('guardian');
  const p = players[0];
  const w = room.warden;
  p.x = w.x; p.z = w.z + 2; p.yaw = Math.PI;   // facing the Warden
  const before = w.hp;
  for (let i = 0; i < 6; i++) {
    p.cooldowns.lightCd = 0;
    room.handleAction(p.id, { type: 'light' });
  }
  assert.ok(w.hp < before, `melee must hurt the Warden (${before} -> ${w.hp})`);
});

test('the realm ticks the guardian without the base boss AI (regression: crash)', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('guardian');
  players[0].x = room.warden.x + 2;
  players[0].z = room.warden.z;
  // This used to throw: registering the Warden made updateBoss() call
  // boss.updatePhase(), which the Warden does not implement.
  assert.doesNotThrow(() => tick(room, 3000));
  assert.equal(room.warden.alive, true);
});

test('the Warden actually damages a stationary hero', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('guardian');
  const w = room.warden;
  players[0].x = w.x + 2; players[0].z = w.z;
  players[0].invulnUntil = 0;
  const hp0 = players[0].hp;
  tick(room, 25000);
  assert.ok(players[0].hp < hp0,
    `standing in the open must be punished (${hp0} -> ${Math.round(players[0].hp)})`);
});

test('three broken seams strip the Warden\'s armour', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('guardian');
  const w = room.warden;
  const startArmor = w.armor;
  for (let i = 0; i < WARDEN.weakness.seamsToBreak; i++) {
    w.staggerUntil = room.now + 5000;            // exposed window
    room.damageWarden(players[0], 400, { source: 'light' });
  }
  assert.equal(w.seamsBroken, WARDEN.weakness.seamsToBreak);
  assert.ok(w.armor < startArmor, 'breaking seams must reduce armour');
});

test('the Warden can be killed and the run advances to the Verdict', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('guardian');
  const w = room.warden;
  w.hp = 1;
  w.armor = 0;
  room.damageWarden(players[0], 500, { source: 'heavy' });
  tick(room, 2500);
  assert.equal(w.alive, false);
  assert.equal(room.realmStage, 'verdict');
});

/* ── hazards & resources (light checks) ──────────────────────────────────── */

test('crafting requires materials and is verified server-side', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.enterStage('exploration');
  players[0].x = 0; players[0].z = 0;
  const res = room.craft(players[0], 'field_medkit');
  assert.equal(res.error, 'insufficient_resources');
});

test('resources granted by discovery are tracked per player', () => {
  const { room, players } = makeRoom({ squad: 1 });
  room.grantResources(players[0], { scrap: 4, charge: 2 });
  const inv = room.inventories.get(players[0].id);
  assert.equal(inv.scrap, 4);
  assert.equal(inv.charge, 2);
});

/* ── hints ───────────────────────────────────────────────────────────────── */

test('hints are budgeted per puzzle and never soft-lock the hint system', () => {
  const { room, players } = makeRoom({ squad: 1, difficulty: 'initiate' });
  assert.ok(reachPuzzleStage(room, players[0]));
  const pz = room.expedition.puzzles[0];
  players[0].x = pz.altar.x; players[0].z = pz.altar.z;
  room.beginPuzzle(players[0], pz.id);

  const budget = pz.hintsTotal;
  assert.ok(budget > 0, 'initiate difficulty should grant hints');

  // Each hint is progressive, i.e. distinct from the previous one.
  const seen = new Set();
  for (let i = 0; i < budget; i++) {
    const res = room.requestHint(players[0], pz.id);
    assert.ok(res.ok, `hint ${i + 1}/${budget} should be granted, got ${JSON.stringify(res)}`);
    assert.ok(res.hint && res.hint.length > 0, 'a granted hint must carry text');
    assert.ok(!seen.has(res.hint), `hint ${i + 1} repeats a previous hint`);
    seen.add(res.hint);
  }

  // The budget is real: one past the limit is refused, not silently served.
  const over = room.requestHint(players[0], pz.id);
  assert.equal(over.error, 'no_hints_left', 'the hint budget must be enforced server-side');
  assert.equal(room.puzzleState[pz.id].hintsUsed, budget, 'hintsUsed must not exceed the budget');
});

test('a warden-difficulty puzzle offers no hints at all', () => {
  const { room, players } = makeRoom({ squad: 1, difficulty: 'warden' });
  assert.ok(reachPuzzleStage(room, players[0]));
  const pz = room.expedition.puzzles[0];
  assert.equal(pz.hintsTotal, 0, 'warden difficulty grants 0 hints');
  players[0].x = pz.altar.x; players[0].z = pz.altar.z;
  room.beginPuzzle(players[0], pz.id);
  assert.equal(room.requestHint(players[0], pz.id).error, 'no_hints_left');
});
