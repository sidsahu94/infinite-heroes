/**
 * INFINITE HEROES: THE FORBIDDEN REALM :: client controller
 * ==========================================================================
 * Renders and drives the expedition UI. It is a VIEW + INPUT LAYER only:
 *   • It never decides whether a puzzle is solved: it sends the answer and
 *     reports whatever the server says.
 *   • It never awards resources or rewards: it displays server-confirmed data.
 *   • It never knows hazard timing: it draws what the server telegraphs.
 */

import { REALM, RADII } from '../../shared/realm.js';

const STAGE_META = {
  briefing: { act: 'ACT I', label: 'Into the Vault' },
  exploration: { act: 'ACT II', label: 'The Drowned Archive' },
  puzzles: { act: 'ACT III', label: 'The Three Seals' },
  guardian: { act: 'ACT IV', label: 'The Vault Warden' },
  verdict: { act: 'ACT V', label: 'Survival of the Strongest' },
  resolved: { act: 'ACT VI', label: 'The Vault Closes' },
};
const STAGE_SEQ = ['briefing', 'exploration', 'puzzles', 'guardian', 'verdict', 'resolved'];

export class RealmController {
  constructor(app) {
    this.app = app;
    this.expedition = null;
    this.realm = null;
    this.myId = null;

    /** puzzleId -> puzzle definition from the server's public projection */
    this.puzzles = new Map();
    this.openPuzzleId = null;
    this._renderedPuzzleId = null;
    this.answerBuffer = [];
    this.briefPlayback = null;
    this._waveTimer = null;
    this.hazardEls = new Map();
    this.lastStage = null;
    this.discoveryTimer = null;
    this.verdictShown = false;
    this.championShown = false;

    this.bindDom();
    this.bindNet();
  }

  get active() { return !!this.realm; }

  /* ────────────────────────────── DOM ────────────────────────────── */

  bindDom() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      tracker: $('realm-tracker'), act: $('rt-act'), name: $('rt-name'),
      brief: $('rt-brief'), stages: $('rt-stages'), progress: $('rt-progress'),

      wardenBar: $('warden-bar'), wbName: $('wb-name'), wbPhase: $('wb-phase'),
      wbFill: $('wb-fill'), wbSeams: $('wb-seams'), wbStagger: $('wb-stagger-fill'),
      wbHint: $('wb-hint'),

      hazardLayer: $('hazard-layer'),
      discovery: $('discovery-card'), dcKind: $('dc-kind'), dcName: $('dc-name'),
      dcText: $('dc-text'), dcBy: $('dc-by'),

      inv: $('realm-inv'), riRes: $('ri-res'), riCrafts: $('ri-crafts'),

      verdict: $('verdict-banner'), vbRules: $('vb-rules'), vbCount: $('vb-count'),
      vbContenders: $('vb-contenders'),

      reveal: $('champion-reveal'), crKicker: $('cr-kicker'), crName: $('cr-name'),
      crItems: $('cr-items'), crContrib: $('cr-contrib'), crClose: $('cr-close'),

