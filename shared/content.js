/**
 * INFINITE HEROES — Shared Content Definitions
 * ------------------------------------------------
 * Single source of truth for heroes, abilities, enemies and balance numbers.
 * Imported by BOTH the authoritative server (server/) and the browser client
 * (via GET /shared/content.js) so damage/cooldown values can never drift.
 *
 * 100% original characters, names, lore and stat design. No third-party IP.
 */

export const GAME = {
  name: 'Infinite Heroes',
  version: '0.1.0-slice',
  tickRate: 20,              // authoritative simulation ticks / second
  snapshotRate: 20,          // network snapshots / second
  maxSquad: 4,
  minSquadToStart: 1,        // solo allowed for the slice (co-op 2-4 tested)
  arena: { halfX: 46, halfZ: 46, floorY: 0 },
  reviveTime: 8,             // seconds a downed hero waits for a revive
  respawnTime: 6,            // seconds until respawn after bleed-out
  soloLives: 3,              // solo missions allow this many deaths before defeat (co-op uses revive/downed)
};

/* ------------------------------------------------------------------ */
/* HEROES                                                              */
/* ------------------------------------------------------------------ */

export const HEROES = {
  vector_warden: {
    id: 'vector_warden',
    name: 'Vector Warden',
    role: 'Armored Genius',
    tagline: 'The suit is a weapon. The mind is the arsenal.',
    blurb:
      'Dr. Kael Sunder turned a collapsed orbital scaffold into a second skin. Vector Warden fights at mid-range, folding kinetic force into cutting beams and thrust-assisted strikes.',
    difficulty: 'Balanced',
    colors: { primary: 0x2f7bff, secondary: 0x0b2d5c, accent: 0x7fe8ff, glow: 0x7fe8ff },
    unlockLevel: 1,
    base: {
      maxHp: 1150,
      maxShield: 300,          // regenerating overshield
      shieldRegen: 14,         // per second after 4s without damage
      moveSpeed: 6.4,
      sprintSpeed: 9.4,
      jumpPower: 7.2,
      meleeRange: 2.6,
      lightDamage: 46,
      heavyDamage: 104,
      lightRate: 0.42,         // seconds between light attacks
      heavyRate: 1.05,
      armor: 0.06,             // flat damage reduction fraction
      ultimateGainDealt: 0.16, // ult % per damage dealt
      ultimateGainTaken: 0.10, // ult % per damage taken
    },
    abilities: {
      ability1: {
        id: 'repulsor_lance',
        name: 'Repulsor Lance',
        key: 'Q',
        type: 'dash_strike',
        cooldown: 6,
        damage: 130,
        range: 11,
        dashSpeed: 26,
        desc: 'Suit-thrusters launch you forward, the gauntlet blade punching through everything in the path.',
      },
      ability2: {
        id: 'arc_barrier',
        name: 'Arc Barrier',
        key: 'E',
        type: 'shield_bubble',
        cooldown: 16,
        duration: 5,
        shieldAbsorb: 420,
        desc: 'Deploy a hard-light dome that absorbs incoming fire for you and any ally standing inside.',
      },
      ability3: {
        id: 'micro_swarm',
        name: 'Micro Swarm',
        key: 'F',
        type: 'projectile_volley',
        cooldown: 11,
        damage: 58,
        projectiles: 4,
        speed: 34,
        range: 34,
        desc: 'Release four homing micro-missiles that split across nearby hostiles.',
      },
      ultimate: {
        id: 'orbital_lance',
        name: 'Orbital Lance',
        key: 'R',
        type: 'beam_line',
        damage: 620,
        duration: 1.5,
        width: 4.5,
        range: 42,
        desc: 'Call down a sustained orbital beam that sweeps a line through the battlefield.',
      },
    },
    passive: { name: 'Kinetic Recycling', desc: 'Blocking or parrying refunds 30% of Arc Barrier (E) cooldown.' },
    skillTree: {
      power: { name: 'Overclocked Emitters', desc: 'Ability damage +12%', cost: 1, effect: { abilityDamageMul: 1.12 } },
      guard: { name: 'Layered Plating', desc: 'Max HP +180', cost: 1, effect: { maxHpBonus: 180 } },
      flow: { name: 'Cooling Loop', desc: 'All cooldowns -12%', cost: 2, effect: { cooldownMul: 0.88 } },
    },
  },

  bulwark_seven: {
    id: 'bulwark_seven',
    name: 'Bulwark Seven',
    role: 'Super Soldier',
    tagline: 'Seven injections. One promise. Hold the line.',
    blurb:
      'Sergeant Mara Okonkwo was the seventh volunteer for the Linebreaker protocol — the only one who survived it. She anchors a squad, absorbing pressure and turning momentum back on the enemy.',
    difficulty: 'Sturdy',
    colors: { primary: 0xc0392b, secondary: 0x2a1210, accent: 0xffd166, glow: 0xffb703 },
    unlockLevel: 1,
    base: {
      maxHp: 1520,
      maxShield: 120,
      shieldRegen: 8,
      moveSpeed: 5.9,
      sprintSpeed: 8.8,
      jumpPower: 6.8,
      meleeRange: 3.0,
      lightDamage: 54,
      heavyDamage: 126,
      lightRate: 0.46,
      heavyRate: 1.2,
      armor: 0.14,
      ultimateGainDealt: 0.15,
      ultimateGainTaken: 0.14,
    },
    abilities: {
      ability1: {
        id: 'shield_throw',
        name: 'Rending Shield',
        key: 'Q',
        type: 'projectile_bounce',
        cooldown: 7,
        damage: 96,
        bounces: 3,
        speed: 30,
        range: 30,
        desc: 'Hurl the Linebreaker shield. It ricochets between up to four hostiles before returning.',
      },
      ability2: {
        id: 'brace_wall',
        name: 'Brace Wall',
        key: 'E',
        type: 'taunt_guard',
        cooldown: 15,
        duration: 4,
        damageReduction: 0.6,
        tauntRadius: 14,
        desc: 'Plant your feet: 60% damage reduction and every nearby hostile is forced to target you.',
      },
      ability3: {
        id: 'linebreaker_charge',
        name: 'Linebreaker Charge',
        key: 'F',
        type: 'charge',
        cooldown: 12,
        damage: 150,
        range: 16,
        knockback: 9,
        desc: 'Lower the shoulder and charge, smashing aside everything in a straight line.',
      },
      ultimate: {
        id: 'aegis_slam',
        name: 'Aegis Slam',
        key: 'R',
        type: 'shockwave',
        damage: 520,
        radius: 12,
        stagger: 2.5,
        desc: 'Drive the shield into the ground, detonating a concentric shockwave that staggers all foes.',
      },
    },
    passive: { name: 'Unbroken', desc: 'Below 30% HP you gain 25% damage reduction and 20% move speed.' },
    skillTree: {
      power: { name: 'Linebreaker Doctrine', desc: 'Melee damage +14%', cost: 1, effect: { meleeDamageMul: 1.14 } },
      guard: { name: 'Bulwark Plating', desc: 'Max HP +260, armor +4%', cost: 2, effect: { maxHpBonus: 260, armorBonus: 0.04 } },
      flow: { name: 'Second Wind', desc: 'Dodge cooldown -20%', cost: 1, effect: { dodgeCooldownMul: 0.8 } },
    },
  },

  voltgar: {
    id: 'voltgar',
    name: 'Voltgar',
    role: 'Thunder Guardian',
    tagline: 'The storm remembers every debt.',
    blurb:
      'Bolted to a relay spire during the Null breakthrough, Tovan Rask survived eleven million volts and came back carrying the storm. Voltgar chains lightning across groups and leaps into the heart of a fight.',
    difficulty: 'Aggressive',
    colors: { primary: 0x8e6bff, secondary: 0x1b1040, accent: 0x66fcf1, glow: 0xa5f3fc },
    unlockLevel: 1, // slice: full roster unlocked for evaluation (system supports gating)
    base: {
      maxHp: 1240,
      maxShield: 200,
      shieldRegen: 11,
      moveSpeed: 6.2,
      sprintSpeed: 9.2,
      jumpPower: 7.6,
      meleeRange: 2.8,
      lightDamage: 50,
      heavyDamage: 112,
      lightRate: 0.44,
      heavyRate: 1.1,
      armor: 0.08,
      ultimateGainDealt: 0.17,
      ultimateGainTaken: 0.11,
    },
    abilities: {
      ability1: {
        id: 'chain_arc',
        name: 'Chain Arc',
        key: 'Q',
        type: 'chain_lightning',
        cooldown: 5.5,
        damage: 88,
        chains: 3,
        chainRange: 9,
        range: 22,
        desc: 'A bolt leaps from target to target, losing 15% damage with each jump.',
      },
      ability2: {
        id: 'storm_step',
        name: 'Storm Step',
        key: 'E',
        type: 'teleport_strike',
        cooldown: 9,
        damage: 120,
        range: 14,
        radius: 4,
        desc: 'Dissolve into static and reappear at a location with a crackling detonation.',
      },
      ability3: {
        id: 'static_field',
        name: 'Static Field',
        key: 'F',
        type: 'zone_dot',
        cooldown: 14,
        damagePerSecond: 46,
        duration: 6,
        radius: 6,
        desc: 'Charge the ground: enemies inside are slowed 45% and shocked every second.',
      },
      ultimate: {
        id: 'skyfall',
        name: 'Skyfall',
        key: 'R',
        type: 'lightning_storm',
        damage: 180,
        strikes: 5,
        radius: 10,
        desc: 'Five sequential bolts hammer a wide area over two seconds.',
      },
    },
    passive: { name: 'Conductive', desc: 'Enemies inside Static Field take +25% damage from all sources.' },
    skillTree: {
      power: { name: 'Arc Magnifier', desc: 'Ability damage +15%', cost: 2, effect: { abilityDamageMul: 1.15 } },
      guard: { name: 'Grounded', desc: 'Shield regen +8/s', cost: 1, effect: { shieldRegenBonus: 8 } },
      flow: { name: 'Live Wire', desc: 'Move speed +8%', cost: 1, effect: { moveSpeedMul: 1.08 } },
    },
  },

  whisper: {
    id: 'whisper',
    name: 'Whisper',
    role: 'Shadow Assassin',
    tagline: 'You will not hear the second cut.',
    blurb:
      'No records, no face, no confirmed sightings — only the holes left behind. Whisper trades durability for movement and executes staggered targets before they can react.',
    difficulty: 'Expert',
    colors: { primary: 0x2fbf71, secondary: 0x10181a, accent: 0xd7ffe8, glow: 0x9dffcf },
    unlockLevel: 1, // slice: full roster unlocked for evaluation (system supports gating)
    base: {
      maxHp: 940,
      maxShield: 220,
      shieldRegen: 18,
      moveSpeed: 7.3,
      sprintSpeed: 10.6,
      jumpPower: 8.0,
      meleeRange: 2.6,
      lightDamage: 38,
      heavyDamage: 88,
      lightRate: 0.3,
      heavyRate: 0.85,
      armor: 0.03,
      ultimateGainDealt: 0.2,
      ultimateGainTaken: 0.13,
      critMultiplier: 1.9,
    },
    abilities: {
      ability1: {
        id: 'blink_cut',
        name: 'Blink Cut',
        key: 'Q',
        type: 'teleport_strike',
        cooldown: 5,
        damage: 145,
        range: 10,
        radius: 2.5,
        desc: 'Blink behind the target and open them up. Deals bonus damage from behind.',
      },
      ability2: {
        id: 'smoke_veil',
        name: 'Smoke Veil',
        key: 'E',
        type: 'stealth',
        cooldown: 18,
        duration: 3.5,
        speedBonus: 1.25,
        desc: 'Vanish from sight. Enemies lose track of you and your next strike crits.',
      },
      ability3: {
        id: 'razor_fan',
        name: 'Razor Fan',
        key: 'F',
        type: 'cone_burst',
        cooldown: 10,
        damage: 110,
        radius: 7,
        desc: 'Fling a fan of monofilament blades in a wide arc in front of you.',
      },
      ultimate: {
        id: 'nightfall',
        name: 'Nightfall',
        key: 'R',
        type: 'execute',
        damage: 700,
        radius: 6,
        desc: 'An instant execution strike on the nearest target — damage is massively increased against staggered foes.',
      },
    },
    passive: { name: 'Predator', desc: 'Attacks from behind or against staggered foes crit for 90% bonus damage.' },
    skillTree: {
      power: { name: 'Bleed Discipline', desc: 'Crit damage +20%', cost: 2, effect: { critMultiplierBonus: 0.2 } },
      guard: { name: 'Ghost Shell', desc: 'Max shield +140', cost: 1, effect: { shieldBonus: 140 } },
      flow: { name: 'Slipstream', desc: 'Dodge cooldown -25%, move speed +5%', cost: 2, effect: { dodgeCooldownMul: 0.75, moveSpeedMul: 1.05 } },
    },
  },
};

