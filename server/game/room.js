/**
 * INFINITE HEROES — Authoritative Game Room (mission simulation)
 * --------------------------------------------------------------
 * One Room == one mission instance (lobby → mission → results).
 *
 * The room owns the entire simulation at a fixed 20 Hz tick. It:
 *  - validates player movement (speed clamping, collision, arena bounds)
 *  - validates ability casts and melee (server-authoritative cooldowns/hits)
 *  - runs enemy + boss AI
 *  - tracks mission objectives
 *  - produces network snapshots and combat events
 *  - computes final XP/rewards and hands them to the Accounts service
 *
 * Clients send INPUT (move/jump/dodge intents) and ACTION (attack/ability)
 * messages with optional client sequence numbers. They never send damage.
 */

import { GAME, HEROES, ENEMY_TYPES, BOSS, MISSIONS, PYLONS, WAVES, COMBAT_LOOT_DEFS } from '../../shared/content.js';
import {
  moveEntity, dist2D, normalize2D, PHYS, heightAt, makeRng,
} from '../../shared/world.js';
import { computeHeroStats, castAbility, resolveMelee, computeDamage, inCone } from './combat.js';
import { Enemy, Boss, updateEnemies, updateBoss } from './enemies.js';

const TICK_MS = 1000 / GAME.tickRate;

let ROOM_SEQ = 0;

export class Room {
  constructor({ missionId = 'hollow_signal', mode = 'coop', biome = null, customMap = null, accounts = null, onEnd = null } = {}) {
    this.id = `room_${++ROOM_SEQ}_${Date.now().toString(36)}`;
    this.missionId = missionId;
    this.mission = MISSIONS[missionId] || MISSIONS.hollow_signal;
    this.mode = mode;
    this.biome = biome || this.mission.biome || 'neo_metropolis';
    this.customMap = customMap || null;
    this.accounts = accounts;
    this.onEnd = onEnd;

    this.players = new Map();      // userId -> player
    this.enemies = new Map();
    this.boss = null;
    this.projectiles = new Map();
    this.enemyProjectiles = new Map();
    this.zones = [];
    this.barriers = [];
    this.loot = new Map();
    this.arenaHalf = this.mission.arenaHalf || GAME.arena.halfX;
    this.isExpandedWorld = this.arenaHalf > GAME.arena.halfX;
    const initSzRadius = this.mission.safeZoneRadius || (this.isExpandedWorld ? 108 : 44);
    this.safeZone = this.mission.isBattleRoyale
      ? {
          x: 0, z: 0, radius: initSzRadius,
          targetRadius: Math.round(initSzRadius * 0.68),
          minRadius: this.isExpandedWorld ? 14 : 8,
          phase: 1, dps: 24, nextShrinkAt: 10000, lastTickAt: 0,
        }
      : null;
    this.pylons = this.mission.isBattleRoyale ? [] : PYLONS.map((p) => ({ ...p, alive: true, maxHp: p.hp }));
    this.timers = [];              // scheduled callbacks {at, fn}
    this.events = [];              // events to broadcast this tick
    this.now = 0;
    this.tickCount = 0;
    this.rng = makeRng(Date.now() & 0xffffffff);
    this.idSeq = 0;

    this.state = 'idle';           // idle | running | won | lost
    this.startedAt = null;
    this.endedAt = null;
    this.wave = 0;
    this.wavesCleared = 0;
    this.enemiesKilled = 0;
    this.objectives = this.mission.objectives.map((o) => ({ ...o, progress: 0, done: false }));
    this.squadStats = { totalDamage: 0, totalKills: 0 };
    this.diagnostics = { ticksTotal: 0, overbudgetTicks: 0, maxTickMs: 0, lastTickMs: 0, desyncAnomalies: 0 };
    this.timer = null;
    this.log = [];
  }

  /* ---------------- lifecycle ---------------- */

  addPlayer(user, heroId, unlockedSkills = [], appearance = null) {
    const { base, abilities } = computeHeroStats(heroId, unlockedSkills);
    const hero = HEROES[heroId];
    const spawn = this.pickSpawn();
    const player = {
      id: String(user.userId),
      userId: user.userId,
      username: user.username,
      displayName: user.displayName || user.username,
      heroId,
      heroName: hero.name,
      heroColors: hero.colors,
      appearance: appearance || null,
      equippedPet: user.equippedPet || 'aegis_spark',
      x: spawn.x, y: 0, z: spawn.z, vy: 0,
      yaw: 0,
      radius: 0.55,
      hp: base.maxHp + 300, // start with full hp+shield combined below
      maxHp: base.maxHp,
      shield: base.maxShield,
      maxShield: base.maxShield,
      stats: base,
      abilities,
      cooldowns: { ability1: 0, ability2: 0, ability3: 0, ultimate: 0, lightCd: 0, heavyCd: 0, dodgeCd: 0, coverCd: 0 },
      ultimateMeter: 0,
      states: { blocking: false, dodging: false, sprinting: false, airborne: false, attacking: false },
      buffs: {},
      damageReduction: 0,
      state: 'alive',           // alive | downed | dead
      downedUntil: null,
      respawnAt: null,
      dodgeUntil: 0,
      invulnUntil: 0,
      lastDamageAt: 0,
      input: { mx: 0, mz: 0, sprint: false, jump: false, yaw: 0 },
      seq: 0,
      stats_: {
        damageDealt: 0, damageTaken: 0, kills: 0, deaths: 0, revives: 0,
        attacks: 0, abilitiesUsed: 0, parries: 0, pylonsDestroyed: 0,
        bossDamage: 0, chainArcMaxHits: 0,
      },
      xpEarned: 0,
      cosmetics: {},
      lastUpdateAt: Date.now(),
    };
    // Combined HP+shield pool for the HUD; shield is regen armour on top
    player.hp = player.maxHp;
    this.players.set(player.id, player);
    if (player.userId) {
      player.username = user.username;
    }
    return player;
  }

  removePlayer(playerId) {
    this.players.delete(String(playerId));
    if (this.players.size === 0 && this.state === 'running') {
      this.endMission('abandoned');
    }
  }

  pickSpawn() {
    const used = [...this.players.values()];
    const pts = [
      { x: -6, z: -10 }, { x: 6, z: -10 }, { x: -6, z: 10 }, { x: 6, z: 10 },
    ];
    if (used.length < pts.length) {
      let best = pts[0], bestD = -1;
      for (const p of pts) {
        let minD = Infinity;
        for (const u of used) minD = Math.min(minD, dist2D(p, u));
        if (minD > bestD) { bestD = minD; best = p; }
      }
      return best;
    }
    return { x: used.length * 2 - 4, z: -10 };
  }

  nextId(prefix = 'e') { return `${prefix}${++this.idSeq}`; }

  schedule(delayMs, fn) { this.timers.push({ at: this.now + delayMs, fn }); }

