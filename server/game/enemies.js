/**
 * INFINITE HEROES — Enemy AI + Boss AI
 * ------------------------------------
 * Runs only on the authoritative server. Behaviours:
 *  - melee_chase   : approach nearest hero, wind up, strike
 *  - heavy_slam    : slow approach, telegraphed AoE slam
 *  - ranged_kite   : hold preferred range, fire projectiles, back off when close
 *  - flyer_dive    : hover above, dive-bomb the target, retreat
 *  - ambusher      : circle at mid-range, close in for a burst when target is busy
 *
 * Squad coordination: enemies share a target-blacklist (avoid all focusing the
 * same hero when other heroes are available) and call for help when damaged.
 */

import { ENEMY_TYPES, BOSS } from '../../shared/content.js';
import { dist2D, moveEntity, normalize2D, makeRng } from '../../shared/world.js';
import { computeDamage } from './combat.js';

export class Enemy {
  constructor(id, typeId, x, z, opts = {}) {
    const def = ENEMY_TYPES[typeId];
    if (!def) throw new Error(`Unknown enemy type ${typeId}`);
    this.id = id;
    this.typeId = typeId;
    this.def = def;
    this.x = x; this.z = z;
    this.y = def.flying ? def.hoverHeight : 0;
    this.baseY = this.y;
    this.yaw = Math.PI;
    this.hp = def.maxHp * (opts.hpMul || 1);
    this.maxHp = this.hp;
    this.radius = def.radius;
    this.armor = def.armor || 0;
    this.alive = true;
    this.state = 'idle';        // idle | chase | windup | recover | staggered
    this.attackCd = Math.random() * def.attackCooldown;
    this.windupUntil = 0;
    this.staggeredUntil = 0;
    this.forcedTarget = null;
    this.targetId = null;
    this.lastDamageAt = 0;
    this.isBoss = false;
    this.opts = opts;
  }

  get isStaggered() { return this.staggeredUntil > 0; }
}

export class Boss {
  constructor(id, x, z, playerCount = 1) {
    this.id = id;
    this.def = BOSS;
    this.x = x; this.z = z; this.y = 0;
    this.yaw = 0;
    this.maxHp = Math.round(BOSS.maxHp * (1 + BOSS.hpPerExtraPlayer * Math.max(0, playerCount - 1)));
    this.hp = this.maxHp;
    this.radius = BOSS.radius;
    this.armor = BOSS.armor;
    this.alive = true;
    this.isBoss = true;
    this.phase = 1;
    this.phaseName = BOSS.phases[0].name;
    this.attackTimers = {};
    this.currentAttack = null;
    this.staggerMeter = 0;
    this.staggeredUntil = 0;
    this.state = 'idle';
    this.windupUntil = 0;
    this.moveTarget = null;
    this.targetId = null;
    this.rng = makeRng(9001);
  }

  get isStaggered() { return this.staggeredUntil > 0; }

  updatePhase(now) {
    const frac = this.hp / this.maxHp;
    let phase = 1;
    for (const p of BOSS.phases) if (frac <= p.atHpFrac) phase = Math.max(phase, p.id);
    // phase transitions trigger at 0.66 and 0.33
    if (frac <= 0.33) phase = 3;
    else if (frac <= 0.66) phase = 2;
    if (phase > this.phase) {
      this.phase = phase;
      this.phaseName = BOSS.phases[phase - 1].name;
      return true; // phase changed
    }
    return false;
  }

  get stats() {
    return BOSS.phases[this.phase - 1];
  }
}

/**
 * Tick all enemies. `room` provides players, emit, applyDamageToPlayer,
 * spawnEnemyProjectile, now, rng.
 */