export const HERO_LIST = Object.values(HEROES);

/* ------------------------------------------------------------------ */
/* ENEMIES                                                             */
/* ------------------------------------------------------------------ */

export const ENEMY_TYPES = {
  nulltrooper: {
    id: 'nulltrooper',
    name: 'Null Trooper',
    role: 'Infantry',
    maxHp: 240,
    speed: 3.9,
    damage: 46,
    attackRange: 2.8,
    attackCooldown: 1.7,
    windup: 0.55,
    xp: 12,
    radius: 0.75,
    armor: 0,
    color: 0x6b7280,
    behavior: 'melee_chase',
  },
  heavy: {
    id: 'heavy',
    name: 'Null Breaker',
    role: 'Heavy Assault',
    maxHp: 620,
    speed: 2.7,
    damage: 96,
    attackRange: 3.2,
    attackCooldown: 2.6,
    windup: 0.95,
    xp: 28,
    radius: 1.15,
    armor: 0.22,
    slamRadius: 5,
    color: 0x4b5563,
    behavior: 'heavy_slam',
  },
  sentinel: {
    id: 'sentinel',
    name: 'Null Sentinel',
    role: 'Ranged',
    maxHp: 300,
    speed: 3.1,
    damage: 52,
    attackRange: 20,
    preferredRange: 14,
    attackCooldown: 2.2,
    windup: 0.7,
    projectileSpeed: 22,
    xp: 18,
    radius: 0.7,
    armor: 0,
    color: 0x3b82f6,
    behavior: 'ranged_kite',
  },
  skitter: {
    id: 'skitter',
    name: 'Skitter Drone',
    role: 'Flying',
    maxHp: 170,
    speed: 5.2,
    damage: 38,
    attackRange: 2.6,
    attackCooldown: 1.4,
    windup: 0.4,
    xp: 15,
    radius: 0.6,
    armor: 0,
    flying: true,
    hoverHeight: 4.2,
    color: 0x22d3ee,
    behavior: 'flyer_dive',
  },
  phantom: {
    id: 'phantom',
    name: 'Null Phantom',
    role: 'Stealth',
    maxHp: 260,
    speed: 4.6,
    damage: 88,
    attackRange: 2.6,
    attackCooldown: 2.0,
    windup: 0.45,
    xp: 22,
    radius: 0.7,
    armor: 0.05,
    stealth: true,
    color: 0x334155,
    behavior: 'ambusher',
  },
};

