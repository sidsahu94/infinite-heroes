/**
 * INFINITE HEROES — THE FORBIDDEN REALM :: shared content
 * ------------------------------------------------------------------
 * "Survival of the Strongest" — an expedition mode layered on top of the co-op combat
 * simulation. This module is imported by BOTH the authoritative server and the client.
 *
 * SERVER is the only authority for:
 *   - which puzzles were generated and what their solutions are
 *   - whether a submitted answer is correct
 *   - hazard timing and damage
 *   - discovery credit, resource grants, crafting
 *   - the verdict (final competition) outcome and champion reward
 *
 * The client only ever receives: puzzle *puzzle presentation data* (never the solution),
 * its own discovered journal entries, and server-confirmed state.
 */

/* ════════════════════════════════════════════════════════════════════
   1. THE EXPEDITION — stages of a Forbidden Realm run
   ════════════════════════════════════════════════════════════════════ */

export const REALM_STAGES = [
  {
    id: 'briefing',
    name: 'Into the Vault',
    act: 1,
    brief: 'The seal is broken. Descend into the Sundered Sky.',
  },
  {
    id: 'exploration',
    name: 'The Drowned Archive',
    act: 2,
    brief: 'Recover the resonance glyphs scattered through the ruin. Each one reveals part of the seal.',
  },
  {
    id: 'puzzles',
    name: 'The Three Seals',
    act: 3,
    brief: 'Break the seal at each altar. The Vault does not accept a lone hand.',
  },
  {
    id: 'guardian',
    name: 'The Vault Warden',
    act: 4,
    brief: 'Something ancient resents your trespass. Find what it fears.',
  },
  {
    id: 'verdict',
    name: 'Survival of the Strongest',
    act: 5,
    brief: 'The Vault grants its gift to one. Only the strongest leave with it.',
  },
  { id: 'resolved', name: 'The Vault Closes', act: 6, brief: 'The chamber seals behind you.' },
];

export const STAGE_ORDER = REALM_STAGES.map((s) => s.id);

/* ════════════════════════════════════════════════════════════════════
   2. DISCOVERIES — exploration nodes with environmental storytelling
   ════════════════════════════════════════════════════════════════════ */

export const DISCOVERY_NODES = [
  {
    id: 'd_scaffold',
    name: 'Collapsed Scaffold',
    kind: 'structure',
    x: -30, z: -28, radius: 3.4,
    radiusHint: 14,
    text: 'A survey rig, older than the sector itself. Its last entry reads: "Day 411. The arch breathes at night. We stopped counting the hum."',
    reward: { lore: 1 },
  },
  {
    id: 'd_archive',
    name: 'Flooded Archive',
    kind: 'laboratory',
    x: 32, z: -24, radius: 3.4,
    radiusHint: 14,
    text: 'Waterlogged reels in a lattice of brass. One drawer is still dry: a schematic of the seal, with three blank sockets.',
    reward: { lore: 1, scrap: 2 },
  },
  {
    id: 'd_shrine',
    name: 'Sundered Shrine',
    kind: 'temple',
    x: 0, z: 36, radius: 3.8,
    radiusHint: 15,
    text: 'Nine figures kneel toward a tenth that is missing. The empty plinth is warm to the touch.',
    reward: { lore: 1 },
  },
  {
    id: 'd_conduit',
    name: 'Living Conduit',
    kind: 'machine',
    x: -34, z: 20, radius: 3.2,
    radiusHint: 13,
    text: 'An artery of pale light pumps downward into the floor. Whatever it feeds is still alive, and still hungry.',
    reward: { lore: 1, charge: 2 },
  },
  {
    id: 'd_ossuary',
    name: 'Warden Ossuary',
    kind: 'ruin',
    x: 28, z: 26, radius: 3.4,
    radiusHint: 14,
    text: 'Plates of armour the size of doors, stacked like a pyre. Each is stamped with the same sigil — and every sigil is cracked.',
    reward: { lore: 1, scrap: 2 },
  },
  {
    id: 'd_vein',
    name: 'Null Vein',
    kind: 'anomaly',
    x: 4, z: -34, radius: 3.0,
    radiusHint: 12,
    text: 'A tear in the floor that drinks light. The air above it tastes of copper and static. Do not linger.',
    reward: { lore: 1, ember: 1 },
    hazardProximity: 'null_vein',
  },
];

