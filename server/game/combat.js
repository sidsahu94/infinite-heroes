/**
 * INFINITE HEROES — Authoritative Combat Resolution
 * -------------------------------------------------
 * Every damage number in the game is computed HERE, on the server. Clients
 * send intent ("action: light attack") and the server decides if the action is
 * legal (cooldown, state, range) and what it hits. Clients never send damage.
 */

import { HEROES, ENEMY_TYPES, BOSS } from '../../shared/content.js';
import { dist2D } from '../../shared/world.js';

/* ------------------------------------------------------------------ */
/* HERO STAT COMPUTATION (base + skill tree)                           */
/* ------------------------------------------------------------------ */

export function computeHeroStats(heroId, unlockedSkills = []) {
  const hero = HEROES[heroId];
  if (!hero) throw new Error(`Unknown hero ${heroId}`);
  const s = { ...hero.base };
  const abilities = {};
  for (const [slot, ab] of Object.entries(hero.abilities)) abilities[slot] = { ...ab, cooldown: ab.cooldown };

  for (const skillId of unlockedSkills) {
    const node = hero.skillTree[skillId];
    if (!node) continue;
    const e = node.effect;
    if (e.maxHpBonus) s.maxHp += e.maxHpBonus;
    if (e.shieldBonus) s.maxShield += e.shieldBonus;
    if (e.shieldRegenBonus) s.shieldRegen += e.shieldRegenBonus;
    if (e.armorBonus) s.armor = Math.min(0.6, s.armor + e.armorBonus);
    if (e.moveSpeedMul) s.moveSpeed *= e.moveSpeedMul;
    if (e.abilityDamageMul) s.abilityDamageMul = (s.abilityDamageMul || 1) * e.abilityDamageMul;
    if (e.meleeDamageMul) s.meleeDamageMul = (s.meleeDamageMul || 1) * e.meleeDamageMul;
    if (e.critMultiplierBonus) s.critMultiplier = (s.critMultiplier || 1.6) + e.critMultiplierBonus;
    if (e.cooldownMul) {
      for (const slot2 of Object.keys(abilities)) abilities[slot2].cooldown *= e.cooldownMul;
    }
    if (e.dodgeCooldownMul) s.dodgeCooldownMul = (s.dodgeCooldownMul || 1) * e.dodgeCooldownMul;
  }
  return { base: s, abilities };
}

/* ------------------------------------------------------------------ */
/* DAMAGE PIPELINE                                                     */
/* ------------------------------------------------------------------ */

/**
 * Compute final damage.
 * @param raw      base damage
 * @param opts     { armor, damageReduction, crit, critMultiplier, weakPointMul }
 */
export function computeDamage(raw, opts = {}) {
  let dmg = raw;
  if (opts.crit) dmg *= opts.critMultiplier ?? 1.6;
  if (opts.weakPointMul) dmg *= opts.weakPointMul;
  const armor = Math.max(0, Math.min(0.85, opts.armor ?? 0));
  dmg *= 1 - armor;
  const dr = Math.max(0, Math.min(0.9, opts.damageReduction ?? 0));
  dmg *= 1 - dr;
  return Math.max(1, Math.round(dmg));
}

/** Angle in radians between an entity facing (yaw) and a direction. */
export function angleTo(fx, fz, tx, tz) {
  const a = Math.atan2(tx - fx, tz - fz);
  return { angle: a, dx: tx - fx, dz: tz - fz };
}

/** Returns true if target is within a cone of `halfAngle` radians in front of the attacker. */
export function inCone(attacker, target, range, halfAngle) {
  const { dx, dz } = { dx: target.x - attacker.x, dz: target.z - attacker.z };
  const dist = Math.hypot(dx, dz);
  if (dist > range) return false;
  if (dist < 0.001) return true;
  const targetAngle = Math.atan2(dx, dz);
  let diff = targetAngle - attacker.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= halfAngle;
}

/* ------------------------------------------------------------------ */
/* ABILITY RESOLUTION                                                  */
/* ------------------------------------------------------------------ */

/**
 * Execute an ability. Mutates the room. Returns an event describing the cast
 * (broadcast to clients) or null if it could not be executed.
 *
 * The room object must expose: players, enemies, boss, zones, barriers,
 * projectiles, schedule(ms, fn), rollDamage(), emit(event), spawnProjectile().
 */