/* ------------------------------------------------------------------ */
/* BOSS — Grimslate, the Hollow Titan                                  */
/* ------------------------------------------------------------------ */

export const BOSS = {
  id: 'grimslate',
  name: 'Grimslate',
  title: 'The Hollow Titan',
  maxHp: 9000,
  hpPerExtraPlayer: 0.55,    // scaling per additional squadmate
  speed: 2.9,
  radius: 3.2,
  armor: 0.18,
  phases: [
    { atHpFrac: 1.0, id: 1, name: 'Foundation', moveMul: 1.0, attackRateMul: 1.0 },
    { atHpFrac: 0.66, id: 2, name: 'Fracture', moveMul: 1.15, attackRateMul: 1.25 },
    { atHpFrac: 0.33, id: 3, name: 'Hollow Rage', moveMul: 1.3, attackRateMul: 1.5 },
  ],
  attacks: {
    groundSlam: {
      id: 'groundSlam', name: 'Tectonic Slam', cooldown: 6.5, windup: 1.15,
      damage: 210, radius: 9, telegraph: 'circle',
    },
    sweepBeam: {
      id: 'sweepBeam', name: 'Null Sweep', cooldown: 9, windup: 1.4,
      damage: 165, range: 22, width: 5, telegraph: 'line',
    },
    addSummon: {
      id: 'addSummon', name: 'Hollow Call', cooldown: 18, windup: 1.6,
      count: 3, types: ['nulltrooper', 'skitter'],
    },
    shockRing: {
      id: 'shockRing', name: 'Resonance Ring', cooldown: 11, windup: 1.2,
      damage: 140, radius: 16, ringSpeed: 12, phaseMin: 2,
    },
    coreBurst: {
      id: 'coreBurst', name: 'Hollow Core', cooldown: 20, windup: 2.0,
      damage: 260, radius: 12, phaseMin: 3,
    },
  },
  weakPoint: { name: 'Hollow Core', damageMul: 2.1, exposedAfterStagger: true, staggerThreshold: 900 },
};

/* ------------------------------------------------------------------ */
/* MISSIONS                                                            */
/* ------------------------------------------------------------------ */