export function updateEnemies(room, dt, now) {
  const alivePlayers = [...room.players.values()].filter((p) => p.state === 'alive' || p.state === 'downed');

  // Shared target history: prefer heroes that fewer enemies are already on
  const focusCount = new Map();
  for (const e of room.enemies.values()) {
    if (e.hp > 0 && e.targetId) focusCount.set(e.targetId, (focusCount.get(e.targetId) || 0) + 1);
  }

  for (const enemy of room.enemies.values()) {
    if (enemy.hp <= 0 || !enemy.alive) continue;

    if (enemy.staggeredUntil > now) {
      enemy.state = 'staggered';
      enemy.attackCd = Math.max(enemy.attackCd, 0.3);
      continue;
    }
    if (enemy.state === 'staggered') enemy.state = 'idle';

    // ---- Target selection ----
    let target = null;
    if (enemy.forcedTarget) {
      target = room.players.get(enemy.forcedTarget);
      if (!target || target.state !== 'alive') { target = null; enemy.forcedTarget = null; }
    }
    if (!target) {
      let best = null, bestScore = -Infinity;
      for (const p of alivePlayers) {
        if (p.state === 'alive' && p.buffs?.stealth && !p.buffs.stealth.broken) continue; // stealth hides
        const d = dist2D(enemy, p);
        const focus = focusCount.get(p.id) || 0;
        // Prefer close targets but penalise over-focus
        let score = -d - focus * 6;
        if (p.state === 'downed') score -= 40; // don't finish downed players unless nothing else
        if (score > bestScore) { bestScore = score; best = p; }
      }
      target = best;
    }
    if (!target) { enemy.state = 'idle'; continue; }
    enemy.targetId = target.id;

    const dist = dist2D(enemy, target);
    const def = enemy.def;
    enemy.attackCd -= dt;

    // ---- Behaviour ----
    switch (def.behavior) {
      case 'melee_chase': {
        if (dist > def.attackRange) {
          enemy.state = 'chase';
          const dir = normalize2D(target.x - enemy.x, target.z - enemy.z);
          const moved = moveEntity(enemy, dir.x * def.speed * dt, dir.z * def.speed * dt, dt);
          Object.assign(enemy, moved);
          enemy.yaw = Math.atan2(dir.x, dir.z);
        } else if (enemy.attackCd <= 0) {
          if (enemy.state !== 'windup') { enemy.state = 'windup'; enemy.windupUntil = now + def.windup * 1000; }
        }
        if (enemy.state === 'windup' && now >= enemy.windupUntil) {
          if (dist <= def.attackRange + 0.8) {
            room.applyDamageToPlayer(enemy, target, computeDamage(def.damage, { armor: target.stats.armor, damageReduction: target.damageReduction || 0 }), { source: 'enemy_melee' });
          }
          enemy.state = 'recover';
          enemy.attackCd = def.attackCooldown;
        }
        break;
      }
      case 'heavy_slam': {
        if (dist > def.attackRange) {
          enemy.state = 'chase';
          const dir = normalize2D(target.x - enemy.x, target.z - enemy.z);
          const moved = moveEntity(enemy, dir.x * def.speed * dt, dir.z * def.speed * dt, dt);
          Object.assign(enemy, moved);
          enemy.yaw = Math.atan2(dir.x, dir.z);
        } else if (enemy.attackCd <= 0 && enemy.state !== 'windup') {
          enemy.state = 'windup';
          enemy.windupUntil = now + def.windup * 1000;
          room.emit({ type: 'enemy_telegraph', id: enemy.id, x: enemy.x, z: enemy.z, radius: def.slamRadius, until: enemy.windupUntil, kind: 'circle' });
        }
        if (enemy.state === 'windup' && now >= enemy.windupUntil) {
          room.emit({ type: 'enemy_slam', id: enemy.id, x: enemy.x, z: enemy.z, radius: def.slamRadius });
          for (const p of alivePlayers) {
            if (p.state === 'alive' && dist2D(p, enemy) <= def.slamRadius) {
              room.applyDamageToPlayer(enemy, p, computeDamage(def.damage, { armor: p.stats.armor, damageReduction: p.damageReduction || 0 }), { source: 'heavy_slam', knockback: 8 });
            }
          }
          enemy.state = 'recover';
          enemy.attackCd = def.attackCooldown;
        }
        break;
      }
      case 'ranged_kite': {
        const preferred = def.preferredRange ?? 12;
        if (dist < preferred - 2) {
          // back off
          const dir = normalize2D(enemy.x - target.x, enemy.z - target.z);
          const moved = moveEntity(enemy, dir.x * def.speed * dt, dir.z * def.speed * dt, dt);
          Object.assign(enemy, moved);
          enemy.yaw = Math.atan2(-dir.x, -dir.z);
        } else if (dist > def.attackRange) {
          const dir = normalize2D(target.x - enemy.x, target.z - enemy.z);
          const moved = moveEntity(enemy, dir.x * def.speed * dt, dir.z * def.speed * dt, dt);
          Object.assign(enemy, moved);
          enemy.yaw = Math.atan2(dir.x, dir.z);
        } else if (enemy.attackCd <= 0 && enemy.state !== 'windup') {
          enemy.state = 'windup';
          enemy.windupUntil = now + def.windup * 1000;
        }
        if (enemy.state === 'windup' && now >= enemy.windupUntil) {
          const dir = normalize2D(target.x - enemy.x, target.z - enemy.z);
          enemy.yaw = Math.atan2(dir.x, dir.z);
          room.spawnEnemyProjectile(enemy, {
            vx: dir.x * def.projectileSpeed, vz: dir.z * def.projectileSpeed,
            damage: def.damage, range: def.attackRange + 4,
          });
          enemy.state = 'recover';
          enemy.attackCd = def.attackCooldown;
        }
        break;
      }
      case 'flyer_dive': {
        // hover, then dive
        const hover = def.hoverHeight;
        if (dist > def.attackRange && enemy.attackCd > 0) {
          enemy.state = 'chase';
          enemy.y = enemy.baseY + Math.sin(now / 300) * 0.4;
          const dir = normalize2D(target.x - enemy.x, target.z - enemy.z);
          const moved = moveEntity(enemy, dir.x * def.speed * dt, dir.z * def.speed * dt, dt);
          Object.assign(enemy, { x: moved.x, z: moved.z });
          enemy.y = Math.max(hover, moved.y);
          enemy.yaw = Math.atan2(dir.x, dir.z);
        } else if (enemy.attackCd <= 0 && enemy.state !== 'windup') {
          enemy.state = 'windup';
          enemy.windupUntil = now + def.windup * 1000;
        }
        if (enemy.state === 'windup' && now >= enemy.windupUntil) {
          // dive
          enemy.y = 0.8;
          if (dist <= def.attackRange + 1.2) {
            room.applyDamageToPlayer(enemy, target, computeDamage(def.damage, { armor: target.stats.armor }), { source: 'flyer_dive' });
          }
          room.schedule(500, () => { if (enemy.hp > 0) enemy.y = enemy.baseY; });
          enemy.state = 'recover';
          enemy.attackCd = def.attackCooldown;
        }
        break;
      }
      case 'ambusher': {
        const ideal = 7;
        if (enemy.attackCd > 0.6) {
          // circle the target
          const dir = normalize2D(target.x - enemy.x, target.z - enemy.z);
          const perp = { x: -dir.z, z: dir.x };
          const sign = (enemy.id.charCodeAt(enemy.id.length - 1) % 2 === 0) ? 1 : -1;
          const move = normalize2D(dir.x * (dist > ideal ? 1 : -0.5) + perp.x * sign * 0.9,
            dir.z * (dist > ideal ? 1 : -0.5) + perp.z * sign * 0.9);
          const moved = moveEntity(enemy, move.x * def.speed * dt, move.z * def.speed * dt, dt);
          Object.assign(enemy, moved);
          enemy.stealthed = true;
          enemy.yaw = Math.atan2(dir.x, dir.z);
        } else if (dist <= def.attackRange && enemy.state !== 'windup') {
          enemy.stealthed = false;
          enemy.state = 'windup';
          enemy.windupUntil = now + def.windup * 1000;
        }
        if (enemy.state === 'windup' && now >= enemy.windupUntil) {
          if (dist <= def.attackRange + 0.8) {
            room.applyDamageToPlayer(enemy, target, computeDamage(def.damage, { armor: target.stats.armor }), { source: 'phantom_strike' });
          }
          enemy.state = 'recover';
          enemy.attackCd = def.attackCooldown;
        }
        break;
      }
      default: break;
    }
  }
}

