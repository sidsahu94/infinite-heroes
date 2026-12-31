/**
 * INFINITE HEROES — The Forbidden Realm :: authoritative room
 * =====================================================================
 * Extends the combat `Room` with the eight-stage expedition state machine:
 *
 *   briefing → exploration → puzzles → guardian → verdict → resolved
 *
 * Authority rules (the reason this class exists):
 *  • PUZZLE SOLUTIONS NEVER LEAVE THE SERVER. Only `public` views are broadcast.
 *  • Puzzle answers arrive as `realm_action{ type:'puzzle_answer' }` and are
 *    validated here. A cheat client cannot mark a seal complete.
 *  • Hazard damage is applied here on the server clock, not by the client.
 *  • Discovery credit, resource totals and crafting are computed here.
 *  • The Verdict winner is decided from server-recorded contribution, and the
 *    champion reward is granted through ONE idempotent, audited transaction.
 */

import { Room } from './room.js';
import { generateExpedition } from './realmgen.js';
import {
  REALM, PUZZLE_KINDS, HAZARDS, RESOURCES, CRAFTABLES, WARDEN, VERDICT,
  CHAMPION_REWARDS, STAGE_ORDER, DISCOVERY_NODES, SECRET_CHAMBER, RADII,
} from '../../shared/realm.js';
import { dist2D, makeRng } from '../../shared/world.js';
import { GAME } from '../../shared/content.js';

export class RealmRoom extends Room {
  constructor(opts = {}) {
    super({ ...opts, missionId: opts.missionId || 'forbidden_realm' });
    this.isRealm = true;
    this.realmStage = 'briefing';
    this.stageEnteredAt = 0;
    this.expedition = null;

    /** puzzleId -> { state, solvedBy, solvedAt, attempts, hintUsed, timeLeftMs, presses:Set } */
    this.puzzleState = {};
    this.discovered = new Set();
    this.secretOpened = false;

    /** playerId -> { scrap, charge, ember, relic } */
    this.inventories = new Map();
    /** playerId -> { craftId: readyAt } */
    this.craftCooldowns = new Map();
    /** playerId -> contribution record used for the Verdict + reward tiebreak */
    this.contribution = new Map();

    this.hazardTimers = {};
    this.hazardRng = makeRng((opts.seed || Date.now()) >>> 0);

    this.warden = null;
    this.seamsBroken = 0;
    this.wardenStagger = 0;

    this.verdict = null;
    this.champion = null;
    this.rewardGranted = false;
    this.realmLog = [];

    this.seed = opts.seed || (Date.now() & 0x7fffffff);
    this.difficulty = opts.difficulty || 'adept';
    this.lives = GAME.soloLives;
    // The Realm controls its own enemy pacing (spawnRealmPatrol) — never a wave treadmill.
    this.suppressAutoWave = true;
    // ...and its own guardian AI (updateWarden), which is not Grimslate's state machine.
    this.ownsBossAI = true;
  }

  /* ══════════════════════════════════════════════════════════════
     lifecycle
     ══════════════════════════════════════════════════════════════ */

  addPlayer(user, heroId, unlockedSkills = []) {
    const p = super.addPlayer(user, heroId, unlockedSkills);
    // A longer opening grace than a standard mission: the expedition starts with a
    // briefing, and players should not be hit before they know where they are.
    p.invulnUntil = this.now + 8000;
    this.inventories.set(p.id, { scrap: 0, charge: 0, ember: 0, relic: 0 });
    this.craftCooldowns.set(p.id, {});
    this.contribution.set(p.id, {
      damageToWarden: 0, puzzleSolved: 0, discovery: 0, hazardSurvived: 0,
      puzzlesSolo: 0, discoveriesFirst: 0,
    });
    return p;
  }

  start() {
    if (this.state === 'running') return;

    // Generate + validate the expedition BEFORE the match is live. A generator
    // failure surfaces here rather than mid-run.
    this.expedition = generateExpedition({
      seed: this.seed,
      squadSize: this.players.size,
      difficulty: this.difficulty,
    });
    this.syncObjectives();

    for (const p of this.expedition.puzzles) {
      this.puzzleState[p.id] = {
        state: 'locked',            // locked | active | solved | failed
        solvedBy: null,
        solvedAt: null,
        attempts: 0,
        hintsUsed: 0,
        timeLimitMs: p.timeLimitSec * 1000,
        timeLeftMs: p.timeLimitSec * 1000,
        presses: new Set(),
        pressDeadline: 0,
      };
    }
    for (const h of this.expedition.hazards) {
      this.hazardTimers[h.id] = { phase: 'idle', nextAt: h.phaseOffset || 0 };
    }

    super.start();
    this.realmStage = 'briefing';
    this.stageEnteredAt = 0;

    this.emit({
      type: 'realm_start',
      expedition: this.publicExpedition(),
      stages: STAGE_ORDER,
      difficulty: this.difficulty,
      squad: [...this.players.values()].map((p) => ({
        id: p.id, username: p.username, heroId: p.heroId,
      })),
    });

    // Briefing is a short, skippable beat, then exploration opens.
    this.schedule(6000, () => this.enterStage('exploration'));
    this.logRealm('expedition_generated', {
      seed: this.seed, difficulty: this.difficulty,
      puzzles: this.expedition.puzzles.map((p) => p.kind),
      squadSize: this.players.size,
    });
  }

  /* ══════════════════════════════════════════════════════════════
     realm enemy pacing
     ══════════════════════════════════════════════════════════════ */

  /**
   * Spawn a finite patrol appropriate to the stage and squad size.
   * The Realm deliberately does NOT use the mission wave treadmill: exploration and
   * puzzle stages must be survivable, or the expedition becomes a shooting gallery
   * you cannot leave.
   */
  spawnRealmPatrol(stage) {
    const squad = Math.max(1, Math.min(4, this.players.size));

    // Exploration is for exploring. A solo expedition faces no patrol at all, and a
    // squad faces a light one — enough for texture, not enough to fight the mode.
    let specs;
    if (stage === 'exploration') {
      specs = squad === 1 ? {} : { nulltrooper: squad - 1 };
    } else {
      // Puzzles are a reading-and-thinking stage. A solo player is never shot at while
      // solving; a squad faces light interference that makes the coordination seal
      // meaningful, and it does not respawn.
      specs = squad === 1 ? {} : { nulltrooper: squad, phantom: squad >= 3 ? 1 : 0 };
    }

    if (Object.keys(specs).length === 0) {
      this.emit({ type: 'realm_patrol', stage, count: 0, note: 'The ruin is quiet.' });
      return;
    }

    const spawnPts = [
      { x: 0, z: -38 }, { x: 38, z: 0 }, { x: 0, z: 38 }, { x: -38, z: 0 },
      { x: -30, z: -30 }, { x: 30, z: 30 },
    ];
    let i = 0;
    for (const [type, n] of Object.entries(specs)) {
      for (let k = 0; k < n; k++) {
        const pt = spawnPts[i++ % spawnPts.length];
        this.spawnEnemyAt(type, pt.x + (Math.random() - 0.5) * 8, pt.z + (Math.random() - 0.5) * 8);
      }
    }
    this.emit({ type: 'realm_patrol', stage, count: this.enemies.size });
  }