export const MISSIONS = {
  hollow_signal: {
    id: 'hollow_signal',
    name: 'Operation: Hollow Signal',
    location: 'Sector 9 — Relay Spire Ruins',
    difficulty: 'Standard',
    desc:
      'The Null have bolted a resonance beacon into the relay ruins. Cut the signal, survive the response, and put down whatever answers the call.',
    recommendedLevel: 1,
    rewards: { xp: 480, credits: 260, firstClearXp: 200 },
    objectives: [
      { id: 'destroy_pylons', name: 'Destroy Null Relay Pylons', type: 'destroy_count', count: 4 },
      { id: 'survive_wave', name: 'Survive the Null Response', type: 'survive_wave', count: 12 },
      { id: 'kill_boss', name: 'Defeat Grimslate, the Hollow Titan', type: 'boss', count: 1 },
    ],
  },
  survival_trial: {
    id: 'survival_trial',
    name: 'Trial: Endless Null',
    location: 'Sector 9 — Relay Spire Ruins',
    difficulty: 'Escalating',
    desc: 'Wave after wave. No pylons, no titan — just the squad and an unending Null advance. Rewards scale with the wave you reach.',
    recommendedLevel: 2,
    rewards: { xp: 300, credits: 140 },
    objectives: [{ id: 'survive_waves', name: 'Survive waves', type: 'waves', count: 8 }],
  },

  /**
   * THE FORBIDDEN REALM — Survival of the Strongest.
   * Its stages/objectives live in shared/realm.js; this entry is what the mission
   * board and lobby read, so the mode appears in normal matchmaking.
   */
  forbidden_realm: {
    id: 'forbidden_realm',
    name: 'The Forbidden Realm',
    subtitle: 'Survival of the Strongest',
    location: 'The Vault of the Sundered Sky',
    biome: 'forbidden_ruins',
    difficulty: 'Escalating',
    desc:
      'An expedition into a sealed vault. Find the resonance glyphs, break three seals, survive the Warden, then decide who leaves with the vault\u2019s gift. Not all who enter will.',
    recommendedLevel: 3,
    isRealm: true,
    maxSquad: 4,
    rewards: { xp: 620, credits: 300 },
    objectives: [
      { id: 'realm_explore', name: 'Recover the resonance glyphs', type: 'realm_discovery', count: 9 },
      { id: 'realm_seals', name: 'Break the three seals', type: 'realm_seals', count: 3 },
      { id: 'realm_guardian', name: 'Survive the Vault Warden', type: 'realm_guardian', count: 1 },
      { id: 'realm_verdict', name: 'Prevail in the Verdict', type: 'realm_verdict', count: 1 },
    ],
  },
  extraction_docks: {
    id: 'extraction_docks',
    name: 'Extraction: Storm Docks',
    location: 'Neo-Metropolis Harbor · Sector Piers (232m)',
    biome: 'extraction_docks',
    difficulty: 'Hard',
    arenaHalf: 116,
    desc: 'Traverse the full 232m harbor sector, recover four downed relay cores along the storm-swept piers, repel cyber-hound packs, and clear the Titan.',
    recommendedLevel: 2,
    rewards: { xp: 580, credits: 360, firstClearXp: 200 },
    objectives: [
      { id: 'destroy_pylons', name: 'Recover Signal Cores', type: 'destroy_count', count: 4 },
      { id: 'survive_wave', name: 'Defend Extraction Zone', type: 'survive_wave', count: 10 },
      { id: 'kill_boss', name: 'Clear Sector Titan', type: 'boss', count: 1 },
    ],
  },
  arena_skirmish: {
    id: 'arena_skirmish',
    name: 'Apex Incursion (Arctic)',
    location: 'Aegis Frost Outpost — Ridge 4',
    biome: 'arctic_outpost',
    difficulty: 'Standard',
    desc: 'Fast-paced tactical incursion beneath the northern lights. Break the Null vanguard and dismantle the frost relay.',
    recommendedLevel: 1,
    rewards: { xp: 360, credits: 210 },
    objectives: [{ id: 'survive_waves', name: 'Repel Incursion Waves', type: 'waves', count: 6 }],
  },
  battle_royale: {
    id: 'battle_royale',
    name: 'Apex Drop: Shrinking Ring',
    location: 'Sector 9 — Astral Containment Ring',
    biome: 'cosmic_rift',
    difficulty: 'Competitive',
    isBattleRoyale: true,
    desc: 'Free-drop survival inside a shrinking Void Storm. Scavenge supply crates, deploy Aegis cover walls, eliminate Null raiders, and claim the final safe zone.',
    recommendedLevel: 1,
    rewards: { xp: 640, credits: 380, firstClearXp: 240 },
    objectives: [
      { id: 'survive_waves', name: 'Survive Storm Phases', type: 'waves', count: 4 },
      { id: 'kill_boss', name: 'Eliminate Apex Custodian', type: 'boss', count: 1 },
    ],
  },
  battle_royale_xl: {
    id: 'battle_royale_xl',
    name: 'Apex Drop XL: Grand Sector',
    location: 'Full Sector 9 · 4 Outer Districts (232m)',
    biome: 'neo_metropolis',
    difficulty: 'Competitive',
    isBattleRoyale: true,
    arenaHalf: 116,
    safeZoneRadius: 108,
    desc: 'Large-scale 232m x 232m multi-district Battle Royale across North Hangar, East Refinery, South Docks, and West Sanctuary Gate.',
    recommendedLevel: 2,
    rewards: { xp: 820, credits: 480, firstClearXp: 300 },
    objectives: [
      { id: 'survive_waves', name: 'Survive Grand Storm Phases', type: 'waves', count: 5 },
      { id: 'kill_boss', name: 'Eliminate Grand Custodian', type: 'boss', count: 1 },
    ],
  },
  sector9_open_world: {
    id: 'sector9_open_world',
    name: 'Sector 9: Open Frontier',
    location: 'Grand Sanctuary Citadel · 4 Districts (232m)',
    biome: 'arctic_outpost',
    difficulty: 'Escalating',
    arenaHalf: 116,
    desc: 'Explore the expanded 232m open frontier spanning Hangar Deck, Refinery Overpass, Orbital Docks, and the Ancient Gate. Hunt elite Null patrols and clear Sector relays.',
    recommendedLevel: 1,
    rewards: { xp: 700, credits: 420, firstClearXp: 250 },
    objectives: [
      { id: 'destroy_pylons', name: 'Disable District Relays', type: 'destroy_count', count: 4 },
      { id: 'survive_waves', name: 'Clear Sector Patrols', type: 'waves', count: 5 },
    ],
  },
};

/* ------------------------------------------------------------------ */
/* BIOMES (shared across missions & Creator Studio)                    */
/* ------------------------------------------------------------------ */

