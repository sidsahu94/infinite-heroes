/**
 * INFINITE HEROES: Game runtime (client)
 * ---------------------------------------
 * Owns the Three.js scene, actors, snapshot interpolation, and translates
 * authoritative server snapshots/events into visuals.
 *
 * Network model:
 *   - Server pushes 20 Hz snapshots with player/enemy transforms + hp.
 *   - The client buffers snapshots and renders actors interpolated ~1 snapshot
 *     behind (100ms) so motion is smooth even on jittery links.
 *   - Combat is instantaneous-feel: local input drives prediction-lite visual
 *     feedback while the server remains the source of truth for damage.
 */

import * as THREE from '../vendor/three/three.module.js';
import { buildHero, buildEnemy, buildBoss, buildWarden, buildPetDrone } from './models.js';
import { WARDEN } from '../../shared/realm.js';
import { buildWorld } from './world.js';
import { Animator } from './animator.js';
import { FX } from './fx.js';
import { HEROES, MISSIONS, PYLONS, COMPANION_PETS } from '../../shared/content.js';
import { heightAt } from '../../shared/world.js';

const INTERP_DELAY = 100; // ms render lag behind newest snapshot

export class GameClient {
  /** Set from the accessibility preferences; suppresses shake and flash. */
  reduceMotion = false;

  constructor(canvas, audio) {
    this.canvas = canvas;
    this.audio = audio;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.world = null;
    this.fx = null;
    this.animator = new Animator();

    this.actorRoot = new THREE.Group();
    this.actors = new Map();      // playerId -> actor
    this.enemies = new Map();     // enemyId -> actor
    this.bossActor = null;
    this.payloadActors = new Map();
    this.zoneActors = new Map();
    this.barrierActors = new Map();
    this.lootActors = new Map();
    this.petActors = new Map();
    this.safeZoneMesh = null;

    this.snapshots = [];          // buffered [{ serverTime, data }]
    this.myId = null;
    this.missionId = null;
    this.running = false;
    this.lastFrame = performance.now();
    this.fps = 0;
    this.frameCount = 0;
    this.fpsTimer = 0;
    this.graphics = 'high';
    this.showFps = false;
    this.weatherOn = true;
    this.lockedId = null;
    this.interactTargetId = null;
    this.emoteState = {};

    this.clock = new THREE.Clock();
    this.tmpVec = new THREE.Vector3();
    this.hudState = null;
    this.camRecoilY = 0;
    this.camRecoilPitch = 0;
    this.stepAccum = 0;
    this.wasMyAirborne = false;

    window.addEventListener('resize', () => this.onResize());
  }

  /* ------------------------------ setup ------------------------------ */