  /* ══════════════════════════════════════════════════════════════
     public projection — what the client is allowed to know
     ══════════════════════════════════════════════════════════════ */

  publicExpedition() {
    if (!this.expedition) return null;
    return {
      name: this.expedition.name,
      difficulty: this.expedition.difficulty,
      squadSize: this.expedition.squadSize,
      // The seed is deliberately NOT published: with it, a client could attempt
      // to regenerate the expedition. Only an opaque run id is exposed.
      runId: this.expedition.runToken,
      modifiers: this.expedition.modifiers,
      discoveries: this.expedition.discoveries,
      hazards: this.expedition.hazards.map((h) => ({
        id: h.id, x: h.x, z: h.z, radius: h.radius,
        name: HAZARDS[h.id].name, colour: HAZARDS[h.id].colour,
        counter: HAZARDS[h.id].counter,
      })),
      resources: this.expedition.resources,
      // NOTE: `public` only. `solution` is never included.
      puzzles: this.expedition.puzzles.map((p) => ({
        id: p.id,
        kind: p.kind,
        name: PUZZLE_KINDS[p.kind].name,
        instruction: PUZZLE_KINDS[p.kind].instruction,
        altar: p.altar,
        public: p.public,
        hintsTotal: p.hintsTotal,
        requiresPlayers: PUZZLE_KINDS[p.kind].requiresPlayers || 1,
      })),
    };
  }

  /**
   * Keep the mission objective list honest. The HUD renders this directly, so a
   * stale entry is a lie shown to the player.
   */
  syncObjectives() {
    if (this.expedition) {
      const ex = this.objectives.find((o) => o.type === 'realm_discovery');
      if (ex) ex.count = this.expedition.discoveries.length;
      const sl = this.objectives.find((o) => o.type === 'realm_seals');
      if (sl) sl.count = this.expedition.puzzles.length;
    }
    const stageIdx = STAGE_ORDER.indexOf(this.realmStage);
    const reached = (s) => stageIdx >= STAGE_ORDER.indexOf(s);
    const solved = this.expedition
      ? this.expedition.puzzles.filter((p) => this.puzzleState[p.id]?.state === 'solved').length
      : 0;
    const glyphs = this.expedition ? this.expedition.discoveries.filter(
      (d) => this.discovered.has(d.id)).length : 0;

    for (const o of this.objectives) {
      switch (o.type) {
        case 'realm_discovery':
          o.progress = glyphs;
          o.count = this.expedition?.discoveries.length || o.count;
          o.done = o.progress >= o.count;
          break;
        case 'realm_seals':
          o.progress = Math.min(o.count, solved);
          o.count = this.expedition?.puzzles.length || 3;
          o.done = reached('guardian');
          break;
        case 'realm_guardian':
          o.progress = this.warden && !this.warden.alive ? 1 : 0;
          o.count = 1;
          o.done = reached('verdict');
          break;
        case 'realm_verdict':
          o.progress = this.verdictResult ? 1 : 0;
          o.count = 1;
          o.done = !!this.verdictResult;
          break;
        default:
          break;
      }
    }
  }

  /* ══════════════════════════════════════════════════════════════
     stage machine
     ══════════════════════════════════════════════════════════════ */

  enterStage(stage) {
    if (!STAGE_ORDER.includes(stage)) return;
    const prev = this.realmStage;
    if (prev === stage) return;
    this.realmStage = stage;
    this.stageEnteredAt = this.now;
    this.emit({ type: 'realm_stage', stage, prev, at: Math.round(this.now) });
    this.logRealm('stage_enter', { stage, prev });
    this.syncObjectives();

    switch (stage) {
      case 'exploration':
        // A bounded patrol, scaled to squad size. Once cleared, the ruin stays quiet
        // so exploration and puzzle-solving are not punished by an endless treadmill.
        this.spawnRealmPatrol('exploration');
        break;

      case 'puzzles':
        // Interference while solving: a light force that does NOT respawn.
        this.spawnRealmPatrol('puzzles');
        for (const id of Object.keys(this.puzzleState)) {
          if (this.puzzleState[id].state === 'locked') this.puzzleState[id].state = 'active';
        }
        this.emit({ type: 'realm_puzzles_open', puzzleIds: Object.keys(this.puzzleState) });
        break;

      case 'guardian':
        this.spawnWarden();
        break;

      case 'verdict':
        this.beginVerdict();
        break;

      case 'resolved':
        this.resolveRealm();
        break;
      default:
        break;
    }
  }

  /** Called every tick while in a stage that has a win condition. */
  updateStageProgress() {
    if (this.realmStage === 'exploration') {
      // Exploration advances once every seal altar has been located (walked to).
      const allFound = this.expedition.puzzles.every(
        (p) => this.discovered.has(`altar_${p.id}`),
      );
      if (allFound) this.enterStage('puzzles');
    } else if (this.realmStage === 'puzzles') {
      const solved = this.expedition.puzzles.every((p) => this.puzzleState[p.id].state === 'solved');
      if (solved) this.enterStage('guardian');
    } else if (this.realmStage === 'guardian') {
      if (this.warden && !this.warden.alive) this.enterStage('verdict');
    }
  }

  /* ══════════════════════════════════════════════════════════════
     hazards — server-timed, telegraphed, counterplayable
     ══════════════════════════════════════════════════════════════ */

  updateHazards() {
    if (this.realmStage === 'briefing' || this.realmStage === 'resolved') return;
    const rate = this.modifierValue('hazardRate', 1);

    for (const h of this.expedition.hazards) {
      const def = HAZARDS[h.id];
      const t = this.hazardTimers[h.id];
      if (!t) continue;

      if (t.phase === 'idle' && this.now >= t.nextAt) {
        t.phase = 'telegraph';
        t.phaseEndsAt = this.now + def.telegraphMs / rate;
        this.emit({ type: 'hazard_telegraph', id: h.id, x: h.x, z: h.z, radius: h.radius, name: def.name, colour: def.colour });
      } else if (t.phase === 'telegraph' && this.now >= t.phaseEndsAt) {
        t.phase = 'active';
        t.phaseEndsAt = this.now + def.activeMs / rate;
        this.emit({ type: 'hazard_active', id: h.id, x: h.x, z: h.z, radius: h.radius, colour: def.colour });
      } else if (t.phase === 'active') {
        // Damage tick every 500 ms to players standing inside.
        if (!t.lastDamageAt || this.now - t.lastDamageAt >= 500) {
          t.lastDamageAt = this.now;
          for (const p of this.players.values()) {
            if (p.state !== 'alive') continue;
            if (dist2D(p, h) > def.radius) continue;
            this.applyDamageToPlayer(null, p, def.damage, { source: `hazard:${h.id}` });
            if (def.kind === 'slow') p.slowUntil = this.now + 900;
            const c = this.contribution.get(p.id);
            if (c) c.hazardSurvived += 1;
            this.emit({ type: 'hazard_hit', id: h.id, playerId: p.id, damage: def.damage });
          }
        }
        if (this.now >= t.phaseEndsAt) {
          t.phase = 'idle';
          t.nextAt = this.now + def.cycleMs / rate;
          this.emit({ type: 'hazard_end', id: h.id });
        }
      }
    }
  }