/**
 * Boss AI. Multi-phase, telegraphed attacks, stagger on weak-point damage,
 * minion summons, and boss-barrage coordination in later phases.
 */
export function updateBoss(room, dt, now) {
  const boss = room.boss;
  if (!boss || !boss.alive || boss.hp <= 0) return;

  if (boss.updatePhase(now)) {
    room.emit({
      type: 'boss_phase', id: boss.id, phase: boss.phase, name: boss.phaseName,
      x: boss.x, z: boss.z, hpFrac: boss.hp / boss.maxHp,
    });
  }

  if (boss.staggeredUntil > now) {
    boss.state = 'staggered';
    return;
  }
  if (boss.state === 'staggered') boss.state = 'idle';

  const alivePlayers = [...room.players.values()].filter((p) => p.state === 'alive');
  if (!alivePlayers.length) return;

  // Target: closest alive hero (boss is not a swarm — it commits)
  let target = alivePlayers[0], bestD = Infinity;
  for (const p of alivePlayers) {
    const d = dist2D(boss, p);
    if (d < bestD) { bestD = d; target = p; }
  }
  boss.targetId = target.id;

  // Evaluate attacks on cooldown
  if (!boss.currentAttack) {
    const phaseStats = boss.stats;
    const available = Object.values(BOSS.attacks).filter((atk) => {
      if (atk.phaseMin && boss.phase < atk.phaseMin) return false;
      const timer = boss.attackTimers[atk.id] || 0;
      return now >= timer;
    });
    if (available.length) {
      // Choose based on distance preference + slight randomness
      let pick;
      const rand = boss.rng();
      if (bestD > 12 && available.some((a) => a.id === 'sweepBeam')) {
        pick = available.find((a) => a.id === 'sweepBeam');
      } else if (rand < 0.35 && available.some((a) => a.id === 'addSummon')) {
        pick = available.find((a) => a.id === 'addSummon');
      } else if (bestD < 10) {
        pick = available.find((a) => a.id === 'groundSlam') || available[0];
      } else {
        pick = available[Math.floor(rand * available.length)];
      }
      // Shift attack rate with phase
      const cd = pick.cooldown / phaseStats.attackRateMul;
      boss.attackTimers[pick.id] = now + cd * 1000;
      boss.currentAttack = { ...pick, executeAt: now + pick.windup * 1000 };
      executeBossAttackTelegraph(room, boss, boss.currentAttack, target, now);
    }
  }

  if (boss.currentAttack && now >= boss.currentAttack.executeAt) {
    const atk = boss.currentAttack;
    boss.currentAttack = null;
    const dmgMul = 1 + (boss.phase - 1) * 0.15;
    switch (atk.id) {
      case 'groundSlam': {
        room.emit({ type: 'boss_slam', x: boss.x, z: boss.z, radius: atk.radius, color: 0xff6b3d });
        for (const p of alivePlayers) {
          if (dist2D(p, boss) <= atk.radius) {
            room.applyDamageToPlayer(boss, p, computeDamage(atk.damage * dmgMul, { armor: p.stats.armor, damageReduction: p.damageReduction || 0 }), { source: 'boss_slam', knockback: 10 });
          }
        }
        break;
      }
      case 'sweepBeam': {
        const dir = normalize2D(target.x - boss.x, target.z - boss.z);
        boss.yaw = Math.atan2(dir.x, dir.z);
        room.emit({ type: 'boss_beam', x: boss.x, z: boss.z, yaw: boss.yaw, range: atk.range, width: atk.width });
        for (const p of alivePlayers) {
          // line test
          const dx = p.x - boss.x, dz = p.z - boss.z;
          const proj = dx * Math.sin(boss.yaw) + dz * Math.cos(boss.yaw);
          if (proj < 0 || proj > atk.range) continue;
          const perp = Math.abs(dx * Math.cos(boss.yaw) - dz * Math.sin(boss.yaw));
          if (perp <= atk.width / 2 + 0.6) {
            room.applyDamageToPlayer(boss, p, computeDamage(atk.damage * dmgMul, { armor: p.stats.armor }), { source: 'boss_beam' });
          }
        }
        break;
      }
      case 'addSummon': {
        room.emit({ type: 'boss_summon', x: boss.x, z: boss.z });
        for (let i = 0; i < atk.count; i++) {
          const angle = (i / atk.count) * Math.PI * 2;
          const type = atk.types[i % atk.types.length];
          room.spawnEnemyAt(type, boss.x + Math.cos(angle) * 6, boss.z + Math.sin(angle) * 6);
        }
        break;
      }
      case 'shockRing': {
        room.emit({ type: 'boss_ring', x: boss.x, z: boss.z, radius: atk.radius, speed: atk.ringSpeed, color: 0x8e6bff });
        // Ring expands: damage applied at radius reach
        room.schedule(Math.min(1200, (atk.radius / atk.ringSpeed) * 1000), () => {
          for (const p of [...room.players.values()].filter((x) => x.state === 'alive')) {
            if (dist2D(p, boss) <= atk.radius) {
              room.applyDamageToPlayer(boss, p, computeDamage(atk.damage * dmgMul, { armor: p.stats.armor }), { source: 'boss_ring' });
            }
          }
        });
        break;
      }
      case 'coreBurst': {
        room.emit({ type: 'boss_core', x: boss.x, z: boss.z, radius: atk.radius });
        for (const p of alivePlayers) {
          if (dist2D(p, boss) <= atk.radius) {
            room.applyDamageToPlayer(boss, p, computeDamage(atk.damage * dmgMul, { armor: p.stats.armor }), { source: 'boss_core' });
          }
        }
        break;
      }
    }
  }

  // Movement toward target when idle
  if (!boss.currentAttack && bestD > 5) {
    const dir = normalize2D(target.x - boss.x, target.z - boss.z);
    const speed = BOSS.speed * boss.stats.moveMul;
    const moved = moveEntity(boss, dir.x * speed * dt, dir.z * speed * dt, dt);
    Object.assign(boss, { x: moved.x, z: moved.z, y: moved.y });
    boss.yaw = Math.atan2(dir.x, dir.z);
  }
}

function executeBossAttackTelegraph(room, boss, atk, target, now) {
  switch (atk.telegraph) {
    case 'circle':
      room.emit({ type: 'enemy_telegraph', id: 'boss', x: boss.x, z: boss.z, radius: atk.radius || 8, until: atk.executeAt, kind: 'circle', color: 0xff6b3d });
      break;
    case 'line':
      room.emit({ type: 'enemy_telegraph', id: 'boss', x: boss.x, z: boss.z, yaw: Math.atan2(target.x - boss.x, target.z - boss.z), range: atk.range || 20, width: atk.width || 5, until: atk.executeAt, kind: 'line', color: 0xff6b3d });
      break;
    default:
      room.emit({ type: 'boss_charge', name: atk.name, until: atk.executeAt });
  }
}

export default { Enemy, Boss, updateEnemies, updateBoss };
