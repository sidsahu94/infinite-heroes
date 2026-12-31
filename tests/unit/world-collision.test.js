/**
 * World collision — regression tests for the "hero freezes at a crate" bug.
 *
 * `moveEntity` used to reject an entire step whenever the destination landed inside
 * geometry and resolved axes independently. Walking straight at a cover box therefore
 * produced ZERO movement every tick, which reads to a player as the controls dying.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  moveEntity, collides, escapeCollision, clampToArena, heightAt, PHYS, ARENA_COLLIDERS,
} from '../../shared/world.js';

const R = PHYS.playerRadius;

function makeEntity(x, z) {
  return { x, z, y: 0, vy: 0, radius: R };
}

test('a free step moves the entity by the requested amount', () => {
  const e = makeEntity(0, 0);
  const m = moveEntity(e, 1, 0, 1 / 20);
  assert.ok(Math.abs(m.x - 1) < 1e-6, `expected x=1, got ${m.x}`);
  assert.ok(Math.abs(m.z) < 1e-6);
});

test('walking straight into cover does not teleport the entity', () => {
  // cover_2 sits at (13,-8) with a 5x5 footprint.
  const e = makeEntity(9.5, -10);
  let cur = e;
  for (let i = 0; i < 12; i++) {
    const m = moveEntity(cur, 0.5, 0, 1 / 20);
    cur = { ...cur, x: m.x, z: m.z, y: m.y, vy: m.vy };
  }
  assert.ok(!collides(cur.x, cur.z, R, 0), 'the hero must never end up inside geometry');
  // It may be blocked short of the crate, but it must have got close to the face.
  const face = 13 - 2.5 - R;            // x of the collision face
  assert.ok(cur.x > face - 1.6,
    `hero should reach the wall face (${face.toFixed(2)}), stopped at ${cur.x.toFixed(2)}`);
});

test('an entity that is inside geometry is pushed back out', () => {
  const cover = ARENA_COLLIDERS.find((c) => c.id === 'cover_2');
  assert.ok(collides(cover.x, cover.z, R, 0), 'sanity: the cover centre is solid');

  const m = moveEntity(makeEntity(cover.x, cover.z), 0.1, 0.1, 1 / 20);
  assert.ok(!collides(m.x, m.z, R, 0),
    `a stuck entity must escape (ended at ${m.x.toFixed(2)},${m.z.toFixed(2)})`);
});

test('escapeCollision leaves a free point untouched', () => {
  const p = escapeCollision(0, 0, R, 0);
  assert.equal(p.x, 0);
  assert.equal(p.z, 0);
});

test('escapeCollision resolves a point deep inside every solid collider', () => {
  for (const c of ARENA_COLLIDERS) {
    if (c.walkable) continue;
    const p = escapeCollision(c.x, c.z, R, 0);
    assert.ok(!collides(p.x, p.z, R, 0), `${c.id}: escape failed`);
  }
});

test('diagonal input slides along a wall instead of stopping', () => {
  // Pressing east+north into cover_2 should still produce northward progress.
  let cur = makeEntity(9.5, -10);
  const startZ = cur.z;
  for (let i = 0; i < 10; i++) {
    const m = moveEntity(cur, 0.25, 0.25, 1 / 20);
    cur = { ...cur, x: m.x, z: m.z, y: m.y, vy: m.vy };
  }
  assert.ok(Math.abs(cur.z - startZ) > 1.0,
    `sliding should move the hero along the wall (z ${startZ} -> ${cur.z.toFixed(2)})`);
  assert.ok(!collides(cur.x, cur.z, R, 0));
});

test('the arena clamps movement to its bounds', () => {
  const c = clampToArena(9999, -9999, R);
  assert.ok(Math.abs(c.x) <= 46 && Math.abs(c.z) <= 46);
});

test('movement stays on the floor it is standing on', () => {
  // The arena centre is the raised relay platform (y = 0.6), so "the floor" is
  // whatever heightAt() reports — not always zero.
  for (const [x, z] of [[0, 0], [20, 20], [-30, -25]]) {
    const floor = heightAt(x, z);
    const m = moveEntity(makeEntity(x, z), 0.2, 0, 1 / 20);
    assert.equal(m.grounded, true, `(${x},${z}) should be grounded`);
    assert.ok(Math.abs(m.y - heightAt(m.x, m.z)) < 1e-6,
      `(${x},${z}) should rest on the floor (y=${m.y}, floor=${heightAt(m.x, m.z)})`);
    assert.ok(Math.abs(m.y - floor) < 1.0);
  }
});