export const ARENA_BIOMES = {
  neo_metropolis: {
    id: 'neo_metropolis', name: 'Neo-Metropolis Plaza', subtitle: 'Rain-slick skyline & holo-towers',
    skyTop: 0x050914, skyBottom: 0x162238, skyHorizon: 0x2b3b5c, fogColor: 0x0f192b, fogDensity: 0.0048,
    groundColor: 0x18202c, gridColor: 0x5fc9ff, accentColor: 0x5fc9ff, weatherDefault: 'rain',
  },
  forbidden_ruins: {
    id: 'forbidden_ruins', name: 'Forbidden Vault Ruins', subtitle: 'Runic obelisks & sundered stone',
    skyTop: 0x050914, skyBottom: 0x121d33, skyHorizon: 0x2a3b58, fogColor: 0x0c1526, fogDensity: 0.0046,
    groundColor: 0x182132, gridColor: 0xd4a13e, accentColor: 0x38bdf8, weatherDefault: null,
  },
  arctic_outpost: {
    id: 'arctic_outpost', name: 'Arctic Frost Citadel', subtitle: 'Aurora sky & steel catwalks',
    skyTop: 0x04121c, skyBottom: 0x123244, skyHorizon: 0x2a6668, fogColor: 0x102836, fogDensity: 0.0042,
    groundColor: 0x2b3b48, gridColor: 0x7ef0a8, accentColor: 0x7ef0a8, weatherDefault: 'snow',
  },
  cosmic_rift: {
    id: 'cosmic_rift', name: 'Astral Containment Ring', subtitle: 'Brushed-gold spires & hard-light bridges',
    skyTop: 0x060b18, skyBottom: 0x11203d, skyHorizon: 0x2c4870, fogColor: 0x0b162b, fogDensity: 0.0036,
    groundColor: 0x17233a, gridColor: 0xf5c451, accentColor: 0x38bdf8, weatherDefault: null,
  },
  extraction_docks: {
    id: 'extraction_docks', name: 'Stormy Harbor Docks', subtitle: 'Searchlights, cargo cranes & rain',
    skyTop: 0x04070c, skyBottom: 0x131a24, skyHorizon: 0x263240, fogColor: 0x0c121a, fogDensity: 0.0062,
    groundColor: 0x191d24, gridColor: 0xffb03a, accentColor: 0x5fc9ff, weatherDefault: 'rain',
  },
};

/* ------------------------------------------------------------------ */
/* WEAPONS, ARMOR MODS & CRAFTING (Armory Loadout)                     */
/* ------------------------------------------------------------------ */

export const WEAPONS_CATALOG = {
  vx9_plasma: {
    id: 'vx9_plasma', slot: 'primary', name: 'VX-9 Plasma Rifle', rarity: 'legendary',
    damage: 84, fireRate: '620 RPM', accuracy: '78%', range: '120m', heatCap: 90, critMul: '1.8x',
    attachments: { sight: 'Holo-Grid', muzzle: 'Plasma Focus', mag: 'Overcharged Cell' },
    unlockAtLevel: 1, priceCredits: 0, bonus: { meleeDamageMul: 1.0, abilityDamageMul: 1.04 },
    desc: 'Standard-issue Aegis energy carbine tuned for sustained plasma bursts.',
  },
  volt_mk4: {
    id: 'volt_mk4', slot: 'primary', name: 'Volt Rifle Mk-IV', rarity: 'epic',
    damage: 76, fireRate: '720 RPM', accuracy: '84%', range: '110m', heatCap: 105, critMul: '1.7x',
    attachments: { sight: 'Reflex Dot', muzzle: 'Arc Stabilizer', mag: 'Capacitor Drum' },
    unlockAtLevel: 2, priceCredits: 320, bonus: { cooldownMul: 0.96 },
    desc: 'High-cycling coil rifle that feeds excess capacitor energy back into suit emitters.',
  },
  arc_blade_x1: {
    id: 'arc_blade_x1', slot: 'secondary', name: 'Arc-Blade X1', rarity: 'epic',
    damage: 112, fireRate: 'Melee', accuracy: '100%', range: '3.2m', heatCap: 100, critMul: '2.0x',
    attachments: { sight: 'Kinetic Edge', muzzle: 'Mono-Fillet', mag: 'Ion Hilt' },
    unlockAtLevel: 1, priceCredits: 0, bonus: { meleeDamageMul: 1.04 },
    desc: 'High-frequency plasma edge built for close-quarters parry and combo strikes.',
  },
  ion_cannon: {
    id: 'ion_cannon', slot: 'secondary', name: 'Ion Cannon', rarity: 'rare',
    damage: 130, fireRate: '180 RPM', accuracy: '72%', range: '95m', heatCap: 60, critMul: '1.9x',
    attachments: { sight: 'Thermal Scope', muzzle: 'Heavy Bore', mag: 'Cryo Cell' },
    unlockAtLevel: 3, priceCredits: 450, bonus: { abilityDamageMul: 1.06 },
    desc: 'Heavy sidearm launcher that punches through Null Breaker armor plating.',
  },
  phase_pistol: {
    id: 'phase_pistol', slot: 'secondary', name: 'Phase Pistol', rarity: 'rare',
    damage: 58, fireRate: '420 RPM', accuracy: '92%', range: '70m', heatCap: 80, critMul: '1.85x',
    attachments: { sight: 'Micro Holo', muzzle: 'Suppressor', mag: 'Light Mag' },
    unlockAtLevel: 1, priceCredits: 220, bonus: { moveSpeedMul: 1.03 },
    desc: 'Featherweight backup sidearm favored by recon and stealth operatives.',
  },
  emp_matrix: {
    id: 'emp_matrix', slot: 'gadget', name: 'EMP Matrix', rarity: 'rare',
    damage: 90, fireRate: 'Tactical', accuracy: '95%', range: '18m', heatCap: 100, critMul: '1.5x',
    attachments: { sight: 'Pulse Core', muzzle: 'Wide Emitter', mag: 'Dual Charge' },
    unlockAtLevel: 1, priceCredits: 0, bonus: { shieldBonus: 40 },
    desc: 'Tactical capacitor module that reinforces suit shields during overload.',
  },
  chrono_chestplate: {
    id: 'chrono_chestplate', slot: 'armor_mod', name: 'Chrono Chestplate', rarity: 'rare',
    damage: 0, fireRate: 'Passive', accuracy: '100%', range: 'Self', heatCap: 100, critMul: '1.0x',
    attachments: { sight: 'Weave Core', muzzle: 'Plate Sync', mag: 'Nano Mesh' },
    unlockAtLevel: 1, priceCredits: 0, bonus: { maxHpBonus: 80, armorBonus: 0.02 },
    desc: 'Reinforced kinetic chest weave calibrated for frontline survival.',
  },
  kinetic_greaves: {
    id: 'kinetic_greaves', slot: 'armor_mod', name: 'Kinetic Greaves', rarity: 'uncommon',
    damage: 0, fireRate: 'Passive', accuracy: '100%', range: 'Self', heatCap: 100, critMul: '1.0x',
    attachments: { sight: 'Gyro Strut', muzzle: 'Thruster Heel', mag: 'Shock Gel' },
    unlockAtLevel: 2, priceCredits: 280, bonus: { moveSpeedMul: 1.05, dodgeCooldownMul: 0.94 },
    desc: 'Servo-assisted greaves improving sprint cadence and dodge recovery.',
  },
};