/** The secret room — only appears once every node has been found. */
export const SECRET_CHAMBER = {
  id: 'd_secret',
  name: 'The Tenth Figure',
  kind: 'secret',
  x: -8, z: -8, radius: 3.0,
  radiusHint: 99,
  text: 'A sealed chamber behind the shrine. The tenth figure was never lost — it was buried here, facing the door, waiting for someone strong enough to open it.',
  reward: { lore: 3, relic: 1 },
};

/* ════════════════════════════════════════════════════════════════════
   3. PUZZLE ENGINE
   --------------------------------------------------------------------
   Every puzzle is a pure data definition + a server-side validator.
   The client receives `publicView()` — which NEVER includes `solution`.
   ════════════════════════════════════════════════════════════════════ */

export const PUZZLE_KINDS = {
  sequence: {
    name: 'Resonance Order',
    category: 'pattern_recognition',
    instruction: 'Touch the resonance stones in the order the archive recorded them.',
    /** solution: array of glyph indices, in order */
    solve(puzzle, answer) {
      if (!Array.isArray(answer) || answer.length !== puzzle.solution.length) return false;
      return answer.every((v, i) => v === puzzle.solution[i]);
    },
  },
  decode: {
    name: 'The Old Tongue',
    category: 'ancient_language',
    instruction: 'Translate the inscription. The archive glyphs map to the letters below.',
    solve(puzzle, answer) {
      if (typeof answer !== 'string') return false;
      return answer.trim().toUpperCase() === puzzle.solution;
    },
  },
  circuit: {
    name: 'Conduit Balance',
    category: 'electrical_circuit',
    instruction: 'Set the conduits so every node reads true.',
    solve(puzzle, answer) {
      if (!Array.isArray(answer) || answer.length !== puzzle.solution.length) return false;
      return answer.every((v, i) => !!v === !!puzzle.solution[i]);
    },
  },
  coordination: {
    name: 'The Twin Seals',
    category: 'team_coordination',
    instruction: 'Both seals must be held at once. No lone hand can close this door.',
    requiresPlayers: 2,
    solve(puzzle, answer, ctx) {
      // Answer = the set of player ids currently pressing, validated live by the room.
      return ctx && ctx.pressedCount >= puzzle.requiredPressers;
    },
  },
  memory: {
    name: 'Warden Recall',
    category: 'memory',
    instruction: 'The Warden shows a pattern. Repeat it without error.',
    solve(puzzle, answer) {
      if (!Array.isArray(answer) || answer.length !== puzzle.solution.length) return false;
      return answer.every((v, i) => v === puzzle.solution[i]);
    },
  },
};

/** Puzzle difficulty tuning — affects length, time limit and hint budget. */
export const PUZZLE_DIFFICULTY = {
  initiate: { name: 'Initiate', seqLen: 3, timeLimit: 150, hints: 2, circuitNodes: 4 },
  adept: { name: 'Adept', seqLen: 4, timeLimit: 120, hints: 1, circuitNodes: 5 },
  warden: { name: 'Warden', seqLen: 5, timeLimit: 95, hints: 0, circuitNodes: 6 },
};

/* ════════════════════════════════════════════════════════════════════
   4. HAZARDS — telegraphed, counterplayable, server-timed
   ════════════════════════════════════════════════════════════════════ */

export const HAZARDS = {
  null_vein: {
    name: 'Null Vein',
    x: 4, z: -34, radius: 5.0,
    telegraphMs: 1400,
    activeMs: 1800,
    cycleMs: 6500,
    damage: 26,
    kind: 'damage_over_time',
    counter: 'The floor glows before it drinks. Step out.',
    colour: 0x7a3cff,
  },
  ember_vent: {
    name: 'Ember Vent',
    x: -20, z: 6, radius: 3.6,
    telegraphMs: 1100,
    activeMs: 1400,
    cycleMs: 5200,
    damage: 34,
    kind: 'burst',
    counter: 'Hiss and heat shimmer precede the eruption.',
    colour: 0xff6a3c,
  },
  collapse_field: {
    name: 'Collapsing Floor',
    x: 18, z: -6, radius: 4.2,
    telegraphMs: 1600,
    activeMs: 1200,
    cycleMs: 7000,
    damage: 22,
    kind: 'collapse',
    counter: 'Cracks spread outward — clear the outer ring.',
    colour: 0xffc857,
  },
  frost_bloom: {
    name: 'Frost Bloom',
    x: -6, z: 18, radius: 4.6,
    telegraphMs: 1500,
    activeMs: 2000,
    cycleMs: 8000,
    damage: 18,
    kind: 'slow',
    slowFactor: 0.45,
    counter: 'Frost creeps across the stone in a clear circle.',
    colour: 0x6fd8ff,
  },
};