  emit(event) {
    event.t = this.now;
    this.events.push(event);
    if (this.log.length < 400) this.log.push(event);
  }

  /* ---------------- input handling ---------------- */

  setInput(playerId, input, seq) {
    const p = this.players.get(String(playerId));
    if (!p) return;
    if (p.state !== 'alive') return;

    // ---- Movement validation: clamp desired speed, reject teleports/invalid data
    const rawX = Number(input.mx), rawZ = Number(input.mz);
    let mx = rawX, mz = rawZ;
    if (!Number.isFinite(mx) || !Number.isFinite(mz) || Math.hypot(rawX, rawZ) > 1.8) {
      this.diagnostics.desyncAnomalies++;
    }
    if (!Number.isFinite(mx)) mx = 0;
    if (!Number.isFinite(mz)) mz = 0;
    const mag = Math.hypot(mx, mz);
    if (mag > 1) { mx /= mag; mz /= mag; } // clamp diagonal
    let yaw = Number(input.yaw);
    if (!Number.isFinite(yaw)) yaw = p.input.yaw;

    const dt = 1 / GAME.tickRate;
    const isSprinting = !!input.sprint && mag > 0.1;
    let speed = isSprinting ? p.stats.sprintSpeed : p.stats.moveSpeed;
    if (p.buffs.stealth) speed *= (p.buffs.stealth.speedMul || 1);
    if (p.states.airborne) speed *= PHYS.airborneControl;
    // Slows
    if (p.slowUntil && p.slowUntil > this.now) speed *= 0.55;

    const mvOpts = { arenaHalf: this.arenaHalf, includeExtended: this.isExpandedWorld };
    // Dodge: i-frames + burst
    if (input.dodge && p.cooldowns.dodgeCd <= 0) {
      const dodgeSpeed = 18;
      p.cooldowns.dodgeCd = 0.85 * (p.stats.dodgeCooldownMul || 1);
      p.dodgeUntil = this.now + 260;
      p.invulnUntil = this.now + 220;
      const dd = (mag > 0.1) ? { x: mx, z: mz } : { x: Math.sin(yaw), z: Math.cos(yaw) };
      const moved = moveEntity(p, dd.x * dodgeSpeed * dt * 3.2, dd.z * dodgeSpeed * dt * 3.2, dt, mvOpts);
      Object.assign(p, { x: moved.x, z: moved.z, y: moved.y, vy: moved.vy });
      this.emit({ type: 'dodge', playerId: p.id, x: p.x, z: p.z, yaw });
    }

    // Jump
    if (input.jump && !p.states.airborne && p.y <= heightAt(p.x, p.z, this.isExpandedWorld) + 0.02) {
      p.vy = p.stats.jumpPower;
      p.y += 0.01;
      p.states.airborne = true;
      this.emit({ type: 'jump', playerId: p.id, x: p.x, y: p.y, z: p.z });
    }

    // Standard movement
    const dx = mx * speed * dt;
    const dz = mz * speed * dt;
    const moved = moveEntity(p, dx, dz, dt, mvOpts);
    Object.assign(p, { x: moved.x, z: moved.z, vy: moved.vy });
    p.y = moved.y;
    p.states.airborne = !moved.grounded;
    if (moved.grounded && p.y <= heightAt(p.x, p.z, this.isExpandedWorld) + 0.05) p.states.airborne = false;

    p.input = { mx, mz, sprint: isSprinting, jump: false, yaw };
    p.yaw = yaw;
    p.lastUpdateAt = Date.now();
    if (seq !== undefined) p.seq = seq;
    if (p.buffs.stealth && (mag > 0.5)) p.buffs.stealth.broken = false; // stealth persists while moving; broken on attack
  }

  /* ---------------- actions ---------------- */

  handleAction(playerId, action) {
    const p = this.players.get(String(playerId));
    if (!p || p.state !== 'alive') return;
    const now = this.now;

    // Basic sanity: cooldowns globally
    switch (action.type) {
      case 'light': {
        if (this.dashing.has(p.id)) return;
        resolveMelee(this, p, 'light');
        if (p.buffs.stealth) p.buffs.stealth.critReady = true, delete p.buffs.stealth;
        break;
      }
      case 'heavy': {
        if (this.dashing.has(p.id)) return;
        resolveMelee(this, p, 'heavy');
        break;
      }
      case 'block': {
        p.states.blocking = !!action.value;
        if (p.states.blocking) this.emit({ type: 'block_start', playerId: p.id });
        break;
      }
      case 'parry': {
        // Parry window: 0..300ms after pressing -> reflects a hit + refunds cooldown
        const window = 320;
        p.parryUntil = now + window;
        this.emit({ type: 'parry_attempt', playerId: p.id, x: p.x, z: p.z });
        break;
      }
      case 'ability': {
        const slot = action.slot;
        if (!['ability1', 'ability2', 'ability3', 'ultimate'].includes(slot)) return;
        if (slot === 'ultimate' && p.ultimateMeter < 100) return;
        // Cannot cast while airborne? Allowed — abilities are airborne-capable.
        if (this.dashing.has(p.id)) return;
        if (p.buffs.stealth && slot !== 'ability2') delete p.buffs.stealth;
        const ev = castAbility(this, p, slot);
        if (ev && slot === 'ultimate') p.ultimateMeter = 0;
        break;
      }
      case 'interact': {
        // Scavenge nearest loot crate first, then downed teammate, then pylon
        let nearLoot = null;
        for (const item of this.loot.values()) {
          if (dist2D(p, item) <= 3.5) { nearLoot = item; break; }
        }
        if (nearLoot) {
          this.pickupLoot(p, nearLoot);
          break;
        }
        const downedMate = [...this.players.values()].find((m) => m.id !== p.id && m.state === 'downed' && dist2D(p, m) <= 3.5);
        if (downedMate) {
          this.revivePlayer(p, downedMate);
          break;
        }
        const target = this.pylons.find((py) => py.alive && dist2D(p, py) <= 4.2);
        if (target) {
          this.damagePylon(p, target, 250);
        }
        break;
      }
      case 'deploy_cover': {
        if ((p.cooldowns.coverCd || 0) > 0) return;
        p.cooldowns.coverCd = 14;
        const fx = Math.sin(p.yaw) * 2.6;
        const fz = Math.cos(p.yaw) * 2.6;
        const bId = this.nextId('cov');
        const wall = {
          id: bId, ownerId: p.id, kind: 'cover_wall',
          x: Math.max(-this.arenaHalf + 2, Math.min(this.arenaHalf - 2, p.x + fx)),
          z: Math.max(-this.arenaHalf + 2, Math.min(this.arenaHalf - 2, p.z + fz)),
          radius: 2.8, hp: 480, maxHp: 480, until: this.now + 9000,
        };
        this.barriers.push(wall);
        this.emit({ type: 'barrier_deploy', id: bId, x: wall.x, z: wall.z, playerId: p.id });
        break;
      }
      case 'respawn': {
        if (p.state === 'dead' && p.respawnAt && now >= p.respawnAt) {
          this.respawnPlayer(p);
        }
        break;
      }
      default: break;
    }
  }

