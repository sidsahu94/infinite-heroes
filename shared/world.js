/**
 * INFINITE HEROES — Shared World Definition & Physics
 * ---------------------------------------------------
 * The arena geometry lives here so the authoritative server and the client
 * collide against exactly the same world. Deterministic, no randomness.
 *
 * Colliders are axis-aligned boxes {x, z, w, d, h, y} (centre x/z, full width,
 * depth, height, base height y) plus a circular bound for the arena.
 */

import { GAME } from './content.js';

/** Static level geometry — relay spire ruins in Sector 9. */
export const ARENA_COLLIDERS = [
  // Perimeter walls (visualised as ruined barrier segments)
  { id: 'wall_n', x: 0, z: -47, w: 96, d: 3, h: 6, y: 0, kind: 'wall' },
  { id: 'wall_s', x: 0, z: 47, w: 96, d: 3, h: 6, y: 0, kind: 'wall' },
  { id: 'wall_w', x: -47, z: 0, w: 3, d: 96, h: 6, y: 0, kind: 'wall' },
  { id: 'wall_e', x: 47, z: 0, w: 3, d: 96, h: 6, y: 0, kind: 'wall' },

  // Central relay platform (the boss arena floor, raised slightly)
  { id: 'platform_center', x: 0, z: 0, w: 26, d: 26, h: 0.6, y: 0, kind: 'platform', walkable: true },

  // Relay structures / cover
  { id: 'cover_1', x: -14, z: 6, w: 4, d: 8, h: 3.4, y: 0, kind: 'cover' },
  { id: 'cover_2', x: 13, z: -8, w: 5, d: 5, h: 3.0, y: 0, kind: 'cover' },
  { id: 'cover_3', x: 4, z: 17, w: 7, d: 3.5, h: 2.8, y: 0, kind: 'cover' },
  { id: 'cover_4', x: -18, z: -12, w: 4, d: 4, h: 4.2, y: 0, kind: 'cover' },
  { id: 'pillar_a', x: -30, z: 8, w: 3, d: 3, h: 9, y: 0, kind: 'pillar' },
  { id: 'pillar_b', x: 30, z: -14, w: 3, d: 3, h: 9, y: 0, kind: 'pillar' },
  { id: 'pillar_c', x: -8, z: -30, w: 3, d: 3, h: 9, y: 0, kind: 'pillar' },
  { id: 'pillar_d', x: 12, z: 32, w: 3, d: 3, h: 9, y: 0, kind: 'pillar' },

  // Broken spire chunks (destructible-feel scattered debris, static)
  { id: 'debris_1', x: -6, z: 28, w: 5, d: 3, h: 1.6, y: 0, kind: 'debris' },
  { id: 'debris_2', x: 22, z: 18, w: 4, d: 4, h: 1.2, y: 0, kind: 'debris' },
  { id: 'debris_3', x: -34, z: -22, w: 6, d: 2.5, h: 1.8, y: 0, kind: 'debris' },
];

/**
 * Extended multi-district sector geometry (236m x 236m = 6.4x playable area)
 * used by Battle Royale XL, Extraction Docks, and Sector 9 Open Frontier.
 */