      modal: $('puzzle-modal'), pmKind: $('pm-kind'), pmTitle: $('pm-title'),
      pmTime: $('pm-time'), pmInstruction: $('pm-instruction'), pmBody: $('pm-body'),
      pmFeedback: $('pm-feedback'), pmHint: $('pm-hint'), pmHints: $('pm-hints'),
      pmClose: $('pm-close'),
    };

    this.el.pmClose?.addEventListener('click', () => this.closePuzzle());
    this.el.pmHint?.addEventListener('click', () => this.requestHint());
    this.el.crClose?.addEventListener('click', () => {
      this.el.reveal.classList.remove('active');
      this.app.ui.showView('home');
    });
  }

  /* ────────────────────────────── net ────────────────────────────── */

  bindNet() {
    // These events arrive inside snapshot `events` arrays, so they are routed by
    // handleEvent() rather than through net.on(). One map, one dispatch path.
    this.localHandlers = {
      realm_start: (m) => this.onRealmStart(m),
      realm_stage: (m) => this.onStage(m),
      realm_discovery: (m) => this.onDiscovery(m),
      hazard_telegraph: (e) => this.showHazard(e, 'telegraph'),
      hazard_active: (e) => this.showHazard(e, 'active'),
      hazard_end: (e) => this.hideHazard(e.id),
      warden_spawn: (e) => this.onWardenSpawn(e),
      warden_phase: (e) => this.onWardenPhase(e),
      warden_stagger: (e) => this.onWardenStagger(e),
      warden_seam_break: (e) => this.onSeamBreak(e),
      warden_recover: () => this.onWardenRecover(),
      realm_puzzle_open: () => {
        if (this.openPuzzleId && this._renderedPuzzleId !== this.openPuzzleId) this.renderOpenPuzzle();
      },
      realm_puzzle_solved: (e) => this.onPuzzleSolved(e),
      realm_puzzle_failed: (e) => this.onPuzzleFailed(e),
      realm_puzzle_wrong: () => this.onWrongAnswer(),
      realm_puzzle_reopen: () => {
        this._renderedPuzzleId = null;
        if (this.openPuzzleId) this.renderOpenPuzzle();
      },
      realm_puzzle_press: (e) => this.onSealPress(e),
      realm_hint: (e) => this.showFeedback(e.hint, true),
      realm_crafted: (e) => this.onCrafted(e),
      realm_inventory: (e) => this.onInventory(e),
      realm_notice: (e) => this.app.ui.toast(e.text, 'good'),
      verdict_begin: (e) => this.onVerdictBegin(e),
      verdict_go: () => this.onVerdictGo(),
      verdict_result: (e) => this.onVerdictResult(e),
      champion_reward: (e) => this.onChampionReward(e),
    };

    // A new match always resets the expedition UI.
    this.app.net.on('match_found', () => this.reset());
    // Realm REST action results (acknowledgements for craft/share/etc).
    this.app.net.on('realm_action_result', (m) => this.onActionResult(m));
  }

  onActionResult(m) {
    if (m?.action === 'realm_puzzle_answer') {
      if (m.error === 'puzzle_not_open') this.showFeedback('The seal has closed: step away and return.');
      else if (m.error === 'too_far') this.showFeedback('You are too far from the altar.');
      else if (m.error === 'wrong_stage') this.showFeedback('Not yet.');
      if (m.correct === false) this.onWrongAnswer();
      if (m.correct === true) this.showFeedback('The seal yields.', true);
    }
    if (m?.error && m.error !== 'already_solved') {
      const readable = {
        insufficient_resources: 'Not enough materials',
        unknown_craftable: 'Unknown blueprint',
        cooldown: 'Still recharging',
        too_far: 'Move closer to the altar',
        wrong_stage: 'Not yet',
        no_such_player: 'No such hero',
        insufficient: 'Not enough to share',
      }[m.error] || 'Action refused';
      if (m.error === 'cooldown') this.app.ui.toast(`${readable} (${m.remaining}s)`, '');
      else this.app.ui.toast(readable, 'warn');
    }
  }

  /**
   * Single entry point for realm events arriving in snapshot event arrays.
   * (The server emits these in the same `events` batch as combat events.)
   */
  handleEvent(ev) {
    const map = {
      realm_start: 'realm_start',
      realm_stage: 'realm_stage',
      realm_discovery: 'realm_discovery',
      realm_puzzle_open: 'realm_puzzle_open',
      realm_puzzle_solved: 'realm_puzzle_solved',
      realm_puzzle_failed: 'realm_puzzle_failed',
      realm_puzzle_wrong: 'realm_puzzle_wrong',
      realm_puzzle_reopen: 'realm_puzzle_reopen',
      realm_puzzle_press: 'realm_puzzle_press',
      realm_hint: 'realm_hint',
      realm_crafted: 'realm_crafted',
      realm_inventory: 'realm_inventory',
      realm_notice: 'realm_notice',
      hazard_telegraph: 'hazard_telegraph',
      hazard_active: 'hazard_active',
      hazard_end: 'hazard_end',
      warden_spawn: 'warden_spawn',
      warden_phase: 'warden_phase',
      warden_stagger: 'warden_stagger',
      warden_recover: 'warden_recover',
      warden_seam_break: 'warden_seam_break',
      verdict_begin: 'verdict_begin',
      verdict_go: 'verdict_go',
      verdict_result: 'verdict_result',
      champion_reward: 'champion_reward',
    };
    const key = map[ev.type];
    if (key) this.net_emit(key, ev);
  }

  /** Local re-dispatch so handlers registered in bindNet() all run from one place. */
  net_emit(key, payload) {
    const h = this.localHandlers?.[key];
    if (h) h(payload);
  }

  /* ─────────────────────────── lifecycle ─────────────────────────── */

  reset() {
    this.expedition = null;
    this.realm = null;
    this.puzzles.clear();
    this.openPuzzleId = null;
    this._renderedPuzzleId = null;
    this.answerBuffer = [];
    this.lastStage = null;
    this.verdictShown = false;
    this.championShown = false;
    clearTimeout(this.briefPlayback);
    clearInterval(this._waveTimer);
    this._waveTimer = null;
    for (const [id] of this.hazardEls) this.hideHazard(id);
    this.el.tracker?.classList.remove('active');
    this.el.wardenBar?.classList.remove('active');
    this.el.inv?.classList.remove('active');
    this.el.verdict?.classList.remove('active');
    this.el.reveal?.classList.remove('active');
    this.el.modal?.classList.remove('active');
    this.el.discovery?.classList.remove('active');
  }

  onRealmStart(msg) {
    this.reset();
    this.expedition = msg.expedition;
    this.myId = this.app.profile?.userId;
    this.puzzles.clear();
    for (const p of msg.expedition?.puzzles || []) this.puzzles.set(p.id, p);

    this.el.tracker?.classList.add('active');
    this.el.inv?.classList.add('active');
    this.renderStages('briefing');
    this.renderResources({});
    this.renderCrafts();

    this.app.ui.toast(`${msg.expedition.name}: ${msg.expedition.modifiers.map((m) => m.name).join(' · ')}`, 'good');

    // Mission briefing: show the expedition's conditions before the action starts.
    this.showBriefing(msg);
  }

  showBriefing(msg) {
    const exp = msg.expedition;
    const mods = exp.modifiers.map((m) => `<b style="color:${m.good ? '#7ef0a8' : '#ff8b7a'}">${m.name}</b>: ${m.desc}`).join('<br>');
    const squad = (msg.squad || []).map((s) => s.username).join(', ');
    const kinds = exp.puzzles.map((p) => p.name).join(' · ');
    this.app.game.showCenterMessage(
      `${exp.name.toUpperCase()}  ·  ${exp.difficulty.toUpperCase()}`,
      '#c9a063',
    );
    setTimeout(() => {
      this.app.ui.toast(`Squad: ${squad}`, '');
      this.app.ui.toast(`Seals: ${kinds}`, '');
    }, 1400);
    setTimeout(() => this.app.ui.toast(mods.replace(/<[^>]+>/g, ''), ''), 2800);
  }

  onStage(msg) {
    if (msg.stage === this.lastStage) return;
    this.lastStage = msg.stage;
    this.renderStages(msg.stage);

    const meta = STAGE_META[msg.stage] || { act: '', label: msg.stage };
    this.app.game.showCenterMessage(meta.label.toUpperCase(), '#c9a063');

    if (msg.stage === 'puzzles') {
      this.app.ui.toast('Seals active: find an altar and solve it', 'good');
    } else if (msg.stage === 'guardian') {
      this.app.ui.toast('The Vault Warden has awakened', 'warn');
    } else if (msg.stage === 'verdict') {
      this.el.wardenBar?.classList.remove('active');
    }
  }

  renderStages(current) {
    const curIdx = STAGE_SEQ.indexOf(current);
    this.el.act.textContent = STAGE_META[current]?.act || '';
    this.el.name.textContent = STAGE_META[current]?.label || '';
    const stageDef = REALM.stages.find((s) => s.id === current);
    if (stageDef) this.el.brief.textContent = stageDef.brief;

    if (this.el.stages) {
      this.el.stages.innerHTML = STAGE_SEQ
        .map((s, i) => `<div class="rt-seg ${i < curIdx ? 'done' : i === curIdx ? 'now' : ''}"></div>`)
        .join('');
    }
  }

  /* ──────────────────────── snapshot updates ──────────────────────── */

  /** Called from main.js on every realm snapshot. */
  update(snapshot) {
    const r = snapshot?.realm;
    if (!r) return;
    this.realm = r;

    if (r.stage !== this.lastStage) {
      // The server drives the stage; mirror it even if the event was missed.
      this.onStage({ stage: r.stage });
    }

    // Stage progress readout
    if (this.el.progress) {
      const p = r.stageProgress || {};
      const label = {
        exploration: 'GLYPHS',
        puzzles: 'SEALS',
        guardian: 'WARDEN',
      }[r.stage] || '';
      this.el.progress.textContent = label
        ? `${label}  ${p.found ?? 0} / ${p.total ?? 0}${r.stage === 'guardian' ? ' HP' : ''}`
        : '';
    }

    // Warden bar
    if (r.warden) {
      this.el.wardenBar?.classList.add('active');
      this.el.wbFill.style.width = `${Math.max(0, (r.warden.hp / r.warden.maxHp) * 100)}%`;
      this.el.wbStagger.style.width = `${Math.min(100, (r.warden.staggerMeter / r.warden.staggerThreshold) * 100)}%`;
      this.el.wardenBar.classList.toggle('staggered', !!r.warden.staggered);
      this.renderSeams(r.warden.seamsBroken);
      if (!r.warden.staggered) this.el.wbHint.textContent = '';
    } else if (r.stage !== 'guardian') {
      this.el.wardenBar?.classList.remove('active');
    }

    // Hazards
    for (const h of r.hazards || []) {
      this.showHazard(h, h.phase === 'active' ? 'active' : h.phase === 'telegraph' ? 'telegraph' : null);
    }

    // Inventory
    if (r.inventories && this.myId != null) {
      this.renderResources(r.inventories[String(this.myId)] || r.inventories[this.myId] || {});
    }

    // Puzzle timer
    if (this.openPuzzleId) {
      const st = r.puzzles?.[this.openPuzzleId];
      if (st?.timeLeftMs != null) this.renderTimer(st.timeLeftMs);
      if (st?.state === 'solved' && this.el.modal.classList.contains('active')) {
        setTimeout(() => this.closePuzzle(), 900);
      }
      if (st?.state === 'failed') {
        this.showFeedback('The seal resists you. It will re-open shortly.');
      }
    } else {
      // Auto-open the altar we are standing next to, if a seal is unsolved.
      this.maybeOfferPuzzle(snapshot);
    }

    // Coordination seal press state
    this.renderCoordinationState(r);
  }

  /* ────────────────────────── puzzles ────────────────────────── */

  maybeOfferPuzzle(snapshot) {
    if (this.realm?.stage !== 'puzzles') return;
    const me = snapshot.players?.find((p) => String(p.id) === String(this.myId));
    if (!me || me.state !== 'alive') return;
    for (const [id, pz] of this.puzzles) {
      const st = this.realm.puzzles?.[id];
      if (!st || st.state === 'solved') continue;
      const d = Math.hypot(me.x - pz.altar.x, me.z - pz.altar.z);
      if (d <= RADII.altarInteract) {
        this.openPuzzle(id);
        return;
      }
    }
  }

  openPuzzle(puzzleId) {
    const pz = this.puzzles.get(puzzleId);
    if (!pz) return;
    if (this.openPuzzleId === puzzleId) return;
    this.openPuzzleId = puzzleId;
    this.answerBuffer = [];
    this.app.net.send('realm_puzzle_begin', { puzzleId });
    this.renderOpenPuzzle();
    this.el.modal?.classList.add('active');
  }

  closePuzzle() {
    const id = this.openPuzzleId;
    if (id && this.puzzles.get(id)?.kind === 'coordination') {
      this.app.net.send('realm_seal_press', { puzzleId: id, pressing: false });
    }
    this.openPuzzleId = null;
    this._renderedPuzzleId = null;
    this.answerBuffer = [];
    clearTimeout(this.briefPlayback);
    clearInterval(this._waveTimer);
    this._waveTimer = null;
    this.el.modal?.classList.remove('active');
    this.showFeedback('');
    this.renderCoordinationState(this.realm);
  }

  renderOpenPuzzle() {
    const id = this.openPuzzleId;
    if (!id) return;
    const pz = this.puzzles.get(id);
    if (!pz) return;
    this._renderedPuzzleId = id;
    clearTimeout(this.briefPlayback);
    clearInterval(this._waveTimer);
    this._waveTimer = null;
    const st = this.realm?.puzzles?.[id];

    this.el.pmKind.textContent = (pz.kind || 'SEAL').toUpperCase();
    this.el.pmTitle.textContent = pz.name;
    this.el.pmInstruction.textContent = pz.instruction;
    this.el.pmHints.textContent = Math.max(0, (pz.hintsTotal || 0) - (st?.hintsUsed || 0));
    this.el.pmHint.disabled = !(pz.hintsTotal > (st?.hintsUsed || 0));
    this.showFeedback('');

    const body = this.el.pmBody;
    body.innerHTML = '';

    // Diegetic Frequency Modulator waveform telemetry (visual-only)
    const waveCv = document.createElement('canvas');
    waveCv.className = 'pm-wave';
    waveCv.width = 380; waveCv.height = 42;
    waveCv.style.cssText = 'width:100%;height:42px;margin-bottom:12px;border:1px solid rgba(0,229,255,0.22);border-radius:3px;background:rgba(5,5,5,0.65);display:block';
    body.appendChild(waveCv);
    const drawWave = () => {
      if (!this.openPuzzleId || !waveCv.isConnected) return false;
      const ctx = waveCv.getContext('2d');
      if (ctx) {
        const W = waveCv.width, H = waveCv.height, now = performance.now() * 0.004;
        ctx.clearRect(0, 0, W, H);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 6) {
          const y = H / 2 + Math.sin(x * 0.05 + now) * 11 * Math.cos(x * 0.014 - now * 0.5);
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
        ctx.beginPath();
        for (let x = 0; x <= W; x += 6) {
          const y = H / 2 + Math.sin(x * 0.035 - now * 1.3 + this.answerBuffer.length) * 9;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      return true;
    };
    drawWave();
    this._waveTimer = setInterval(() => {
      if (!drawWave()) { clearInterval(this._waveTimer); this._waveTimer = null; }
    }, 100);

    switch (pz.kind) {
      case 'sequence': body.appendChild(this.buildSequence(pz)); break;
      case 'memory': body.appendChild(this.buildMemory(pz)); break;
      case 'circuit': body.appendChild(this.buildCircuit(pz)); break;
      case 'decode': body.appendChild(this.buildDecode(pz)); break;
      case 'coordination': body.appendChild(this.buildCoordination(pz)); break;
      default: body.textContent = 'This seal cannot be read.';
    }
  }

  /*: sequence: touch the stones in the briefed order: */
  buildSequence(pz) {
    const wrap = document.createElement('div');
    const hint = document.createElement('div');
    hint.className = 'pm-instruction';
    hint.style.margin = '0 0 14px';
    hint.id = 'seq-playback';
    hint.textContent = 'The archive is remembering…';
    wrap.appendChild(hint);

    const row = document.createElement('div');
    row.className = 'pz-stones';
    const stones = pz.public.glyphs.map((glyph, i) => {
      const b = document.createElement('div');
      b.className = 'pz-stone';
      b.textContent = glyph;
      b.dataset.i = String(i);
      b.addEventListener('click', () => {
        if (this.answerBuffer.length >= pz.public.briefedOrder.length) return;
        this.answerBuffer.push(i);
        b.classList.add('armed');
        this.app.audio.uiClick?.();
        if (this.answerBuffer.length === pz.public.briefedOrder.length) this.submit();
      });
      return b;
    });
    stones.forEach((s) => row.appendChild(s));
    wrap.appendChild(row);

    // Show the briefed order exactly as the server published it, then hide it.
    const order = pz.public.briefedOrder || [];
    const briefMs = pz.public.briefMs || 4200;
    clearTimeout(this.briefPlayback);
    let step = 0;
    const playback = () => {
      if (step >= order.length) {
        hint.textContent = `Repeat the order (${order.length} stones).`;
        return;
      }
      const el = stones[order[step]];
      el?.classList.add('armed');
      setTimeout(() => el?.classList.remove('armed'), 420);
      step++;
      this.briefPlayback = setTimeout(playback, Math.max(420, briefMs / order.length));
    };
    playback();

    return wrap;
  }

  /*: memory: flash pads, repeat: */
  buildMemory(pz) {
    const wrap = document.createElement('div');
    wrap.className = 'pz-coord';
    const status = document.createElement('div');
    status.className = 'pm-instruction';
    status.style.margin = '0 0 16px';
    status.textContent = 'Watch…';
    wrap.appendChild(status);

    const grid = document.createElement('div');
    grid.className = 'pz-pads';
    grid.style.margin = '0 auto';
    const pads = [0, 1, 2, 3].map((c) => {
      const d = document.createElement('div');
      d.className = 'pz-pad';
      d.dataset.c = String(c);
      d.addEventListener('click', () => {
        d.classList.add('lit');
        setTimeout(() => d.classList.remove('lit'), 160);
        this.answerBuffer.push(c);
        if (this.answerBuffer.length === pz.public.length) this.submit();
      });
      grid.appendChild(d);
      return d;
    });
    wrap.appendChild(grid);

    const pattern = pz.public.briefedPattern || [];
    let step = 0;
    const flash = () => {
      if (step >= pattern.length) { status.textContent = `Repeat the ${pattern.length}-beat pattern.`; return; }
      const p = pads[pattern[step]];
      p.classList.add('lit');
      this.app.audio.uiClick?.();
      setTimeout(() => p.classList.remove('lit'), 320);
      step++;
      setTimeout(flash, 620);
    };
    setTimeout(flash, 600);
    return wrap;
  }

  /*: circuit: match each conduit's indicator to its target: */
  buildCircuit(pz) {
    const wrap = document.createElement('div');
    wrap.className = 'pz-circuit';
    const state = pz.public.target.map(() => false);
    const rows = pz.public.labels.map((label, i) => {
      const row = document.createElement('div');
      row.className = 'pz-row';
      const need = pz.public.target[i];
      row.innerHTML = `
        <span class="lbl">${label}</span>
        <span class="lamp"></span>
        <span class="target">target ${need ? 'live' : 'dark'}</span>
        <button class="toggle">${state[i] ? 'ON' : 'OFF'}</button>
      `;
      row.querySelector('.toggle').addEventListener('click', (ev) => {
        state[i] = !state[i];
        row.classList.toggle('on', state[i]);
        ev.currentTarget.textContent = state[i] ? 'ON' : 'OFF';
        this.app.audio.uiClick?.();
        this.answerBuffer = state.slice();
      });
      wrap.appendChild(row);
      return row;
    });

    const submit = document.createElement('button');
    submit.className = 'btn primary sm';
    submit.style.marginTop = '14px';
    submit.textContent = 'Set conduits';
    submit.addEventListener('click', () => {
      this.answerBuffer = state.slice();
      this.submit();
    });
    wrap.appendChild(submit);
    return wrap;
  }

  /*: decode: substitution cipher: */
  buildDecode(pz) {
    const wrap = document.createElement('div');
    wrap.className = 'pz-decode';

    const insc = document.createElement('div');
    insc.className = 'pz-inscription';
    insc.textContent = pz.public.inscription;
    wrap.appendChild(insc);

    const chart = document.createElement('div');
    chart.className = 'pz-chart';
    const dir = pz.public.chartDirection === 'plain_to_cipher';
    for (const [a, b] of Object.entries(pz.public.chart)) {
      const k = document.createElement('div');
      k.className = 'pz-key';
      k.innerHTML = dir ? `<b>${a}</b> → ${b}` : `<b>${b}</b> → ${a}`;
      chart.appendChild(k);
    }
    wrap.appendChild(chart);

    const input = document.createElement('input');
    input.className = 'pz-input';
    input.maxLength = 12;
    input.placeholder = 'TRANSLATE';
    input.autocomplete = 'off';
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { this.answerBuffer = input.value.trim().toUpperCase(); this.submit(); }
    });
    input.addEventListener('input', () => {
      this.answerBuffer = input.value.trim().toUpperCase();
    });
    wrap.appendChild(input);
    setTimeout(() => input.focus(), 60);

    const btn = document.createElement('button');
    btn.className = 'btn primary sm';
    btn.style.marginTop = '12px';
    btn.textContent = 'Speak the word';
    btn.addEventListener('click', () => {
      this.answerBuffer = input.value.trim().toUpperCase();
      this.submit();
    });
    wrap.appendChild(btn);
    return wrap;
  }

  /*: coordination: both heroes hold the seal: */
  buildCoordination(pz) {
    const wrap = document.createElement('div');
    wrap.className = 'pz-coord';
    const need = pz.public.requiredPressers || 2;

    const holders = document.createElement('div');
    holders.className = 'pz-holder-wrap';
    holders.innerHTML = `<div class="holders" id="coord-holders"></div>`;
    wrap.appendChild(holders);

    const btn = document.createElement('button');
    btn.className = 'pz-hold-btn';
    btn.id = 'coord-hold';
    btn.textContent = 'Hold the seal';
    btn.addEventListener('click', () => {
      const on = !btn.classList.contains('pressing');
      btn.classList.toggle('pressing', on);
      btn.textContent = on ? 'Holding…' : 'Hold the seal';
      this.net_press(pz.id, on);
    });
    wrap.appendChild(btn);

    const note = document.createElement('p');
    note.className = 'pm-instruction';
    note.style.marginTop = '16px';
    note.textContent = need >= 2
      ? `This seal needs ${need} heroes pressing at the same moment. Bring your squad.`
      : `This seal needs ${need} hero.`;
    wrap.appendChild(note);

    this.renderCoordinationState(this.realm);
    return wrap;
  }

  net_press(puzzleId, pressing) {
    this.app.net.send('realm_seal_press', { puzzleId, pressing });
  }

  renderCoordinationState(realm) {
    const id = this.openPuzzleId;
    if (!id) return;
    const pz = this.puzzles.get(id);
    if (pz?.kind !== 'coordination') return;
    const host = document.getElementById('coord-holders');
    if (!host) return;
    const st = realm?.puzzles?.[id];
    const pressed = st?.pressed || [];
    const need = pz.public.requiredPressers || 2;
    host.innerHTML = Array.from({ length: need }, (_, i) => {
      const on = pressed.length > i;
      return `<div class="pz-holder ${on ? 'on' : ''}">${on ? 'OK' : i + 1}</div>`;
    }).join('');
  }

  submit() {
    const id = this.openPuzzleId;
    if (!id) { this.showFeedback('No seal is open.'); return; }
    const answer = this.answerBuffer;
    if (answer == null || (Array.isArray(answer) && answer.length === 0)) {
      this.showFeedback('Complete the seal first.');
      return;
    }
    this.app.net.send('realm_puzzle_answer', { puzzleId: id, answer });
    this.answerBuffer = [];
  }

  /** Programmatic solve used by automated tests and future accessibility tools.
   *  It reads ONLY the public presentation data: the same info a sighted player sees. */
  solveFromPublic() {
    const id = this.openPuzzleId;
    const pz = this.puzzles.get(id);
    if (!pz) return null;
    switch (pz.kind) {
      case 'sequence': return pz.public.briefedOrder.slice();
      case 'memory': return pz.public.briefedPattern.slice();
      case 'circuit': return pz.public.target.slice();
      case 'decode': {
        const inv = {};
        for (const [plain, cipher] of Object.entries(pz.public.chart)) inv[cipher] = plain;
        return [...pz.public.inscription].map((c) => inv[c] || c).join('');
      }
      default: return null;
    }
  }

  requestHint() {
    const id = this.openPuzzleId;
    if (!id) return;
    this.app.net.send('realm_puzzle_hint', { puzzleId: id });
  }

  showFeedback(text, good = false) {
    if (!this.el.pmFeedback) return;
    this.el.pmFeedback.textContent = text || '';
    this.el.pmFeedback.classList.toggle('good', good);
  }

  onWrongAnswer() {
    this.showFeedback('The seal rejects your answer.');
    this.app.audio.uiError?.();
  }

  onPuzzleSolved(e) {
    const name = this.puzzles.get(e.puzzleId)?.name || 'Seal';
    this.app.ui.toast(`${name}: BROKEN`, 'good');
    this.showFeedback('The seal yields.', true);
    if (this.openPuzzleId === e.puzzleId) setTimeout(() => this.closePuzzle(), 850);
  }

  onPuzzleFailed(e) {
    if (e.reason === 'timeout') this.showFeedback('The seal timed out. It will re-open.');
  }

  onSealPress(e) {
    this.renderCoordinationState(this.realm);
    if (e.required) {
      this.showFeedback(`${e.pressed?.length || 0} / ${e.required} holding`, (e.pressed?.length || 0) >= e.required);
    }
  }

  renderTimer(ms) {
    const s = Math.ceil(ms / 1000);
    this.el.pmTime.textContent = s > 0 ? String(s) : '0';
    this.el.pmTime.parentElement.classList.toggle('low', s <= 15);
  }

  /* ──────────────────────── discovery ──────────────────────── */

  onDiscovery(d) {
    const kindLabel = {
      structure: 'STRUCTURE', laboratory: 'ARCHIVE', temple: 'SHRINE',
      machine: 'MACHINE', ruin: 'RUIN', anomaly: 'ANOMALY',
      altar: 'SEAL ALTAR', secret: 'SECRET',
    }[d.kind] || 'DISCOVERY';

    this.el.dcKind.textContent = kindLabel;
    this.el.dcName.textContent = d.name;
    this.el.dcText.textContent = d.text || '';
    this.el.dcBy.textContent = d.byUsername ? `Found by ${d.byUsername}` : '';
    this.el.discovery.classList.add('active');

    clearTimeout(this.discoveryTimer);
    this.discoveryTimer = setTimeout(() => this.el.discovery.classList.remove('active'), 7000);

    this.app.audio.uiClick?.();
    if (d.secret) this.app.ui.toast('A secret chamber opens…', 'good');
  }

  /* ───────────────────────── hazards ───────────────────────── */

  showHazard(e, phase) {
    if (!e || !e.id) return;
    let ring = this.hazardEls.get(e.id);
    if (!ring) {
      ring = document.createElement('div');
      ring.className = 'hz-ring';
      this.el.hazardLayer.appendChild(ring);
      this.hazardEls.set(e.id, ring);
    }
    ring.style.color = `#${(e.colour ?? 0x7a3cff).toString(16).padStart(6, '0')}`;
    ring.style.left = `${((e.x + 50) / 100) * 100}%`;
    ring.style.top = `${((e.z + 50) / 100) * 100}%`;
    ring.classList.toggle('telegraph', phase === 'telegraph');
    ring.classList.toggle('active', phase === 'active');
    ring.style.opacity = phase ? '' : '0';
    // Screen-space size: arena is 100 units across the viewport width.
    const px = (e.radius / 100) * window.innerWidth * 2;
    ring.style.width = `${px}px`;
    ring.style.height = `${px}px`;
  }

  hideHazard(id) {
    const ring = this.hazardEls.get(id);
    if (ring) { ring.style.opacity = '0'; ring.classList.remove('telegraph', 'active'); }
  }

  /* ───────────────────────── warden ───────────────────────── */

  onWardenSpawn(e) {
    this.el.wardenBar?.classList.add('active');
    this.el.wbName.textContent = e.name;
    this.el.wbPhase.textContent = 'PHASE I · Cracked Vigil';
    this.renderSeams(0);
    this.el.wbHint.textContent = e.weakness?.hint || '';
  }

  onWardenPhase(e) {
    this.el.wbPhase.textContent = `PHASE ${['I', 'II', 'III'][e.phase - 1] || e.phase} · ${e.name}`;
    this.el.wbHint.textContent = e.note || '';
    this.app.game.showCenterMessage(e.name.toUpperCase(), '#ff8b6f');
  }

  onWardenStagger(e) {
    this.el.wbHint.textContent = e.hint || 'It staggers: strike now.';
    this.app.ui.toast('Warden staggered: hit the seams!', 'good');
  }

  onWardenRecover() {
    this.el.wardenBar?.classList.remove('staggered');
  }

  onSeamBreak(e) {
    this.renderSeams(e.seamsBroken);
    this.el.wbHint.textContent = e.text || '';
    this.app.ui.toast(e.text, 'good');
  }

  renderSeams(broken) {
    if (!this.el.wbSeams) return;
    const total = REALM.warden.weakness.seamsToBreak;
    this.el.wbSeams.innerHTML = Array.from({ length: total }, (_, i) =>
      `<div class="wb-seam ${i < broken ? 'broken' : ''}"></div>`).join('');
  }

  /* ──────────────────── resources / crafting ──────────────────── */

  onInventory(e) {
    if (String(e.playerId) !== String(this.myId)) return;
    this.renderResources(e.inventory || {});
  }

  renderResources(inv) {
    if (!this.el.riRes) return;
    this.el.riRes.innerHTML = Object.entries(REALM.resources)
      .map(([id, def]) => {
        const colour = `#${def.colour.toString(16).padStart(6, '0')}`;
        return `<div class="ri-pill">
          <span class="ri-dot" style="color:${colour};background:${colour}"></span>
          ${inv[id] || 0} ${def.name.split(' ')[1] || def.name}
        </div>`;
      }).join('');
    this.renderCrafts(inv);
  }

  renderCrafts(inv) {
    if (!this.el.riCrafts) return;
    const cur = inv || this.lastInv || {};
    this.lastInv = cur;
    this.el.riCrafts.innerHTML = '';
    for (const [id, def] of Object.entries(REALM.craftables)) {
      const cost = Object.entries(def.cost);
      const can = cost.every(([r, n]) => (cur[r] || 0) >= n);
      const btn = document.createElement('button');
      btn.className = 'ri-craft';
      btn.disabled = !can;
      btn.innerHTML = `<span class="key">CRAFT</span><b>${def.name}</b>`;
      btn.title = `${def.desc}\nCost: ${cost.map(([r, n]) => `${n} ${REALM.resources[r].name}`).join(', ')}`;
      btn.addEventListener('click', () => {
        this.app.net.send('realm_craft', { craftId: id });
      });
      this.el.riCrafts.appendChild(btn);
    }
  }

  onCrafted(e) {
    if (String(e.playerId) === String(this.myId)) {
      this.app.ui.toast(`${e.name} fabricated`, 'good');
    } else {
      this.app.ui.toast(`${e.byUsername} fabricated ${e.name}`, '');
    }
  }

  /* ───────────────────────── verdict ───────────────────────── */

  onVerdictBegin(e) {
    this.el.verdict?.classList.add('active');
    this.el.modal?.classList.remove('active');
    this.openPuzzleId = null;
    this.el.wardenBar?.classList.remove('active');

    this.el.vbRules.textContent =
      `Loadouts normalised to ${e.rules.normalisedHp} HP / ${e.rules.normalisedShield} shield. ` +
      e.rules.note;

    this.el.vbContenders.innerHTML = (e.contenders || []).map((c) => `
      <div class="vb-card">
        <div class="n">${c.username}</div>
        <div class="c">${c.heroId?.replace(/_/g, ' ') || ''}</div>
      </div>`).join('');

    this.verdictShown = true;
    this.countdownStart = Date.now();
    this.countdownMs = e.countdownMs;
    this.tickCountdown();
  }

  tickCountdown() {
    if (!this.el.verdict?.classList.contains('active')) return;
    const left = Math.max(0, this.countdownMs - (Date.now() - this.countdownStart));
    this.el.vbCount.textContent = String(Math.ceil(left / 1000));
    if (left <= 0) {
      this.el.vbCount.textContent = 'FIGHT';
      return;
    }
    requestAnimationFrame(() => this.tickCountdown());
  }

  onVerdictGo() {
    this.el.vbCount.textContent = 'FIGHT';
    setTimeout(() => this.el.verdict?.classList.remove('active'), 900);
    this.app.ui.toast('Only the strongest leaves', 'warn');
  }

  onVerdictResult(e) {
    const isChampion = String(e.championId) === String(this.myId);
    this.app.ui.toast(
      isChampion ? 'YOU ARE THE STRONGEST' : `${e.championName} claims the vault`,
      isChampion ? 'good' : '',
    );
    if (e.contribution) this.lastContribution = e.contribution;
  }

  onChampionReward(e) {
    if (this.championShown) return;
    if (!e.granted) {
      if (e.reason === 'no_champion') this.app.ui.toast('No champion: the vault keeps its gift.', '');
      return;
    }
    this.championShown = true;
    this.el.verdict?.classList.remove('active');

    this.el.crKicker.textContent = (e.title || 'VAULT-CHAMPION').toUpperCase();
    this.el.crName.textContent = e.winnerUsername || '-';

    const items = [
      { v: `+${e.credits}`, k: 'CREDITS' },
      { v: `+${e.xp}`, k: 'EXPERIENCE' },
      { v: `+${e.tokens}`, k: 'EVENT TOKENS' },
    ];
    if (e.cosmetic) items.push({ v: e.cosmetic.name, k: 'COSMETIC' });
    if (e.title) items.push({ v: e.title, k: 'TITLE' });

    this.el.crItems.innerHTML = items
      .map((it, i) => `<div class="cr-item" style="animation-delay:${0.15 + i * 0.09}s">
        <div class="v">${it.v}</div><div class="k">${it.k}</div></div>`)
      .join('');

    // Contribution breakdown so the win is legible and fair.
    const rows = (e.contribution || this.lastContribution || [])
      .map((c) => `<div class="row"><span>${c.username}</span><b>${c.damageToWarden || 0} dmg · ${c.puzzleSolved || 0} seals · ${c.discovery || 0} found</b></div>`)
      .join('');
    this.el.crContrib.innerHTML = rows;

    this.el.reveal.classList.add('active');
    this.app.audio.victory?.();
  }
}

export default RealmController;