export const ARMORY_CRAFT_RECIPES = {
  craft_volt_mk4: {
    id: 'craft_volt_mk4', itemId: 'volt_mk4', kind: 'weapon',
    name: 'Volt Rifle Mk-IV', creditsCost: 240, tokensCost: 1,
    desc: 'Forge a capacitor-tuned Volt Rifle using Credits and Vault Tokens.',
  },
  craft_ion_cannon: {
    id: 'craft_ion_cannon', itemId: 'ion_cannon', kind: 'weapon',
    name: 'Ion Cannon', creditsCost: 340, tokensCost: 1,
    desc: 'Assemble a heavy anti-armor Ion Cannon.',
  },
  craft_kinetic_greaves: {
    id: 'craft_kinetic_greaves', itemId: 'kinetic_greaves', kind: 'armor_mod',
    name: 'Kinetic Greaves', creditsCost: 200, tokensCost: 0,
    desc: 'Fabricate servo-assisted Kinetic Greaves.',
  },
};

/* ------------------------------------------------------------------ */
/* BATTLE PASS — SEASON 01: FORBIDDEN REALMS                           */
/* ------------------------------------------------------------------ */

export const BATTLE_PASS_S1 = {
  id: 's01_forbidden_realms',
  name: 'Season 01: Forbidden Realms',
  xpPerTier: 500,
  premiumPriceCredits: 1200,
  tiers: [
    { tier: 1,  free: { kind: 'credits', amount: 150, label: '150 Credits' }, premium: { kind: 'cosmetic', id: 'emote_salute', label: 'Apex Recon Salute' } },
    { tier: 2,  free: { kind: 'credits', amount: 200, label: '200 Credits' }, premium: { kind: 'tokens', amount: 2, label: '2 Vault Tokens' } },
    { tier: 3,  free: { kind: 'tokens', amount: 1, label: '1 Vault Token' },  premium: { kind: 'cosmetic', id: 'warden_pristine', label: 'Pristine Alloy Skin' } },
    { tier: 4,  free: { kind: 'credits', amount: 250, label: '250 Credits' }, premium: { kind: 'cosmetic', id: 'trophy_titan', label: 'Grimslate Holo-Trophy' } },
    { tier: 5,  free: { kind: 'weapon', id: 'phase_pistol', label: 'Phase Pistol' }, premium: { kind: 'cosmetic', id: 'bike_vector9', label: 'Vector-9 Hover-Bike' } },
    { tier: 6,  free: { kind: 'credits', amount: 300, label: '300 Credits' }, premium: { kind: 'cosmetic', id: 'bulwark_dress', label: 'Dress Colors Skin' } },
    { tier: 7,  free: { kind: 'tokens', amount: 2, label: '2 Vault Tokens' },  premium: { kind: 'cosmetic', id: 'voltgar_ascend', label: 'Ascendant Storm Skin' } },
    { tier: 8,  free: { kind: 'credits', amount: 400, label: '400 Credits' }, premium: { kind: 'cosmetic', id: 'warden_chronos', label: 'Chronos Vanguard Skin' } },
    { tier: 9,  free: { kind: 'tokens', amount: 3, label: '3 Vault Tokens' },  premium: { kind: 'cosmetic', id: 'whisper_null', label: 'Nullskin Suit' } },
    { tier: 10, free: { kind: 'credits', amount: 600, label: '600 Credits' }, premium: { kind: 'cosmetic', id: 'bike_neoshadow', label: 'Neo-Shadow Hover-Bike' } },
  ],
};

/* ------------------------------------------------------------------ */
/* DAILY MISSIONS & INTELLIGENCE QUIZZES                               */
/* ------------------------------------------------------------------ */

export const DAILY_MISSION_DEFS = [
  { id: 'daily_ops', title: 'Complete 1 Operation', metric: 'missions', target: 1, rewardXp: 180, rewardCredits: 150 },
  { id: 'daily_kills', title: 'Neutralise 15 Hostiles', metric: 'kills', target: 15, rewardXp: 220, rewardCredits: 180 },
  { id: 'daily_quiz', title: 'Solve 1 Intelligence Challenge', metric: 'quizzes', target: 1, rewardXp: 140, rewardCredits: 120 },
];

