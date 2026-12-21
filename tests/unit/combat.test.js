/**
 * UNIT TESTS — combat math, hero stats, world physics
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDamage, computeHeroStats, inCone } from '../../server/game/combat.js';
import { collides, heightAt, moveEntity, clampToArena, dist2D } from '../../shared/world.js';
import { HEROES, ENEMY_TYPES, BOSS, PROGRESSION } from '../../shared/content.js';
import Room from '../../server/game/room.js';

test('computeDamage applies armor and damage reduction in the right order', () => {
  assert.equal(computeDamage(100, {}), 100, 'no mitigation is a no-op');
  assert.equal(computeDamage(100, { armor: 0.5 }), 50, '50% armor halves damage');
  assert.equal(computeDamage(100, { damageReduction: 0.25 }), 75, '25% DR cuts a quarter');
  assert.equal(computeDamage(1000, { armor: 0.85 }), 150, 'armor is capped at 85%');
  assert.equal(computeDamage(1000, { damageReduction: 0.95 }), 100, 'DR is capped at 90%');
  // crit multiplies BEFORE mitigation
  assert.equal(computeDamage(100, { crit: true, critMultiplier: 2, armor: 0.5 }), 100);
  assert.ok(computeDamage(1, { armor: 0.99 }) >= 1, 'damage never drops below 1');
});

test('computeHeroStats merges skill-tree effects', () => {
  const base = computeHeroStats('vector_warden', []);
  assert.equal(base.base.maxHp, HEROES.vector_warden.base.maxHp);

  const buffed = computeHeroStats('vector_warden', ['guard', 'power', 'flow']);
  assert.equal(buffed.base.maxHp, HEROES.vector_warden.base.maxHp + 180, 'guard adds HP');
  assert.ok(buffed.base.abilityDamageMul > 1, 'power raises ability damage');
  assert.ok(buffed.abilities.ability1.cooldown < base.abilities.ability1.cooldown, 'flow shortens cooldowns');

  assert.throws(() => computeHeroStats('does_not_exist', []), /Unknown hero/);
});

test('inCone respects range and facing', () => {
  const attacker = { x: 0, z: 0, yaw: 0 }; // facing +Z
  const ahead = { x: 0, z: 3 };
  const behind = { x: 0, z: -3 };
  const farAhead = { x: 0, z: 30 };
  assert.ok(inCone(attacker, ahead, 5, Math.PI / 4), 'target in front, in range');
  assert.ok(!inCone(attacker, behind, 5, Math.PI / 4), 'target behind rejects');
  assert.ok(!inCone(attacker, farAhead, 5, Math.PI / 4), 'out of range rejects');
});

test('world collision blocks solid geometry and allows floors', () => {
  // Central platform is walkable, height 0.6
  assert.equal(heightAt(0, 0), 0.6);
  assert.equal(heightAt(40, 40), 0, 'off-platform floor is ground level');
  // A cover block at x=-14,z=6
  assert.ok(collides(-14, 6, 0.55, 0), 'inside cover collides');
  assert.ok(!collides(0, 20, 0.55, 0), 'open floor does not collide');
});

test('moveEntity clamps to arena bounds', () => {
  const e = { x: 45, z: 0, y: 0, vy: 0, radius: 0.55 };
  const r = moveEntity(e, 50, 0, 0.016);
  assert.ok(r.x <= 46, `x clamped to arena (${r.x})`);
  const c = clampToArena(1000, -1000, 1);
  assert.equal(c.x, 45);
  assert.equal(c.z, -45);
});

test('gravity settles an entity onto the floor', () => {
  const e = { x: 0, z: 20, y: 10, vy: 0, radius: 0.55 };
  for (let i = 0; i < 200; i++) {
    const r = moveEntity(e, 0, 0, 0.016);
    Object.assign(e, r);
    if (r.grounded) break;
  }
  assert.ok(Math.abs(e.y) < 0.01, `entity landed on the floor (y=${e.y})`);
  assert.equal(e.vy, 0, 'vertical velocity cleared on landing');
});

test('all four heroes have complete, distinct kits', () => {
  const ids = Object.keys(HEROES);
  assert.equal(ids.length, 4);
  const names = new Set();
  const abilityIds = new Set();
  for (const id of ids) {
    const h = HEROES[id];
    names.add(h.name);
    assert.ok(h.base.maxHp > 0 && h.base.lightDamage > 0, `${id} has stats`);
    for (const slot of ['ability1', 'ability2', 'ability3', 'ultimate']) {
      assert.ok(h.abilities[slot], `${id} has ${slot}`);
      assert.ok(h.abilities[slot].cooldown > 0 || slot === 'ultimate', `${id}.${slot} has cooldown`);
      assert.ok(!abilityIds.has(h.abilities[slot].id), `ability ${h.abilities[slot].id} is unique`);
      abilityIds.add(h.abilities[slot].id);
    }
    assert.ok(Object.keys(h.skillTree).length >= 2, `${id} has a skill tree`);
    assert.ok(h.passive.name && h.passive.desc, `${id} has a passive`);
  }
  assert.equal(names.size, 4, 'hero names are unique');
  // Hero base stats must not be identical (no recolours)
  const hpValues = new Set(ids.map((i) => HEROES[i].base.maxHp));
  assert.ok(hpValues.size >= 3, 'heroes have genuinely different stat profiles');
});

test('enemy archetypes have distinct behaviour and stats', () => {
  const types = Object.values(ENEMY_TYPES);
  assert.ok(types.length >= 5, 'at least five enemy classes');
  const behaviours = new Set(types.map((t) => t.behavior));
  assert.ok(behaviours.size >= 4, 'enemies use distinct AI behaviours');
  assert.ok(types.some((t) => t.flying), 'includes a flying enemy');
  assert.ok(types.some((t) => t.stealth), 'includes a stealth enemy');
  assert.ok(types.some((t) => t.armor > 0.15), 'includes an armoured enemy');
});

test('progression curve is monotonic and level-gated', () => {
  let prev = 0;
  for (let l = 1; l < 20; l++) {
    const need = PROGRESSION.xpForLevel(l);
    assert.ok(need > prev, `XP requirement grows at level ${l}`);
    prev = need;
  }
  assert.ok(Object.keys(PROGRESSION.achievements).length >= 5, 'achievement catalogue present');
});

test('ultimate meter fills from combat and is capped at 100', () => {
  const room = new Room({ missionId: 'survival_trial' });
  const p = room.addPlayer({ userId: 1, username: 't' }, 'vector_warden', []);
  room.start();
  for (let i = 0; i < 3; i++) { room.lastTick = Date.now() - 50; room.tick(); }
  assert.equal(p.ultimateMeter, 0);
  const target = [...room.enemies.values()][0];
  if (target) {
    for (let i = 0; i < 10; i++) room.applyDamage(p, target, 200, { source: 't' });
  }
  assert.ok(p.ultimateMeter > 0, 'dealing damage charges the ultimate');
  p.ultimateMeter = 99;
  const t2 = [...room.enemies.values()].find((e) => e.hp > 0);
  if (t2) room.applyDamage(p, t2, 500, { source: 't' });
  assert.ok(p.ultimateMeter <= 100, 'ultimate meter never exceeds 100');
  room.dispose();
});

test('ultimate cannot be cast without a full meter', () => {
  const room = new Room({ missionId: 'survival_trial' });
  const p = room.addPlayer({ userId: 1, username: 't' }, 'vector_warden', []);
  room.start();
  p.ultimateMeter = 50;
  room.handleAction(p.userId, { type: 'ability', slot: 'ultimate' });
  assert.equal(p.cooldowns.ultimate, 0, 'ultimate rejected at 50% charge');
  p.ultimateMeter = 100;
  room.handleAction(p.userId, { type: 'ability', slot: 'ultimate' });
  assert.equal(p.ultimateMeter, 0, 'ultimate consumed the meter');
  assert.ok(p.cooldowns.ultimate > 0, 'ultimate went on cooldown');
  room.dispose();
});

test('dying solo respawns; dying in a squad goes down and is revivable', () => {
  // Solo
  const solo = new Room({ missionId: 'survival_trial' });
  const s = solo.addPlayer({ userId: 1, username: 'solo' }, 'vector_warden', []);
  solo.start();
  solo.applyDamageToPlayer({ x: 0, z: 0 }, s, 99999, { source: 'test' });
  assert.equal(s.state, 'dead', 'solo player dies outright');
  assert.ok(s.respawnAt, 'respawn scheduled');
  solo.dispose();

  // Squad of two
  const squad = new Room({ missionId: 'survival_trial' });
  const a = squad.addPlayer({ userId: 1, username: 'a' }, 'vector_warden', []);
  const b = squad.addPlayer({ userId: 2, username: 'b' }, 'bulwark_seven', []);
  squad.start();
  squad.applyDamageToPlayer({ x: 0, z: 0 }, a, 99999, { source: 'test' });
  assert.equal(a.state, 'downed', 'squad member goes down instead of dying');
  // teammate revives
  b.x = a.x; b.z = a.z;
  squad.revivePlayer(b, a);
  assert.equal(a.state, 'alive', 'revived by teammate');
  assert.ok(a.hp > 0, 'revive restores health');
  assert.equal(b.stats_.revives, 1, 'revive credited');
  squad.dispose();
});

test('blocking reduces frontal damage but not damage from behind', () => {
  const room = new Room({ missionId: 'survival_trial' });
  const p = room.addPlayer({ userId: 1, username: 't' }, 'bulwark_seven', []);
  room.start();
  p.yaw = 0; // model faces +Z, so an attacker at z=+5 is in FRONT
  p.states.blocking = true;

  p.hp = p.maxHp; p.shield = 0;
  const frontDamage = room.applyDamageToPlayer({ x: p.x, z: p.z + 5 }, p, 200, { source: 'melee' });
  p.hp = p.maxHp;
  const backDamage = room.applyDamageToPlayer({ x: p.x, z: p.z - 5 }, p, 200, { source: 'melee' });
  assert.ok(frontDamage < backDamage, `blocked frontal hit (${frontDamage}) < unblocked rear hit (${backDamage})`);
  room.dispose();
});

/* ── Solo difficulty & lives budget (regressions from playtesting) ─────────── */