/* ════════════════════════════════════════════════════════════════════
   5. RESOURCES & CRAFTING
   ════════════════════════════════════════════════════════════════════ */

export const RESOURCES = {
  scrap: { name: 'Null Scrap', icon: 'scrap', colour: 0x9aa7bd },
  charge: { name: 'Ion Charge', icon: 'charge', colour: 0x5fc9ff },
  ember: { name: 'Ember Core', icon: 'ember', colour: 0xff8a4c },
  relic: { name: 'Vault Relic', icon: 'relic', colour: 0xffd166, rare: true },
};

export const CRAFTABLES = {
  field_medkit: {
    name: 'Field Medkit',
    cost: { scrap: 3 },
    cooldown: 45,
    effect: 'heal',
    amount: 420,
    desc: 'Restores 420 health. Works on a downed ally at melee range.',
  },
  aegis_cell: {
    name: 'Aegis Cell',
    cost: { charge: 3 },
    cooldown: 60,
    effect: 'shield',
    amount: 320,
    desc: 'Restores 320 shield immediately.',
  },
  surge_amp: {
    name: 'Surge Amp',
    cost: { ember: 2, scrap: 2 },
    cooldown: 90,
    effect: 'damage_amp',
    amount: 0.45,
    duration: 20,
    desc: '+45% damage dealt for 20 seconds.',
  },
};

/** Pickups spawn at these fixed anchor points (server chooses a subset). */
export const RESOURCE_ANCHORS = [
  { id: 'r1', x: -26, z: -20, weight: 3, types: ['scrap', 'charge'] },
  { id: 'r2', x: 26, z: -18, weight: 3, types: ['scrap', 'ember'] },
  { id: 'r3', x: -30, z: 14, weight: 2, types: ['charge'] },
  { id: 'r4', x: 30, z: 22, weight: 2, types: ['scrap'] },
  { id: 'r5', x: 6, z: 32, weight: 2, types: ['ember', 'charge'] },
  { id: 'r6', x: 10, z: -26, weight: 3, types: ['scrap'] },
  { id: 'r7', x: -14, z: -30, weight: 2, types: ['ember'] },
  { id: 'r8', x: 16, z: 8, weight: 2, types: ['charge', 'scrap'] },
];

/* ════════════════════════════════════════════════════════════════════
   6. THE VAULT WARDEN — multi-phase guardian with a DISCOVERABLE weakness
   ════════════════════════════════════════════════════════════════════ */

