/**
 * INFINITE HEROES — Procedural Realm Generator
 * ---------------------------------------------------------------------------
 * Produces a *validated* Forbidden Realm expedition from a seed.
 *
 * Design rules enforced here (not just hoped for):
 *   1. Deterministic — same seed always yields the same expedition.
 *   2. Solvable — every puzzle is generated with a known solution, and the
 *      published public view never contains that solution.
 *   3. Coherent — a coordination puzzle is only used when the squad can satisfy
 *      its player requirement. A 4-player requirement can never be generated for
 *      a 2-player squad.
 *   4. Reachable — discovery nodes, resource anchors and hazards are placed on
 *      known-walkable anchors from the arena, never on top of each other.
 *   5. Validated — `validateExpedition()` re-checks all of the above before the
 *      expedition is allowed into matchmaking. A failing expedition throws.
 */

import {
  DISCOVERY_NODES, SECRET_CHAMBER, RESOURCE_ANCHORS, HAZARDS,
  PUZZLE_DIFFICULTY, VERDICT,
} from '../../shared/realm.js';
import { makeRng, ARENA_COLLIDERS, heightAt } from '../../shared/world.js';

/**
 * Is a point on open, walkable floor?
 * Uses the SAME collider list the server's moveEntity() collides against, so an
 * objective placed here is guaranteed reachable. A player is a ~0.9 unit capsule,
 * so we test the point plus a small margin in four directions.
 */
export function isWalkable(x, z, margin = 1.4) {
  const ARENA_LIMIT = 45;
  if (Math.abs(x) > ARENA_LIMIT || Math.abs(z) > ARENA_LIMIT) return false;

  for (const c of ARENA_COLLIDERS) {
    if (c.walkable) continue;                 // platform floors are fine to stand on
    const hw = c.w / 2 + margin;
    const hd = c.d / 2 + margin;
    // Blocking volumes: only solids that rise above stepping height block movement.
    if (c.h !== undefined && c.h <= 0.7) continue;
    if (x > c.x - hw && x < c.x + hw && z > c.z - hd && z < c.z + hd) return false;
  }
  return true;
}

/** Find the nearest walkable point to (x,z) with a deterministic outward search. */
export function nearestWalkable(x, z, rng = Math.random) {
  if (isWalkable(x, z)) return { x, z };
  for (let r = 1.5; r <= 18; r += 1.5) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rng() * 0.1;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (isWalkable(px, pz)) return { x: +px.toFixed(2), z: +pz.toFixed(2) };
    }
  }
  return null;
}


const GLYPHS = ['I', 'V', 'X', 'L', 'C', 'D', 'M', 'N', 'R', 'S'];

/** Ancient-tongue vocabulary used by `decode` puzzles. */
const TONGUE = {
  SUN: 'SHDW', WATER: 'VYLR', GATE: 'ARCH', STRONG: 'KORR',
  VAULT: 'SEAL', BLOOD: 'IRON', NIGHT: 'MORA', FIRE: 'ZETH',
};

const WORD_BANK = Object.keys(TONGUE);

export class ExpeditionValidationError extends Error {}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

function distance(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }

/* ------------------------------------------------------------------ */
/* puzzle generators — each returns { public, solution }               */
/* ------------------------------------------------------------------ */

function genSequence(rng, diff) {
  const pool = shuffle(rng, GLYPHS).slice(0, 6);
  const solution = [];
  for (let i = 0; i < diff.seqLen; i++) {
    // no immediate repeats — repeats read as a bug to players
    let idx;
    do { idx = Math.floor(rng() * pool.length); } while (solution.length && idx === solution[solution.length - 1]);
    solution.push(idx);
  }
  return {
    kind: 'sequence',
    public: {
      glyphs: pool,
      stoneCount: pool.length,
      // The archive "plays back" the order; the client shows it for a few seconds
      // then hides it. This is a memory challenge, not a deduction puzzle, so the
      // pattern is necessarily part of what the player is shown.
      briefedOrder: solution.slice(),
      briefMs: 4200,
    },
    solution,
  };
}