export function castAbility(room, player, slot) {
  const ability = player.abilities[slot];
  if (!ability) return null;
  const cd = player.cooldowns[slot] || 0;
  if (cd > 0) return null;

  const stats = player.stats;
  const abilityMul = stats.abilityDamageMul || 1;

  const event = {
    type: 'ability_cast',
    playerId: player.id,
    slot,
    abilityId: ability.id,
    name: ability.name,
    x: player.x, y: player.y, z: player.z, yaw: player.yaw,
    color: player.heroColors?.glow ?? 0xffffff,
  };

  switch (ability.type) {
    case 'dash_strike': {
      const dir = { x: Math.sin(player.yaw), z: Math.cos(player.yaw) };
      room.scheduleDash(player, dir, ability.dashSpeed, ability.range);
      // Damage along path is applied by the room's dash resolution
      player.pendingDashDamage = {
        damage: computeDamage(ability.damage * abilityMul, { armor: 0 }),
        radius: 2.2, hit: new Set(),
      };
      room.onDashComplete = () => { player.pendingDashDamage = null; };
      break;
    }
    case 'shield_bubble': {
      room.barriers.push({
        id: room.nextId('barrier'),
        ownerId: player.id,
        x: player.x, y: player.y, z: player.z,
        radius: 4.2,
        hp: ability.shieldAbsorb,
        maxHp: ability.shieldAbsorb,
        until: room.now + ability.duration * 1000,
      });
      break;
    }
    case 'projectile_volley': {
      for (let i = 0; i < ability.projectiles; i++) {
        room.spawnHomingProjectile(player, {
          damage: ability.damage * abilityMul,
          speed: ability.speed,
          range: ability.range,
          spreadIndex: i,
          volleySize: ability.projectiles,
          color: player.heroColors?.glow ?? 0x7fe8ff,
        });
      }
      break;
    }
    case 'projectile_bounce': {
      room.spawnBouncingProjectile(player, {
        damage: ability.damage * abilityMul,
        speed: ability.speed,
        range: ability.range,
        bounces: ability.bounces,
        color: player.heroColors?.glow ?? 0xffd166,
      });
      break;
    }
    case 'taunt_guard': {
      player.buffs.tauntGuard = { until: room.now + ability.duration * 1000, dr: ability.damageReduction, radius: ability.tauntRadius };
      for (const e of room.enemies.values()) {
        if (e.hp > 0 && dist2D(e, player) <= ability.tauntRadius) e.forcedTarget = player.id;
      }
      break;
    }
    case 'charge': {
      const dir = { x: Math.sin(player.yaw), z: Math.cos(player.yaw) };
      room.scheduleDash(player, dir, 22, ability.range, () => {
        // Damage everything in a radius at the end of the charge
        const dmg = computeDamage(ability.damage * abilityMul, { armor: 0 });
        room.damageArea(player, player.x, player.z, 4.5, dmg, { knockback: ability.knockback, source: ability.id });
      });
      break;
    }
    case 'chain_lightning': {
      const targets = room.enemiesInRadius(player.x, player.z, ability.range).filter((e) => e.hp > 0);
      if (!targets.length) { room.emit({ ...event, fizzled: true }); return event; }
      // pick closest
      targets.sort((a, b) => dist2D(a, player) - dist2D(b, player));
      let current = targets[0];
      const hit = new Set();
      let dmg = ability.damage * abilityMul;
      const chain = [{ x: player.x, z: player.z }, { x: current.x, z: current.z }];
      for (let i = 0; i <= ability.chains && current; i++) {
        if (hit.has(current.id)) break;
        hit.add(current.id);
        room.applyDamage(player, current, computeDamage(dmg, { armor: current.armor }), { source: 'chain_arc' });
        chain.push({ x: current.x, z: current.z });
        dmg *= 0.85;
        const next = room.enemiesInRadius(current.x, current.z, ability.chainRange)
          .filter((e) => e.hp > 0 && !hit.has(e.id))
          .sort((a, b) => dist2D(a, current) - dist2D(b, current))[0];
        current = next;
      }
      player.stats.chainArcMaxHits = Math.max(player.stats.chainArcMaxHits || 0, hit.size);
      event.chain = chain;
      break;
    }
    case 'teleport_strike': {
      const dir = { x: Math.sin(player.yaw), z: Math.cos(player.yaw) };
      const target = room.findTeleportDestination(player, dir, ability.range);
      event.from = { x: player.x, z: player.z };
      player.x = target.x; player.z = target.z;
      event.to = { x: player.x, z: player.z };
      const dmg = computeDamage(ability.damage * abilityMul, { armor: 0, crit: true, critMultiplier: player.stats.critMultiplier || 1.6 });
      room.damageArea(player, player.x, player.z, ability.radius, dmg, { source: ability.id });
      break;
    }
    case 'zone_dot': {
      room.zones.push({
        id: room.nextId('zone'), ownerId: player.id, type: 'static',
        x: player.x, y: player.y, z: player.z, radius: ability.radius,
        dps: ability.damagePerSecond * abilityMul, slow: 0.45,
        until: room.now + ability.duration * 1000, lastTick: 0,
      });
      break;
    }
    case 'stealth': {
      player.buffs.stealth = { until: room.now + ability.duration * 1000, speedMul: ability.speedBonus, critReady: true };
      break;
    }
    case 'cone_burst': {
      const dmg = computeDamage(ability.damage * abilityMul, { armor: 0 });
      room.damageCone(player, ability.radius, Math.PI * 0.55, dmg, { source: ability.id });
      break;
    }
    case 'beam_line': {
      // Sustained beam resolved as an immediate line strike with damage falloff
      const dmg = computeDamage(ability.damage * abilityMul, { armor: 0 });
      const hits = room.damageLine(player, ability.range, ability.width, dmg, { source: ability.id });
      event.line = { x: player.x, z: player.z, yaw: player.yaw, range: ability.range, width: ability.width, hits: hits.length };
      break;
    }
    case 'shockwave': {
      const dmg = computeDamage(ability.damage * abilityMul, { armor: 0 });
      room.damageArea(player, player.x, player.z, ability.radius, dmg, { knockback: 12, stagger: ability.stagger, source: ability.id });
      event.radius = ability.radius;
      break;
    }
    case 'lightning_storm': {
      for (let i = 0; i < ability.strikes; i++) {
        room.schedule(i * 320, () => {
          if (player.state !== 'alive') return;
          const targets = room.enemiesInRadius(player.x, player.z, ability.radius);
          const pick = targets.length ? targets[Math.floor(room.rng() * targets.length)] : { x: player.x, z: player.z };
          room.emit({ type: 'lightning_strike', x: pick.x, z: pick.z, color: player.heroColors?.glow ?? 0x66fcf1 });
          const dmg = computeDamage(ability.damage * abilityMul, { armor: 0 });
          room.damageArea(player, pick.x, pick.z, 4, dmg, { source: 'skyfall' });
        });
      }
      break;
    }
    case 'execute': {
      const targets = room.enemiesInRadius(player.x, player.z, ability.radius).filter((e) => e.hp > 0);
      if (!targets.length) { room.emit({ ...event, fizzled: true }); return event; }
      targets.sort((a, b) => dist2D(a, player) - dist2D(b, player));
      const t = targets[0];
      const staggered = t.staggeredUntil && t.staggeredUntil > room.now;
      const dmg = computeDamage(ability.damage * abilityMul, {
        armor: t.armor, crit: staggered, critMultiplier: 1.8,
      });
      room.applyDamage(player, t, dmg, { source: 'nightfall', finisher: true });
      event.target = { x: t.x, z: t.z };
      break;
    }
    default:
      return null;
  }

  // Ultimates use a fixed post-cast lockout (they are gated by the meter, not a short CD)
  player.cooldowns[slot] = slot === 'ultimate' ? 2.0 : ability.cooldown;
  player.stats.abilitiesUsed = (player.stats.abilitiesUsed || 0) + 1;
  room.emit(event);
  return event;
}