export const EXTENDED_DISTRICT_COLLIDERS = [
  // Inner core platforms & tactical cover (perimeter walls removed so all 4 outer districts open seamlessly)
  ...ARENA_COLLIDERS.filter((c) => c.kind !== 'wall'),

  // Outer perimeter fortress walls at ±118m
  { id: 'ext_wall_n', x: 0, z: -118, w: 238, d: 4, h: 8, y: 0, kind: 'wall' },
  { id: 'ext_wall_s', x: 0, z: 118, w: 238, d: 4, h: 8, y: 0, kind: 'wall' },
  { id: 'ext_wall_w', x: -118, z: 0, w: 4, d: 238, h: 8, y: 0, kind: 'wall' },
  { id: 'ext_wall_e', x: 118, z: 0, w: 4, d: 238, h: 8, y: 0, kind: 'wall' },

  // District 1 (North): Hangar Deck (-Z)
  { id: 'hangar_pad', x: 0, z: -84, w: 34, d: 24, h: 0.6, y: 0, kind: 'platform', walkable: true },
  { id: 'hangar_wall_l', x: -20, z: -84, w: 4, d: 26, h: 7, y: 0, kind: 'cover' },
  { id: 'hangar_wall_r', x: 20, z: -84, w: 4, d: 26, h: 7, y: 0, kind: 'cover' },
  { id: 'hangar_crate_1', x: -7, z: -76, w: 4.5, d: 4.5, h: 2.8, y: 0, kind: 'cover' },
  { id: 'hangar_crate_2', x: 9, z: -90, w: 5, d: 3.5, h: 2.8, y: 0, kind: 'cover' },

  // District 2 (East): Refinery Overpass (+X)
  { id: 'refinery_pad', x: 84, z: 0, w: 26, d: 32, h: 0.6, y: 0, kind: 'platform', walkable: true },
  { id: 'refinery_tank_1', x: 78, z: -12, w: 6, d: 6, h: 6.5, y: 0, kind: 'pillar' },
  { id: 'refinery_tank_2', x: 78, z: 12, w: 6, d: 6, h: 6.5, y: 0, kind: 'pillar' },
  { id: 'refinery_bar_1', x: 96, z: 0, w: 4, d: 14, h: 3.4, y: 0, kind: 'cover' },

  // District 3 (South): Orbital Launch Docks (+Z)
  { id: 'docks_pad', x: 0, z: 84, w: 36, d: 26, h: 0.6, y: 0, kind: 'platform', walkable: true },
  { id: 'docks_crane_1', x: -16, z: 74, w: 4, d: 8, h: 8, y: 0, kind: 'pillar' },
  { id: 'docks_crane_2', x: 16, z: 74, w: 4, d: 8, h: 8, y: 0, kind: 'pillar' },
  { id: 'docks_cargo_1', x: 0, z: 96, w: 14, d: 4, h: 3.2, y: 0, kind: 'cover' },
  { id: 'docks_cargo_2', x: -9, z: 84, w: 4.5, d: 5, h: 2.6, y: 0, kind: 'cover' },

  // District 4 (West): Ancient Sanctuary Gate (-X)
  { id: 'gate_dais', x: -84, z: 0, w: 28, d: 34, h: 0.6, y: 0, kind: 'platform', walkable: true },
  { id: 'gate_monolith_n', x: -92, z: -11, w: 4.5, d: 4.5, h: 11, y: 0, kind: 'pillar' },
  { id: 'gate_monolith_s', x: -92, z: 11, w: 4.5, d: 4.5, h: 11, y: 0, kind: 'pillar' },
  { id: 'gate_shield_1', x: -72, z: -6, w: 3.5, d: 7, h: 3.2, y: 0, kind: 'cover' },
  { id: 'gate_shield_2', x: -72, z: 8, w: 3.5, d: 7, h: 3.2, y: 0, kind: 'cover' },

  // Diagonal Watchtowers (NE / NW / SE / SW)
  { id: 'tower_ne', x: 64, z: -64, w: 6, d: 6, h: 9, y: 0, kind: 'pillar' },
  { id: 'tower_nw', x: -64, z: -64, w: 6, d: 6, h: 9, y: 0, kind: 'pillar' },
  { id: 'tower_se', x: 64, z: 64, w: 6, d: 6, h: 9, y: 0, kind: 'pillar' },
  { id: 'tower_sw', x: -64, z: 64, w: 6, d: 6, h: 9, y: 0, kind: 'pillar' },
];