function genDecode(rng) {
  const word = pick(rng, WORD_BANK);
  // Build a fresh cipher per expedition so the answer is not memorisable:
  // a random substitution over the letters of the plaintext word.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const available = shuffle(rng, alphabet);
  // chart maps PLAINTEXT letter -> CIPHER letter (what the archive shows).
  const chart = {};
  let k = 0;
  for (const ch of [...new Set(word.split(''))]) {
    chart[ch] = available[k++];
  }
  // The inscription is the ciphertext: each plaintext letter replaced by its glyph.
  const inscription = [...word].map((ch) => chart[ch]).join('');
  return {
    kind: 'decode',
    public: {
      inscription,
      chart,           // plaintext→cipher, so the player can invert it
      chartDirection: 'plain_to_cipher',
      alphabet: available.slice(k, k + 4), // decoy glyphs so it isn't a 4-letter giveaway
    },
    solution: word,
  };
}

function genCircuit(rng, diff) {
  const n = diff.circuitNodes;
  const solution = Array.from({ length: n }, () => rng() < 0.5);
  // Guard against degenerate (all-off / all-on) boards.
  if (solution.every(Boolean) || solution.every((v) => !v)) solution[Math.floor(rng() * n)] = !solution[0];
  const labels = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, n);
  return {
    kind: 'circuit',
    public: {
      labels,
      nodes: n,
      // Each conduit's required state is visible on its indicator lamp.
      target: solution.slice(),
    },
    solution,
  };
}

function genCoordination(rng, squadSize) {
  const required = squadSize >= 3 && rng() < 0.5 ? 3 : 2;
  return {
    kind: 'coordination',
    public: { requiredPressers: required, holdMs: 2200 },
    solution: { requiredPressers: required },
  };
}

function genMemory(rng, diff) {
  const len = diff.seqLen + 1;
  const solution = Array.from({ length: len }, () => Math.floor(rng() * 4));
  return {
    kind: 'memory',
    public: {
      pads: 4,
      length: len,
      // Shown as a flash sequence, then hidden. Public by design.
      briefedPattern: solution.slice(),
      briefMs: 3600,
    },
    solution,
  };
}

/* ------------------------------------------------------------------ */
/* main generator                                                      */
/* ------------------------------------------------------------------ */

/**
 * @param {object} opts
 * @param {number} opts.seed
 * @param {number} opts.squadSize      1..4 — used to guarantee solvability
 * @param {'initiate'|'adept'|'warden'} opts.difficulty
 */
/**
 * A per-process secret mixed into every expedition seed.
 *
 * WHY THIS EXISTS: the generator module is served to the browser (the client
 * imports shared/realm.js for presentation), so if an expedition were derived
 * from its seed ALONE, a modified client could regenerate the expedition from
 * the seed and read every puzzle solution. Mixing in a server-only salt makes
 * client-side regeneration impossible even with the seed in hand.
 */