  initRenderer() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: true, powerPreference: 'high-performance',
    });
    let isSoftware = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rName = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
      isSoftware = /swiftshader|llvmpipe|software|basic render/i.test(rName);
    } catch {}
    this.isSoftwareRenderer = isSoftware;
    if (isSoftware) document.documentElement.classList.add('gfx-software');
    this.renderer.setPixelRatio(isSoftware ? 0.65 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !isSoftware;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = isSoftware ? 1.45 : 1.35;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 400);
    this.camera.position.set(0, 8, 14);

    this.world = buildWorld(this.scene, this.renderer);
    if (isSoftware && this.world?.lights?.[0]) this.world.lights[0].castShadow = false;
    this.fx = new FX(this.scene, this.camera);
    this.scene.add(this.actorRoot);
  }

  onResize() {
    if (!this.renderer) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  static detectGraphicsProfile(isSoftware = false) {
    if (isSoftware) return 'mobile_perf';
    const isCoarse = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)')?.matches || window.innerWidth < 900);
    const mem = typeof navigator !== 'undefined' ? (navigator.deviceMemory || 4) : 4;
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
    if (isCoarse) {
      if (mem <= 3 || cores <= 4) return 'mobile_perf';
      if (mem >= 6 && cores >= 6) return 'mobile_high';
      return 'mobile_balanced';
    }
    return (mem >= 8 && cores >= 6) ? 'desktop_ultra' : 'desktop_high';
  }

  setGraphics(preset) {
    const alias = { low: 'mobile_perf', medium: 'mobile_balanced', high: 'desktop_high', ultra: 'desktop_ultra' };
    const normalized = alias[preset] || preset || 'desktop_high';
    this.graphics = normalized;
    document.documentElement.classList.toggle('gfx-low', normalized === 'mobile_perf');
    if (!this.renderer) return;
    const dpr = window.devicePixelRatio || 1;
    const cfg = {
      mobile_perf: { pr: 0.65, shadows: false, particles: 0.35 },
      mobile_balanced: { pr: 0.85, shadows: false, particles: 0.65 },
      mobile_high: { pr: Math.min(dpr, 1.05), shadows: true, particles: 0.85 },
      desktop_high: { pr: Math.min(dpr, 1.25), shadows: true, particles: 1.0 },
      desktop_ultra: { pr: Math.min(dpr, 1.75), shadows: true, particles: 1.25 },
    }[normalized] || { pr: 1, shadows: true, particles: 1.0 };
    const pr = this.isSoftwareRenderer ? Math.min(cfg.pr, 0.55) : cfg.pr;
    const shadows = this.isSoftwareRenderer ? false : cfg.shadows;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = shadows;
    if (this.world?.lights?.[0]) this.world.lights[0].castShadow = shadows;
    if (this.world?.setQuality) this.world.setQuality(cfg);
  }

  /* ------------------------------ mission lifecycle ------------------------------ */

  startMission({ missionId, myId, players }) {
    // The Forbidden Realm spawns THE VAULT WARDEN, not Grimslate. Never build the
    // Grimslate actor or its boss bar for a realm run.
    this.hasRealmGuardian = missionId === 'forbidden_realm';
    this.missionId = missionId;
    this.missionId = missionId;
    this.myId = myId;
    this.running = true;
    this.snapshots.length = 0;
    this.clearActors();
    document.getElementById('hud-mission-name').textContent = MISSIONS[missionId]?.name || 'Operation';

    // Build an actor for every player in the lobby
    for (const p of players) {
      this.ensurePlayerActor(p.userId ?? p.playerId ?? p.id, p.username || p.displayName, p.heroId, p.appearance || null);
    }
    this._appliedCustomMapId = null;
    this.buildTrainingDummies();
    this.lastFrame = performance.now();
    this.running = true;
    const biome = this.world?.biomeId || 'neo_metropolis';
    this.audio?.setAmbience?.(this.weatherOn ? (biome === 'arctic_citadel' ? 'wind' : 'rain') : null);
    if (!this._rafId) this._rafId = requestAnimationFrame(() => this.loop());
  }

  stopMission() {
    this.running = false;
    this.audio?.setAmbience?.(null);
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this.clearActors();
    this.snapshots.length = 0;
    document.getElementById('hud').classList.remove('active');
  }

  clearActors() {
    for (const a of this.actors.values()) this.scene.remove(a.root);
    for (const e of this.enemies.values()) this.scene.remove(e.root);
    if (this.bossActor) this.scene.remove(this.bossActor.root);
    for (const z of this.zoneActors.values()) this.scene.remove(z);
    for (const b of this.barrierActors.values()) this.scene.remove(b);
    for (const p of this.payloadActors.values()) this.scene.remove(p.mesh);
    for (const l of this.lootActors.values()) this.scene.remove(l);
    for (const pt of this.petActors.values()) this.scene.remove(pt);
    if (this.safeZoneMesh) { this.scene.remove(this.safeZoneMesh); this.safeZoneMesh = null; }
    this.actors.clear(); this.enemies.clear(); this.zoneActors.clear();
    this.barrierActors.clear(); this.payloadActors.clear();
    this.lootActors.clear(); this.petActors.clear();
    this.bossActor = null;
    // reset pylons visually
    if (this.world) {
      for (const [id, p] of this.world.pylonMeshes) {
        p.destroyed = false; p.crystal.visible = true; p.ring.visible = true;
        if (p.beam) p.beam.visible = true;
        p.light.intensity = 2.6; p.column.material.color.set(0x2b3242);
        p.column.rotation.z = 0; p.column.position.y = 2.2;
      }
    }
    if (this.waypointGroup) this.waypointGroup.visible = false;
  }

  /* ------------------------------ actor factory ------------------------------ */

  ensurePlayerActor(id, username, heroId, appearance = null) {
    if (this.actors.has(id)) return this.actors.get(id);
    const hero = HEROES[heroId] || HEROES.vector_warden;
    // The server's appearance snapshot (equipped skin + customization) is what
    // makes another player's equip visible to you: not just to yourself.
    const { root, parts } = buildHero(heroId, hero.colors, appearance);
    const actor = {
      id, username, heroId, root, parts,
      heroStats: hero.base,
      animState: 'idle',
      visualSpeed: 0,
      x: 0, z: 0, y: 0, yaw: 0,
      target: null,
      glowParts: parts.chestFx.concat(parts.bladeFx),
      glowBase: 1.5,
      phaseOffset: Math.random() * 10,
      hp: 1, maxHp: 1,
      attackElapsed: 0, castElapsed: 0, attackArm: 'right',
      lastX: 0, lastZ: 0,
      isLocal: String(id) === String(this.myId),
    };
    root.position.set(0, 0, 0);
    this.scene.add(root);
    this.actors.set(id, actor);

    // local hero aura
    if (actor.isLocal) {
      // faint rim aura only: the arena lighting does the heavy lifting
      const light = new THREE.PointLight(hero.colors.glow, 0.55, 4.5, 2);
      light.position.y = 1.3; root.add(light);
    }
    return actor;
  }

  ensureEnemyActor(id, typeId, x, z, y) {
    let e = this.enemies.get(id);
    if (e) return e;
    const { root, parts } = buildEnemy(typeId);
    e = { id, typeId, root, parts, x, z, y: y || 0, yaw: 0, animState: 'idle', target: null, hp: 1, maxHp: 1, windupUntil: null };
    root.position.set(x, y || 0, z);
    this.scene.add(root);
    this.enemies.set(id, e);
    // spawn flash
    this.fx.burst(x, (y || 0) + 1, z, 0xd97706, 8, 4, 0.12);
    return e;
  }

  ensureBossActor(maxHp) {
    if (this.bossActor) return this.bossActor;
    const { root, parts } = buildBoss();
    this.bossActor = { root, parts, x: 0, z: -6, yaw: 0, hp: maxHp, maxHp, state: 'idle' };
    root.position.set(0, 0, -6);
    this.scene.add(root);
    this.fx.shockwave(0, -6, 0xff6b3d, 14, 1.2);
    this.audio.bossPhase();
    return this.bossActor;
  }

  /** Keep the Warden mesh in step with the authoritative realm snapshot. */
  syncWarden(dt) {
    const w = this.hudState?.realm?.warden;
    if (!w) {
      if (this.wardenActor) this.removeWardenActor();
      return;
    }
    if (w.alive === false) { this.removeWardenActor(); return; }
    this.updateWarden(w, dt);
  }

  /* --------------------------- The Vault Warden actor --------------------------- */
  ensureWardenActor(w) {
    const same = this.wardenActor && this.wardenActor.id === w.id;
    if (same) return this.wardenActor;
    if (this.wardenActor) {
      this.scene.remove(this.wardenActor.root);
      this.wardenActor = null;
    }
    const { root, parts } = buildWarden();
    root.position.set(w.x || 0, 0, w.z || 0);
    this.scene.add(root);
    this.wardenActor = {
      id: w.id, root, parts,
      x: w.x || 0, z: w.z || 0, yaw: 0,
      hp: w.hp, maxHp: w.maxHp,
      phase: w.phase, seams: w.seams ?? w.seamsBroken ?? 0, seamsMax: w.seamsMax ?? WARDEN.weakness.seamsToBreak,
      state: 'idle', hitT: 0, lungeT: 0,
    };
    this.fx.shockwave(w.x || 0, w.z || 0, 0xff7a45, 18, 1.6);
    this.audio.bossPhase();
    return this.wardenActor;
  }

  updateWarden(w, dt) {
    const a = this.ensureWardenActor(w);
    // Smooth position/yaw follow so the colossus turns with weight.
    const tx = w.x ?? a.x;
    const tz = w.z ?? a.z;
    a.x += (tx - a.x) * Math.min(1, dt * 7);
    a.z += (tz - a.z) * Math.min(1, dt * 7);
    a.root.position.set(a.x, 0, a.z);

    const me = this.actors.get(this.myId);
    const want = me ? Math.atan2(me.root.position.x - a.x, me.root.position.z - a.z) : a.yaw;
    let diff = ((want - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    a.yaw += diff * Math.min(1, dt * 4);
    a.root.rotation.y = a.yaw;

    a.hp = w.hp; a.maxHp = w.maxHp; a.phase = w.phase;
    a.seamsBroken = w.seamsBroken ?? w.seams ?? 0;
    a.seamsMax = w.seamsMax ?? WARDEN.weakness.seamsToBreak;
    a.root.visible = w.alive !== false;
    if (!a.root.visible) return;

    // Idle breathing + heavy sway
    const t = performance.now() / 1000;
    a.parts.torso.position.y = 5.0 + Math.sin(t * 0.9) * 0.09;
    a.parts.torso.rotation.z = Math.sin(t * 0.6) * 0.02;
    a.parts.heartRing.rotation.z = t * 0.7;
    a.parts.heart.material.emissiveIntensity = 1.5 + Math.sin(t * 2.4) * 0.5;

    // Arms trail the body
    a.parts.arms.forEach((arm, i) => {
      arm.rotation.x = Math.sin(t * 0.8 + i * 0.7) * 0.08;
    });

    if (a.hitT > 0) { a.hitT -= dt; a.parts.torso.position.x = Math.sin(a.hitT * 60) * 0.06; }
    else a.parts.torso.position.x = 0;

    // Seams: lit while intact, dark + detached when broken. This IS the weakness UI.
    const broken = a.seamsBroken;
    a.parts.seams.forEach((seam, i) => {
      const isBroken = i < broken;
      seam.visible = !isBroken;
      if (!isBroken) {
        const pulse = 1.8 + Math.sin(t * 3.2 + i) * 0.9;
        seam.material.emissiveIntensity = w.exposed ? pulse * 2.2 : pulse;
      }
    });
    a.parts.visor.material.emissiveIntensity = w.staggered ? 3.4 : 2.0;
    a.parts.visor.material.emissive.setHex(w.staggered ? 0x8ad4ff : 0xff7a45);
  }

  removeWardenActor() {
    if (!this.wardenActor) return;
    this.fx.burst(this.wardenActor.x, 4, this.wardenActor.z, 0xff7a45, 40, 9, 0.2);
    this.fx.shockwave(this.wardenActor.x, this.wardenActor.z, 0xff7a45, 30, 2.4);
    this.scene.remove(this.wardenActor.root);
    this.wardenActor = null;
  }

  buildTrainingDummies() {
    // Training arena uses a few stationary targets so abilities can be tested
    if (this.missionId !== 'training') return;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      this.ensureEnemyActor('dummy' + i, 'nulltrooper', Math.cos(a) * 9, Math.sin(a) * 9, 0);
      this.enemies.get('dummy' + i).trainingDummy = true;
    }
  }

  /* ------------------------------ snapshot ingestion ------------------------------ */

  applySnapshot(snap, events) {
    const now = performance.now();
    this.snapshots.push({ at: now, data: snap });
    // keep ~1.5s of history
    while (this.snapshots.length > 40) this.snapshots.shift();

    // apply events immediately (they're one-shot)
    if (events) for (const ev of events) this.handleEvent(ev);

    // update mission-state HUD
    this.hudState = snap;
    if (snap.arenaHalf && this.world?.setExpandedMode) this.world.setExpandedMode(snap.arenaHalf > 50);
    if (snap.biome && this.world?.applyBiome) this.world.applyBiome(snap.biome);
    if (snap.customMap && this._appliedCustomMapId !== snap.customMap.id && this.world?.renderCustomMap) {
      this._appliedCustomMapId = snap.customMap.id;
      this.world.renderCustomMap(snap.customMap);
    }
    this.updateHudFromSnapshot(snap);
  }

  /** Interpolate between the two snapshots bracketing `now - INTERP_DELAY`. */
  getInterpolated(now) {
    if (this.snapshots.length === 0) return null;
    const target = now - INTERP_DELAY;
    if (this.snapshots.length === 1) return this.snapshots[0].data;
    for (let i = this.snapshots.length - 1; i >= 1; i--) {
      if (this.snapshots[i - 1].at <= target) {
        const a = this.snapshots[i - 1].data;
        const b = this.snapshots[i].data;
        const t = Math.min(1, Math.max(0, (target - this.snapshots[i - 1].at) / Math.max(1, this.snapshots[i].at - this.snapshots[i - 1].at)));
        return interpolateSnapshots(a, b, t);
      }
    }
    return this.snapshots[this.snapshots.length - 1].data;
  }

  /* ------------------------------ event handling ------------------------------ */

  handleEvent(ev) {
    const fx = this.fx;

    // Realm events are consumed by the realm controller (it owns the expedition UI).
    if (ev.type && ev.type.startsWith('realm_')) {
      this.onRealmEvent?.(ev);
      return;
    }
    if (ev.type && (ev.type.startsWith('hazard_') || ev.type.startsWith('warden_')
        || ev.type.startsWith('verdict_') || ev.type.startsWith('champion_'))) {
      this.onRealmEvent?.(ev);
      return;
    }
    switch (ev.type) {
      case 'attack': {
        const actor = this.actors.get(String(ev.playerId));
        if (actor) {
          actor.animState = ev.kind === 'heavy' ? 'attack_heavy' : 'attack_light';
          actor.attackElapsed = 0;
          actor.attackArm = Math.random() < 0.5 ? 'left' : 'right';
          const offset = ev.kind === 'heavy' ? 1.4 : 0.9;
          const col = actor.heroId === 'bulwark_seven' ? 0xD9AD55 : actor.heroId === 'voltgar' ? 0x9278C8 : actor.heroId === 'whisper' ? 0x34D399 : 0x28D7FF;
          fx.slashArc(ev.x, ev.y || 0, ev.z, ev.yaw, col, 1.0, ev.kind === 'heavy');
          fx.burst(ev.x + Math.sin(ev.yaw) * offset, 1.2, ev.z + Math.cos(ev.yaw) * offset, col, ev.hits ? 10 : 4, 4.5, 0.1);
        }
        if (actor?.isLocal) this.audio.swing();
        break;
      }
      case 'ability_cast': {
        const actor = this.actors.get(String(ev.playerId));
        if (actor) { actor.animState = 'cast'; actor.castElapsed = 0; }
        this.renderAbility(ev, actor);
        break;
      }
      case 'damage': {
        if (ev.targetType === 'boss') fx.damageNumber(ev.x, 3.6, ev.z, ev.amount, { crit: ev.crit, ult: ev.amount > 300 });
        else fx.damageNumber(ev.x, (ev.y || 1) + 1.2, ev.z, ev.amount, { crit: ev.crit });
        fx.impact(ev.x, (ev.y || 1) + 0.5, ev.z, ev.crit ? 0xffd166 : 0xff5566, ev.crit ? 2.2 : 1.2);
        fx.burst(ev.x, (ev.y || 1) + 0.6, ev.z, ev.crit ? 0xffd166 : 0xff5566, ev.crit ? 10 : 5, 5, 0.07);
        if (String(ev.sourceId ?? ev.playerId ?? this.myId) === String(this.myId)) fx.flashHitmarker(!!ev.crit);
        if (ev.crit) this.audio.crit();
        break;
      }
      case 'player_hit': {
        if (String(ev.playerId) === String(this.myId)) {
          fx.screenShake(0.35);
          this.flash('hit');
          this.audio.hurt();
        } else {
          this.pulseActor(ev.playerId, 0xff5566);
        }
        break;
      }
      case 'barrier_hit': fx.shockwave(ev.x, ev.z, 0x7fe8ff, 1.5, 0.25); break;
      case 'barrier_break': fx.burst(ev.x, 1.5, ev.z, 0x7fe8ff, 20, 8, 0.15); break;
      case 'barrier_deploy': fx.shockwave(ev.x, ev.z, 0x00e5ff, 3.2, 0.35); this.audio.shieldUp(); break;
      case 'loot_picked': {
        fx.burst(ev.x || 0, 1.2, ev.z || 0, 0xf5c451, 14, 6, 0.14);
        this.audio.objectiveDone();
        if (String(ev.playerId) === String(this.myId)) {
          this.showCenterMessage(`EQUIPPED · ${String(ev.name || 'SUPPLY').toUpperCase()}`, '#f5c451');
        }
        break;
      }
      case 'zone_phase': {
        this.showCenterMessage(`VOID STORM PHASE ${ev.phase} · SHRINKING`, '#ff3b5c');
        this.addKillfeed(`Safe Zone shrinking (${Math.round(ev.targetRadius)}m)`);
        this.audio.bossPhase();
        break;
      }
      case 'enemy_death': {
        fx.burst(ev.x, (ev.y || 1), ev.z, 0xd97706, 16, 6, 0.14);
        fx.flashLight(ev.x, (ev.y || 1.2), ev.z, 0xf5a623, 5.5, 14, 0.25);
        this.audio.enemyDeath();
        const e = this.enemies.get(ev.id);
        if (e) { this.scene.remove(e.root); this.enemies.delete(ev.id); }
        this.addKillfeed(`Null ${ev.typeId || 'hostile'} neutralised`);
        break;
      }
      case 'enemy_telegraph': {
        if (ev.kind === 'circle') fx.telegraphCircle(ev.x, ev.z, ev.radius, ev.until, ev.color || 0xff4444);
        else fx.telegraphLine(ev.x, ev.z, ev.yaw, ev.range, ev.width, ev.until, ev.color || 0xff4444);
        break;
      }
      case 'enemy_slam': fx.shockwave(ev.x, ev.z, 0xff7a3d, ev.radius, 0.5); fx.screenShake(0.2); this.audio.shockwave(); break;
      case 'boss_slam': fx.shockwave(ev.x, ev.z, 0xff6b3d, ev.radius, 0.7); fx.screenShake(0.8); this.audio.shockwave(); break;
      case 'boss_beam': fx.beam(ev.x, ev.z, ev.yaw, ev.range, ev.width, 0xff5a2b, 0.5); fx.screenShake(0.4); this.audio.lightning(); break;
      case 'boss_ring': fx.shockwave(ev.x, ev.z, ev.color || 0x8e6bff, ev.radius, 1.0); this.audio.charge(); break;
      case 'boss_core': fx.shockwave(ev.x, ev.z, 0xff6b3d, ev.radius, 0.9); fx.burst(ev.x, 4, ev.z, 0xff6b3d, 30, 10, 0.2); fx.screenShake(0.6); break;
      case 'boss_summon': fx.burst(ev.x, 3, ev.z, 0xd97706, 24, 8, 0.18); break;
      case 'boss_phase': {
        this.audio.bossPhase(); fx.screenShake(0.5);
        this.showCenterMessage(`PHASE ${ev.phase} · ${ev.name.toUpperCase()}`, '#ff7a3d');
        this.addKillfeed(`Grimslate enters ${ev.name}`);
        break;
      }
      case 'boss_stagger': fx.shockwave(ev.x, ev.z, 0xffd166, 6, 0.5); this.showCenterMessage('TITAN STAGGERED', '#ffd166'); break;
      case 'boss_death': {
        fx.burst(ev.x, 4, ev.z, 0xff6b3d, 60, 12, 0.3);
        for (let i = 0; i < 5; i++) setTimeout(() => fx.shockwave(ev.x, ev.z, 0xffd166, 8 + i * 4, 0.8), i * 120);
        if (this.bossActor) { this.scene.remove(this.bossActor.root); this.bossActor = null; }
        this.audio.victory();
        break;
      }
      case 'pylon_destroyed': {
        this.world.destroyPylon(ev.id);
        fx.burst(ev.x, 4.2, ev.z, 0xff4d6d, 30, 9, 0.16);
        fx.shockwave(ev.x, ev.z, 0xff4d6d, 8, 0.8);
        this.audio.objectiveDone();
        this.addKillfeed('Relay pylon severed');
        break;
      }
      case 'pylon_hit': break;
      case 'objective_complete': {
        this.showCenterMessage('OBJECTIVE COMPLETE', '#46e6a0');
        this.audio.objectiveDone();
        break;
      }
      case 'objective_progress': break;
      case 'player_downed': {
        if (String(ev.playerId) === String(this.myId)) this.showDowned(true);
        else { this.addKillfeed(`Squadmate downed`); }
        break;
      }
      case 'player_dead': {
        if (String(ev.playerId) === String(this.myId)) {
          this.showDowned(true, true);
          if (typeof ev.livesLeft === 'number') {
            this.showCenterMessage(
              ev.livesLeft > 0 ? `DOWN: ${ev.livesLeft} LIVES LEFT` : 'LAST LIFE LOST',
              '#ff6b7f',
            );
          }
        }
        break;
      }
      case 'player_respawn': {
        if (String(ev.playerId) === String(this.myId)) this.showDowned(false);
        break;
      }
      case 'player_revived': {
        if (String(ev.playerId) === String(this.myId)) this.showDowned(false);
        this.addKillfeed('Hero revived');
        break;
      }
      case 'dodge': {
        const a = this.actors.get(String(ev.playerId));
        if (a) {
          a.animState = 'dodge'; a.dodgeTimer = 0.3;
          fx.burst(a.x, (a.y || 0) + 0.85, a.z, 0x28D7FF, 10, 5.5, 0.08);
        }
        break;
      }
      case 'jump': break;
      case 'lightning_strike': {
        fx.burst(ev.x, 1, ev.z, ev.color || 0x66fcf1, 12, 8, 0.12);
        fx.shockwave(ev.x, ev.z, ev.color || 0x66fcf1, 4, 0.3);
        this.audio.lightning();
        break;
      }
      case 'chat': {
        this.addChat(ev.username, ev.text);
        break;
      }
      case 'wave_start': this.addKillfeed(`Wave ${ev.wave} inbound`); this.audio.bossPhase(); break;
      case 'mission_end': this.handleMissionEnd(ev); break;
      case 'emote': break;
      default: break;
    }
  }

  renderAbility(ev, actor) {
    const fx = this.fx;
    const color = ev.color || 0x5fc9ff;
    switch (ev.abilityId) {
      case 'repulsor_lance': {
        this.audio.repulsor();
        const from = { x: ev.x, z: ev.z };
        const to = { x: ev.x + Math.sin(ev.yaw) * 11, z: ev.z + Math.cos(ev.yaw) * 11 };
        this.trail(from, to, color);
        break;
      }
      case 'arc_barrier': this.audio.shieldUp(); fx.shieldBubble(ev.x, ev.y, ev.z, 4.2, color); break;
      case 'micro_swarm': this.audio.missile(); break;
      case 'orbital_lance': this.audio.ult(); fx.beam(ev.x, ev.z, ev.yaw, 42, 4.5, 0x7fe8ff, 1.1); fx.flashLight(ev.x, 3.2, ev.z, 0x28d7ff, 8, 22, 0.55); fx.screenShake(0.6); break;
      case 'shield_throw': this.audio.repulsor(); break;
      case 'brace_wall': this.audio.shieldUp(); fx.shockwave(ev.x, ev.z, 0xffd166, 5, 0.4); break;
      case 'linebreaker_charge': this.audio.charge(); break;
      case 'aegis_slam': this.audio.ult(); fx.shockwave(ev.x, ev.z, 0xffd166, 12, 0.9); fx.screenShake(0.7); break;
      case 'chain_arc': {
        this.audio.lightning();
        if (ev.chain) fx.lightning(ev.chain, color, 0.45);
        break;
      }
      case 'storm_step': {
        this.audio.blink();
        if (ev.from) fx.burst(ev.from.x, 1, ev.from.z, color, 16, 6, 0.14);
        if (ev.to) fx.shockwave(ev.to.x, ev.to.z, color, 4, 0.4);
        break;
      }
      case 'static_field': this.audio.charge(); fx.zone(ev.x, ev.z, 6, color, 6000); break;
      case 'skyfall': this.audio.ult(); break;
      case 'blink_cut': this.audio.blink(); if (ev.to) fx.burst(ev.to.x, 1.2, ev.to.z, color, 14, 6, 0.13); break;
      case 'smoke_veil': this.audio.blink(); fx.burst(ev.x, 1, ev.z, 0x333333, 24, 4, 0.22); break;
      case 'razor_fan': this.audio.blink(); fx.shockwave(ev.x, ev.z, color, 7, 0.35); break;
      case 'nightfall': this.audio.ult(); if (ev.target) { fx.burst(ev.target.x, 1.2, ev.target.z, 0x9dffcf, 30, 9, 0.16); fx.screenShake(0.5); } break;
      default: break;
    }
  }

  trail(from, to, color) {
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      setTimeout(() => {
        this.fx.burst(from.x + (to.x - from.x) * t, 1.2, from.z + (to.z - from.z) * t, color, 4, 3, 0.18);
      }, i * 18);
    }
  }

  pulseActor(id, color) {
    const a = this.actors.get(String(id));
    if (!a) return;
    this.fx.burst(a.x, a.y + 1.2, a.z, color, 5, 4, 0.1);
  }

  /* ------------------------------ per-frame actor sync ------------------------------ */

  syncActors(dt, now) {
    const interp = this.getInterpolated(now);
    if (!interp) return;

    // Players
    const seen = new Set();
    for (const p of interp.players) {
      seen.add(String(p.id));
      let actor = this.actors.get(String(p.id));
      if (!actor) actor = this.ensurePlayerActor(String(p.id), p.username, p.heroId, p.appearance || null);

      // velocity for animation
      const dx = p.x - actor.lastX, dz = p.z - actor.lastZ;
      actor.visualSpeed = Math.hypot(dx, dz) / Math.max(0.001, dt);
      actor.lastX = p.x; actor.lastZ = p.z;
      if (actor.visualSpeed > 12) actor.visualSpeed = 0; // teleport guard

      // Stride footsteps, surface-aware dust & landing camera dip for local player
      if (String(p.id) === String(this.myId) && p.state === 'alive') {
        const speed = actor.visualSpeed || 0;
        const airborne = p.y > (heightAt(p.x, p.z) + 0.22);
        if (this.wasMyAirborne && !airborne) {
          const surf = this.world?.biomeId === 'arctic_citadel' ? 'ice' : this.world?.biomeId === 'forbidden_vault' ? 'stone' : 'asphalt';
          this.audio.footstep(surf, true);
          this.camRecoilY = -0.22;
          if (!this.isSoftwareRenderer) this.fx.burst(p.x, p.y + 0.08, p.z, 0x94a3b8, 5, 2.4, 0.055);
        }
        this.wasMyAirborne = airborne;
        if (!airborne && speed > 1.5) {
          this.stepAccum += speed * dt;
          if (this.stepAccum >= 2.35) {
            this.stepAccum = 0;
            const sprinting = speed > (actor.heroStats?.moveSpeed || 6.8) * 1.15;
            const surf = this.world?.biomeId === 'arctic_citadel' ? 'ice' : this.world?.biomeId === 'forbidden_vault' ? 'stone' : this.world?.biomeId === 'harbor_docks' ? 'water' : 'asphalt';
            this.audio.footstep(surf, sprinting);
            if (sprinting && !this.isSoftwareRenderer) this.fx.burst(p.x, p.y + 0.06, p.z, 0x64748b, 2, 1.4, 0.04);
          }
        }
      }

      // position/yaw with light smoothing on top of interp
      actor.x = p.x; actor.y = p.y; actor.z = p.z;
      actor.root.position.set(p.x, p.y, p.z);
      let yawDiff = p.yaw - actor.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      actor.yaw += yawDiff * Math.min(1, dt * 14);
      actor.root.rotation.y = actor.yaw;

      // animation state
      actor.animState = this.resolveAnimState(actor, p, dt);
      actor.hp = p.hp; actor.maxHp = p.maxHp;
      actor.snap = p;

      // hero stats for animator speed reference
      const hero = HEROES[p.heroId];
      if (hero) actor.heroStats = hero.base;

      this.animator.update(actor, dt);

      // Orbiting cosmetic companion drone
      const petId = p.equippedPet || 'aegis_spark';
      if (p.state !== 'dead') {
        let drone = this.petActors.get(String(p.id));
        if (!drone || drone.userData.petId !== petId) {
          if (drone) this.scene.remove(drone);
          const col = COMPANION_PETS[petId]?.color || 0x00e5ff;
          drone = buildPetDrone(petId, col);
          this.scene.add(drone);
          this.petActors.set(String(p.id), drone);
        }
        const orbit = now * 0.0022 + (actor.phaseOffset || 0);
        drone.position.set(
          p.x + Math.cos(orbit) * 0.95,
          p.y + 1.9 + Math.sin(now * 0.004) * 0.12,
          p.z + Math.sin(orbit) * 0.95,
        );
        if (drone.userData.ring) drone.userData.ring.rotation.z += dt * 3.2;
        drone.visible = !p.stealth;
      }
    }
    // remove players and drones no longer present
    for (const id of [...this.actors.keys()]) {
      if (!seen.has(id)) {
        this.scene.remove(this.actors.get(id).root);
        this.actors.delete(id);
        const dr = this.petActors.get(id);
        if (dr) { this.scene.remove(dr); this.petActors.delete(id); }
      }
    }

    // Enemies
    const seenE = new Set();
    for (const e of interp.enemies) {
      seenE.add(e.id);
      const actor = this.enemies.get(e.id) || this.ensureEnemyActor(e.id, e.typeId, e.x, e.z, e.y);
      // lerp toward snapshot position for smoothness
      actor.x += (e.x - actor.x) * Math.min(1, dt * 12);
      actor.z += (e.z - actor.z) * Math.min(1, dt * 12);
      actor.y += ((e.y ?? 0) - actor.y) * Math.min(1, dt * 12);
      actor.root.position.set(actor.x, actor.y, actor.z);
      let yd = e.yaw - actor.yaw;
      while (yd > Math.PI) yd -= Math.PI * 2;
      while (yd < -Math.PI) yd += Math.PI * 2;
      actor.yaw += yd * Math.min(1, dt * 10);
      actor.root.rotation.y = actor.yaw;
      actor.hp = e.hp; actor.maxHp = e.maxHp;
      // simple enemy animation: bob + windup tell
      const t = now / 1000 + (e.id.charCodeAt(1) || 0);
      if (e.state === 'windup') {
        actor.parts.body.position.y = 1.1 + Math.sin(t * 30) * 0.06;
        actor.root.scale.setScalar(1.06);
      } else {
        actor.root.scale.setScalar(1);
        actor.parts.body.position.y = 1.1 + Math.sin(t * 6) * 0.02;
      }
      if (actor.parts.rotor) actor.parts.rotor.rotation.y += dt * 20;
      // stealth enemies flicker
      if (e.stealthed) actor.root.visible = Math.sin(t * 8) > -0.4;
      else actor.root.visible = true;
      // health bar proxy visual (scaled tint)
      if (e.hp < e.maxHp * 0.35 && actor.parts.body.material) {
        actor.parts.body.material.emissive?.setHex?.(0x330000);
      }
    }
    for (const [id, a] of [...this.enemies]) {
      if (!seenE.has(id) && !a.trainingDummy) { this.scene.remove(a.root); this.enemies.delete(id); }
    }

    // Boss: the Realm's guardian is drawn by syncWarden(), so skip Grimslate there.
    if (interp.boss && !this.hasRealmGuardian) {
      const b = this.ensureBossActor(interp.boss.maxHp);
      b.x += (interp.boss.x - b.x) * Math.min(1, dt * 8);
      b.z += (interp.boss.z - b.z) * Math.min(1, dt * 8);
      b.root.position.set(b.x, b.y || 0, b.z);
      b.yaw += (interp.boss.yaw - b.yaw) * Math.min(1, dt * 5);
      b.root.rotation.y = b.yaw;
      b.hp = interp.boss.hp; b.maxHp = interp.boss.maxHp; b.snap = interp.boss;
      // idle animation
      const t = now / 1000;
      b.root.position.y = Math.sin(t * 0.8) * 0.15;
      b.parts.hollow.rotation.y += dt * 0.8;
      b.parts.coreRing.rotation.z += dt * 0.5;
      // arms sway
      b.parts.arms[0].rotation.x = Math.sin(t * 0.9) * 0.12;
      b.parts.arms[1].rotation.x = Math.sin(t * 0.9 + 1) * 0.12;
      if (interp.boss.staggered) { b.parts.torso.rotation.x = 0.5; b.parts.hollow.material.emissiveIntensity = 4; }
      else { b.parts.torso.rotation.x = 0; b.parts.hollow.material.emissiveIntensity = 2.2; }
      if (!this.hasRealmGuardian) this.updateBossHud(interp.boss);
    } else if (this.bossActor) {
      this.scene.remove(this.bossActor.root);
      this.bossActor = null;
    }
    if (!interp.boss || this.hasRealmGuardian) {
      document.getElementById('hud-boss').classList.remove('active');
    }

    // Zones / barriers
    this.syncZonesAndBarriers(interp, now);

    // 3D Live Objective Waypoint Ring
    this.updateObjectiveWaypoint(interp, now);

    // Projectiles via lightweight actors
    this.syncProjectiles(interp);

    // pickups/interact prompt handled in main loop
    this.interactTargetId = this.findInteractable(interp);
  }

  resolveAnimState(actor, p, dt) {
    if (actor.dodgeTimer > 0) { actor.dodgeTimer -= dt; return 'dodge'; }
    if (actor.attackElapsed !== null && (actor.animState === 'attack_light' || actor.animState === 'attack_heavy')) {
      actor.attackElapsed += dt;
      const dur = actor.animState === 'attack_heavy' ? 0.6 : 0.35;
      if (actor.attackElapsed < dur) return actor.animState;
    }
    if (actor.animState === 'cast') {
      actor.castElapsed += dt;
      if (actor.castElapsed < 0.45) return 'cast';
    }
    if (p.state === 'downed') return 'downed';
    if (p.state === 'dead') return 'dead';
    if (p.blocking) return 'block';
    if (p.airborne) return 'airborne';
    if (actor.visualSpeed > 7.5) return 'sprint';
    if (actor.visualSpeed > 0.6) return 'walk';
    return 'idle';
  }

  syncZonesAndBarriers(interp, now) {
    const seenZ = new Set();
    for (const z of interp.zones || []) {
      seenZ.add(z.id);
      if (!this.zoneActors.has(z.id)) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(z.radius, z.radius, 1.6, 24, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x66fcf1, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        m.position.set(z.x, 0.8, z.z);
        this.scene.add(m);
        this.zoneActors.set(z.id, m);
      }
    }
    for (const [id, m] of this.zoneActors) if (!seenZ.has(id)) { this.scene.remove(m); this.zoneActors.delete(id); }

    const seenB = new Set();
    for (const b of interp.barriers || []) {
      seenB.add(b.id);
      let m = this.barrierActors.get(b.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.SphereGeometry(b.radius, 20, 14),
          new THREE.MeshBasicMaterial({ color: 0x7fe8ff, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        m.position.set(b.x, 1, b.z);
        this.scene.add(m);
        this.barrierActors.set(b.id, m);
      }
      m.rotation.y += 0.01;
      m.material.opacity = 0.12 + 0.1 * (b.hp / b.maxHp);
    }
    for (const [id, m] of this.barrierActors) if (!seenB.has(id)) { this.scene.remove(m); this.barrierActors.delete(id); }

    // Battle Royale loot crates
    const seenL = new Set();
    for (const l of interp.loot || []) {
      seenL.add(l.id);
      let mesh = this.lootActors.get(l.id);
      if (!mesh) {
        const col = l.color || 0xf5c451;
        mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(l.isAirdrop ? 0.65 : 0.45, 0),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.4, metalness: 0.4, roughness: 0.25 }),
        );
        mesh.position.set(l.x, 0.9, l.z);
        this.scene.add(mesh);
        this.lootActors.set(l.id, mesh);
      }
      mesh.rotation.y += 0.03;
      mesh.position.y = 0.85 + Math.sin(now * 0.004 + l.x) * 0.15;
    }
    for (const [id, m] of this.lootActors) if (!seenL.has(id)) { this.scene.remove(m); this.lootActors.delete(id); }

    // Battle Royale Void Storm containment dome
    if (interp.safeZone) {
      if (!this.safeZoneMesh) {
        this.safeZoneMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(1, 1, 22, 48, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xff3b5c, transparent: true, opacity: 0.22,
            side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
          }),
        );
        this.scene.add(this.safeZoneMesh);
      }
      this.safeZoneMesh.position.set(interp.safeZone.x, 11, interp.safeZone.z);
      this.safeZoneMesh.scale.set(interp.safeZone.radius, 1, interp.safeZone.radius);
    } else if (this.safeZoneMesh) {
      this.scene.remove(this.safeZoneMesh);
      this.safeZoneMesh = null;
    }
  }

  updateObjectiveWaypoint(interp, now) {
    if (!this.scene || !interp) return;
    if (!this.waypointGroup) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.05, 0.06, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 }),
      );
      ring.rotation.x = Math.PI / 2;
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32),
        new THREE.MeshBasicMaterial({ color: 0xf5c451 }),
      );
      diamond.position.y = 1.6;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.22, 16, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8, transparent: true, opacity: 0.22,
          side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
        }),
      );
      beam.position.y = 8.2;
      g.add(ring, diamond, beam);
      g.userData = { ring, diamond };
      this.scene.add(g);
      this.waypointGroup = g;
    }
    const me = interp.players?.find((p) => String(p.id) === String(this.myId));
    if (!me) { this.waypointGroup.visible = false; return; }

    let target = null;
    let bestD = Infinity;
    for (const py of interp.pylons || []) {
      if (!py.alive) continue;
      const d = Math.hypot(py.x - me.x, py.z - me.z);
      if (d < bestD) { bestD = d; target = { x: py.x, z: py.z }; }
    }
    if (!target && interp.boss && interp.boss.hp > 0) {
      target = { x: interp.boss.x, z: interp.boss.z };
    }
    if (!target && interp.enemies?.length) {
      for (const e of interp.enemies) {
        if (e.hp <= 0) continue;
        const d = Math.hypot(e.x - me.x, e.z - me.z);
        if (d < bestD) { bestD = d; target = { x: e.x, z: e.z }; }
      }
    }
    if (!target && interp.safeZone) {
      target = { x: interp.safeZone.x, z: interp.safeZone.z };
    }
    if (!target) { this.waypointGroup.visible = false; return; }

    this.waypointGroup.visible = true;
    this.waypointGroup.position.set(target.x, 0.2, target.z);
    const { ring, diamond } = this.waypointGroup.userData;
    ring.rotation.z = now * 0.0025;
    diamond.rotation.y = now * 0.003;
    diamond.position.y = 1.65 + Math.sin(now * 0.004) * 0.25;
  }

  syncProjectiles(interp) {
    const all = [...(interp.projectiles || []), ...(interp.enemyProjectiles || [])];
    const seen = new Set();
    for (const p of all) {
      seen.add(p.id);
      let mesh = this.payloadActors.get(p.id);
      if (!mesh) {
        const color = p.color || 0xff7744;
        mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
        const glow = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
        mesh.add(glow);
        this.scene.add(mesh);
        this.payloadActors.set(p.id, mesh);
      }
      mesh.position.set(p.x, p.y, p.z);
    }
    for (const [id, m] of this.payloadActors) if (!seen.has(id)) { this.scene.remove(m); this.payloadActors.delete(id); }
  }

  findInteractable(interp) {
    if (!interp) return null;
    const me = interp.players.find((p) => String(p.id) === String(this.myId));
    if (!me) return null;
    for (const item of interp.loot || []) {
      if (Math.hypot(item.x - me.x, item.z - me.z) <= 3.5) {
        return { type: 'loot', id: item.id, name: item.name, x: item.x, z: item.z };
      }
    }
    for (const py of interp.pylons || []) {
      if (py.alive && Math.hypot(py.x - me.x, py.z - me.z) <= 4.2) return { type: 'pylon', id: py.id, x: py.x, z: py.z };
    }
    // revive downed teammate
    for (const p of interp.players) {
      if (p.state === 'downed' && String(p.id) !== String(this.myId) && Math.hypot(p.x - me.x, p.z - me.z) <= 3.5) {
        return { type: 'revive', id: p.id, x: p.x, z: p.z, name: p.username };
      }
    }
    return null;
  }

  /* ------------------------------ HUD driven from snapshot ------------------------------ */

  updateHudFromSnapshot(snap) {
    if (!this.hudSync) return;
    this.hudSync(snap);
  }

  updateBossHud(boss) {
    const hud = document.getElementById('hud-boss');
    hud.classList.add('active');
    // Name/phase come from the snapshot, never from a hardcoded string: the bar is
    // reused by different missions and used to render "GRIMSLATE · UNDEFINED".
    document.getElementById('boss-name').textContent = boss.name || 'GUARDIAN';
    document.getElementById('boss-phase').textContent =
      boss.phaseName ? `${boss.phaseName} · Phase ${boss.phase}` : `Phase ${boss.phase ?? 1}`;
    const pct = Math.max(0, boss.hp / boss.maxHp) * 100;
    document.getElementById('boss-fill').style.width = pct + '%';
  }

  /* ------------------------------ camera ------------------------------ */

  updateCamera(dt, input) {
    let me = this.actors.get(String(this.myId));
    if (!me) return;
    if (me.snap?.state === 'dead') {
      const aliveMate = [...this.actors.values()].find((a) => !a.isLocal && a.snap?.state === 'alive');
      if (aliveMate) {
        me = aliveMate;
        this.spectatingName = aliveMate.username;
      } else {
        this.spectatingName = null;
      }
    } else {
      this.spectatingName = null;
    }

    // lock-on: aim camera toward target
    let targetYaw = input.camYaw;
    if (this.lockedId) {
      const tgt = this.enemies.get(this.lockedId) || (this.bossActor && this.lockedId === 'boss_grimslate' ? this.bossActor : null);
      if (tgt && tgt.hp > 0) {
        const desired = Math.atan2(tgt.x - me.x, tgt.z - me.z);
        let diff = desired - (input.camYaw + Math.PI);
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        input.camYaw -= diff * Math.min(1, dt * 6);
      } else {
        this.lockedId = null;
      }
    }

    const aiming = !!input?.isAiming?.();
    const sprinting = !!input?.isSprinting?.() && (input?.getMoveVector?.().mag || 0) > 0.2;
    const shoulderOffset = aiming ? 0.54 : 0.72;
    const rightX = Math.cos(input.camYaw) * shoulderOffset;
    const rightZ = -Math.sin(input.camYaw) * shoulderOffset;

    const focusY = me.y + 1.54;
    const focus = new THREE.Vector3(me.x + rightX, focusY, me.z + rightZ);

    // Camera position on an Over-The-Shoulder TPS sphere around focus
    const pitch = input.camPitch;
    const dist = input.camDist;
    const offset = new THREE.Vector3(
      Math.sin(input.camYaw) * Math.cos(pitch) * dist,
      Math.sin(pitch) * dist + 0.88,
      Math.cos(input.camYaw) * Math.cos(pitch) * dist,
    );

    // Occlusion: pull camera in if geometry is between focus and camera
    let finalDist = dist;
    const dir = offset.clone().normalize();
    for (let d = 0.6; d < dist; d += 0.4) {
      const testP = focus.clone().addScaledVector(dir, d);
      if (this.pointInSolid(testP.x, testP.z)) { finalDist = Math.max(2.0, d - 0.3); break; }
    }
    offset.setLength(finalDist);

    const desiredPos = focus.clone().add(offset);
    desiredPos.y = Math.max(desiredPos.y, heightAt(desiredPos.x, desiredPos.z) + 1.15);

    // Spring smoothing + landing dip + recoil kick + dynamic FoV punch for sprint & ADS precision
    this.camRecoilY *= Math.exp(-10 * dt);
    this.camRecoilPitch *= Math.exp(-12 * dt);
    desiredPos.y += this.camRecoilY;
    const k = 1 - Math.exp(-15 * dt);
    this.camera.position.lerp(desiredPos, k);

    const targetFov = this.reduceMotion ? 60 : (aiming ? 46 : sprinting ? 68 : 60);
    if (Math.abs(this.camera.fov - targetFov) > 0.15) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-10 * dt));
      this.camera.updateProjectionMatrix();
    }

    const ch = document.getElementById('crosshair');
    if (ch) {
      ch.classList.toggle('ads', aiming);
      ch.classList.toggle('sprint', sprinting);
      ch.classList.toggle('firing', !!(input?.mouse?.downLeft || input?.touch?.fireHeld));
    }

    if (!this.reduceMotion) {
      const shake = this.fx.getShakeOffset();
      this.camera.position.x += shake.x;
      this.camera.position.y += shake.y;
    }

    this.camera.lookAt(focus.x, focus.y + 0.32 + this.camRecoilPitch, focus.z);
  }

  pointInSolid(x, z) {
    // reuse world colliders via heightAt + a simple check against tall objects
    for (const m of this.world.objects) {
      const pos = m.position;
      if (Math.abs(x - pos.x) < 3 && Math.abs(z - pos.z) < 3) return true;
    }
    return false;
  }

  /* ------------------------------ main loop ------------------------------ */

  loop() {
    if (!this.running) {
      this._rafId = null;
      return;
    }
    const now = performance.now();
    let dt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (dt > 0.1) dt = 0.1; // clamp for tab-outs

    // fps
    this.frameCount++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.frameCount / this.fpsTimer);
      this.frameCount = 0; this.fpsTimer = 0;
      const el = document.getElementById('fps-counter');
      if (el && this.showFps) el.textContent = `${this.fps} FPS · ${this.renderer.info.render.triangles.toLocaleString()} tris`;
    }

    if (this.world) this.world.update(dt);
    if (this.running) {
      this.syncActors(dt, now);
      this.syncWarden(dt);
      this.mouseLookCamera(dt);
      this.updateCamera(dt, this.inputRef);
    }
    if (this.fx) this.fx.update(dt);
    if (this.hudFrame) this.hudFrame(dt, now);

    if (this.renderer) this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareRenderer) {
      // Yield enough idle headroom on CPU-rasterized WebGL so input/WS timers & screenshots stay responsive.
      setTimeout(() => {
        if (this.running) this._rafId = requestAnimationFrame(() => this.loop());
        else this._rafId = null;
      }, 48);
    } else {
      this._rafId = requestAnimationFrame(() => this.loop());
    }
  }

  mouseLookCamera(dt) {
    // input update already applied in main loop; here we only smooth
  }

  /* ------------------------------ HUD helpers ------------------------------ */

  showCenterMessage(text, color) {
    const el = document.getElementById('hud-center-msg');
    const d = document.createElement('div');
    d.className = 'center-msg';
    d.textContent = text;
    d.style.color = color || '#5fc9ff';
    el.innerHTML = '';
    el.appendChild(d);
    setTimeout(() => { if (d.parentNode) d.remove(); }, 2200);
  }

  addKillfeed(text) {
    const feed = document.getElementById('killfeed');
    const d = document.createElement('div');
    d.className = 'kf-item';
    d.textContent = text;
    feed.prepend(d);
    while (feed.children.length > 6) feed.lastChild.remove();
    setTimeout(() => d.remove(), 5000);
  }

  addChat(username, text) {
    const log = document.getElementById('chat-log');
    const d = document.createElement('div');
    d.className = 'chat-line';
    d.innerHTML = `<span class="u">${escapeHtml(username)}</span>: ${escapeHtml(text)}`;
    log.appendChild(d);
    while (log.children.length > 8) log.firstChild.remove();
    setTimeout(() => d.remove(), 20000);
  }

  flash(kind) {
    const el = document.getElementById('status-flash');
    // A full-screen colour flash is exactly what photosensitive and motion-sensitive
    // players need suppressed, so honour the preference here too.
    if (this.reduceMotion) { el.className = 'status-flash'; el.style.opacity = '0'; return; }
    el.className = 'status-flash ' + kind;
    el.style.opacity = '1';
    setTimeout(() => { el.style.opacity = '0'; }, 160);
  }

  showDowned(show, dead = false) {
    const el = document.getElementById('downed-overlay');
    el.classList.toggle('active', show);
    if (show) {
      document.getElementById('downed-title').textContent = dead ? 'Killed In Action' : 'Downed';
      document.getElementById('downed-sub').textContent = dead ? 'Respawning…' : 'Awaiting squad revive';
    }
  }

  handleMissionEnd(ev) {
    this.missionEndPayload = ev.payload || ev;
    if (this.missionEndCallback) this.missionEndCallback(this.missionEndPayload);
  }
}

/* ------------------------------ helpers ------------------------------ */

function interpolateSnapshots(a, b, t) {
  const lerp = (x, y) => x + (y - x) * t;
  const players = b.players.map((bp) => {
    const ap = a.players.find((p) => p.id === bp.id) || bp;
    return {
      ...bp,
      x: lerp(ap.x, bp.x), y: lerp(ap.y, bp.y), z: lerp(ap.z, bp.z),
      hp: bp.hp, maxHp: bp.maxHp, shield: bp.shield, state: bp.state,
    };
  });
  const enemies = b.enemies.map((be) => {
    const ae = a.enemies.find((e) => e.id === be.id) || be;
    return { ...be, x: lerp(ae.x, be.x), y: lerp(ae.y || 0, be.y || 0), z: lerp(ae.z, be.z) };
  });
  let boss = b.boss;
  if (b.boss && a.boss) boss = { ...b.boss, x: lerp(a.boss.x, b.boss.x), z: lerp(a.boss.z, b.boss.z) };
  return { ...b, players, enemies, boss };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export default GameClient;
