/**
 * Expedition generation — determinism, validation and information hygiene.
 *
 * The Realm's promise is that a procedurally generated mission is checked BEFORE
 * matchmaking, and that the puzzle data shipped to clients cannot be mined for the
 * answer beyond what a player is meant to see.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateExpedition, validateExpedition, isWalkable, nearestWalkable,
  ExpeditionValidationError,
} from '../../server/game/realmgen.js';
import {
  PUZZLE_KINDS, RESOURCE_ANCHORS, HAZARDS, RESOURCES, CRAFTABLES, DISCOVERY_NODES,
} from '../../shared/realm.js';

/* ── determinism ─────────────────────────────────────────────────────────── */

test('the same seed always produces the same expedition', () => {
  const a = generateExpedition({ seed: 2024, squadSize: 2, difficulty: 'adept' });
  const b = generateExpedition({ seed: 2024, squadSize: 2, difficulty: 'adept' });
  assert.equal(JSON.stringify(a.puzzles), JSON.stringify(b.puzzles));
  assert.equal(JSON.stringify(a.hazards), JSON.stringify(b.hazards));
  assert.equal(a.title, b.title);
});

test('different seeds produce different expeditions', () => {
  // Titles come from a curated pool, so variety is asserted on the generated
  // CONTENT: seal selection, inscriptions and hazard placement.
  const signatures = new Set();
  const inscriptions = new Set();
  for (let seed = 0; seed < 40; seed++) {
    const e = generateExpedition({ seed, squadSize: 1, difficulty: 'adept' });
    signatures.add(e.puzzles.map((p) => `${p.kind}:${JSON.stringify(p.public?.briefedOrder || p.public?.target || p.public?.inscription || '')}`).join('|'));
    const dec = e.puzzles.find((p) => p.kind === 'decode');
    if (dec) inscriptions.add(dec.public.inscription);
  }
  assert.ok(signatures.size >= 20, `expected varied expeditions, got ${signatures.size} unique`);
  assert.ok(inscriptions.size > 2, `expected varied inscriptions, got ${inscriptions.size}`);
});

test('squad size never produces an individual-only expedition for a solo player', () => {
  for (let seed = 0; seed < 30; seed++) {
    const e = generateExpedition({ seed, squadSize: 1, difficulty: 'adept' });
    assert.ok(!e.puzzles.some((p) => p.kind === 'coordination'),
      'a solo player must never be given a coordination seal');
  }
});

/* ── validation ──────────────────────────────────────────────────────────── */

test('every generated expedition passes its own validator', () => {
  for (let seed = 0; seed < 250; seed++) {
    const squadSize = 1 + (seed % 4);
    const e = generateExpedition({ seed, squadSize, difficulty: 'adept' });
    assert.doesNotThrow(() => validateExpedition(e), `seed ${seed} failed validation`);
  }
});

test('validation rejects an expedition with an unreachable altar', () => {
  const e = generateExpedition({ seed: 11, squadSize: 1, difficulty: 'adept' });
  e.puzzles[0] = { ...e.puzzles[0], altar: { x: 0, z: -47 } };  // inside the north wall
  assert.throws(() => validateExpedition(e), ExpeditionValidationError);
});

test('validation rejects an expedition with too few discoveries', () => {
  const e = generateExpedition({ seed: 12, squadSize: 1, difficulty: 'adept' });
  e.discoveries = e.discoveries.slice(0, 2);
  assert.throws(() => validateExpedition(e), ExpeditionValidationError);
});

/* ── geometry ────────────────────────────────────────────────────────────── */

test('isWalkable rejects points inside solid geometry', () => {
  assert.equal(isWalkable(0, -47), false, 'north wall');
  assert.equal(isWalkable(-47, 0), false, 'west wall');
  assert.equal(isWalkable(0, 0), true, 'the centre platform is walkable');
});

test('nearestWalkable always finds open floor or reports failure', () => {
  const p = nearestWalkable(0, -47);
  assert.ok(p && isWalkable(p.x, p.z), 'should relocate out of the wall');
});

test('no two altars are placed on top of each other', () => {
  for (let seed = 0; seed < 60; seed++) {
    const e = generateExpedition({ seed, squadSize: 2, difficulty: 'adept' });
    const a = e.puzzles;
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        const d = Math.hypot(a[i].altar.x - a[j].altar.x, a[i].altar.z - a[j].altar.z);
        assert.ok(d > 12, `seed ${seed}: altars ${a[i].id}/${a[j].id} are only ${d.toFixed(1)} apart`);
      }
    }
  }
});

/* ── information hygiene ─────────────────────────────────────────────────── */