  /* ══════════════════════════════════════════════════════════════
     discovery
     ══════════════════════════════════════════════════════════════ */

  updateDiscovery() {
    for (const p of this.players.values()) {
      if (p.state !== 'alive') continue;

      // Lore nodes
      for (const node of DISCOVERY_NODES) {
        if (this.discovered.has(node.id)) continue;
        if (dist2D(p, node) > node.radius) continue;
        this.discovered.add(node.id);
        this.syncObjectives();
        const c = this.contribution.get(p.id);
        if (c) { c.discovery += 1; c.discoveriesFirst += 1; }
        this.grantResources(p, node.reward || {});
        this.emit({
          type: 'realm_discovery', id: node.id, name: node.name, kind: node.kind,
          text: node.text, byPlayerId: p.id, byUsername: p.username,
        });
        this.logRealm('discovery', { id: node.id, playerId: p.id });
      }

      // Altar discovery gates progress to the puzzle stage
      for (const pz of this.expedition.puzzles) {
        const key = `altar_${pz.id}`;
        if (this.discovered.has(key)) continue;
        if (dist2D(p, pz.altar) > RADII.altarDiscover) continue;
        this.discovered.add(key);
        this.syncObjectives();
        this.emit({ type: 'realm_discovery', id: key, name: `Seal Altar: ${PUZZLE_KINDS[pz.kind].name}`, kind: 'altar', byPlayerId: p.id, byUsername: p.username });
      }

      // Secret chamber — only after every lore node
      if (!this.secretOpened && this.discovered.size >= DISCOVERY_NODES.length) {
        if (dist2D(p, SECRET_CHAMBER) <= SECRET_CHAMBER.radius) {
          this.secretOpened = true;
          this.discovered.add(SECRET_CHAMBER.id);
          const c = this.contribution.get(p.id);
          if (c) c.discovery += 3;
          this.grantResources(p, SECRET_CHAMBER.reward);
          this.emit({
            type: 'realm_discovery', id: SECRET_CHAMBER.id, name: SECRET_CHAMBER.name,
            kind: 'secret', text: SECRET_CHAMBER.text, byPlayerId: p.id, byUsername: p.username,
            secret: true,
          });
          this.logRealm('secret_found', { playerId: p.id });
        }
      }
    }
  }

  /* ══════════════════════════════════════════════════════════════
     resources & crafting
     ══════════════════════════════════════════════════════════════ */

  grantResources(player, reward) {
    const inv = this.inventories.get(player.id);
    if (!inv) return;
    for (const [k, v] of Object.entries(reward)) {
      if (inv[k] === undefined) continue;
      inv[k] += v;
    }
    this.emit({ type: 'realm_inventory', playerId: player.id, inventory: { ...inv } });
  }

  /** Resources are shared: a teammate can pass materials to another hero. */
  shareResources(fromPlayer, toPlayerId, resource, amount) {
    const from = this.inventories.get(fromPlayer.id);
    const to = this.inventories.get(toPlayerId);
    if (!from || !to) return { error: 'no_such_player' };
    if (!(resource in from)) return { error: 'unknown_resource' };
    const n = Math.max(1, Math.min(99, Math.floor(amount || 1)));
    if (from[resource] < n) return { error: 'insufficient' };
    from[resource] -= n;
    to[resource] += n;
    this.emit({ type: 'realm_inventory', playerId: fromPlayer.id, inventory: { ...from } });
    this.emit({ type: 'realm_inventory', playerId: toPlayerId, inventory: { ...to } });
    this.emit({ type: 'realm_notice', text: `${fromPlayer.username} shared ${n} ${RESOURCES[resource].name}` });
    return { ok: true };
  }

  craft(player, craftId) {
    const def = CRAFTABLES[craftId];
    if (!def) return { error: 'unknown_craftable' };
    // Stage is checked after the craftable is resolved so clients get the specific
    // reason for a rejection rather than a generic "not now".
    if (this.realmStage === 'briefing' || this.realmStage === 'resolved') return { error: 'not_now' };
    const inv = this.inventories.get(player.id);
    const cds = this.craftCooldowns.get(player.id) || {};

    if (cds[craftId] && this.now < cds[craftId]) {
      return { error: 'cooldown', remaining: Math.ceil((cds[craftId] - this.now) / 1000) };
    }
    for (const [res, need] of Object.entries(def.cost)) {
      if ((inv[res] || 0) < need) return { error: 'insufficient_resources', resource: res };
    }
    for (const [res, need] of Object.entries(def.cost)) inv[res] -= need;
    cds[craftId] = this.now + def.cooldown * 1000;
    this.craftCooldowns.set(player.id, cds);

    // Apply the effect server-side — never trust a client "I used a medkit".
    if (def.effect === 'heal') {
      player.hp = Math.min(player.maxHp, player.hp + def.amount);
    } else if (def.effect === 'shield') {
      player.shield = Math.min(player.maxShield, player.shield + def.amount);
    } else if (def.effect === 'damage_amp') {
      player.buffs.damageAmp = { until: this.now + def.duration * 1000, mult: 1 + def.amount };
    }

    this.emit({ type: 'realm_inventory', playerId: player.id, inventory: { ...inv } });
    this.emit({
      type: 'realm_crafted', playerId: player.id, craftId, name: def.name,
      byUsername: player.username,
    });
    this.logRealm('craft', { playerId: player.id, craftId });
    return { ok: true, name: def.name };
  }

  modifierValue(key, dflt) {
    let v = dflt;
    for (const m of this.expedition?.modifiers || []) {
      const eff = m.effect?.[key];
      if (typeof eff === 'number') v = m.good ? v * eff : v * eff;
    }
    return v;
  }

  /* ══════════════════════════════════════════════════════════════
     PUZZLES — the security-critical surface
     ══════════════════════════════════════════════════════════════ */

  /** A player starts interacting with a seal altar. */
  beginPuzzle(player, puzzleId) {
    const pz = this.expedition?.puzzles.find((p) => p.id === puzzleId);
    const st = this.puzzleState[puzzleId];
    if (!pz || !st) return { error: 'unknown_puzzle' };
    if (st.state === 'solved') return { error: 'already_solved' };
    // Proximity is checked before stage so the client gets the more specific reason.
    if (dist2D(player, pz.altar) > RADII.altarInteract) return { error: 'too_far' };
    if (this.realmStage !== 'puzzles') return { error: 'wrong_stage' };
    // Already open and in good standing → idempotent success (no timer reset abuse).
    if (st.state === 'active' && st.deadline && this.now <= st.deadline) {
      return { ok: true, alreadyOpen: true, deadline: st.deadline };
    }

    st.state = 'active';
    st.deadline = this.now + (st.timeLimitMs * this.modifierValue('puzzleTime', 1));
    this.emit({
      type: 'realm_puzzle_open', puzzleId, kind: pz.kind,
      byPlayerId: player.id, deadline: st.deadline,
    });
    return { ok: true };
  }