  /* ---------------- combat resolution primitives ---------------- */

  /** Apply damage from a player to an enemy-like target (enemy, boss or pylon). */
  applyDamage(attacker, target, amount, opts = {}) {
    if (!target || target.hp <= 0) return 0;
    let finalAmount = amount;
    // Boss weak-point bonus
    if (target.isBoss && opts.weakPoint) finalAmount = Math.round(finalAmount * BOSS.weakPoint.damageMul);

    target.hp -= finalAmount;
    if (attacker && attacker.stats_) {
      attacker.stats_.damageDealt += finalAmount;
      if (target.isBoss) attacker.stats_.bossDamage += finalAmount;
      if (attacker.stats.ultimateGainDealt !== undefined) {
        attacker.ultimateMeter = Math.min(100, attacker.ultimateMeter + finalAmount * attacker.stats.ultimateGainDealt * 0.25);
      }
    }
    this.squadStats.totalDamage += finalAmount;

    // Stagger accumulation
    if (target.isBoss) {
      target.staggerMeter += finalAmount * (opts.staggerBonus || 1);
      if (target.staggerMeter >= BOSS.weakPoint.staggerThreshold) {
        target.staggerMeter = 0;
        target.staggeredUntil = this.now + 2600;
        target.currentAttack = null;
        this.emit({ type: 'boss_stagger', x: target.x, z: target.z });
      }
    } else if (!target.isBoss) {
      if ((opts.stagger || 0) > 0 || Math.random() < 0.08) {
        target.staggeredUntil = this.now + ((opts.stagger || 1) * 800);
      }
    }

    // Hit feedback
    this.emit({
      type: 'damage', targetId: target.id, targetType: target.isBoss ? 'boss' : (target.kind || 'enemy'),
      amount: finalAmount, x: target.x, y: target.y ?? 1, z: target.z,
      crit: !!opts.crit, source: opts.source || 'unknown',
    });

    if (target.hp <= 0) this.onTargetDeath(attacker, target, opts);
    return finalAmount;
  }

  onTargetDeath(attacker, target, opts = {}) {
    target.hp = 0;
    if (target.isBoss) {
      target.alive = false;
      this.emit({ type: 'boss_death', x: target.x, z: target.z });
      this.markObjective('kill_boss');
      this.checkVictory();
      return;
    }
    if (target.pylonLike) {
      target.alive = false;
      this.emit({ type: 'pylon_destroyed', id: target.id, x: target.x, z: target.z });
      this.markObjective('destroy_pylons');
      return;
    }
    // Enemy
    if (target.alive === false) return;
    target.alive = false;
    target.hp = 0;
    this.enemiesKilled++;
    this.squadStats.totalKills++;
    if (attacker && attacker.stats_) attacker.stats_.kills++;
    this.emit({ type: 'enemy_death', id: target.id, typeId: target.typeId, x: target.x, y: target.y, z: target.z });
    this.grantXp(attacker, target.def?.xp ?? 10);
    this.markObjective('survive_wave');
    this.checkWaveClear();
  }

  /** Apply damage from an enemy/boss to a player. */
  applyDamageToPlayer(source, player, amount, opts = {}) {
    if (!player || player.state !== 'alive') return 0;
    if (player.invulnUntil > this.now) return 0;

    // Arc Barrier absorption (bypassed by Void Storm zone damage)
    if (!source?.isStorm) {
      for (const b of this.barriers) {
        if (dist2D(player, b) <= b.radius + 0.5 && b.hp > 0) {
          const absorbed = Math.min(b.hp, amount);
          b.hp -= absorbed;
          amount -= absorbed;
          this.emit({ type: 'barrier_hit', id: b.id, x: b.x, z: b.z, hp: b.hp, maxHp: b.maxHp });
          if (b.hp <= 0) this.emit({ type: 'barrier_break', id: b.id, x: b.x, z: b.z });
          if (amount <= 0) return 0;
        }
      }
    }

    // Parry: if player parried recently and attacker is melee-ish, negate + counter
    if (player.parryUntil && player.parryUntil > this.now && opts.source !== 'beam') {
      player.parryUntil = 0;
      player.stats_.parries++;
      this.emit({ type: 'parry_success', playerId: player.id, x: player.x, z: player.z, source: opts.source });
      // refund ability2 cooldown by 30%
      player.cooldowns.ability2 = Math.max(0, player.cooldowns.ability2 * 0.7);
      return 0;
    }

    // Blocking reduces frontal damage
    let dr = opts.damageReduction ?? 0;
    if (player.states.blocking) {
      const srcAngle = Math.atan2(source.x - player.x, source.z - player.z);
      let diff = srcAngle - player.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < Math.PI * 0.5) dr = Math.min(0.85, dr + 0.7);
    }
    // Brace Wall / taunt guard
    if (player.buffs.tauntGuard && player.buffs.tauntGuard.until > this.now) dr = Math.min(0.9, dr + player.buffs.tauntGuard.dr);
    if (player.state === 'alive' && player.hp / player.maxHp < 0.3 && player.heroId === 'bulwark_seven') dr = Math.min(0.9, dr + 0.25);

    let finalAmount = Math.round(amount * (1 - dr)); // amount already includes target armor from AI calc
    // Shield absorbs first
    if (player.shield > 0) {
      const absorbed = Math.min(player.shield, finalAmount);
      player.shield -= absorbed;
      finalAmount -= absorbed;
    }
    if (finalAmount > 0) player.hp -= finalAmount;
    player.lastDamageAt = this.now;
    player.stats_.damageTaken += finalAmount + (amount - finalAmount);
    player.ultimateMeter = Math.min(100, player.ultimateMeter + (finalAmount * player.stats.ultimateGainTaken) / 10);

    this.emit({
      type: 'player_hit', playerId: player.id, amount: finalAmount,
      hp: Math.max(0, player.hp), shield: Math.max(0, player.shield),
      x: player.x, y: player.y + 1, z: player.z, source: opts.source,
    });