export const WARDEN = {
  id: 'vault_warden',
  name: 'The Vault Warden',
  title: 'Keeper of the Sundered Sky',
  hp: 6400,
  hpPerExtraPlayer: 0.55,
  armor: 0.26,
  y: 0,
  radius: 2.6,
  phases: [
    {
      index: 1, name: 'Cracked Vigil', at: 1.0,
      moveSpeed: 4.2, attackRate: 1.0,
      attacks: ['slam', 'shard_volley'],
      note: 'Armour is intact. Direct damage is wasteful — look for the seams.',
    },
    {
      index: 2, name: 'Sundered', at: 0.62,
      moveSpeed: 5.1, attackRate: 1.25,
      attacks: ['slam', 'shard_volley', 'sweep'],
      note: 'The plating has split. The seams are open.',
    },
    {
      index: 3, name: 'The Long Dark', at: 0.26,
      moveSpeed: 6.0, attackRate: 1.55,
      attacks: ['slam', 'sweep', 'hollow_call', 'collapse'],
      note: 'It stops guarding. It starts hunting.',
    },
  ],
  /** The discoverable mechanic: strike the seams while the Warden is staggered. */
  weakness: {
    id: 'seams',
    name: 'Sundered Seams',
    desc: 'Its armour is cracked along three seams. Strike a seam while it is off-balance and the plate shears away for good.',
    staggerThreshold: 620,          // sustained damage fills this
    staggerDurationMs: 3200,
    exposedMultiplier: 2.6,
    seamsToBreak: 3,
    armourPerSeam: 0.087,           // 0.26 -> after 3 seams, armour ≈ 0
  },
  attacks: {
    slam: { telegraphMs: 1250, damage: 165, radius: 7.5, name: 'Vault Slam' },
    shard_volley: { telegraphMs: 1000, damage: 58, count: 4, name: 'Shard Volley' },
    sweep: { telegraphMs: 1450, damage: 140, width: 6, length: 20, name: 'Seam Sweep' },
    hollow_call: { telegraphMs: 1700, damage: 0, adds: 3, name: 'Hollow Call' },
    collapse: { telegraphMs: 1900, damage: 190, radius: 10, name: 'Vault Collapse' },
  },
};

/* ════════════════════════════════════════════════════════════════════
   7. VERDICT — the final competition
   ════════════════════════════════════════════════════════════════════ */

/** Interaction radii — a single source of truth shared by server and client. */
export const RADII = {
  /** How close a hero must be for an altar to register as discovered. */
  altarDiscover: 6.0,
  /** How close to open / answer / hold a seal. */
  altarInteract: 6.5,
  /** Lore node read radius is per-node (see DISCOVERY_NODES[].radius). */
  resourcePickup: 3.5,
};

export const VERDICT = {
  countdownMs: 9000,
  /** Loadouts are NORMALISED: accumulated crafting power does not carry into the duel. */
  normalisedHp: 1150,
  normalisedShield: 300,
  arenaRadius: 22,
  centre: { x: 0, z: 0 },
  /** Contribution weights for the "strongest" title & reward tiebreak. */
  contribution: {
    damageToWarden: 3,
    puzzleSolved: 120,
    discovery: 60,
    hazardSurvived: 15,
  },
};

/* ════════════════════════════════════════════════════════════════════
   8. CHAMPION REWARD POOL — disclosed, no gambling mechanics
   ════════════════════════════════════════════════════════════════════ */

export const CHAMPION_REWARDS = {
  /** Guaranteed on winning a Verdict. Deterministic, not random. */
  guaranteed: { credits: 900, xp: 700, tokens: 3 },
  /** Chosen deterministically from the pool by season index — no probability involved. */
  pool: [
    { id: 'cosmetic_warden_crown', kind: 'cosmetic', name: 'Warden\'s Crown', heroId: 'bulwark_seven' },
    { id: 'cosmetic_null_shroud', kind: 'cosmetic', name: 'Null Shroud', heroId: 'whisper' },
    { id: 'cosmetic_ember_gauntlet', kind: 'cosmetic', name: 'Ember Gauntlet', heroId: 'vector_warden' },
    { id: 'cosmetic_storm_diadem', kind: 'cosmetic', name: 'Storm Diadem', heroId: 'voltgar' },
  ],
  titles: {
    first: 'Vault-Champion',
    streak3: 'Undisputed',
    flawless: 'Unbroken',
  },
};

export const REALM = {
  id: 'forbidden_realm',
  name: 'The Forbidden Realm',
  subtitle: 'Survival of the Strongest',
  location: 'The Vault of the Sundered Sky',
  stages: REALM_STAGES,
  discoveryNodes: DISCOVERY_NODES,
  secretChamber: SECRET_CHAMBER,
  puzzles: PUZZLE_KINDS,
  puzzleDifficulty: PUZZLE_DIFFICULTY,
  hazards: HAZARDS,
  resources: RESOURCES,
  craftables: CRAFTABLES,
  resourceAnchors: RESOURCE_ANCHORS,
  warden: WARDEN,
  verdict: VERDICT,
  championRewards: CHAMPION_REWARDS,
  /** Exploration budget before the run fails. */
  timeLimitMs: 15 * 60 * 1000,
  maxSquad: 4,
};

export default REALM;