  requestHint(player, puzzleId) {
    const pz = this.expedition?.puzzles.find((p) => p.id === puzzleId);
    const st = this.puzzleState[puzzleId];
    if (!pz || !st) return { error: 'unknown_puzzle' };
    if (st.hintsUsed >= pz.hintsTotal) return { error: 'no_hints_left' };

    st.hintsUsed += 1;
    const hint = this.buildHint(pz, st.hintsUsed);
    this.emit({ type: 'realm_hint', puzzleId, hint, hintsLeft: pz.hintsTotal - st.hintsUsed });
    this.logRealm('puzzle_hint', { puzzleId, playerId: player.id });
    return { ok: true, hint };
  }

  /**
   * Hints are a TIER LIST, not a function of the index.
   *
   * The bug this replaces: hints were computed as `slice(0, index + 1)` of some
   * revealable subset. When a puzzle had fewer revealable steps than the squad's
   * hint budget (a circuit board with one live conduit at initiate difficulty),
   * two different indices produced the identical sentence — the squad paid a
   * hint for no new information. Building the tiers first and indexing into them
   * makes a repeat structurally impossible.
   */
  buildHint(pz, index) {
    const tiers = this.hintTiers(pz);
    if (!tiers.length) return 'No hint available.';
    // Clamp: never invent a tier, never return undefined.
    return tiers[Math.min(index, tiers.length) - 1] ?? tiers[tiers.length - 1];
  }

  /** Ordered, distinct hint tiers for a puzzle. Tier 1 is the gentlest. */
  hintTiers(pz) {
    const L = pz.public?.labels || [];
    switch (pz.kind) {
      case 'sequence': {
        const g = pz.public.glyphs;
        const tiers = [`The first stone is ${g[pz.solution[0]]}.`];
        for (let n = 2; n <= pz.solution.length; n++) {
          tiers.push(`The first ${n === 2 ? 'two' : n} stones are ${pz.solution.slice(0, n).map((v) => g[v]).join(', then ')}.`);
        }
        return tiers;
      }

      case 'decode': {
        const entries = Object.entries(pz.public.chart);
        // Reveal one more substitution pair per tier.
        return entries.map((_, i) =>
          `The inscription is a substitution. ${entries.slice(0, Math.min(i + 2, entries.length)).map(([a, b]) => `${a}→${b}`).join(', ')}.`);
      }

      case 'circuit': {
        const on = pz.solution.map((v, i) => (v ? L[i] : null)).filter(Boolean);
        const off = pz.solution.map((v, i) => (!v ? L[i] : null)).filter(Boolean);
        const tiers = [];
        const fmt = (list) => (list.length === 1 ? list[0] : list.join(', '));
        for (let n = 1; n <= on.length; n++) {
          tiers.push(`Conduits ${fmt(on.slice(0, n))} must be live.`);
        }
        // Final tier states the whole board, including what stays dark. This is
        // distinct from every prefix tier because it names the dark conduits.
        if (off.length) tiers.push(`Conduits ${fmt(on)} must be live — ${fmt(off)} stay dark.`);
        else tiers.push(`Every conduit must be live.`);
        return [...new Set(tiers)];
      }

      case 'memory': {
        // The flash sequence is hidden after briefing; each tier re-reveals one
        // more pad from the front.
        const tiers = [];
        for (let n = 1; n <= pz.solution.length; n++) {
          const pads = pz.solution.slice(0, n).map((v) => v + 1).join(', ');
          tiers.push(n === 1 ? `Pad ${pads} is pressed first.` : `The pattern opens with pads ${pads}.`);
        }
        return tiers;
      }

      case 'coordination': {
        const need = pz.solution.requiredPressers;
        const hold = ((pz.public?.holdMs || 0) / 1000).toFixed(1);
        return [
          `This seal needs ${need} heroes pressing it at the same moment.`,
          `${need} heroes must hold it together for ${hold} seconds.`,
          `Assign ${need} heroes to the seal and have both press within the same half-second.`,
        ];
      }

      default:
        return [];
    }
  }

  /** Server-side answer validation. THE only way a seal can complete. */
  submitPuzzleAnswer(player, puzzleId, answer) {
    const pz = this.expedition?.puzzles.find((p) => p.id === puzzleId);
    const st = this.puzzleState[puzzleId];
    if (!pz || !st) return { error: 'unknown_puzzle' };
    if (st.state === 'solved') return { error: 'already_solved' };
    if (st.state !== 'active') return { error: 'puzzle_not_open' };
    if (this.realmStage !== 'puzzles') return { error: 'wrong_stage' };
    // AUTHORITATIVE PROXIMITY CHECK. Without this a client could solve every seal
    // from the spawn point — the whole reason the altars exist.
    if (dist2D(player, pz.altar) > RADII.altarInteract) return { error: 'too_far' };
    if (st.deadline && this.now > st.deadline) {
      st.state = 'failed';
      this.emit({ type: 'realm_puzzle_failed', puzzleId, reason: 'timeout' });
      // A failed seal re-opens after a penalty rather than soft-locking the run.
      this.schedule(5000, () => {
        st.state = 'active';
        st.attempts += 1;
        st.deadline = this.now + st.timeLimitMs * this.modifierValue('puzzleTime', 1);
        st.hintsUsed = 0;
        this.emit({ type: 'realm_puzzle_reopen', puzzleId, deadline: st.deadline });
      });
      return { ok: false, correct: false, reason: 'timeout' };
    }

    const kind = PUZZLE_KINDS[pz.kind];
    const ctx = { pressedCount: st.presses.size };
    const correct = kind.solve(pz, answer, ctx);
    st.attempts += 1;

    if (!correct) {
      this.emit({ type: 'realm_puzzle_wrong', puzzleId, attempts: st.attempts });
      this.logRealm('puzzle_wrong', { puzzleId, playerId: player.id, attempts: st.attempts });
      return { ok: true, correct: false };
    }

    // ── SOLVED ──
    st.state = 'solved';
    st.solvedBy = player.id;
    st.solvedAt = this.now;
    const c = this.contribution.get(player.id);
    if (c) { c.puzzleSolved += 1; }
    this.emit({
      type: 'realm_puzzle_solved', puzzleId, byPlayerId: player.id, byUsername: player.username,
    });
    this.logRealm('puzzle_solved', {
      puzzleId, kind: pz.kind, playerId: player.id,
      attempts: st.attempts, hintsUsed: st.hintsUsed,
    });
    return { ok: true, correct: true };
  }