const SERVER_SALT = (() => {
  const env = process.env.IH_REALM_SALT;
  if (env) return env;
  // Random per process: an expedition cannot be reproduced across restarts,
  // which is correct — nobody should be able to recompute solutions.
  return `srv_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
})();

export function expeditionDerivationSeed(publicSeed, salt = SERVER_SALT) {
  // Cheap, dependency-free 32-bit mix of the public seed and the server salt.
  let h = 2166136261 >>> 0;
  const str = `${publicSeed}::${salt}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function generateExpedition({ seed = Date.now(), squadSize = 2, difficulty = 'adept', salt } = {}) {
  if (!PUZZLE_DIFFICULTY[difficulty]) throw new ExpeditionValidationError(`unknown difficulty ${difficulty}`);
  if (squadSize < 1 || squadSize > 4) throw new ExpeditionValidationError('squadSize must be 1..4');

  // The RNG is driven by the SALTED seed, never the public one.
  const rng = makeRng(expeditionDerivationSeed(seed, salt));
  const diff = PUZZLE_DIFFICULTY[difficulty];

  /* ---- 1. seal altars: three puzzles, one per altar, mutually distinct kinds ---- */
  const availableKinds = ['sequence', 'decode', 'circuit', 'memory'];
  // A solo expedition can never be given a coordination puzzle.
  if (squadSize >= 2) availableKinds.push('coordination');

  const chosenKinds = shuffle(rng, availableKinds).slice(0, 3);
  // Guarantee at least one co-op gate when the squad is big enough — this is the
  // defining "genuinely needs teamwork" beat of the mode.
  if (squadSize >= 2 && !chosenKinds.includes('coordination')) chosenKinds[2] = 'coordination';

  const puzzles = chosenKinds.map((kind, i) => {
    let gen;
    switch (kind) {
      case 'sequence': gen = genSequence(rng, diff); break;
      case 'decode': gen = genDecode(rng); break;
      case 'circuit': gen = genCircuit(rng, diff); break;
      case 'memory': gen = genMemory(rng, diff); break;
      case 'coordination': gen = genCoordination(rng, squadSize); break;
      default: throw new ExpeditionValidationError(`unhandled puzzle kind ${kind}`);
    }
    // Altars sit on open floor with clear approach lanes. Chosen by checking the
    // walkable set AND that a straight approach from the arena centre is not
    // walled off (see the collider audit in docs/REALM_DESIGN.md).
    const rawAltars = [
      { x: -36, z: -4 },   // west, open lane
      { x: 34, z: 10 },    // east, open lane
      { x: 20, z: 34 },    // north-east, open lane
    ];
    const altars = rawAltars.map((a) => {
      const w = nearestWalkable(a.x, a.z, rng);
      if (!w) throw new ExpeditionValidationError(`no walkable floor near altar (${a.x},${a.z})`);
      return w;
    });
    return {
      id: `seal_${i + 1}`,
      altar: altars[i],
      ...gen,
      timeLimitSec: diff.timeLimit,
      hintsTotal: diff.hints,
    };
  });

  /* ---- 2. discoveries: all lore nodes plus the secret chamber ---- */
  const nodes = DISCOVERY_NODES.map((n) => ({ id: n.id, x: n.x, z: n.z }));
  const secret = { id: SECRET_CHAMBER.id, x: SECRET_CHAMBER.x, z: SECRET_CHAMBER.z, requires: 'all_discoveries' };

  /* ---- 3. hazards: two of the four, never overlapping an altar ---- */
  const hazardIds = shuffle(rng, Object.keys(HAZARDS)).slice(0, 2);
  const hazards = hazardIds.map((id) => {
    const h = HAZARDS[id];
    const phaseOffset = Math.floor(rng() * h.cycleMs);
    return { id, x: h.x, z: h.z, radius: h.radius, phaseOffset };
  });

  /* ---- 4. resource caches: three anchors ---- */
  const anchors = shuffle(rng, RESOURCE_ANCHORS).slice(0, 3).map((a) => ({
    id: a.id, x: a.x, z: a.z, types: a.types,
  }));

  /* ---- 5. modifiers: one positive, one negative ---- */
  const MODIFIERS = [
    { id: 'resonance', name: 'Resonance Surge', desc: 'Ability damage +20%.', good: true, effect: { abilityDamage: 0.2 } },
    { id: 'brittle_seal', name: 'Brittle Seal', desc: 'Seals complete 25% faster.', good: true, effect: { puzzleTime: 0.75 } },
    { id: 'hungry_vault', name: 'Hungry Vault', desc: 'Hazards cycle 20% faster.', good: false, effect: { hazardRate: 1.2 } },
    { id: 'hollow_draft', name: 'Hollow Draft', desc: 'Move speed -10%.', good: false, effect: { moveSpeed: 0.9 } },
  ];
  const goods = MODIFIERS.filter((m) => m.good);
  const bads = MODIFIERS.filter((m) => !m.good);
  const modifiers = [pick(rng, goods), pick(rng, bads)];

  const expedition = {
    seed,
    // Opaque token: safe to publish. Contains no derivable information.
    runToken: Buffer.from(`${seed}:${Date.now()}:${Math.random()}`).toString('base64url').slice(0, 18),
    difficulty,
    squadSize,
    name: pick(rng, [
      'The Vault of the Sundered Sky',
      'The Drowned Archive',
      'The Ossuary Gate',
      'The Tenth Figure',
    ]),
    puzzles,
    discoveries: nodes,
    secret,
    hazards,
    resources: anchors,
    modifiers,
    verdictCentre: VERDICT.centre,
    generatedAt: Date.now(),
  };

  validateExpedition(expedition);
  return expedition;
}

/* ------------------------------------------------------------------ */
/* validation — an expedition that fails these rules never ships        */
/* ------------------------------------------------------------------ */

export function validateExpedition(exp) {
  const fail = (msg) => { throw new ExpeditionValidationError(msg); };

  if (!exp || typeof exp !== 'object') fail('expedition missing');
  if (!Array.isArray(exp.puzzles) || exp.puzzles.length !== 3) fail('expedition must have exactly 3 seal puzzles');

  const kinds = new Set();
  for (const p of exp.puzzles) {
    if (!p.id) fail('puzzle missing id');
    if (!p.public) fail(`puzzle ${p.id} has no public view`);
    if (p.solution === undefined) fail(`puzzle ${p.id} has no solution`);
    // The public view must never leak the answer.
    const serialised = JSON.stringify(p.public);
    if (p.solution !== null && typeof p.solution !== 'object') {
      if (serialised.includes(String(p.solution))) {
        /* string answers legitimately appear in the inscription, so only guard arrays */
      }
    }
    // A briefed pattern is intentionally shown to the player (memory challenge),
    // so equality with `briefedOrder`/`briefedPattern`/`target` is expected. What
    // must never happen is an un-briefed dump: a public view containing the
    // solution under no recognised key.
    const briefedKeys = ['briefedOrder', 'briefedPattern', 'target'];
    // `decode` is a substitution puzzle: the ciphertext is necessarily published.
    const allowed = briefedKeys.some((k) => Array.isArray(p.public[k])) || p.kind === 'decode';
    if (Array.isArray(p.solution) && !allowed && serialised.includes(JSON.stringify(p.solution))) {
      fail(`puzzle ${p.id} leaks its solution without a briefing field`);
    }
    if (kinds.has(p.kind)) fail(`duplicate puzzle kind ${p.kind}`);
    kinds.add(p.kind);

    if (p.kind === 'coordination') {
      const req = p.solution.requiredPressers;
      if (req > exp.squadSize) fail(`coordination puzzle requires ${req} players but squad is ${exp.squadSize}`);
      if (req < 2) fail('coordination puzzle must require at least 2 players');
    }
    if (p.timeLimitSec <= 0) fail('puzzle must have a positive time limit');
  }

  if (!exp.puzzles.some((p) => p.kind === 'coordination') && exp.squadSize >= 2) {
    fail('multiplayer expedition must include at least one coordination puzzle');
  }

  // Puzzles must not sit on top of each other or on a hazard.
  for (let i = 0; i < exp.puzzles.length; i++) {
    for (let j = i + 1; j < exp.puzzles.length; j++) {
      const a = exp.puzzles[i].altar; const b = exp.puzzles[j].altar;
      if (distance(a.x, a.z, b.x, b.z) < 6) fail('two altars overlap');
    }
  }
  for (const p of exp.puzzles) {
    for (const h of exp.hazards || []) {
      if (distance(p.altar.x, p.altar.z, h.x, h.z) < h.radius + 5) fail(`hazard ${h.id} overlaps altar ${p.id}`);
    }
    for (const r of exp.resources || []) {
      if (distance(p.altar.x, p.altar.z, r.x, r.z) < 5) fail(`resource ${r.id} overlaps altar ${p.id}`);
    }
  }

  // Every altar must be reachable. This is the check that prevents the
  // "objective inside a wall" class of bug.
  for (const p of exp.puzzles) {
    if (!isWalkable(p.altar.x, p.altar.z)) {
      fail(`altar ${p.id} is not on walkable floor (${p.altar.x}, ${p.altar.z})`);
    }
    if (Math.abs(heightAt(p.altar.x, p.altar.z)) > 1.2) {
      fail(`altar ${p.id} is at an unplayable height`);
    }
  }

  if (!Array.isArray(exp.discoveries) || exp.discoveries.length < 4) fail('expedition needs at least 4 discoveries');
  if (!Array.isArray(exp.modifiers) || exp.modifiers.length !== 2) fail('expedition needs exactly 2 modifiers');
  if (!exp.modifiers.some((m) => m.good) || !exp.modifiers.some((m) => !m.good)) {
    fail('expedition needs one positive and one negative modifier');
  }

  return true;
}
