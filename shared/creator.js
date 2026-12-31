/**
 * INFINITE HEROES — Sandboxed Creator Studio Schema & Validator
 * -------------------------------------------------------------
 * User-created puzzle rooms & arenas are strictly declarative JSON.
 * No executable code, scripts, or arbitrary URLs are ever permitted.
 * Both the browser Creator Studio and the authoritative server run
 * validateCustomMap() before saving, playtesting, or publishing.
 */

export const CREATOR_PALETTE = {
  kinetic_platform: { id: 'kinetic_platform', category: 'Platforms', name: 'Kinetic Platform', w: 6, d: 6, h: 0.6, walkable: true },
  cover_block:      { id: 'cover_block',      category: 'Platforms', name: 'Cover Barrier',    w: 4, d: 2, h: 2.6, walkable: false },
  pillar:           { id: 'pillar',           category: 'Platforms', name: 'Runic Pillar',     w: 2.4, d: 2.4, h: 7, walkable: false },
  cipher_obelisk:   { id: 'cipher_obelisk',   category: 'Puzzles',   name: 'Cipher Obelisk',   w: 2, d: 2, h: 4.5, walkable: false, interactive: true },
  pressure_plate:   { id: 'pressure_plate',   category: 'Triggers',  name: 'Pressure Plate',   w: 3, d: 3, h: 0.25, walkable: true, trigger: true },
  energy_lift:      { id: 'energy_lift',      category: 'Puzzles',   name: 'Energy Lift',      w: 3, d: 3, h: 0.4, walkable: true },
  laser_grid:       { id: 'laser_grid',       category: 'Hazards',   name: 'Laser Gate',       w: 6, d: 0.6, h: 3.5, walkable: false, hazard: true },
  vault_door:       { id: 'vault_door',       category: 'Triggers',  name: 'Vault Door',       w: 6, d: 1.2, h: 4.2, walkable: false },
  enemy_spawner:    { id: 'enemy_spawner',    category: 'Spawners',  name: 'Hostile Spawner',  w: 2.5, d: 2.5, h: 0.3, walkable: true },
  reward_spawner:   { id: 'reward_spawner',   category: 'Spawners',  name: 'Reward Vault',     w: 2.5, d: 2.5, h: 0.5, walkable: true },
};

export const CREATOR_BIOMES = ['forbidden_ruins', 'neo_metropolis', 'arctic_outpost', 'cosmic_rift', 'extraction_docks'];
export const CREATOR_ACTIONS = ['activate_laser', 'deactivate_laser', 'open_door', 'spawn_reward', 'spawn_wave'];

export const CREATOR_LIMITS = {
  maxObjects: 64,
  maxLinks: 24,
  boundXZ: 44,
  maxTitle: 48,
  maxDesc: 240,
};

export function validateCustomMap(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['Map payload must be an object.'], normalized: null };
  }

  const title = String(raw.title || '').trim().slice(0, CREATOR_LIMITS.maxTitle);
  if (title.length < 3) errors.push('Title must be at least 3 characters.');

  const description = String(raw.description || '').trim().slice(0, CREATOR_LIMITS.maxDesc);
  const biome = CREATOR_BIOMES.includes(raw.biome) ? raw.biome : 'forbidden_ruins';

  const rawObjects = Array.isArray(raw.objects) ? raw.objects : [];
  if (rawObjects.length === 0) errors.push('Place at least 1 object in the arena.');
  if (rawObjects.length > CREATOR_LIMITS.maxObjects) {
    errors.push(`Maximum ${CREATOR_LIMITS.maxObjects} objects allowed (got ${rawObjects.length}).`);
  }

  const objects = [];
  const ids = new Set();
  for (let i = 0; i < Math.min(rawObjects.length, CREATOR_LIMITS.maxObjects); i++) {
    const o = rawObjects[i];
    if (!o || typeof o !== 'object') { errors.push(`Object #${i + 1} is invalid.`); continue; }
    const def = CREATOR_PALETTE[o.type];
    if (!def) { errors.push(`Unknown object type "${String(o.type)}".`); continue; }

    const id = String(o.id || `obj_${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || `obj_${i + 1}`;
    if (ids.has(id)) { errors.push(`Duplicate object ID "${id}".`); continue; }
    ids.add(id);

    const x = Number(o.x), y = Number(o.y ?? 0), z = Number(o.z), rotY = Number(o.rotY ?? 0);
    if (![x, y, z, rotY].every(Number.isFinite)) { errors.push(`Object "${id}" has non-finite coordinates.`); continue; }
    if (Math.abs(x) > CREATOR_LIMITS.boundXZ || Math.abs(z) > CREATOR_LIMITS.boundXZ) {
      errors.push(`Object "${id}" is outside arena bounds (±${CREATOR_LIMITS.boundXZ}m).`);
      continue;
    }
    if (y < 0 || y > 16) { errors.push(`Object "${id}" elevation must be 0..16m.`); continue; }

    objects.push({
      id,
      type: def.id,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100,
      rotY: Math.round(rotY * 1000) / 1000,
      active: o.active !== false,
    });
  }

  const rawLinks = Array.isArray(raw.links) ? raw.links : [];
  if (rawLinks.length > CREATOR_LIMITS.maxLinks) {
    errors.push(`Maximum ${CREATOR_LIMITS.maxLinks} logic nodes allowed.`);
  }
  const links = [];
  for (let i = 0; i < Math.min(rawLinks.length, CREATOR_LIMITS.maxLinks); i++) {
    const l = rawLinks[i];
    if (!l || typeof l !== 'object') continue;
    const triggerId = String(l.triggerId || '');
    const targetId = String(l.targetId || '');
    const action = CREATOR_ACTIONS.includes(l.action) ? l.action : null;
    const delaySec = Math.max(0, Math.min(30, Number(l.delaySec ?? 0) || 0));
    if (!ids.has(triggerId)) { errors.push(`Logic link #${i + 1} references missing trigger "${triggerId}".`); continue; }
    if (!ids.has(targetId)) { errors.push(`Logic link #${i + 1} references missing target "${targetId}".`); continue; }
    if (!action) { errors.push(`Logic link #${i + 1} has invalid action.`); continue; }
    links.push({ triggerId, targetId, action, delaySec: Math.round(delaySec * 10) / 10 });
  }

  const hasGoal = objects.some((o) =>
    o.type === 'cipher_obelisk' || o.type === 'enemy_spawner' || o.type === 'reward_spawner');
  if (!hasGoal) {
    errors.push('Add at least one Cipher Obelisk, Hostile Spawner, or Reward Vault for a valid playtest.');
  }

  return {
    ok: errors.length === 0,
    errors,
    normalized: {
      title,
      description,
      biome,
      objects,
      links,
      memoryCost: objects.length * 650 + links.length * 400,
    },
  };
}