  /**
   * Coordination seals: heroes must hold the seal simultaneously.
   * The server counts presses from distinct live players standing at the altar.
   */
  pressCoordinationSeal(player, puzzleId, pressing) {
    const pz = this.expedition?.puzzles.find((p) => p.id === puzzleId);
    const st = this.puzzleState[puzzleId];
    if (!pz || !st || pz.kind !== 'coordination') return { error: 'not_coordination' };
    if (st.state === 'solved') return { error: 'already_solved' };
    if (dist2D(player, pz.altar) > RADII.altarInteract) return { error: 'too_far' };

    if (pressing) st.presses.add(player.id);
    else st.presses.delete(player.id);

    // Drop presses from players who left, died, or walked away.
    for (const pid of [...st.presses]) {
      const p = this.players.get(pid);
      if (!p || p.state !== 'alive' || dist2D(p, pz.altar) > RADII.altarInteract) st.presses.delete(pid);
    }

    this.emit({ type: 'realm_puzzle_press', puzzleId, pressed: [...st.presses], required: pz.solution.requiredPressers });

    if (st.presses.size >= pz.solution.requiredPressers) {
      st.state = 'solved';
      st.solvedBy = player.id;
      st.solvedAt = this.now;
      for (const pid of st.presses) {
        const c = this.contribution.get(pid);
        if (c) c.puzzleSolved += 1;
      }
      this.emit({ type: 'realm_puzzle_solved', puzzleId, byPlayerId: player.id, byUsername: 'Squad', cooperative: true });
      this.logRealm('puzzle_solved', { puzzleId, kind: 'coordination', players: [...st.presses] });
      return { ok: true, correct: true };
    }
    return { ok: true, correct: false, pressed: st.presses.size, required: pz.solution.requiredPressers };
  }

  /* ══════════════════════════════════════════════════════════════
     THE VAULT WARDEN — multi-phase guardian with a discoverable weakness
     ══════════════════════════════════════════════════════════════ */

  spawnWarden() {
    const scale = 1 + WARDEN.hpPerExtraPlayer * Math.max(0, this.players.size - 1);
    this.warden = {
      id: 'warden_main',
      name: WARDEN.name,
      x: 0, z: -14, y: 0, yaw: 0,
      hp: Math.round(WARDEN.hp * scale),
      maxHp: Math.round(WARDEN.hp * scale),
      armor: WARDEN.armor,
      radius: WARDEN.radius,
      alive: true,
      phase: 1,
      state: 'idle',
      stateUntil: 0,
      staggerMeter: 0,
      staggerUntil: 0,
      seamsBroken: 0,
      attackCooldown: this.now + 2500,
      currentAttack: null,
      isBoss: true,
    };
    this.registerWardenTarget();
    this.emit({
      type: 'warden_spawn', name: WARDEN.name, title: WARDEN.title,
      hp: this.warden.hp, maxHp: this.warden.maxHp, x: 0, z: -14,
      phases: WARDEN.phases.length,
      weakness: { id: WARDEN.weakness.id, name: WARDEN.weakness.name, hint: 'Its plating is cracked along three seams.' },
    });
    this.logRealm('warden_spawn', { hp: this.warden.hp, squadSize: this.players.size });
  }