test('the public expedition never exposes the seed or the salt', async () => {
  const { default: RealmRoom } = await import('../../server/game/realmroom.js');
  const room = new RealmRoom({ missionId: 'forbidden_realm', seed: 5, difficulty: 'adept' });
  room.addPlayer({ userId: 1, username: 'h' }, 'voltgar');
  room.start();
  try {
    const pub = JSON.stringify(room.publicExpedition());
    assert.ok(!/seed/i.test(pub), 'the raw seed must not reach the client');
    assert.ok(!/salt/i.test(pub), 'the salt must never be published');
    // The opaque run id IS published by design: it is the idempotency key used for
    // champion rewards. What must never leak is the seed behind it.
    const token = room.expedition.runToken;
    assert.ok(pub.includes(token), 'the opaque run id should be published for reward idempotency');
    assert.ok(!pub.includes(`"seed"`), 'the seed must never be published');
    // The seed must not appear as a named field anywhere in the payload.
    assert.ok(!/"seed"\s*:/.test(pub), 'a seed field leaked into the public payload');
  } finally {
    room.stop();
  }
});

test('the decode chart maps plaintext to cipher, and the answer is recoverable', () => {
  let checked = 0;
  for (let seed = 0; seed < 80 && checked < 5; seed++) {
    const e = generateExpedition({ seed, squadSize: 2, difficulty: 'adept' });
    const pz = e.puzzles.find((p) => p.kind === 'decode');
    if (!pz) continue;
    checked++;
    // The public chart is plaintext -> cipher; a player inverts it by eye.
    const inv = {};
    for (const [plain, cipher] of Object.entries(pz.public.chart)) inv[cipher] = plain;
    const decoded = [...pz.public.inscription].map((c) => inv[c] || c).join('');
    assert.equal(decoded, pz.solution, 'the published chart must decode the inscription');
  }
  assert.ok(checked > 0, 'expected at least one decode seal across 80 seeds');
});

test('published puzzle data is solvable by the shared solver', () => {
  for (let seed = 0; seed < 40; seed++) {
    const e = generateExpedition({ seed, squadSize: 3, difficulty: 'adept' });
    for (const pz of e.puzzles) {
      if (pz.kind === 'coordination') continue;   // needs live pressers
      const kind = PUZZLE_KINDS[pz.kind];
      assert.equal(kind.solve(pz, pz.solution, { pressedCount: 9 }), true,
        `seed ${seed}: ${pz.id} (${pz.kind}) rejected its own solution`);
    }
  }
});

test('a wrong answer never validates', () => {
  for (let seed = 0; seed < 20; seed++) {
    const e = generateExpedition({ seed, squadSize: 2, difficulty: 'adept' });
    for (const pz of e.puzzles) {
      if (pz.kind === 'coordination') continue;
      const kind = PUZZLE_KINDS[pz.kind];
      const wrong = pz.kind === 'decode'
        ? 'QQQQQ'
        : pz.solution.map((v) => (typeof v === 'boolean' ? !v : (v + 1) % 4));
      assert.equal(kind.solve(pz, wrong, { pressedCount: 9 }), false,
        `seed ${seed}: ${pz.id} accepted a wrong answer`);
    }
  }
});

/* ── content wiring ──────────────────────────────────────────────────────── */

test('an expedition references only known resources, hazards and craftables', () => {
  const e = generateExpedition({ seed: 99, squadSize: 2, difficulty: 'adept' });
  for (const h of e.hazards) assert.ok(HAZARDS[h.id], `unknown hazard ${h.id}`);
  for (const d of e.discoveries) {
    for (const k of Object.keys(d.reward || {})) {
      assert.ok(RESOURCES[k], `discovery ${d.id} rewards unknown resource ${k}`);
    }
  }
  for (const c of Object.values(CRAFTABLES)) {
    for (const k of Object.keys(c.cost || {})) {
      assert.ok(RESOURCES[k], `craftable ${c.name} costs unknown resource ${k}`);
    }
  }
});

test('every expedition has exactly three seals and enough discoveries', () => {
  for (let seed = 0; seed < 30; seed++) {
    const e = generateExpedition({ seed, squadSize: 2, difficulty: 'adept' });
    assert.equal(e.puzzles.length, 3, 'the realm is built around three seals');
    assert.ok(e.discoveries.length >= 4);
    assert.ok(e.hazards.length >= 2);
  }
});

test('resource anchors are all on walkable floor', () => {
  for (const a of RESOURCE_ANCHORS) {
    assert.ok(isWalkable(a.x, a.z), `resource anchor (${a.x},${a.z}) is inside geometry`);
  }
});

test('discovery nodes are all reachable', () => {
  for (const d of DISCOVERY_NODES) {
    assert.ok(isWalkable(d.x, d.z), `discovery ${d.id} at (${d.x},${d.z}) is inside geometry`);
  }
});