/** Melee attack resolution (light or heavy). */
export function resolveMelee(room, player, kind) {
  const stats = player.stats;
  const cooldownKey = kind === 'heavy' ? 'heavyCd' : 'lightCd';
  if (player.cooldowns[cooldownKey] > 0) return null;
  if (player.state !== 'alive') return null;

  const rate = kind === 'heavy' ? stats.heavyRate : stats.lightRate;
  player.cooldowns[cooldownKey] = rate;

  const baseDamage = kind === 'heavy' ? stats.heavyDamage : stats.lightDamage;
  const meleeMul = stats.meleeDamageMul || 1;
  const isCrit = Math.random() < (kind === 'heavy' ? 0.2 : 0.1);
  const dmg = computeDamage(baseDamage * meleeMul, {
    armor: 0, crit: isCrit, critMultiplier: stats.critMultiplier || 1.6,
  });

  const range = stats.meleeRange + (kind === 'heavy' ? 0.6 : 0);
  const halfAngle = kind === 'heavy' ? Math.PI * 0.45 : Math.PI * 0.32;
  const hits = room.damageCone(player, range, halfAngle, dmg, {
    source: kind, knockback: kind === 'heavy' ? 6 : 2,
  });

  const ev = {
    type: 'attack', playerId: player.id, kind,
    x: player.x, y: player.y, z: player.z, yaw: player.yaw,
    hits: hits.length, crit: isCrit,
  };
  room.emit(ev);
  player.stats.attacks = (player.stats.attacks || 0) + 1;
  return ev;
}

export default { computeHeroStats, computeDamage, inCone, castAbility, resolveMelee };