  updateWarden(dt) {
    const w = this.warden;
    if (!w || !w.alive || this.realmStage !== 'guardian') return;

    // Phase transitions
    const pct = w.hp / w.maxHp;
    const nextPhase = WARDEN.phases.find((ph) => pct <= ph.at) || WARDEN.phases[0];
    if (nextPhase.index > w.phase) {
      w.phase = nextPhase.index;
      this.emit({
        type: 'warden_phase', phase: w.phase, name: nextPhase.name,
        note: nextPhase.note, hp: w.hp, maxHp: w.maxHp,
      });
      this.logRealm('warden_phase', { phase: w.phase });
    }
    const phaseDef = WARDEN.phases.find((ph) => ph.index === w.phase) || WARDEN.phases[0];

    // Stagger window expiry
    if (w.staggerUntil && this.now > w.staggerUntil) {
      w.staggerUntil = 0;
      w.state = 'idle';
      this.emit({ type: 'warden_recover', x: w.x, z: w.z, armour: w.armor });
    }

    // Staggered → no attacks
    if (w.staggerUntil && this.now <= w.staggerUntil) return;

    // Pick a target and close distance
    const alive = [...this.players.values()].filter((p) => p.state === 'alive');
    if (!alive.length) return;
    const target = alive.reduce((a, b) => (dist2D(w, a) < dist2D(w, b) ? a : b));

    if (w.state === 'idle' && this.now >= w.attackCooldown) {
      const attackId = phaseDef.attacks[Math.floor(this.hazardRng() * phaseDef.attacks.length)];
      const def = WARDEN.attacks[attackId];
      w.currentAttack = { id: attackId, def, targetId: target.id, targetX: target.x, targetZ: target.z };
      w.state = 'telegraph';
      w.stateUntil = this.now + def.telegraphMs / phaseDef.attackRate;
      this.emit({
        type: 'warden_telegraph', attackId, name: def.name,
        x: target.x, z: target.z, radius: def.radius || 6,
        width: def.width || 0, length: def.length || 0,
        until: w.stateUntil, fromX: w.x, fromZ: w.z,
      });
    } else if (w.state === 'telegraph' && this.now >= w.stateUntil) {
      this.executeWardenAttack(w);
    } else if (w.state === 'idle') {
      // Advance toward the target
      const speed = phaseDef.moveSpeed * (dt || 0.05);
      const dx = target.x - w.x; const dz = target.z - w.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > WARDEN.radius + 3) {
        w.x += (dx / d) * speed;
        w.z += (dz / d) * speed;
      }
    }
  }

  executeWardenAttack(w) {
    const a = w.currentAttack;
    const def = a.def;
    w.state = 'idle';
    const phaseDef = WARDEN.phases.find((ph) => ph.index === w.phase) || WARDEN.phases[0];
    w.attackCooldown = this.now + (2200 / phaseDef.attackRate);

    if (a.id === 'hollow_call') {
      for (let i = 0; i < def.adds; i++) {
        const ang = (i / def.adds) * Math.PI * 2;
        this.spawnEnemyAt('nulltrooper', w.x + Math.cos(ang) * 8, w.z + Math.sin(ang) * 8);
      }
    } else if (a.id === 'shard_volley') {
      for (let i = 0; i < def.count; i++) {
        const ang = (i / def.count) * Math.PI * 2 + this.hazardRng();
        this.spawnHomingProjectile?.({ x: w.x, z: w.z }, {});
      }
      for (const p of this.players.values()) {
        if (p.state !== 'alive') continue;
        if (dist2D(p, w) > 26) continue;
        this.applyDamageToPlayer(w, p, def.damage, { source: 'warden' });
      }
    } else if (def.length) {
      // line sweep
      for (const p of this.players.values()) {
        if (p.state !== 'alive') continue;
        const d = dist2D(p, { x: a.targetX, z: a.targetZ });
        if (d <= def.width) this.applyDamageToPlayer(w, p, def.damage, { source: 'warden' });
      }
    } else {
      for (const p of this.players.values()) {
        if (p.state !== 'alive') continue;
        if (dist2D(p, { x: a.targetX, z: a.targetZ }) <= (def.radius || 6)) {
          this.applyDamageToPlayer(w, p, def.damage, { source: 'warden' });
        }
      }
    }
    this.emit({ type: 'warden_attack', attackId: a.id, x: a.targetX, z: a.targetZ, radius: def.radius || 0 });
  }

  /**
   * Damage routed to the Warden. This is where the DISCOVERABLE WEAKNESS lives:
   * hitting the seams during a stagger window breaks a plate permanently and
   * permanently lowers the Warden's armour.
   */
  /**
   * The base Room's damage helpers (`damageCone`, `damageLine`, projectile hits)
   * only consider `this.boss` and `this.enemies`. We therefore expose a lightweight
   * HIT PROXY for the Warden: it carries position/radius/hp so the geometry checks
   * work, but it is NOT the Warden object, so the base boss AI never touches it.
   * Any damage landing on the proxy is routed into damageWarden().
   */
  registerWardenTarget() {
    if (!this.warden || !this.warden.alive) { this.boss = null; return; }
    const w = this.warden;
    this.boss = {
      isBoss: true,
      isWardenProxy: true,
      get x() { return w.x; },
      get z() { return w.z; },
      get y() { return 0; },
      get radius() { return w.radius; },
      get hp() { return w.hp; },
      get alive() { return w.alive; },
      get armor() { return w.armor; },
    };
  }

  /** Override: any damage applied to the Warden (or its proxy) goes through the
   *  armour / weakness maths instead of the generic enemy damage path. */
  applyDamage(attacker, target, damage, opts = {}) {
    if (target && (target === this.warden || target.isWardenProxy)) {
      return this.damageWarden(attacker, damage, opts);
    }
    return super.applyDamage(attacker, target, damage, opts);
  }

  damageWarden(attacker, amount, opts = {}) {
    const w = this.warden;
    if (!w || !w.alive) return 0;

    const staggered = w.staggerUntil && this.now <= w.staggerUntil;
    let dmg = amount * (1 - w.armor);
    if (staggered) dmg *= WARDEN.weakness.exposedMultiplier;
    // Ember Core relics sharpen damage against the Warden.
    const inv = this.inventories.get(attacker?.id);
    if (inv?.relic) dmg *= 1.1;

    const final = Math.max(1, Math.round(dmg));
    w.hp = Math.max(0, w.hp - final);

    if (attacker) {
      const c = this.contribution.get(attacker.id);
      if (c) c.damageToWarden += final;
      if (attacker.stats_) attacker.stats_.damageDealt += final;
    }

    // Stagger meter fills from raw damage; exposed hits do not re-fill it.
    if (!staggered) {
      w.staggerMeter += amount;
      if (w.staggerMeter >= WARDEN.weakness.staggerThreshold) {
        w.staggerMeter = 0;
        w.staggerUntil = this.now + WARDEN.weakness.staggerDurationMs;
        this.emit({
          type: 'warden_stagger', x: w.x, z: w.z,
          until: w.staggerUntil, seamsBroken: w.seamsBroken,
          hint: w.seamsBroken < WARDEN.weakness.seamsToBreak
            ? 'Strike the seams now — each exposed hit shears a plate.'
            : 'The plating is stripped. Open fire.',
        });
        this.logRealm('warden_stagger', { seamsBroken: w.seamsBroken });
      }
    } else if (w.seamsBroken < WARDEN.weakness.seamsToBreak) {
      // Every exposed hit of sufficient weight breaks a seam.
      if (final >= 60) {
        w.seamsBroken += 1;
        w.armor = Math.max(0, WARDEN.armor - WARDEN.weakness.armourPerSeam);
        this.seamsBroken = w.seamsBroken;
        this.emit({
          type: 'warden_seam_break', seamsBroken: w.seamsBroken,
          seamsTotal: WARDEN.weakness.seamsToBreak, armour: w.armor,
          text: w.seamsBroken >= WARDEN.weakness.seamsToBreak
            ? 'The last plate shears away. The Warden is bare.'
            : `Seam broken (${w.seamsBroken}/${WARDEN.weakness.seamsToBreak}) — its armour weakens.`,
        });
        this.logRealm('seam_broken', { seamsBroken: w.seamsBroken, armour: w.armour });
      }
    }

    this.emit({ type: 'warden_hit', amount: final, hp: w.hp, maxHp: w.maxHp, x: w.x, z: w.z, staggered: !!staggered });

    if (w.hp <= 0) {
      w.alive = false;
      this.emit({ type: 'warden_death', x: w.x, z: w.z, seamsBroken: w.seamsBroken });
      this.logRealm('warden_defeated', { seamsBroken: w.seamsBroken });
      // Small grace beat, then the Verdict.
      this.schedule(4000, () => this.enterStage('verdict'));
    }
    return final;
  }

  /* ══════════════════════════════════════════════════════════════
     THE VERDICT — final competition with loadout normalisation
     ══════════════════════════════════════════════════════════════ */

  beginVerdict() {
    const alive = [...this.players.values()].filter((p) => p.state === 'alive' || p.state === 'downed');
    this.verdict = {
      startedAt: this.now,
      countdownEnds: this.now + VERDICT.countdownMs,
      phase: 'countdown',       // countdown | duel | concluded
      contenders: alive.map((p) => p.id),
      startHp: {},
      eliminated: [],
    };

    // ── LOADOUT NORMALISATION ──
    // Accumulated crafting power does NOT carry into the duel. This is the
    // fairness guarantee the brief asks for: the strongest *player* wins, not
    // the player who looted hardest.
    for (const p of alive) {
      p.hp = VERDICT.normalisedHp;
      p.maxHp = VERDICT.normalisedHp;
      p.shield = VERDICT.normalisedShield;
      p.maxShield = VERDICT.normalisedShield;
      p.buffs = {};
      p.cooldowns = { ability1: 0, ability2: 0, ability3: 0, ultimate: 0 };
      p.ultimateMeter = 0;
      p.state = 'alive';
      p.downedUntil = null;
      p.invulnUntil = this.now + VERDICT.countdownMs + 1500;
      this.verdict.startHp[p.id] = p.hp;

      // Spread contenders around the arena rim
      const idx = alive.indexOf(p);
      const ang = (idx / Math.max(1, alive.length)) * Math.PI * 2;
      p.x = VERDICT.centre.x + Math.cos(ang) * (VERDICT.arenaRadius - 5);
      p.z = VERDICT.centre.z + Math.sin(ang) * (VERDICT.arenaRadius - 5);
      p.y = 0;
    }

    // Enemies clear out; this is a duel.
    this.enemies.clear();
    this.warden = null;
    this.zones.length = 0;
    this.barriers.length = 0;
    this.enemyProjectiles.clear();
    this.projectiles.clear();

    this.emit({
      type: 'verdict_begin',
      countdownMs: VERDICT.countdownMs,
      contenders: alive.map((p) => ({
        id: p.id, username: p.username, heroId: p.heroId,
        hp: p.hp, shield: p.shield,
        contribution: this.contribution.get(p.id),
      })),
      rules: {
        normalisedHp: VERDICT.normalisedHp,
        normalisedShield: VERDICT.normalisedShield,
        note: 'Loadouts are normalised. Crafted power does not carry over.',
      },
      centre: VERDICT.centre,
      radius: VERDICT.arenaRadius,
    });
    this.logRealm('verdict_begin', { contenders: alive.length });

    this.schedule(VERDICT.countdownMs, () => {
      if (!this.verdict) return;
      this.verdict.phase = 'duel';
      this.verdict.duelStartedAt = this.now;
      this.emit({ type: 'verdict_go' });
    });
  }

  updateVerdict() {
    if (!this.verdict || this.verdict.phase !== 'duel') return;
    const contenders = [...this.players.values()].filter(
      (p) => this.verdict.contenders.includes(p.id),
    );
    const standing = contenders.filter((p) => p.state === 'alive' || p.state === 'downed');

    // Solo expedition: no duel to be had — the lone hero simply claims the vault.
    if (this.verdict.contenders.length <= 1) {
      const winner = this.players.get(this.verdict.contenders[0]) || standing[0];
      if (winner) this.concludeVerdict(winner, 'sole_contender');
      return;
    }

    if (standing.length <= 1) {
      const winner = standing[0] || this.mostDeserving();
      this.concludeVerdict(winner, standing[0] ? 'last_standing' : 'contribution');
    }
  }

  /** Fair fallback: if nobody is standing, the strongest contributor claims it. */
  mostDeserving() {
    let best = null; let bestScore = -1;
    for (const [pid, c] of this.contribution) {
      const score =
        (c.damageToWarden || 0) * VERDICT.contribution.damageToWarden +
        (c.puzzleSolved || 0) * VERDICT.contribution.puzzleSolved +
        (c.discovery || 0) * VERDICT.contribution.discovery +
        (c.hazardSurvived || 0) * VERDICT.contribution.hazardSurvived;
      if (score > bestScore) { bestScore = score; best = this.players.get(pid); }
    }
    return best;
  }

  concludeVerdict(winner, reason) {
    if (this.verdict.phase === 'concluded') return;
    this.verdict.phase = 'concluded';
    this.verdict.reason = reason;
    this.champion = winner ? winner.id : null;

    const contribution = [...this.contribution.entries()]
      .map(([pid, c]) => {
        const p = this.players.get(pid);
        return {
          playerId: pid,
          username: p?.username || 'unknown',
          heroId: p?.heroId || null,
          ...c,
          score:
            (c.damageToWarden || 0) * VERDICT.contribution.damageToWarden +
            (c.puzzleSolved || 0) * VERDICT.contribution.puzzleSolved +
            (c.discovery || 0) * VERDICT.contribution.discovery +
            (c.hazardSurvived || 0) * VERDICT.contribution.hazardSurvived,
        };
      })
      .sort((a, b) => b.score - a.score);

    this.emit({
      type: 'verdict_result',
      championId: this.champion,
      championName: winner?.username || null,
      reason,
      contribution,
    });
    this.logRealm('verdict_concluded', { championId: this.champion, reason });

    // Grant the champion reward, then close the run.
    this.schedule(1200, () => this.grantChampionReward(winner));
    this.schedule(7000, () => this.enterStage('resolved'));
  }

  /**
   * CHAMPION REWARD — atomic, idempotent, audited.
   *
   * The reward is constructed here and persisted inside ONE transaction by
   * Accounts.grantRealmChampion(). The client is told what it received; it never
   * decides. `rewardGranted` makes a second call a no-op, so a replayed or
   * duplicated verdict event cannot double-grant.
   */
  grantChampionReward(winner) {
    if (this.rewardGranted) {
      this.logRealm('reward_skipped_duplicate', {});
      return null;
    }
    this.rewardGranted = true;

    if (!winner) {
      this.emit({ type: 'champion_reward', granted: false, reason: 'no_champion' });
      return null;
    }

    // Deterministic pool selection: season index → no probability, no gambling.
    const seasonIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24 * 30)) % CHAMPION_REWARDS.pool.length;
    const cosmetic = CHAMPION_REWARDS.pool[seasonIndex];
    const title = CHAMPION_REWARDS.titles.first;

    const reward = {
      winnerId: winner.id,
      winnerUsername: winner.username,
      credits: CHAMPION_REWARDS.guaranteed.credits,
      xp: CHAMPION_REWARDS.guaranteed.xp,
      tokens: CHAMPION_REWARDS.guaranteed.tokens,
      cosmetic: { id: cosmetic.id, name: cosmetic.name, heroId: cosmetic.heroId },
      title,
      expeditionSeed: this.seed,
      difficulty: this.difficulty,
    };

    let persisted = null;
    if (this.accounts && winner.userId) {
      try {
        persisted = this.accounts.grantRealmChampion(winner.userId, {
          ...reward,
          roomId: this.id,
        });
      } catch (e) {
        console.error('[realm] champion reward error:', e.message);
        this.emit({ type: 'champion_reward', granted: false, reason: 'persist_failed' });
        return null;
      }
    }

    this.emit({
      type: 'champion_reward',
      granted: true,
      ...reward,
      progression: persisted,
      contribution: [...this.contribution.entries()].map(([pid, c]) => ({
        playerId: pid, username: this.players.get(pid)?.username, ...c,
      })),
    });
    this.logRealm('champion_reward_granted', {
      winnerId: winner.id, credits: reward.credits, cosmetic: cosmetic.id,
      duplicated: persisted?.duplicate ?? false,
    });

    // Skill rating: the Verdict is the ONLY place in the game with a genuine
    // opponent outcome, so it is the only place a rating can honestly move.
    // Co-op mission completion does NOT affect rating — everyone wins, there is
    // no loser, and Elo without an opponent just inflates.
    this.rateVerdict(winner);
    return reward;
  }

  /**
   * Apply MMR for the Verdict outcome.
   *
   * Champion vs. the rest. Needs at least two real accounts; a solo expedition
   * has nobody to be rated against and is skipped.
   *
   * Idempotent by `matchKey` (room id), so a replayed verdict cannot double-rate.
   * Failures are logged and never block the reward — rating is secondary.
   */
  rateVerdict(winner) {
    if (!this.accounts || !winner?.userId) return null;
    const others = [...this.players.values()]
      .filter((p) => p.userId && p.userId !== winner.userId && p.id !== winner.id);
    if (others.length === 0) {
      this.logRealm('rating_skipped_solo', {});
      return null;
    }
    try {
      const deltas = this.accounts.applyMatchRating({
        matchKey: `realm:${this.id}`,
        winners: [{ userId: winner.userId }],
        losers: others.map((p) => ({ userId: p.userId })),
      });
      if (deltas.length) {
        this.emit({ type: 'rating_update', matchKey: `realm:${this.id}`, deltas });
        this.logRealm('rating_applied', {
          matchKey: `realm:${this.id}`,
          deltas: deltas.map((d) => ({ userId: d.userId, delta: d.delta, after: d.after })),
        });
      }
      return deltas;
    } catch (e) {
      console.error('[realm] rating error:', e.message);
      this.logRealm('rating_failed', { error: e.message });
      return null;
    }
  }

  /* ══════════════════════════════════════════════════════════════
     resolution → results
     ══════════════════════════════════════════════════════════════ */

  resolveRealm() {
    if (this.state !== 'running') return;
    const victory = !!this.champion;
    this.verdict && (this.verdict.phase = 'concluded');
    this.endMission(victory ? 'victory' : 'defeat');
  }

  /* ══════════════════════════════════════════════════════════════
     tick override — realm systems on the authoritative clock
     ══════════════════════════════════════════════════════════════ */

  /**
   * Respawn policy. In an ADVENTURE, running out of lives must never leave a hero
   * permanently dead with no way forward — that soft-locks the run. So:
   *   • while lives remain, a respawn works exactly as normal;
   *   • at zero lives during exploration/puzzles, the hero is still revived (the
   *     expedition is not a fail state) and the squad is told it is on its last legs;
   *   • during guardian/verdict, zero lives means the run is over.
   */
  handleAction(playerId, action) {
    const p = this.players.get(String(playerId));
    if (!p) return;

    if (action?.type === 'respawn' && p.state === 'dead') {
      const critical = this.realmStage === 'guardian' || this.realmStage === 'verdict';
      if ((this.lives ?? 0) <= 0 && !critical) {
        // Last-legs revival: keep the adventure playable.
        this.lives = 0;
        this.respawnPlayer(p);
        this.emit({
          type: 'realm_notice',
          text: 'The ruin takes pity. You rise, unsteady.',
          tone: 'warn',
        });
        return;
      }
      if ((this.lives ?? 0) <= 0 && critical) {
        this.checkDefeat();
        return;
      }
    }
    return super.handleAction(playerId, action);
  }

  /** Re-implemented defeat gate: only the guardian/verdict stages can end a run. */
  checkDefeat() {
    if (this.state !== 'running') return;
    const critical = this.realmStage === 'guardian' || this.realmStage === 'verdict';
    const anyViable = [...this.players.values()].some((p) => p.state === 'alive' || p.state === 'downed');
    if (anyViable) return;
    if (!critical) {
      // Exploration and puzzles are never a fail state: revive after a beat.
      for (const p of this.players.values()) {
        if (p.state === 'dead') {
          this.schedule(3000, () => {
            if (this.state !== 'running') return;
            this.respawnPlayer(p);
            this.emit({ type: 'realm_wiped', playerId: p.id, text: 'You are pulled back from the dark.' });
          });
        }
      }
      return;
    }
    if ((this.lives ?? 0) <= 0) this.endMission('defeat');
  }

  /**
   * The Realm never auto-spawns replacement waves. Stage transitions control enemy
   * pressure (spawnRealmPatrol), so clearing a patrol leaves the ruin quiet.
   * This override shadows Room.checkWaveClear via normal dispatch.
   */
  checkWaveClear() {
    // Intentionally empty — see spawnRealmPatrol() / enterStage().
  }

  tick() {
    super.tick();
    if (this.state !== 'running' || !this.expedition) return;

    this.updateHazards();
    if (this.realmStage === 'exploration' || this.realmStage === 'puzzles') this.updateDiscovery();
    if (this.realmStage === 'puzzles') this.expirePuzzleDeadlines();
    if (this.realmStage === 'guardian') this.updateWarden(1 / GAME.tickRate);
    if (this.realmStage === 'verdict') this.updateVerdict();
    this.updateStageProgress();
  }

  expirePuzzleDeadlines() {
    for (const [id, st] of Object.entries(this.puzzleState)) {
      if (st.state !== 'active' || !st.deadline) continue;
      if (this.now <= st.deadline) continue;
      st.state = 'failed';
      this.emit({ type: 'realm_puzzle_failed', puzzleId: id, reason: 'timeout' });
      this.logRealm('puzzle_timeout', { puzzleId: id });
      this.schedule(5000, () => {
        if (st.state !== 'failed') return;
        st.state = 'active';
        st.attempts += 1;
        st.hintsUsed = 0;
        st.deadline = this.now + st.timeLimitMs * this.modifierValue('puzzleTime', 1);
        this.emit({ type: 'realm_puzzle_reopen', puzzleId: id, deadline: st.deadline });
      });
    }
  }

  /* ══════════════════════════════════════════════════════════════
     realm snapshot projection (added to the normal snapshot)
     ══════════════════════════════════════════════════════════════ */

  realmSnapshot() {
    if (!this.expedition) return null;
    const puzzles = {};
    for (const [id, st] of Object.entries(this.puzzleState)) {
      puzzles[id] = {
        state: st.state,
        attempts: st.attempts,
        hintsUsed: st.hintsUsed,
        timeLeftMs: st.deadline ? Math.max(0, Math.round(st.deadline - this.now)) : null,
        pressed: [...st.presses],
        solvedBy: st.solvedBy,
      };
    }
    const inv = {};
    for (const [pid, i] of this.inventories) inv[pid] = i;

    return {
      stage: this.realmStage,
      lives: this.players.size === 1 ? Math.max(0, this.lives ?? GAME.soloLives) : null,
      enemiesRemaining: [...this.enemies.values()].filter((e) => e.alive).length,
      stageEnteredAt: Math.round(this.stageEnteredAt),
      stageProgress: this.stageProgress(),
      discovered: [...this.discovered],
      secretOpened: this.secretOpened,
      puzzles,
      inventories: inv,
      hazards: this.expedition.hazards.map((h) => {
        const t = this.hazardTimers[h.id];
        return {
          id: h.id, x: h.x, z: h.z, radius: h.radius,
          phase: t?.phase || 'idle',
          phaseEndsAt: t?.phaseEndsAt ? Math.round(t.phaseEndsAt) : null,
          colour: HAZARDS[h.id].colour,
        };
      }),
      warden: this.warden && this.warden.alive ? {
        hp: Math.round(this.warden.hp), maxHp: this.warden.maxHp,
        phase: this.warden.phase, x: this.warden.x, z: this.warden.z,
        armour: this.warden.armor, seamsBroken: this.warden.seamsBroken,
        staggered: !!(this.warden.staggerUntil && this.now <= this.warden.staggerUntil),
        staggerMeter: Math.round(this.warden.staggerMeter),
        staggerThreshold: WARDEN.weakness.staggerThreshold,
        state: this.warden.state,
      } : null,
      verdict: this.verdict ? {
        phase: this.verdict.phase,
        countdownLeftMs: this.verdict.phase === 'countdown'
          ? Math.max(0, Math.round(this.verdict.countdownEnds - this.now)) : 0,
        contenders: this.verdict.contenders,
        centre: VERDICT.centre, radius: VERDICT.arenaRadius,
      } : null,
      champion: this.champion,
      contribution: [...this.contribution.entries()].map(([pid, c]) => ({
        playerId: pid, username: this.players.get(pid)?.username, ...c,
      })),
    };
  }

  stageProgress() {
    switch (this.realmStage) {
      case 'exploration':
        return { found: this.discovered.size, total: DISCOVERY_NODES.length + this.expedition.puzzles.length };
      case 'puzzles': {
        const solved = Object.values(this.puzzleState).filter((s) => s.state === 'solved').length;
        return { found: solved, total: Object.keys(this.puzzleState).length };
      }
      case 'guardian':
        return this.warden ? { found: Math.round(this.warden.maxHp - this.warden.hp), total: this.warden.maxHp } : { found: 0, total: 1 };
      default:
        return { found: 0, total: 1 };
    }
  }

  snapshot() {
    const base = super.snapshot();
    return { ...base, realm: this.realmSnapshot() };
  }

  logRealm(event, meta) {
    const entry = { t: Math.round(this.now), event, ...meta };
    this.realmLog.push(entry);
    if (this.realmLog.length > 500) this.realmLog.shift();
    try { this.emit({ type: 'realm_audit', event, meta }); } catch { /* non-fatal */ }
  }
}

export default RealmRoom;