export const QUIZ_BANK = [
  {
    id: 'q_lore_1', category: 'Universe Lore', difficulty: 'Initiate',
    question: 'Which hero engineered a collapsed orbital scaffold into a kinetic battle suit?',
    options: ['Bulwark Seven', 'Vector Warden', 'Voltgar', 'Whisper'],
    correctIndex: 1,
    explanation: 'Dr. Kael Sunder (Vector Warden) repurposed an orbital scaffold into kinetic armor.',
  },
  {
    id: 'q_lore_2', category: 'Universe Lore', difficulty: 'Initiate',
    question: 'What is the discoverable weakness of the Vault Warden in The Forbidden Realm?',
    options: ['Ice Arrows', 'Sundered Seams', 'Sonic Grenades', 'Gravity Traps'],
    correctIndex: 1,
    explanation: 'Staggering the Vault Warden exposes its three emissive seams, stripping its armor.',
  },
  {
    id: 'q_sci_1', category: 'Science', difficulty: 'Adept',
    question: 'In orbital mechanics, what happens to an object’s orbital period if its semi-major axis increases?',
    options: ['It decreases', 'It stays constant', 'It increases', 'It drops to zero'],
    correctIndex: 2,
    explanation: 'By Kepler’s Third Law (T² ∝ a³), larger orbits have longer orbital periods.',
  },
  {
    id: 'q_tech_1', category: 'Technology', difficulty: 'Adept',
    question: 'Why must multiplayer damage and rewards be calculated on an authoritative server?',
    options: ['To reduce client FPS', 'To prevent client-side tampering and duplication', 'To skip encryption', 'To remove WebSockets'],
    correctIndex: 1,
    explanation: 'Client memory can be modified; only server-side validation enforces fair combat and economy.',
  },
  {
    id: 'q_logic_1', category: 'Logic & Riddles', difficulty: 'Warden',
    question: 'Three relay switches A, B, C control Seals 1, 2, 3 (one each). Exactly ONE statement is true: (1) A is Seal 1, (2) B is not Seal 1, (3) C is not Seal 3. Which switch is Seal 1?',
    options: ['Switch A', 'Switch B', 'Switch C', 'Impossible'],
    correctIndex: 1,
    explanation: 'Only A=3, B=1, C=2 makes exactly one statement true: (1) is false, (2) is false, and (3) is true. Therefore Switch B is Seal 1.',
  },
  {
    id: 'q_math_1', category: 'Mathematics', difficulty: 'Adept',
    question: 'A squad splits 1,200 Credits in a 3:2:1 ratio by contribution. How much does the top contributor receive?',
    options: ['400', '500', '600', '720'],
    correctIndex: 2,
    explanation: '3 + 2 + 1 = 6 parts. 1,200 / 6 = 200 per part, so 3 parts = 600 Credits.',
  },
  {
    id: 'q_sci_2', category: 'Science', difficulty: 'Initiate',
    question: 'Which particle carries a negative electric charge in an atom?',
    options: ['Proton', 'Neutron', 'Electron', 'Photon'],
    correctIndex: 2,
    explanation: 'Electrons carry a -1 elementary charge; protons are +1 and neutrons are neutral.',
  },
  {
    id: 'q_tech_2', category: 'Cybersecurity', difficulty: 'Adept',
    question: 'Why should session tokens be stored as cryptographic hashes (e.g. SHA-256) in the database?',
    options: ['To shorten SQL queries', 'So a leaked database cannot be used to hijack active sessions', 'To compress usernames', 'To bypass HTTPS'],
    correctIndex: 1,
    explanation: 'Storing only token hashes means read-only DB exposure does not reveal usable bearer tokens.',
  },
  {
    id: 'q_math_2', category: 'Mathematics', difficulty: 'Initiate',
    question: 'What is the next number in the resonance sequence: 2, 6, 12, 20, 30, ...?',
    options: ['36', '40', '42', '44'],
    correctIndex: 2,
    explanation: 'Differences increase by 2 each step (+4, +6, +8, +10, +12), so 30 + 12 = 42.',
  },
  {
    id: 'q_geo_1', category: 'Geography', difficulty: 'Initiate',
    question: 'Which atmospheric phenomenon produces the aurora borealis seen above Arctic Outposts?',
    options: ['Volcanic ash scattering', 'Solar wind particles colliding with Earth’s magnetosphere', 'Oceanic thermal vents', 'Lunar tidal reflection'],
    correctIndex: 1,
    explanation: 'Charged solar wind particles guided along geomagnetic field lines excite upper-atmosphere gases.',
  },
  {
    id: 'q_lore_3', category: 'Universe Lore', difficulty: 'Adept',
    question: 'Which hero can vanish using Smoke Veil and execute staggered foes with Nightfall?',
    options: ['Vector Warden', 'Bulwark Seven', 'Voltgar', 'Whisper'],
    correctIndex: 3,
    explanation: 'Whisper is the Shadow Assassin whose kit revolves around stealth and executing staggered enemies.',
  },
  {
    id: 'q_sci_3', category: 'Science', difficulty: 'Warden',
    question: 'If an object moves at a constant speed in a circular path, in which direction does its net acceleration point?',
    options: ['Forward tangent to the circle', 'Outward away from the center', 'Inward toward the center', 'Zero acceleration'],
    correctIndex: 2,
    explanation: 'Uniform circular motion requires centripetal acceleration directed inward toward the center of curvature.',
  },
];

/* ------------------------------------------------------------------ */
/* PROGRESSION                                                         */
/* ------------------------------------------------------------------ */

export const PROGRESSION = {
  // XP required to reach the next level from level L
  xpForLevel: (level) => Math.floor(150 + Math.pow(level, 1.55) * 90),
  maxLevel: 40,
  creditsPerXp: 0.4,
  achievements: {
    first_blood: { id: 'first_blood', name: 'First Blood', desc: 'Defeat your first Null hostile.', xp: 60 },
    pylon_sweep: { id: 'pylon_sweep', name: 'Signal Jammer', desc: 'Destroy every null relay pylon in one mission.', xp: 120 },
    titan_felled: { id: 'titan_felled', name: 'Titan Felled', desc: 'Defeat Grimslate, the Hollow Titan.', xp: 250 },
    no_down: { id: 'no_down', name: 'Unbroken Squad', desc: 'Complete a mission with no teammate going down.', xp: 160 },
    storm_kit: { id: 'storm_kit', name: 'Chain Reaction', desc: 'Hit 3+ enemies with a single Chain Arc.', xp: 90 },
    perfect_parry: { id: 'perfect_parry', name: 'Perfect Parry', desc: 'Parry 5 attacks in one mission.', xp: 90 },
    wave_5: { id: 'wave_5', name: 'Holding Pattern', desc: 'Reach wave 5 in the Endless Null trial.', xp: 180 },
  },
  cosmetics: {
    warden_pristine: { id: 'warden_pristine', name: 'Pristine Alloy', heroId: 'vector_warden', desc: 'Untarnished pre-lockout plating.', unlockAtLevel: 3 },
    warden_ion: { id: 'warden_ion', name: 'Ion Burn', heroId: 'vector_warden', desc: 'Titanium scorched blue by orbital reentry.', unlockAtLevel: 6 },
    bulwark_dress: { id: 'bulwark_dress', name: 'Dress Colors', heroId: 'bulwark_seven', desc: 'Ceremonial Linebreaker colors.', unlockAtLevel: 4 },
    bulwark_rust: { id: 'bulwark_rust', name: 'Siege Worn', heroId: 'bulwark_seven', desc: 'Thirty days in the breach.', unlockAtLevel: 8 },
    voltgar_ascend: { id: 'voltgar_ascend', name: 'Ascendant Storm', heroId: 'voltgar', unlockAtLevel: 7 },
    whisper_null: { id: 'whisper_null', name: 'Nullskin', heroId: 'whisper', unlockAtLevel: 9 },
  },
};