    if (player.hp <= 0) this.knockDownPlayer(player, source);
    return finalAmount;
  }

  knockDownPlayer(player, source) {
    player.hp = 0;
    player.shield = 0;
    player.stats_.deaths++;
    this.lives = this.lives ?? GAME.soloLives;
    if (this.players.size > 1) {
      // Co-op: go down instead of dying → revivable by a teammate
      player.state = 'downed';
      player.downedUntil = this.now + GAME.reviveTime * 1000;
      this.emit({ type: 'player_downed', playerId: player.id, x: player.x, z: player.z, reviveUntil: player.downedUntil });
    } else {
      player.state = 'dead';
      player.respawnAt = this.now + GAME.respawnTime * 1000;
      this.lives -= 1;
      this.emit({
        type: 'player_dead', playerId: player.id, x: player.x, z: player.z,
        respawnAt: player.respawnAt, livesLeft: Math.max(0, this.lives),
      });
      this.checkDefeat();
    }
  }

  revivePlayer(reviver, target) {
    if (target.state !== 'downed') return;
    if (dist2D(reviver, target) > 3.5) return;
    target.state = 'alive';
    target.hp = Math.round(target.maxHp * 0.45);
    target.shield = 0;
    target.downedUntil = null;
    target.invulnUntil = this.now + 1500;
    reviver.stats_.revives++;
    this.emit({ type: 'player_revived', playerId: target.id, reviverId: reviver.id });
  }

  respawnPlayer(player) {
    const spawn = this.pickSpawn();
    player.state = 'alive';
    player.hp = player.maxHp;
    player.shield = player.maxShield;
    player.x = spawn.x; player.z = spawn.z; player.y = 0; player.vy = 0;
    player.respawnAt = null;
    player.invulnUntil = this.now + 2000;
    this.emit({ type: 'player_respawn', playerId: player.id, x: player.x, z: player.z });
  }

  /* ---------------- area/cone/line damage against enemies ---------------- */

  /** Returns combat entities (enemies + boss) inside a radius, sorted by distance. */
  enemiesInRadius(x, z, radius) {
    const out = [];
    for (const e of this.enemies.values()) {
      if (e.hp > 0 && e.alive && dist2D({ x, z }, e) <= radius + (e.radius || 0.7)) out.push(e);
    }
    if (this.boss && this.boss.alive && dist2D({ x, z }, this.boss) <= radius + this.boss.radius) out.push(this.boss);
    return out.sort((a, b) => dist2D({ x, z }, a) - dist2D({ x, z }, b));
  }

  damageArea(attacker, x, z, radius, damage, opts = {}) {
    for (const py of this.pylons) {
      if (py.alive && dist2D({ x, z }, py) <= radius + 1) this.damagePylon(attacker, py, damage);
    }
    const targets = this.enemiesInRadius(x, z, radius);
    for (const t of targets) {
      this.applyDamage(attacker, t, computeDamage(damage, { armor: t.armor || 0 }), opts);
    }
    return targets;
  }

  damageCone(attacker, range, halfAngle, damage, opts = {}) {
    const hits = [];
    const consider = (t) => {
      if (t.hp <= 0) return;
      if (inCone(attacker, t, range + (t.radius || 0), halfAngle)) {
        hits.push(t);
      }
    };
    for (const e of this.enemies.values()) if (e.alive) consider(e);
    if (this.boss && this.boss.alive) consider(this.boss);
    for (const py of this.pylons) if (py.alive && inCone(attacker, py, range + 1, halfAngle)) { this.damagePylon(attacker, py, damage); }
    for (const t of hits) {
      const isBoss = t.isBoss;
      this.applyDamage(attacker, t, computeDamage(damage, { armor: t.armor || 0, weakPoint: isBoss }), opts);
    }
    return hits;
  }

  damageLine(attacker, range, width, damage, opts = {}) {
    const sy = Math.sin(attacker.yaw), cy = Math.cos(attacker.yaw);
    const hits = [];
    const test = (t) => {
      const dx = t.x - attacker.x, dz = t.z - attacker.z;
      const proj = dx * sy + dz * cy;
      if (proj < -1 || proj > range) return false;
      const perp = Math.abs(dx * cy - dz * sy);
      return perp <= width / 2 + (t.radius || 0.7);
    };
    for (const e of this.enemies.values()) if (e.alive && test(e)) hits.push(e);
    if (this.boss && this.boss.alive && test(this.boss)) hits.push(this.boss);
    for (const py of this.pylons) if (py.alive && test(py)) this.damagePylon(attacker, py, damage);
    for (const t of hits) this.applyDamage(attacker, t, computeDamage(damage, { armor: t.armor || 0 }), opts);
    return hits;
  }

  damagePylon(attacker, pylon, amount) {
    if (!pylon.alive) return;
    pylon.hp -= amount;
    this.emit({ type: 'pylon_hit', id: pylon.id, hp: pylon.hp, maxHp: pylon.maxHp, x: pylon.x, z: pylon.z });
    if (attacker?.stats_) attacker.stats_.pylonsDestroyed++;
    if (pylon.hp <= 0) {
      pylon.alive = false;
      this.emit({ type: 'pylon_destroyed', id: pylon.id, x: pylon.x, z: pylon.z });
      this.markObjective('destroy_pylons');
      // Re-evaluate mission flow: last pylon down may release the titan
      this.checkWaveClear();
    }
  }

  /* ---------------- projectiles ---------------- */

  spawnHomingProjectile(player, opts) {
    const id = this.nextId('p');
    const angle = player.yaw + (opts.spreadIndex - opts.volleySize / 2) * 0.35;
    this.projectiles.set(id, {
      id, ownerId: player.id, owner: player,
      x: player.x, y: player.y + 1.2, z: player.z,
      vx: Math.sin(angle) * opts.speed, vz: Math.cos(angle) * opts.speed,
      damage: opts.damage, speed: opts.speed, traveled: 0, maxRange: opts.range,
      homing: true, color: opts.color, radius: 0.5,
    });
  }

  spawnBouncingProjectile(player, opts) {
    const id = this.nextId('p');
    this.projectiles.set(id, {
      id, ownerId: player.id, owner: player,
      x: player.x, y: player.y + 1, z: player.z,
      vx: Math.sin(player.yaw) * opts.speed, vz: Math.cos(player.yaw) * opts.speed,
      damage: opts.damage, speed: opts.speed, traveled: 0, maxRange: opts.range,
      bounces: opts.bounces, hitIds: new Set(), color: opts.color, radius: 0.6,
    });
  }

  spawnEnemyProjectile(enemy, opts) {
    const id = this.nextId('ep');
    this.enemyProjectiles.set(id, {
      id, owner: enemy, ownerId: enemy.id,
      x: enemy.x, y: (enemy.y ?? 0) + 1.2, z: enemy.z,
      vx: opts.vx, vz: opts.vz, damage: opts.damage, traveled: 0, maxRange: opts.range,
    });
  }

  updateProjectiles(dt) {
    // Player projectiles
    for (const [id, pr] of this.projectiles) {
      const step = Math.hypot(pr.vx, pr.vz) * dt;
      // Homing: steer toward nearest living enemy
      if (pr.homing) {
        const targets = [...this.enemies.values()].filter((e) => e.alive && e.hp > 0);
        if (this.boss?.alive) targets.push(this.boss);
        let nearest = null, nd = Infinity;
        for (const t of targets) { const d = dist2D(pr, t); if (d < nd) { nd = d; nearest = t; } }
        if (nearest && nd < 26) {
          const speed = Math.hypot(pr.vx, pr.vz);
          const dir = normalize2D(nearest.x - pr.x, nearest.z - pr.z);
          const blend = 0.14;
          const nvx = pr.vx + (dir.x * speed - pr.vx) * blend;
          const nvz = pr.vz + (dir.z * speed - pr.vz) * blend;
          const m = Math.hypot(nvx, nvz) || 1;
          pr.vx = (nvx / m) * speed; pr.vz = (nvz / m) * speed;
        }
      }
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      pr.traveled += step;

      // Collision
      let hitSomething = false;
      const checkTargets = [...this.enemies.values()].filter((e) => e.alive && e.hp > 0);
      if (this.boss?.alive) checkTargets.push(this.boss);
      for (const t of checkTargets) {
        if (pr.hitIds?.has(t.id)) continue;
        if (dist2D(pr, t) <= (t.radius || 0.7) + pr.radius) {
          this.applyDamage(pr.owner, t, computeDamage(pr.damage, { armor: t.armor || 0 }), { source: 'projectile' });
          pr.hitIds?.add(t.id);
          hitSomething = true;
          if (pr.bounces && pr.hitIds.size <= pr.bounces) {
            // retarget to next enemy
            const next = checkTargets.find((e) => e.alive && !pr.hitIds.has(e.id));
            if (next) {
              const dir = normalize2D(next.x - pr.x, next.z - pr.z);
              pr.vx = dir.x * pr.speed; pr.vz = dir.z * pr.speed;
            } else { hitSomething = true; }
          } else break;
        }
      }
      for (const py of this.pylons) {
        if (py.alive && dist2D(pr, py) <= 1.6) { this.damagePylon(pr.owner, py, pr.damage); hitSomething = true; }
      }
      if (hitSomething || pr.traveled >= pr.maxRange) this.projectiles.delete(id);
    }

    // Enemy projectiles
    for (const [id, pr] of this.enemyProjectiles) {
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      pr.traveled += Math.hypot(pr.vx, pr.vz) * dt;
      let hit = false;
      for (const p of this.players.values()) {
        if (p.state !== 'alive') continue;
        if (dist2D(pr, p) <= 0.8) {
          this.applyDamageToPlayer(pr.owner, p, computeDamage(pr.damage, { armor: p.stats.armor }), { source: 'enemy_projectile' });
          hit = true;
          break;
        }
      }
      if (hit || pr.traveled >= pr.maxRange) this.enemyProjectiles.delete(id);
    }
  }

  /* ---------------- zones / barriers ---------------- */

  updateZones() {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (this.now >= z.until) { this.zones.splice(i, 1); continue; }
      const owner = this.players.get(String(z.ownerId));
      if (this.now - z.lastTick >= 1000) {
        z.lastTick = this.now;
        for (const e of this.enemies.values()) {
          if (e.alive && dist2D(e, z) <= z.radius) {
            this.applyDamage(owner || { stats_: { damageDealt: 0 } }, e, computeDamage(z.dps, { armor: 0 }), { source: 'static_field' });
            e.slowUntil = this.now + 400;
          }
        }
        if (this.boss?.alive && dist2D(this.boss, z) <= z.radius + this.boss.radius) {
          this.applyDamage(owner || { stats_: { damageDealt: 0 } }, this.boss, computeDamage(z.dps, { armor: 0 }), { source: 'static_field' });
        }
      }
    }
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      if (this.now >= this.barriers[i].until || this.barriers[i].hp <= 0) {
        const b = this.barriers[i];
        this.emit({ type: 'barrier_end', id: b.id, x: b.x, z: b.z });
        this.barriers.splice(i, 1);
      }
    }
  }

  /* ---------------- enemy spawning ---------------- */

  spawnEnemyAt(typeId, x, z) {
    const id = this.nextId('e');
    const hpMul = 1 + Math.max(0, this.players.size - 1) * 0.35;
    const enemy = new Enemy(id, typeId, x, z, { hpMul });
    this.enemies.set(id, enemy);
    this.emit({ type: 'enemy_spawn', id, typeId, x, z, y: enemy.y, hp: enemy.hp, maxHp: enemy.maxHp });
    return enemy;
  }

  spawnWave(waveIndex) {
    const table = WAVES.ambush;
    const wave = table[Math.min(waveIndex, table.length - 1)];
    // Difficulty scales with SQUAD SIZE, not just time. A lone hero should not face a
    // full four-player wave, and a full squad should face more than a solo player.
    const squad = Math.max(1, Math.min(4, this.players.size));
    const squadBonus = squad - 1;                       // 0..3
    const timeScale = Math.floor(waveIndex / 3);        // rises slowly over the mission
    const soloTrim = squad === 1 && waveIndex < 2 ? 1 : 0; // gentle opening for solo
    const scale = 1 + timeScale + squadBonus - soloTrim;
    const spawnPts = this.isExpandedWorld
      ? [
          { x: 0, z: -72 }, { x: 72, z: 0 }, { x: 0, z: 72 }, { x: -72, z: 0 },
          { x: -56, z: -56 }, { x: 56, z: -56 }, { x: -56, z: 56 }, { x: 56, z: 56 },
        ]
      : [
          { x: 0, z: -38 }, { x: 38, z: 0 }, { x: 0, z: 38 }, { x: -38, z: 0 },
          { x: -30, z: -30 }, { x: 30, z: -30 }, { x: -30, z: 30 }, { x: 30, z: 30 },
        ];
    let si = 0;
    for (const [type, count] of wave) {
      const n = Math.max(1, type === 'nulltrooper' ? count + (scale - 1) : count + Math.max(0, scale - 2));
      for (let i = 0; i < n; i++) {
        const pt = spawnPts[(si++) % spawnPts.length];
        const jitterX = (this.rng() - 0.5) * 6;
        const jitterZ = (this.rng() - 0.5) * 6;
        this.spawnEnemyAt(type, pt.x + jitterX, pt.z + jitterZ);
      }
    }
    this.wave = waveIndex + 1;
    this.emit({ type: 'wave_start', wave: this.wave });
  }

  /* ---------------- objectives / mission flow ---------------- */

  markObjective(key, amount = 1) {
    for (const o of this.objectives) {
      if (o.done) continue;
      if (o.id === key || o.type === key) {
        o.progress = Math.min(o.count, o.progress + amount);
        if (o.progress >= o.count) { o.done = true; this.emit({ type: 'objective_complete', id: o.id, name: o.name }); }
        else this.emit({ type: 'objective_progress', id: o.id, progress: o.progress, count: o.count, name: o.name });
      }
    }
  }

  checkWaveClear() {
    const remaining = [...this.enemies.values()].filter((e) => e.alive && e.hp > 0).length;
    if (remaining > 0) return;
    // Pylon objective gating
    const pylonObj = this.objectives.find((o) => o.type === 'destroy_count');
    if (this.missionId === 'hollow_signal') {
      if (pylonObj && !pylonObj.done) {
        // Keep pressure on until every pylon is down
        this.schedule(2500, () => { if (this.state === 'running' && !this.pendingWave) { this.pendingWave = true; this.spawnWave(this.wave); this.pendingWave = false; } });
        return;
      }
      // All pylons down: bring in the titan once
      if (!this.bossSpawned) {
        this.schedule(2000, () => this.spawnBoss());
      }
    }
    if (this.missionId === 'survival_trial') {
      this.wavesCleared = this.wave;
      for (const o of this.objectives) {
        if (o.type === 'waves') {
          o.progress = this.wavesCleared;
          if (o.progress >= o.count) { o.done = true; this.checkVictory(); }
        }
      }
      if (!this.state.startsWith('won')) {
        this.schedule(2000, () => { if (this.state === 'running' && !this.boss) this.spawnWave(this.wave); });
      }
    }
    if (this.missionId === 'battle_royale') {
      this.wavesCleared = this.wave;
      for (const o of this.objectives) {
        if (o.type === 'waves') {
          o.progress = Math.min(o.count, this.wavesCleared);
          if (o.progress >= o.count && !o.done) {
            o.done = true;
            this.emit({ type: 'objective_complete', id: o.id, name: o.name });
          } else if (!o.done) {
            this.emit({ type: 'objective_progress', id: o.id, progress: o.progress, count: o.count, name: o.name });
          }
        }
      }
      if (this.wavesCleared >= 4 && !this.bossSpawned) {
        this.schedule(1800, () => this.spawnBoss());
        return;
      }
      if (!this.bossSpawned && this.state === 'running') {
        this.schedule(2200, () => { if (this.state === 'running' && !this.bossSpawned) this.spawnWave(this.wave); });
      }
    }
  }

  /* ---------------- battle royale loot & safe zone ---------------- */

  spawnLoot(kind, x, z, isAirdrop = false) {
    const def = COMBAT_LOOT_DEFS[kind] || COMBAT_LOOT_DEFS.medkit;
    const id = this.nextId('loot');
    const item = { id, kind: def.id, name: def.name, color: def.color, rarity: def.rarity, x, z, isAirdrop };
    this.loot.set(id, item);
    this.emit({ type: 'loot_spawn', ...item });
    return item;
  }

  spawnInitialLoot() {
    const spots = [
      ['medkit', -16, -14], ['shield_cell', 16, -14],
      ['medkit', -18, 16], ['shield_cell', 18, 16],
      ['overdrive_core', 0, 18], ['medkit', 0, -20],
    ];
    if (this.isExpandedWorld) {
      spots.push(
        ['medkit', 0, -84], ['shield_cell', -12, -88], ['overdrive_core', 10, -80],
        ['medkit', 84, 0], ['shield_cell', 88, 8], ['overdrive_core', 80, -8],
        ['medkit', 0, 84], ['shield_cell', 12, 86], ['overdrive_core', -10, 82],
        ['medkit', -84, 0], ['shield_cell', -80, -8], ['overdrive_core', -88, 8],
      );
    }
    for (const [k, x, z] of spots) this.spawnLoot(k, x, z, k === 'overdrive_core');
  }

  pickupLoot(player, item) {
    if (!item || !this.loot.has(item.id) || player.state !== 'alive') return null;
    const def = COMBAT_LOOT_DEFS[item.kind];
    this.loot.delete(item.id);
    if (def) {
      if (def.healHp) player.hp = Math.min(player.maxHp, player.hp + def.healHp);
      if (def.healShield) player.shield = Math.min(player.maxShield, player.shield + def.healShield);
      if (def.ultGain) player.ultimateMeter = Math.min(100, player.ultimateMeter + def.ultGain);
      if (def.buffSec) player.buffs.overdrive = { until: this.now + def.buffSec * 1000, mul: 1.25 };
    }
    this.emit({ type: 'loot_picked', id: item.id, kind: item.kind, name: item.name, playerId: player.id, x: item.x, z: item.z });
    return item;
  }

  updateSafeZone(dt) {
    const sz = this.safeZone;
    if (!sz) return;
    if (this.now >= sz.nextShrinkAt && sz.radius > sz.targetRadius) {
      sz.radius = Math.max(sz.targetRadius, sz.radius - 1.8 * dt);
      if (sz.radius <= sz.targetRadius + 0.05 && sz.targetRadius > sz.minRadius) {
        sz.phase += 1;
        sz.targetRadius = Math.max(sz.minRadius, Math.round(sz.targetRadius * 0.65));
        sz.dps = Math.min(60, sz.dps + 8);
        sz.nextShrinkAt = this.now + 12000;
        const ang = this.rng() * Math.PI * 2;
        const dist = sz.targetRadius * 0.4;
        this.spawnLoot('overdrive_core', Math.round(Math.cos(ang) * dist), Math.round(Math.sin(ang) * dist), true);
        this.emit({ type: 'zone_phase', phase: sz.phase, radius: sz.radius, targetRadius: sz.targetRadius });
      }
    }
    if (this.now - sz.lastTickAt >= 1000) {
      sz.lastTickAt = this.now;
      for (const p of this.players.values()) {
        if (p.state === 'alive' && dist2D(p, sz) > sz.radius) {
          this.applyDamageToPlayer({ x: sz.x, z: sz.z, isStorm: true }, p, sz.dps, { source: 'storm_zone' });
        }
      }
    }
  }

  spawnBoss() {
    if (this.bossSpawned || this.state !== 'running') return;
    this.bossSpawned = true;
    this.boss = new Boss('boss_grimslate', 0, -6, this.players.size);
    this.emit({
      type: 'boss_spawn', id: this.boss.id, name: BOSS.name, title: BOSS.title,
      x: this.boss.x, z: this.boss.z, maxHp: this.boss.maxHp,
    });
  }

  checkVictory() {
    if (this.state !== 'running') return;
    const bossObj = this.objectives.find((o) => o.type === 'boss');
    if (this.missionId === 'hollow_signal') {
      // Felling the titan is the mission win condition; any leftover Null scatter.
      if (bossObj?.done) {
        for (const o of this.objectives) if (!o.done) { o.done = true; o.progress = o.count; }
        for (const e of [...this.enemies.values()]) e.alive = false;
        this.enemies.clear();
        this.endMission('victory');
      }
      return;
    }
    if (this.objectives.every((o) => o.done)) this.endMission('victory');
  }

  checkDefeat() {
    if (this.state !== 'running') return;
    const squad = [...this.players.values()];
    const anyAlive = squad.some((p) => p.state === 'alive' || p.state === 'downed');
    if (anyAlive) return;
    // Solo: the lone hero gets a small lives budget and auto-respawns, so a single death
    // is a setback rather than an instant loss. Co-op: a full wipe ends the mission.
    if (this.players.size === 1 && (this.lives ?? GAME.soloLives) > 0) return;
    this.endMission('defeat');
  }

  grantXp(player, amount) {
    if (!player) return;
    player.xpEarned = (player.xpEarned || 0) + amount;
  }

  /* ---------------- start / stop / tick ---------------- */

  start() {
    if (this.state === 'running') return;
    this.state = 'running';
    this.startedAt = Date.now();
    this.now = 0;
    this.dashing = new Map();
    this.emit({ type: 'mission_start', missionId: this.missionId, name: this.mission.name, objectives: this.objectives });
    // Subclasses (e.g. the Forbidden Realm) own their own enemy pacing and set
    // `suppressAutoWave` so the mission loop does not also spawn a wave.
    if (!this.suppressAutoWave) this.spawnWave(0);
    if (this.safeZone || this.isExpandedWorld) this.spawnInitialLoot();
    this.lastTick = Date.now();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.snapshotTimer) clearInterval(this.snapshotTimer);
    this.snapshotTimer = null;
  }

  tick() {
    const realNow = Date.now();
    const dt = Math.min(0.1, (realNow - this.lastTick) / 1000);
    this.lastTick = realNow;
    this.now += dt * 1000;
    this.tickCount++;

    if (this.state !== 'running') { this.events.length = 0; return; }

    // Scheduled timers
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.now >= this.timers[i].at) {
        const t = this.timers[i];
        this.timers.splice(i, 1);
        try { t.fn(); } catch (e) { console.error('[room] timer error', e); }
      }
    }

    // Dash resolution
    if (this.dashing.size) {
      for (const [pid, dash] of this.dashing) {
        const p = this.players.get(pid);
        if (!p) { this.dashing.delete(pid); continue; }
        const step = dash.speed * dt;
        const moved = moveEntity(p, dash.dir.x * step, dash.dir.z * step, dt, { arenaHalf: this.arenaHalf, includeExtended: this.isExpandedWorld });
        p.x = moved.x; p.z = moved.z; p.y = moved.y;
        p.invulnUntil = this.now + 100;
        dash.remaining -= step;
        dash.traveled += step;
        // damage along path
        if (p.pendingDashDamage) {
          for (const e of this.enemies.values()) {
            if (!e.alive || p.pendingDashDamage.hit.has(e.id)) continue;
            if (dist2D(p, e) <= p.pendingDashDamage.radius + (e.radius || 0.7)) {
              p.pendingDashDamage.hit.add(e.id);
              this.applyDamage(p, e, computeDamage(p.pendingDashDamage.damage, { armor: e.armor || 0 }), { source: 'dash' });
            }
          }
          if (this.boss?.alive && !p.pendingDashDamage.hit.has(this.boss.id) && dist2D(p, this.boss) <= p.pendingDashDamage.radius + this.boss.radius) {
            p.pendingDashDamage.hit.add(this.boss.id);
            this.applyDamage(p, this.boss, computeDamage(p.pendingDashDamage.damage, { armor: this.boss.armor }), { source: 'dash', weakPoint: true });
          }
        }
        if (dash.remaining <= 0) {
          this.dashing.delete(pid);
          p.pendingDashDamage = null;
          if (dash.onComplete) dash.onComplete();
        }
      }
    }

    // Cooldowns
    for (const p of this.players.values()) {
      for (const k of Object.keys(p.cooldowns)) {
        if (p.cooldowns[k] > 0) p.cooldowns[k] = Math.max(0, p.cooldowns[k] - dt);
      }
      // Shield regen after 4s without damage
      if (p.state === 'alive' && this.now - p.lastDamageAt > 4000 && p.shield < p.maxShield) {
        p.shield = Math.min(p.maxShield, p.shield + (p.stats.shieldRegen || 0) * dt);
      }
      // Stealth natural expiry
      if (p.buffs.stealth && this.now > p.buffs.stealth.until) delete p.buffs.stealth;
      if (p.buffs.tauntGuard && this.now > p.buffs.tauntGuard.until) delete p.buffs.tauntGuard;
      // Downed bleed-out
      if (p.state === 'downed' && this.now > p.downedUntil) {
        p.state = 'dead';
        p.respawnAt = this.now + GAME.respawnTime * 1000;
        this.emit({ type: 'player_dead', playerId: p.id, x: p.x, z: p.z, respawnAt: p.respawnAt });
      }
      // Auto-respawn for single-player / when timer elapses
      if (p.state === 'dead' && p.respawnAt && this.now >= p.respawnAt) {
        this.respawnPlayer(p);
      }
      // Ultimate meter decay is off; it fills by combat
    }

    // Enemy + boss AI. Rooms that own their guardian (the Forbidden Realm) set
    // `ownsBossAI` and drive it themselves.
    updateEnemies(this, dt, this.now);
    if (!this.ownsBossAI) updateBoss(this, dt, this.now);

    this.updateProjectiles(dt);
    this.updateZones();
    if (this.safeZone) this.updateSafeZone(dt);

    // Cull dead enemies after a delay
    for (const [id, e] of this.enemies) {
      if (!e.alive) this.enemies.delete(id);
    }

    // Survival autospawn fallback if the arena is empty and no wave scheduled
    if (this.missionId === 'survival_trial' && this.state === 'running') {
      const alive = [...this.enemies.values()].filter((e) => e.alive).length;
      if (alive === 0 && this.now - (this.lastSpawnAt || 0) > 6000) {
        this.lastSpawnAt = this.now;
        this.spawnWave(this.wave);
      }
    }

    // Mission timeout safeguard (20 min)
    if (this.now > 20 * 60 * 1000) this.endMission('timeout');

    const tickCost = Date.now() - realNow;
    this.diagnostics.ticksTotal++;
    this.diagnostics.lastTickMs = tickCost;
    if (tickCost > this.diagnostics.maxTickMs) this.diagnostics.maxTickMs = tickCost;
    if (tickCost > 40) this.diagnostics.overbudgetTicks++;
  }

  getDiagnostics() {
    return {
      roomId: this.id,
      missionId: this.missionId,
      state: this.state,
      players: this.players.size,
      enemies: this.enemies.size,
      ...this.diagnostics,
    };
  }

  /* ---------------- dash helper ---------------- */

  scheduleDash(player, dir, speed, distance, onComplete = null) {
    this.dashing.set(player.id, { dir, speed, remaining: distance, traveled: 0, onComplete });
  }

  findTeleportDestination(player, dir, maxRange) {
    let best = { x: player.x + dir.x * Math.min(maxRange, 6), z: player.z + dir.z * Math.min(maxRange, 6) };
    for (let d = maxRange; d >= 2; d -= 1) {
      const tx = player.x + dir.x * d;
      const tz = player.z + dir.z * d;
      const cl = { x: Math.max(-this.arenaHalf + 1, Math.min(this.arenaHalf - 1, tx)), z: Math.max(-this.arenaHalf + 1, Math.min(this.arenaHalf - 1, tz)) };
      // prefer spot near an enemy
      best = cl;
      break;
    }
    return best;
  }

  /* ---------------- snapshots ---------------- */

  snapshot() {
    const players = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id, username: p.username, displayName: p.displayName, heroId: p.heroId,
        appearance: p.appearance || null,
        equippedPet: p.equippedPet || 'aegis_spark',
        x: round(p.x), y: round(p.y), z: round(p.z), yaw: round(p.yaw),
        hp: Math.round(p.hp), maxHp: p.maxHp, shield: Math.round(p.shield), maxShield: p.maxShield,
        state: p.state, ultimate: Math.round(p.ultimateMeter),
        cooldowns: {
          ability1: round(p.cooldowns.ability1), ability2: round(p.cooldowns.ability2),
          ability3: round(p.cooldowns.ability3), ultimate: round(p.cooldowns.ultimate),
          coverCd: round(p.cooldowns.coverCd || 0),
        },
        blocking: p.states.blocking, airborne: p.states.airborne,
        dodging: p.dodgeUntil > this.now, stealth: !!p.buffs.stealth,
        downedUntil: p.downedUntil, respawnAt: p.respawnAt,
        seq: p.seq,
      });
    }
    const enemies = [];
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      enemies.push({
        id: e.id, typeId: e.typeId, x: round(e.x), y: round(e.y), z: round(e.z), yaw: round(e.yaw),
        hp: Math.round(e.hp), maxHp: Math.round(e.maxHp), state: e.state,
        windupUntil: e.state === 'windup' ? e.windupUntil : null,
        stealthed: !!e.stealthed, staggered: e.staggeredUntil > this.now, radius: e.radius,
      });
    }
    const boss = this.boss && this.boss.alive ? {
      id: this.boss.id, x: round(this.boss.x), y: round(this.boss.y ?? 0), z: round(this.boss.z), yaw: round(this.boss.yaw),
      hp: Math.round(this.boss.hp), maxHp: this.boss.maxHp, phase: this.boss.phase, phaseName: this.boss.phaseName,
      staggered: this.boss.staggeredUntil > this.now, currentAttack: this.boss.currentAttack?.id || null,
    } : null;
    const pylons = this.pylons.map((py) => ({ id: py.id, x: py.x, z: py.z, hp: Math.round(py.hp), maxHp: py.maxHp, alive: py.alive }));
    return {
      t: Math.round(this.now),
      state: this.state,
      biome: this.biome,
      arenaHalf: this.arenaHalf,
      customMap: this.customMap ? { id: this.customMap.id, title: this.customMap.title, objects: this.customMap.objects } : null,
      lives: this.players.size === 1 ? Math.max(0, this.lives ?? GAME.soloLives) : null,
      players, enemies, boss, pylons,
      projectiles: [...this.projectiles.values()].map((p) => ({ id: p.id, x: round(p.x), y: round(p.y), z: round(p.z), color: p.color })),
      enemyProjectiles: [...this.enemyProjectiles.values()].map((p) => ({ id: p.id, x: round(p.x), y: round(p.y), z: round(p.z) })),
      zones: this.zones.map((z) => ({ id: z.id, x: z.x, z: z.z, radius: z.radius, until: z.until })),
      barriers: this.barriers.map((b) => ({ id: b.id, x: b.x, z: b.z, radius: b.radius, hp: b.hp, maxHp: b.maxHp, kind: b.kind || 'arc' })),
      loot: [...this.loot.values()].map((l) => ({ id: l.id, kind: l.kind, name: l.name, color: l.color, x: round(l.x), z: round(l.z), isAirdrop: !!l.isAirdrop })),
      safeZone: this.safeZone ? { ...this.safeZone, radius: round(this.safeZone.radius) } : null,
      objectives: this.objectives,
      wave: this.wave,
      enemiesRemaining: [...this.enemies.values()].filter((e) => e.alive).length,
    };
  }

  drainEvents() {
    const ev = this.events.slice();
    this.events.length = 0;
    return ev;
  }

  /* ---------------- end of mission ---------------- */

  endMission(result) {
    if (this.state === 'won' || this.state === 'lost') return;
    this.state = result === 'victory' ? 'won' : result === 'defeat' ? 'lost' : 'ended';
    this.endedAt = Date.now();
    this.stop();
    const durationMs = this.endedAt - (this.startedAt || this.endedAt);

    const allAchievements = [];
    const results = [];
    for (const p of this.players.values()) {
      const s = p.stats_;
      const achievements = [];
      if (s.kills >= 1) achievements.push('first_blood');
      if (s.pylonsDestroyed >= 4 && result === 'victory') achievements.push('pylon_sweep');
      if (this.boss && !this.boss.alive) achievements.push('titan_felled');
      if (s.parries >= 5) achievements.push('perfect_parry');
      if (s.chainArcMaxHits >= 3) achievements.push('storm_kit');

      const xpEarned = p.xpEarned + (result === 'victory' ? this.mission.rewards.xp : Math.floor(this.mission.rewards.xp * 0.25));

      let progression = null;
      if (this.accounts && p.userId) {
        try {
          progression = this.accounts.recordMatchResult(p.userId, {
            missionId: this.missionId,
            mode: this.mode,
            result: result === 'victory' ? 'victory' : 'defeat',
            durationMs,
            squadSize: this.players.size,
            stats: {
              xpEarned, kills: s.kills, deaths: s.deaths, damageDealt: s.damageDealt,
              damageTaken: s.damageTaken, bossKilled: !!(this.boss && !this.boss.alive),
              heroId: p.heroId, pylonsDestroyed: s.pylonsDestroyed, revives: s.revives,
            },
            achievements,
          });
        } catch (e) {
          console.error('[room] progression error for', p.username, e.message);
        }
      }
      const res = {
        playerId: p.id, username: p.username, heroId: p.heroId,
        kills: s.kills, deaths: s.deaths, damageDealt: s.damageDealt, damageTaken: s.damageTaken,
        pylonsDestroyed: s.pylonsDestroyed, revives: s.revives, bossDamage: s.bossDamage,
        xpEarned, progression, achievements: progression?.newAchievements ?? achievements,
      };
      results.push(res);
      allAchievements.push(...achievements);
    }
    this.resultPayload = {
      missionId: this.missionId, missionName: this.mission.name, result,
      durationMs, squadSize: this.players.size, results,
      bossKilled: !!(this.boss && !this.boss.alive), wavesCleared: this.wavesCleared,
    };
    this.emit({ type: 'mission_end', result, payload: this.resultPayload });
    if (this.onEnd) this.onEnd(this.resultPayload);
  }

  dispose() {
    this.stop();
    this.players.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.enemyProjectiles.clear();
    this.loot.clear();
    this.barriers.length = 0;
    this.zones.length = 0;
    this.timers.length = 0;
    this.events.length = 0;
    this.log.length = 0;
    this.boss = null;
  }
}

function round(n) { return Math.round(n * 100) / 100; }

export default Room;