export const DISTRICT_ZONES = [
  { id: 'citadel_core', name: 'Sector 9 Core', x: 0, z: 0, radius: 44 },
  { id: 'north_hangar', name: 'North Hangar Deck', x: 0, z: -84, radius: 28 },
  { id: 'east_refinery', name: 'East Refinery Overpass', x: 84, z: 0, radius: 28 },
  { id: 'south_docks', name: 'South Orbital Docks', x: 0, z: 84, radius: 28 },
  { id: 'west_gate', name: 'West Sanctuary Gate', x: -84, z: 0, radius: 28 },
];

/** Dynamic-ish light towers rendered on the client, purely decorative. */
export const ARENA_DECOR = {
  lights: [
    { x: -20, z: -20, color: 0x66c4ff, intensity: 42, distance: 34 },
    { x: 20, z: -20, color: 0xff8a5c, intensity: 38, distance: 30 },
    { x: -20, z: 20, color: 0x8e6bff, intensity: 40, distance: 32 },
    { x: 20, z: 20, color: 0x66fcf1, intensity: 36, distance: 30 },
  ],
  spawnPoints: [
    { x: -6, z: -10 }, { x: 6, z: -10 }, { x: -6, z: 10 }, { x: 6, z: 10 },
    { x: -8, z: 0 }, { x: 8, z: 0 },
  ],
  enemySpawns: [
    { x: 0, z: -38 }, { x: 38, z: 0 }, { x: 0, z: 38 }, { x: -38, z: 0 },
    { x: -30, z: -30 }, { x: 30, z: -30 }, { x: -30, z: 30 }, { x: 30, z: 30 },
  ],
  bossSpawn: { x: 0, z: -6 },
};

/* ------------------------------------------------------------------ */
/* PHYSICS                                                             */
/* ------------------------------------------------------------------ */

export const PHYS = {
  gravity: -24,
  stepHeight: 0.65,
  playerRadius: 0.55,
  groundFriction: 0.82,
  airborneControl: 0.45,
};

export function getColliders(includeExtended = false) {
  return includeExtended ? EXTENDED_DISTRICT_COLLIDERS : ARENA_COLLIDERS;
}

export function heightAt(x, z, includeExtended = false) {
  let h = 0;
  for (const c of getColliders(includeExtended)) {
    if (!c.walkable) continue;
    if (Math.abs(x - c.x) <= c.w / 2 && Math.abs(z - c.z) <= c.d / 2) h = Math.max(h, c.y + c.h);
  }
  return h;
}

/** True if a cylinder at (x,z) with radius r intersects any solid collider at height y. */
export function collides(x, z, r, y = 0, step = PHYS.stepHeight, includeExtended = false) {
  for (const c of getColliders(includeExtended)) {
    if (c.walkable) continue;
    if (y >= c.y + c.h - 0.05) continue; // above it
    const halfW = c.w / 2 + r, halfD = c.d / 2 + r;
    if (Math.abs(x - c.x) < halfW && Math.abs(z - c.z) < halfD) {
      // Circle vs AABB precise test
      const cx = Math.max(c.x - c.w / 2, Math.min(x, c.x + c.w / 2));
      const cz = Math.max(c.z - c.d / 2, Math.min(z, c.z + c.d / 2));
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < r * r) return c;
    }
  }
  return null;
}

/**
 * Push a point out of any colliders it is inside. Returns the nearest free point.
 * Used as a safety valve by moveEntity and by spawn placement.
 */
export function escapeCollision(x, z, r = PHYS.playerRadius, y = 0, includeExtended = false) {
  let px = x, pz = z;
  for (let iter = 0; iter < 8; iter++) {
    const c = collides(px, pz, r, y, PHYS.stepHeight, includeExtended);
    if (!c) return { x: px, z: pz };
    // Direction from the collider centre to the point; if exactly centred, pick +X.
    let ox = px - c.x;
    let oz = pz - c.z;
    if (Math.abs(ox) < 1e-4 && Math.abs(oz) < 1e-4) { ox = 1; oz = 0; }
    const halfW = c.w / 2 + r;
    const halfD = c.d / 2 + r;
    // Required displacement on each axis to clear this box.
    const pushX = halfW - Math.abs(ox);
    const pushZ = halfD - Math.abs(oz);
    if (pushX < pushZ) px = c.x + Math.sign(ox || 1) * (halfW + 0.02);
    else pz = c.z + Math.sign(oz || 1) * (halfD + 0.02);
  }
  return { x: px, z: pz };
}