test('solo missions scale enemy pressure to the squad size', async () => {
  const { Room } = await import('../../server/game/room.js');
  const make = () => new Room({ missionId: 'hollow_signal' });
  const solo = make();
  const squad = make();
  // A solo room must not spawn the same volume as a four-player room.
  solo.players.set(1, { id: 1, username: 'A', heroId: 'vector_warden' });
  for (let i = 1; i <= 4; i++) squad.players.set(i, { id: i, username: `P${i}`, heroId: 'vector_warden' });
  solo.spawnWave(0);
  squad.spawnWave(0);
  const soloCount = solo.enemies.size;
  const squadCount = squad.enemies.size;
  assert.ok(soloCount >= 1, `solo wave spawns enemies (${soloCount})`);
  assert.ok(squadCount > soloCount,
    `a 4-player wave must be larger than a solo wave (solo ${soloCount}, squad ${squadCount})`);
});

test('a solo death is a setback, not an instant mission loss', async () => {
  const { Room } = await import('../../server/game/room.js');
  const { GAME } = await import('../../shared/content.js');
  const room = new Room({ missionId: 'hollow_signal' });
  const player = {
    id: 1, username: 'Solo', displayName: 'Solo', heroId: 'vector_warden',
    x: 0, y: 0, z: 0, yaw: 0, hp: 10, maxHp: 1150, shield: 0, maxShield: 300,
    state: 'alive', cooldowns: {}, buffs: {}, states: {},
    stats_: { deaths: 0, damageTaken: 0, damageDealt: 0, kills: 0, revives: 0, pylonDamage: 0, bossDamage: 0 },
    stats: room.computePlayerStats ? room.computePlayerStats('vector_warden') : { ultimateGainTaken: 1 },
    ultimateMeter: 0,
  };
  room.players.set(1, player);
  room.state = 'running';

  room.knockDownPlayer(player, 'nulltrooper');

  assert.equal(player.state, 'dead', 'solo hero dies outright (no squad to revive)');
  assert.ok(player.respawnAt, 'a respawn is scheduled');
  assert.equal(room.state, 'running', 'the mission does NOT end on the first solo death');
  assert.equal(room.lives, GAME.soloLives - 1, 'a life is consumed');
});

test('losing the last solo life ends the mission in defeat', async () => {
  const { Room } = await import('../../server/game/room.js');
  const room = new Room({ missionId: 'hollow_signal', onEnd: () => {} });
  const player = {
    id: 1, username: 'Solo', displayName: 'Solo', heroId: 'vector_warden',
    x: 0, y: 0, z: 0, yaw: 0, hp: 10, maxHp: 1150, shield: 0, maxShield: 300,
    state: 'alive', cooldowns: {}, buffs: {}, states: {},
    stats_: { deaths: 0, damageTaken: 0, damageDealt: 0, kills: 0, revives: 0, pylonDamage: 0, bossDamage: 0 },
    stats: room.computePlayerStats ? room.computePlayerStats('vector_warden') : { ultimateGainTaken: 1 },
    ultimateMeter: 0,
  };
  room.players.set(1, player);
  room.state = 'running';
  room.lives = 1;
  room.knockDownPlayer(player, 'nulltrooper');
  assert.equal(room.state, 'lost', 'the mission ends once the solo lives budget is spent');
});