/* ------------------------------------------------------------------ */
/* WAVE / MISSION SPAWN TABLES                                         */
/* ------------------------------------------------------------------ */

export const WAVES = {
  // Each entry is one wave; each wave is a list of [enemyType, count] groups.
  ambush: [
    [['nulltrooper', 4]],
    [['nulltrooper', 5]],
    [['sentinel', 2], ['nulltrooper', 3]],
    [['heavy', 1], ['nulltrooper', 4]],
    [['skitter', 3], ['sentinel', 2]],
    [['phantom', 2], ['nulltrooper', 4]],
    [['heavy', 2], ['sentinel', 2], ['skitter', 2]],
    [['nulltrooper', 6], ['phantom', 2], ['sentinel', 3]],
    [['heavy', 2], ['skitter', 4], ['phantom', 2]],
    [['nulltrooper', 8], ['heavy', 3], ['sentinel', 4], ['skitter', 3]],
  ],
};

/** Interactable objective pylons in the arena. */
export const PYLONS = [
  { id: 'pylon_nw', x: -26, z: -26, hp: 700 },
  { id: 'pylon_ne', x: 26, z: -26, hp: 700 },
  { id: 'pylon_sw', x: -26, z: 26, hp: 700 },
  { id: 'pylon_se', x: 26, z: 26, hp: 700 },
];

/* ------------------------------------------------------------------ */
/* BATTLE ROYALE LOOT, COMPANION PET DRONES & REDEEM CODES             */
/* ------------------------------------------------------------------ */

export const COMBAT_LOOT_DEFS = {
  medkit: {
    id: 'medkit', name: 'Nano-Medkit', rarity: 'uncommon', color: 0x10b981,
    healHp: 350, healShield: 0, ultGain: 0, desc: 'Restores +350 HP immediately.',
  },
  shield_cell: {
    id: 'shield_cell', name: 'Quantum Shield Cell', rarity: 'rare', color: 0x00e5ff,
    healHp: 0, healShield: 260, ultGain: 10, desc: 'Restores +260 Armor Shield & +10% Ult.',
  },
  overdrive_core: {
    id: 'overdrive_core', name: 'Apex Supply Core', rarity: 'legendary', color: 0xf5c451,
    healHp: 220, healShield: 180, ultGain: 35, buffSec: 12,
    desc: 'Airdrop cache: +220 HP, +180 Shield, +35% Ult & 12s Overdrive.',
  },
};

export const COMPANION_PETS = {
  aegis_spark: {
    id: 'aegis_spark', name: 'Aegis Spark-01', rarity: 'common', color: 0x00e5ff,
    priceCredits: 0, unlockAtLevel: 1, role: 'Telemetry Scout Drone',
    desc: 'Standard orbital holo-drone synced to your suit emitter (cosmetic companion).',
  },
  emerald_wisp: {
    id: 'emerald_wisp', name: 'Sylph Bio-Drone', rarity: 'rare', color: 0x10b981,
    priceCredits: 280, unlockAtLevel: 2, role: 'Forbidden Realm Relay',
    desc: 'Bioluminescent hover-drone tuned for cipher harmonics (cosmetic companion).',
  },
  solar_kite: {
    id: 'solar_kite', name: 'Solaris Crest Drone', rarity: 'epic', color: 0xf5c451,
    priceCredits: 520, unlockAtLevel: 3, role: 'Aegis Wing Escort',
    desc: 'Brushed-gold hardlight wingman drone (cosmetic companion).',
  },
  void_watcher: {
    id: 'void_watcher', name: 'Void Watcher', rarity: 'mythic', color: 0x8b5cf6,
    priceCredits: 850, unlockAtLevel: 5, role: 'Rift Telemetry Probe',
    desc: 'Prismatic containment orb drifting beside Sovereign operators (cosmetic companion).',
  },
};

export const REDEEM_CODES_CATALOG = {
  HEROES2026: { code: 'HEROES2026', credits: 500, tokens: 0, petId: null, desc: 'Launch Welcome Supply Drop (+500 CR)' },
  SOVEREIGN100: { code: 'SOVEREIGN100', credits: 250, tokens: 100, petId: null, desc: 'Sovereign Tribute Bundle (+250 CR, +100 TKN)' },
  CYBERDRONE: { code: 'CYBERDRONE', credits: 150, tokens: 50, petId: 'emerald_wisp', desc: 'Companion Gift (+150 CR, +50 TKN, Sylph Bio-Drone)' },
};

/* ------------------------------------------------------------------ */
/* NETWORK PROTOCOL (documented contract, used by server + client)      */
/* ------------------------------------------------------------------ */

export const PROTOCOL = {
  version: 3,
  // client -> server
  C: {
    HELLO: 'hello', INPUT: 'input', ACTION: 'action', CHAT: 'chat',
    PICK_HERO: 'pick_hero', READY: 'ready', LOBBY_CREATE: 'lobby_create',
    LOBBY_JOIN: 'lobby_join', LOBBY_LEAVE: 'lobby_leave', LOBBY_START: 'lobby_start',
    MATCHMAKE: 'matchmake', CANCEL_MATCHMAKE: 'cancel_matchmake',
    PING: 'ping', RESPAWN_REQUEST: 'respawn_request', EMOTE: 'emote',
    SKILL_UNLOCK: 'skill_unlock', EQUIP_COSMETIC: 'equip_cosmetic',
  },
  // server -> client
  S: {
    WELCOME: 'welcome', LOBBY_STATE: 'lobby_state', MATCH_FOUND: 'match_found',
    SNAPSHOT: 'snapshot', EVENT: 'event', MISSION_STATE: 'mission_state',
    RESULT: 'result', ERROR: 'error', CHAT: 'chat', PONG: 'pong',
    PRESENCE: 'presence', CUTSCENE: 'cutscene', PROGRESSION: 'progression',
  },
};

export default {
  GAME, HEROES, HERO_LIST, ENEMY_TYPES, BOSS, MISSIONS, PROGRESSION, WAVES, PYLONS, PROTOCOL,
  COMBAT_LOOT_DEFS, COMPANION_PETS, REDEEM_CODES_CATALOG,
};