export function clampToArena(x, z, r = 0.6, halfOverride = null) {
  const halfX = halfOverride ?? GAME.arena.halfX;
  const halfZ = halfOverride ?? GAME.arena.halfZ;
  return {
    x: Math.max(-halfX + r, Math.min(halfX - r, x)),
    z: Math.max(-halfZ + r, Math.min(halfZ - r, z)),
  };
}

/**
 * Attempt to move an entity, sliding along colliders.
 * Returns {x, y, z, grounded}.
 */
export function moveEntity(entity, dx, dz, dt, opts = {}) {
  const r = entity.radius ?? PHYS.playerRadius;
  const includeExtended = !!opts.includeExtended;
  const arenaHalf = opts.arenaHalf ?? null;
  let x = entity.x + dx;
  let z = entity.z + dz;

  const startBlocked = collides(entity.x, entity.z, r, entity.y, PHYS.stepHeight, includeExtended);

  if (startBlocked) {
    // ESCAPE. If an entity somehow ends up inside geometry (a spawn overlap, a
    // collapsing hazard, a pushed state) per-axis resolution below would zero BOTH
    // axes every tick and trap it forever. Instead, push it out along the shortest
    // path to open floor.
    const e = escapeCollision(entity.x, entity.z, r, entity.y, includeExtended);
    x = e.x; z = e.z;
  } else if (collides(x, z, r, entity.y, PHYS.stepHeight, includeExtended)) {
    // SLIDE + CLAMP. Rejecting the whole step when it lands on a wall face left heroes
    // halted the better part of a metre short of every crate, which reads as the game
    // freezing. Instead:
    //   1. keep whichever single axis is free (wall sliding), and
    //   2. if both are blocked, advance as far along the step as clearance allows.
    const freeX = !collides(x, entity.z, r, entity.y, PHYS.stepHeight, includeExtended);
    const freeZ = !collides(entity.x, z, r, entity.y, PHYS.stepHeight, includeExtended);
    if (freeX) {
      z = entity.z;
    } else if (freeZ) {
      x = entity.x;
    } else {
      // Binary-search the largest fraction of the step that stays clear.
      let lo = 0, hi = 1, bestX = entity.x, bestZ = entity.z;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        const tx = entity.x + dx * mid;
        const tz = entity.z + dz * mid;
        if (!collides(tx, tz, r, entity.y, PHYS.stepHeight, includeExtended)) { lo = mid; bestX = tx; bestZ = tz; }
        else hi = mid;
      }
      x = bestX; z = bestZ;
    }
  }
  const cl = clampToArena(x, z, r, arenaHalf);
  x = cl.x; z = cl.z;

  let vy = (entity.vy ?? 0) + PHYS.gravity * dt;
  let y = entity.y + vy * dt;
  let grounded = false;
  const floor = heightAt(x, z, includeExtended);
  if (y <= floor) { y = floor; vy = 0; grounded = true; }

  return { x, y, z, vy, grounded };
}

export function dist2D(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function normalize2D(x, z) {
  const len = Math.hypot(x, z);
  if (len < 1e-6) return { x: 0, z: 0 };
  return { x: x / len, z: z / len };
}

/** Deterministic PRNG (mulberry32) for reproducible spawns. */
export function makeRng(seed = 1337) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export default {
  ARENA_COLLIDERS, EXTENDED_DISTRICT_COLLIDERS, DISTRICT_ZONES, ARENA_DECOR, PHYS,
  getColliders, heightAt, collides, escapeCollision, clampToArena, moveEntity, dist2D, normalize2D, makeRng,
};
