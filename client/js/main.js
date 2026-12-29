/**
 * INFINITE HEROES: Main app orchestration
 * ----------------------------------------
 * Wires together: auth → hub UI → lobby/networking → gameplay → results.
 * Keeps game logic in game.js, UI rendering in ui.js, net in net.js.
 */

import { Net } from './net.js';
import { AudioEngine } from './audio.js';
import { GameClient } from './game.js';
import { InputController } from './input.js';
import { UI } from './ui.js';
import { RealmController } from './realm.js';
import { initA11yControls, announce } from './a11y.js';
import { HEROES, MISSIONS, PROGRESSION, GAME } from '../../shared/content.js';

class App {
  constructor() {
    this.net = new Net();
    this.audio = new AudioEngine();
    this.ui = new UI(this);
    this.game = new GameClient(document.getElementById('game-canvas'), this.audio);
    this.input = new InputController(document.getElementById('game-canvas'), this);
    this.game.inputRef = this.input;
    this.realm = new RealmController(this);
    this.game.onRealmEvent = (ev) => this.realm.handleEvent(ev);
    this.profile = null;
    this.currentView = 'home';
    this.selectedHero = 'vector_warden';
    this.selectedQuickMode = 'hollow_signal';
    this.inMission = false;
    this.paused = false;
    this.lobby = null;
    this.settings = this.loadSettings();
    this.matchmaking = false;
    this.resultPayload = null;
    this.lastAckedSeq = 0;
    this.inputInterval = null;

    this.bindNetEvents();
    this.bindUI();
    requestAnimationFrame(() => this.ui.startSplash3D());
    this.checkServer();
    this.game.setGraphics(this.settings.graphics);
    this.game.showFps = this.settings.showFps;
    this.audio.setVolume(this.settings.volume);
    this.audio.setChannelVolumes({
      music: this.settings.musicVol ?? 0.32,
      sfx: this.settings.sfxVol ?? 0.85,
      ambience: this.settings.ambVol ?? 0.25,
    });
    this.applyHudCustom();
    this.rendererLoop();
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  /* ------------------------------ settings ------------------------------ */

  loadSettings() {
    const autoPreset = GameClient.detectGraphicsProfile(false);
    const alias = { low: 'mobile_perf', medium: 'mobile_balanced', high: 'desktop_high', ultra: 'desktop_ultra' };
    try {
      const saved = JSON.parse(localStorage.getItem('ih_settings') || 'null') || {};
      const gfx = alias[saved.graphics] || saved.graphics || autoPreset;
      return {
        graphics: gfx, sensitivity: 1.2, volume: 0.7, musicVol: 0.32, sfxVol: 0.85, ambVol: 0.25,
        showFps: false, weather: true, hudScale: 1, hudOpacity: 0.95, ...saved, graphics: gfx,
      };
    } catch {
      return {
        graphics: autoPreset, sensitivity: 1.2, volume: 0.7, musicVol: 0.32, sfxVol: 0.85, ambVol: 0.25,
        showFps: false, weather: true, hudScale: 1, hudOpacity: 0.95,
      };
    }
  }

  saveSettings() {
    localStorage.setItem('ih_settings', JSON.stringify(this.settings));
  }

  applyHudCustom() {
    const scale = this.settings.hudScale || 1;
    const opacity = this.settings.hudOpacity ?? 0.95;
    this.input?.applyHudStyle?.({ scale, opacity });
    const ab = document.querySelector('.hud-abilities');
    const mm = document.querySelector('.hud-minimap');
    if (ab) { ab.style.opacity = String(opacity); ab.style.transform = `scale(${scale})`; ab.style.transformOrigin = 'bottom right'; }
    if (mm) { mm.style.opacity = String(opacity); }
  }

  /* ------------------------------ boot ------------------------------ */

  async checkServer() {
    const dot = document.getElementById('srv-dot');
    const status = document.getElementById('srv-status');
    try {
      const health = await this.net.api('/api/health');
      dot.className = 'dot online';
      status.textContent = `Services online · ${health.lobbies} ${health.lobbies === 1 ? 'lobby' : 'lobbies'} · ${health.queue} in queue`;
      document.getElementById('build-tag').textContent = `v${health.version} · PROTOCOL ${health.protocol}`;
    } catch {
      dot.className = 'dot offline';
      status.textContent = 'Services unreachable: check the server';
    }
  }

  /* ------------------------------ input actions (called by InputController) ------------------------------ */

  lightAttack() {
    if (!this.inMission || this.paused) return;
    this.net.sendInput(this.currentInput());
    this.net.sendAction({ type: 'light', yaw: this.input.getYaw() });
    const me = this.game.actors.get(String(this.game.myId));
    if (me) {
      me.animState = 'attack_light';
      me.attackElapsed = 0;
      me.attackArm = Math.random() < 0.5 ? 'left' : 'right';
      me.root.rotation.y = this.input.getYaw();
      if (!this.reduceMotion) this.game.camRecoilPitch = 0.045;
    }
    this.audio.hitLight();
  }

  heavyAttack() {
    if (!this.inMission || this.paused) return;
    this.net.sendInput(this.currentInput());
    this.net.sendAction({ type: 'heavy', yaw: this.input.getYaw() });
    const me = this.game.actors.get(String(this.game.myId));
    if (me) {
      me.animState = 'attack_heavy';
      me.attackElapsed = 0;
      me.root.rotation.y = this.input.getYaw();
      if (!this.reduceMotion) this.game.camRecoilPitch = 0.11;
    }
    this.audio.hitHeavy();
  }

  castAbility(slot) {
    if (!this.inMission || this.paused) return;
    this.net.sendInput(this.currentInput());
    const me = this.game.actors.get(String(this.game.myId));
    if (me) {
      me.animState = 'cast';
      me.castElapsed = 0;
      me.root.rotation.y = this.input.getYaw();
    }
    this.net.sendAction({ type: 'ability', slot, yaw: this.input.getYaw() });
  }

  deployCover() {
    if (!this.inMission || this.paused) return;
    this.net.sendAction({ type: 'deploy_cover' });
  }

  interactOrAbility2() {
    // The 'E' key is shared: interact with an objective if one is in range, else cast ability 2
    if (this.game.interactTargetId) {
      this.net.sendAction({ type: 'interact' });
    } else {
      this.castAbility('ability2');
    }
  }

  doJump() {
    if (!this.inMission) return;
    this.net.sendInput({ ...this.currentInput(), jump: true });
  }

  doDodge() {
    if (!this.inMission) return;
    this.net.sendInput({ ...this.currentInput(), dodge: true });
    const me = this.game.actors.get(String(this.game.myId));
    if (me) { me.animState = 'dodge'; me.dodgeTimer = 0.3; }
    this.audio.swing();
  }

  beginBlock() { if (this.inMission) this.net.sendAction({ type: 'block', value: true }); }
  endBlock() { if (this.inMission) this.net.sendAction({ type: 'block', value: false }); }

  cycleLockOn() {
    if (!this.inMission) return;
    const ids = [...this.game.enemies.keys()].filter((id) => this.game.enemies.get(id).hp > 0);
    if (this.game.bossActor && this.game.bossActor.hp > 0) ids.unshift('boss_grimslate');
    if (!ids.length) { this.game.lockedId = null; return; }
    const idx = ids.indexOf(this.game.lockedId);
    this.game.lockedId = ids[(idx + 1) % ids.length];
    document.getElementById('lock-reticle').classList.add('active');
  }

  toggleChat(open) {
    const box = document.getElementById('chat-box');
    const input = document.getElementById('chat-input');
    box.classList.toggle('open', open);
    this.input.chatOpen = open;
    if (open) { input.value = ''; input.focus(); }
    else input.blur();
  }

  togglePause() {
    if (!this.inMission) return;
    const guideModal = document.getElementById('controls-guide-modal');
    if (guideModal?.classList.contains('active')) {
      this.toggleControlsGuide(false);
      return;
    }
    this.paused = !this.paused;
    document.getElementById('pause-menu').classList.toggle('active', this.paused);
    this.input.enabled = !this.paused;
    if (this.paused) this.input.exitPointerLock();
  }

  toggleControlsGuide(force) {
    const modal = document.getElementById('controls-guide-modal');
    if (!modal) return;
    const open = typeof force === 'boolean' ? force : !modal.classList.contains('active');
    modal.classList.toggle('active', open);
    if (this.inMission) {
      this.paused = open;
      this.input.enabled = !open;
      if (open) this.input.exitPointerLock();
      else if (!('ontouchstart' in window)) this.input.requestPointerLock();
    }
  }

  toggleMute() {
    this.settings.volume = this.settings.volume > 0 ? 0 : 0.7;
    this.audio.setVolume(this.settings.volume);
    this.ui.toast(this.settings.volume > 0 ? 'Audio on' : 'Audio muted');
    this.saveSettings();
  }

  cycleWeather() {
    this.settings.weather = !this.settings.weather;
    if (this.game.world) this.game.world.setWeather(this.settings.weather ? 'rain' : null);
    this.ui.toast(this.settings.weather ? 'Weather on' : 'Weather off');
    this.saveSettings();
  }

  emote(name) { this.net.send('emote', { emote: name }); }

  currentInput() {
    const mv = this.input.getMoveVector();
    return { mx: mv.x, mz: mv.z, yaw: this.input.getYaw(), sprint: this.input.isSprinting() };
  }

  /* ------------------------------ render loop (input pump + hud) ------------------------------ */

  rendererLoop() {
    // Input/net pump is DECOUPLED from the render loop so control latency stays
    // at 20 Hz even if the renderer drops frames (e.g. weak GPU / software GL).
    this._inputTimer = setInterval(() => {
      if (!this.inMission || this.paused || !this.net.connected) return;
      this.input.update(1 / 20);
      this.net.sendInput(this.currentInput());
    }, 50);

    // HUD refresh at 15 Hz (independent of render + input)
    this._hudTimer = setInterval(() => {
      if (!this.inMission || !this.game.hudState) return;
      this.ui.updateHud(this.game, this.net);
      // The realm panel is driven from the same authoritative snapshot.
      if (this.game.hudState?.realm) this.realm.update(this.game.hudState);
    }, 66);
  }

  /* ------------------------------ net event wiring ------------------------------ */

  bindNetEvents() {
    this.net.onStatusChange = (connected) => {
      document.getElementById('conn-banner').classList.toggle('active', !connected && this.inMission);
    };

    this.net.on('welcome', (msg) => {
      this.profile = msg.profile;
      this.ui.renderProfile(this.profile);
      if (msg.profile) {
        const owned = msg.profile.heroes.filter((h) => h.unlocked);
        if (owned.length && !owned.some((h) => h.heroId === this.selectedHero)) this.selectedHero = owned[0].heroId;
      }
      this.ui.showScreen('hub');
      this.game.setGraphics(this.settings.graphics);
      this.ui.showView('home');
    });

    this.net.on('lobby_state', (msg) => {
      this.lobby = msg.lobby;
      this.ui.renderLobby(msg.lobby);
    });

    this.net.on('match_found', (msg) => {
      this.matchmaking = false;
      this.lobby = msg.lobby;
      const players = (msg.lobby?.members || []).map((m) => ({ userId: m.userId, username: m.username, heroId: m.heroId }));
      // fallback: if lobby members lack hero info, use local
      this.startMissionUI(msg.missionId, players, msg.joinInProgress);
    });

    this.net.on('snapshot', (msg) => {
      if (!this.inMission) return;
      this.game.applySnapshot(msg.snapshot, msg.events);
    });

    this.net.on('result', (msg) => {
      this.resultPayload = msg.result;
      this.ui.showResults(msg.result, this.profile);
    });

    this.net.on('progression', (msg) => {
      this.profile = msg.profile;
      this.ui.renderProfile(this.profile);
      this.ui.toast('Skill unlocked', 'good');
      this.ui.renderSkills();
    });

    this.net.on('error', (msg) => {
      this.ui.toast(msg.message || this.errorText(msg.error), 'error');
      this.audio.uiError();
      if (msg.error === 'lobby_not_found' || msg.error === 'lobby_full') this.matchmaking = false;
    });

    this.net.on('session_invalid', () => {
      this.ui.toast('Session expired: please sign in again', 'error');
      this.net.logout();
      this.ui.showScreen('splash');
    });

    this.net.on('reconnecting', () => {
      document.getElementById('conn-banner').classList.add('active');
      document.getElementById('conn-banner').textContent = `Reconnecting to server… (attempt ${this.net.reconnectAttempts})`;
    });

    this.net.on('hero_equipped', () => {});

    this.net.on('left_lobby', () => { this.lobby = null; this.ui.renderLobby(null); });
  }

  errorText(code) {
    return {
      lobby_not_found: 'That lobby code does not exist.',
      lobby_full: 'That lobby is full (4/4).',
      hero_locked: 'That hero is still locked.',
      not_host: 'Only the squad leader can deploy.',
      heroes_not_picked: 'Every player must pick a hero first.',
      rate_limited: 'Slow down a moment.',
      unauthorized: 'Please sign in again.',
    }[code] || 'Something went wrong.';
  }

  /* ------------------------------ UI wiring ------------------------------ */

  bindUI() {
    const setAuthTab = (tabName) => {
      const isReg = tabName === 'register';
      document.querySelectorAll('.auth-tab').forEach((t) => {
        const active = t.dataset.tab === tabName;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      document.getElementById('email-field').style.display = isReg ? 'block' : 'none';
      document.getElementById('auth-submit').textContent = isReg ? 'Create Account' : 'Sign In';
      document.getElementById('auth-password').autocomplete = isReg ? 'new-password' : 'current-password';
    };

    // Auth tabs
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => setAuthTab(tab.dataset.tab));
    });

    document.getElementById('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('auth-submit');
      const errEl = document.getElementById('auth-error');
      errEl.textContent = '';
      const username = document.getElementById('auth-username').value.trim();
      const password = document.getElementById('auth-password').value;
      const email = document.getElementById('auth-email').value.trim();
      const isReg = document.querySelector('.auth-tab.active').dataset.tab === 'register';
      btn.disabled = true;
      btn.textContent = 'Working…';
      try {
        this.audio.init();
        this.audio.resume();
        if (isReg) await this.net.register(username, password, email);
        else await this.net.login(username, password);
        await this.net.connect();
      } catch (err) {
        errEl.textContent = err.message || 'Authentication failed';
        this.audio.uiError();
      } finally {
        btn.disabled = false;
        btn.textContent = isReg ? 'Create Account' : 'Sign In';
      }
    });

    document.getElementById('guest-login-btn')?.addEventListener('click', async () => {
      const btn = document.getElementById('guest-login-btn');
      const errEl = document.getElementById('auth-error');
      errEl.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Entering as Guest…';
      try {
        this.audio.init();
        this.audio.resume();
        await this.net.guestLogin();
        await this.net.connect();
      } catch (err) {
        errEl.textContent = err.message || 'Guest access failed';
        this.audio.uiError();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Guest Access (Instant Play)';
      }
    });

    document.getElementById('logout-btn').addEventListener('click', () => {
      this.net.api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      this.net.logout();
      this.profile = null;
      this.game.stopMission();
      setAuthTab('login');
      document.getElementById('auth-password').value = '';
      document.getElementById('auth-error').textContent = '';
      this.ui.showScreen('splash');
      this.audio.uiClick();
    });

    // Nav & Mobile Operations Drawer
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.addEventListener('click', () => { this.audio.uiClick(); this.ui.showView(item.dataset.view); });
    });
    document.getElementById('mobile-more-pill')?.addEventListener('click', () => {
      this.audio.uiClick();
      document.getElementById('mobile-more-drawer')?.classList.toggle('open');
    });
    document.getElementById('mobile-more-close')?.addEventListener('click', () => {
      document.getElementById('mobile-more-drawer')?.classList.remove('open');
    });
    document.querySelectorAll('.more-drawer-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.uiClick();
        this.ui.showView(btn.dataset.view);
      });
    });
    document.getElementById('rotate-banner-dismiss')?.addEventListener('click', () => {
      document.getElementById('hud-rotate-banner')?.setAttribute('data-dismissed', '1');
      document.getElementById('hud-rotate-banner')?.classList.remove('visible');
    });
    const syncOrientationHint = () => {
      const banner = document.getElementById('hud-rotate-banner');
      if (!banner) return;
      const inHud = document.getElementById('hud')?.classList.contains('active');
      const isCoarse = window.matchMedia?.('(pointer: coarse)')?.matches || ('ontouchstart' in window);
      const isPortrait = window.innerHeight > window.innerWidth;
      if (inHud && isCoarse && isPortrait && banner.getAttribute('data-dismissed') !== '1') {
        banner.classList.add('visible');
      } else {
        banner.classList.remove('visible');
      }
    };
    window.addEventListener('resize', syncOrientationHint);
    window.addEventListener('orientationchange', syncOrientationHint);

    // Mistake 09 Fix: Hide mobile fixed bottom dock & scroll focused fields clear when typing
    const isTextControl = (el) => el && el.matches?.('input:not([type="range"]):not([type="color"]):not([type="file"]), textarea, select');
    document.addEventListener('focusin', (e) => {
      if (!isTextControl(e.target)) return;
      if (window.innerWidth < 960 || ('ontouchstart' in window)) {
        document.body.classList.add('kb-open');
        setTimeout(() => e.target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 120);
      }
    });
    document.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!isTextControl(document.activeElement)) document.body.classList.remove('kb-open');
      }, 80);
    });
    window.visualViewport?.addEventListener('resize', () => {
      const keyboardUp = window.visualViewport.height < window.innerHeight * 0.78;
      if (!keyboardUp && !isTextControl(document.activeElement)) document.body.classList.remove('kb-open');
    });
    document.querySelectorAll('[data-goto]').forEach((el) => {
      el.addEventListener('click', () => { this.audio.uiClick(); this.ui.showView(el.dataset.goto); });
    });

    // Quick actions & Sanctuary mode pills
    const modeLabels = {
      hollow_signal: ['Operation: Hollow Signal', 'Co-op Sector Defense · 1-4 Players'],
      battle_royale: ['Apex Convergence BR', 'Battle Royale · Loot, Storm & Last Hero'],
      forbidden_realm: ['The Forbidden Realm', 'Puzzles, Vault Warden & Extraction'],
      survival_trial: ['Practice / Trial Arena', 'Solo Training · Risk-Free Combat'],
    };
    document.querySelectorAll('#home-mode-pills .mq-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        this.audio.uiClick();
        const modeId = pill.dataset.quickMode || 'hollow_signal';
        this.selectedQuickMode = modeId;
        document.querySelectorAll('#home-mode-pills .mq-pill').forEach((p) => p.classList.toggle('active', p === pill));
        const info = modeLabels[modeId] || [MISSIONS[modeId]?.name || modeId, 'Sector 9 Operation'];
        const tEl = document.getElementById('home-selected-mode');
        const sEl = document.getElementById('home-selected-mode-sub');
        if (tEl) tEl.textContent = info[0];
        if (sEl) sEl.textContent = info[1];
      });
    });
    document.getElementById('quick-matchmake').addEventListener('click', () => {
      if (this.selectedQuickMode === 'survival_trial') return this.startTraining();
      return this.startMatchmaking(this.selectedQuickMode || 'hollow_signal');
    });
    document.getElementById('quick-training').addEventListener('click', () => this.startTraining());
    document.querySelectorAll('.si-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.uiClick();
        const k = tab.dataset.siTab;
        document.querySelectorAll('.si-tab').forEach((t) => {
          const on = t === tab;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        document.querySelectorAll('.si-pane').forEach((p) => p.classList.toggle('active', p.id === `si-pane-${k}`));
      });
    });
    document.getElementById('hub-guide-btn')?.addEventListener('click', () => { this.audio.uiClick(); this.toggleControlsGuide(true); });
    document.getElementById('hud-guide-btn')?.addEventListener('click', () => { this.audio.uiClick(); this.toggleControlsGuide(true); });
    document.getElementById('pause-controls-btn')?.addEventListener('click', () => {
      document.getElementById('pause-menu')?.classList.remove('active');
      this.toggleControlsGuide(true);
    });
    document.getElementById('controls-guide-close')?.addEventListener('click', () => {
      this.audio.uiClick();
      this.toggleControlsGuide(false);
    });

    // Lobby
    document.getElementById('create-lobby').addEventListener('click', () => {
      this.net.send('lobby_create', { missionId: 'hollow_signal', visibility: 'private' });
    });
    document.getElementById('join-by-code').addEventListener('click', () => {
      const code = document.getElementById('join-code-input').value.trim().toUpperCase();
      if (!code) return this.ui.toast('Enter an invite code', 'warn');
      this.net.send('lobby_join', { code });
    });
    document.getElementById('leave-lobby').addEventListener('click', () => this.net.send('lobby_leave'));
    document.getElementById('copy-code').addEventListener('click', () => {
      const code = document.getElementById('lobby-code').textContent;
      if (code && code !== '------') { navigator.clipboard?.writeText(code); this.ui.toast('Invite code copied', 'good'); }
    });
    document.getElementById('deploy-btn').addEventListener('click', () => this.net.send('lobby_start'));
    document.getElementById('matchmake-btn').addEventListener('click', () => this.startMatchmaking());

    // Pause
    document.getElementById('resume-btn').addEventListener('click', () => this.togglePause());
    document.getElementById('pause-settings').addEventListener('click', () => { this.togglePause(); this.ui.showView('settings'); });
    document.getElementById('abandon-btn').addEventListener('click', () => this.abandonMission());
    document.getElementById('cancel-loading').addEventListener('click', () => {
      this.matchmaking = false;
      this.net.send('cancel_matchmake');
      this.ui.showScreen('hub');
    });

    // Results
    document.getElementById('result-continue').addEventListener('click', () => {
      this.ui.showScreen('hub');
      this.ui.showView('home');
      this.refreshProfile();
    });
    document.getElementById('result-replay').addEventListener('click', () => {
      this.resultPayload = null;
      this.startMatchmaking();
    });

    // Accessibility preferences. Applied immediately (initA11yControls runs
    // applyPrefs), and reduced motion is pushed into the renderer so camera shake
    // and screen flash respond to it rather than merely stopping CSS transitions.
    this.a11y = initA11yControls({
      onChange: (prefs) => {
        this.reduceMotion = prefs.reduceMotion;
        if (this.game) this.game.reduceMotion = prefs.reduceMotion;
        if (this.realm) this.realm.reduceMotion = prefs.reduceMotion;
      },
    });
    this.reduceMotion = this.a11y.prefs.reduceMotion;
    if (this.game) this.game.reduceMotion = this.reduceMotion;

    // Settings (sync active graphics preset + sliders on boot)
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = String(v); };
    setVal('sens-slider', this.settings.sensitivity);
    setVal('vol-slider', this.settings.volume);
    setVal('music-slider', this.settings.musicVol);
    setVal('sfx-slider', this.settings.sfxVol);
    setVal('amb-slider', this.settings.ambVol);
    setVal('hud-scale-slider', this.settings.hudScale);
    setVal('hud-opacity-slider', this.settings.hudOpacity);
    document.querySelectorAll('#gfx-preset button').forEach((b) => {
      b.classList.toggle('active', b.dataset.g === this.settings.graphics);
      b.addEventListener('click', () => {
        document.querySelectorAll('#gfx-preset button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        this.settings.graphics = b.dataset.g;
        this.game.setGraphics(b.dataset.g);
        this.saveSettings();
      });
    });
    document.getElementById('sens-slider').addEventListener('input', (e) => {
      this.settings.sensitivity = +e.target.value;
      this.input.setSensitivity(this.settings.sensitivity);
      this.saveSettings();
    });
    document.getElementById('vol-slider').addEventListener('input', (e) => {
      this.settings.volume = +e.target.value;
      this.audio.setVolume(this.settings.volume);
      this.saveSettings();
    });
    document.getElementById('music-slider')?.addEventListener('input', (e) => {
      this.settings.musicVol = +e.target.value;
      this.audio.setChannelVolumes({ music: this.settings.musicVol });
      this.saveSettings();
    });
    document.getElementById('sfx-slider')?.addEventListener('input', (e) => {
      this.settings.sfxVol = +e.target.value;
      this.audio.setChannelVolumes({ sfx: this.settings.sfxVol });
      this.saveSettings();
    });
    document.getElementById('amb-slider')?.addEventListener('input', (e) => {
      this.settings.ambVol = +e.target.value;
      this.audio.setChannelVolumes({ ambience: this.settings.ambVol });
      this.saveSettings();
    });
    document.querySelectorAll('#fps-toggle button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#fps-toggle button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        this.settings.showFps = b.dataset.f === '1';
        this.game.showFps = this.settings.showFps;
        document.getElementById('fps-counter').style.display = this.settings.showFps ? 'block' : 'none';
        this.saveSettings();
      });
    });
    document.querySelectorAll('#weather-toggle button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#weather-toggle button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        this.settings.weather = b.dataset.w === '1';
        this.game.weatherOn = this.settings.weather;
        if (this.game.world) {
          const biome = this.game.world.biomeId || 'neo_metropolis';
          this.game.world.setWeather(this.settings.weather ? (biome === 'arctic_citadel' ? 'snow' : 'rain') : null);
          if (this.inMission) this.audio?.setAmbience?.(this.settings.weather ? (biome === 'arctic_citadel' ? 'wind' : 'rain') : null);
        }
        this.saveSettings();
      });
    });
    document.getElementById('hud-scale-slider')?.addEventListener('input', (e) => {
      this.settings.hudScale = +e.target.value;
      this.applyHudCustom();
      this.saveSettings();
    });
    document.getElementById('hud-opacity-slider')?.addEventListener('input', (e) => {
      this.settings.hudOpacity = +e.target.value;
      this.applyHudCustom();
      this.saveSettings();
    });

    // chat send in mission
    const chatInput = document.getElementById('chat-input');
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const text = chatInput.value.trim();
        if (text) this.net.send('chat', { text });
        chatInput.value = '';
        this.toggleChat(false);
      }
      if (e.key === 'Escape') this.toggleChat(false);
    });

    // Account security, privacy, data export, deletion & support tickets
    document.getElementById('privacy-mode-sel')?.addEventListener('change', async (e) => {
      try {
        await this.net.api('/api/account/privacy', { method: 'POST', body: JSON.stringify({ privacyMode: e.target.value }) });
        this.ui.toast('Privacy preference updated', 'good');
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });
    document.getElementById('pw-change-form')?.addEventListener('submit', (e) => e.preventDefault());
    document.getElementById('pw-change-btn')?.addEventListener('click', async () => {
      const currentPassword = document.getElementById('pw-cur').value;
      const newPassword = document.getElementById('pw-new').value;
      try {
        const res = await this.net.api('/api/account/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
        if (res.token) this.net.setToken(res.token);
        document.getElementById('pw-cur').value = '';
        document.getElementById('pw-new').value = '';
        this.ui.toast('Passphrase updated & sessions rotated', 'good');
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });
    document.getElementById('export-data-btn')?.addEventListener('click', async () => {
      try {
        const data = await this.net.api('/api/account/export');
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `infinite-heroes-${this.profile?.username || 'export'}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        this.ui.toast('Account export downloaded', 'good');
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });
    document.getElementById('delete-account-btn')?.addEventListener('click', async () => {
      const promptMsg = this.profile?.isGuest
        ? 'Type CONFIRM_GUEST_DELETE to permanently delete this guest account:'
        : 'Enter your passphrase to permanently delete your account:';
      const pw = window.prompt(promptMsg);
      if (!pw) return;
      try {
        await this.net.api('/api/account', { method: 'DELETE', body: JSON.stringify({ password: pw }) });
        this.net.logout();
        this.profile = null;
        this.ui.showScreen('splash');
        this.ui.toast('Account deleted', 'warn');
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });
    document.getElementById('sup-submit-btn')?.addEventListener('click', async () => {
      const subject = document.getElementById('sup-subject').value.trim();
      const message = document.getElementById('sup-msg').value.trim();
      try {
        await this.net.api('/api/support/tickets', { method: 'POST', body: JSON.stringify({ category: 'general', subject, message }) });
        document.getElementById('sup-subject').value = '';
        document.getElementById('sup-msg').value = '';
        this.ui.toast('Support ticket submitted', 'good');
        this.ui.ecosystem.renderSettingsExtras();
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });

    // Terms of Service & Privacy Policy modal triggers
    const openLegal = (kind) => {
      const modal = document.getElementById('legal-modal');
      const title = document.getElementById('legal-modal-title');
      const body = document.getElementById('legal-modal-body');
      if (!modal || !title || !body) return;
      if (kind === 'privacy') {
        title.textContent = 'Privacy Policy';
        body.innerHTML = `
          <p><strong>1. Data Controller &amp; Collection:</strong> Infinite Heroes Studio (Sector 9 Operations) collects only your callsign, salted scrypt credential hash, match progression telemetry, and optional email address. Zero biometric face-scan data or third-party ad SDKs are collected.</p>
          <p class="mt-8"><strong>2. Browser Storage Notice:</strong> Strictly essential browser <code>localStorage</code> stores your session token (<code>ih_token</code>) and accessibility preferences (<code>ih_a11y_*</code>). Zero cross-site advertising cookies are used.</p>
          <p class="mt-8"><strong>3. Retention &amp; Player Rights (DPDP / GDPR):</strong> Active session tokens expire automatically after 7 days. Signed-in operatives can export their complete data archive in JSON or permanently delete their account and sessions anytime in Settings.</p>
          <p class="mt-8"><strong>4. Grievance Officer &amp; Safety Inquiries:</strong> Submit privacy, correction, or moderation appeals via the in-game Support Ticket form in Settings (Privacy / Grievance channel: 48-hour acknowledgement, 30-day statutory resolution).</p>`;
      } else {
        title.textContent = 'Terms of Service';
        body.innerHTML = `
          <p><strong>1. Permissible Skill &amp; Fair Play Conduct:</strong> Infinite Heroes is a skill and cooperative tactical action game with zero cash wagering, zero entry stakes, and zero randomized paid lootboxes. Packet tampering, bots, reserved-staff impersonation, and harassment result in server suspension.</p>
          <p class="mt-8"><strong>2. Virtual Economy &amp; Digital Refund Policy:</strong> Gameplay Credits, Event Tokens, Battle Passes, and Sandbox items hold zero real-money cash value and cannot be withdrawn or traded for money. Unused Sandbox Battle Pass unlocks may only be refunded before claiming premium track rewards; claimed or consumed digital items are final.</p>
          <p class="mt-8"><strong>3. Eligibility &amp; IP Ownership:</strong> Minimum age 13+ (or verifiable parental consent under 18). All characters, environments, and code are original IP assets with no third-party publisher affiliation.</p>`;
      }
      modal.classList.add('active');
    };
    const closeLegal = () => {
      document.getElementById('legal-modal')?.classList.remove('active');
      if (['/terms', '/tos', '/privacy'].includes(window.location.pathname)) {
        try { window.history.replaceState({}, '', '/'); } catch {}
      }
    };
    document.getElementById('open-tos-btn')?.addEventListener('click', (e) => { e.preventDefault(); openLegal('tos'); });
    document.getElementById('hub-tos-link')?.addEventListener('click', (e) => { e.preventDefault(); openLegal('tos'); });
    document.getElementById('settings-tos-btn')?.addEventListener('click', () => openLegal('tos'));
    document.getElementById('open-privacy-btn')?.addEventListener('click', (e) => { e.preventDefault(); openLegal('privacy'); });
    document.getElementById('hub-privacy-link')?.addEventListener('click', (e) => { e.preventDefault(); openLegal('privacy'); });
    document.getElementById('settings-privacy-btn')?.addEventListener('click', () => openLegal('privacy'));
    document.getElementById('legal-modal-close')?.addEventListener('click', closeLegal);
    document.getElementById('legal-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'legal-modal') closeLegal();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.getElementById('legal-modal')?.classList.contains('active')) closeLegal();
    });
    if (window.location.pathname === '/terms' || window.location.pathname === '/tos') openLegal('tos');
    if (window.location.pathname === '/privacy') openLegal('privacy');

    // global audio gate
    window.addEventListener('pointerdown', () => { this.audio.init(); this.audio.resume(); }, { once: true });
  }

  async refreshProfile() {
    try {
      this.profile = await this.net.api('/api/profile');
      this.ui.renderProfile(this.profile);
      this.ui.buildHeroCards();
    } catch {}
  }

  /* ------------------------------ mission start ------------------------------ */

  startMatchmaking(missionId = 'hollow_signal') {
    const targetMission = MISSIONS[missionId] ? missionId : 'hollow_signal';
    const mName = MISSIONS[targetMission]?.name || 'Hollow Signal';
    this.audio.init();
    this.audio.resume();
    this.matchmaking = true;
    this.ui.showScreen('loading');
    document.getElementById('loading-text').textContent = 'Matchmaking';
    document.getElementById('loading-sub').textContent = `Searching for squadmates on ${mName}...`;
    this.net.send('matchmake', { missionId: targetMission });
    // Fallback: if solo after 6s, start solo (solo is allowed)
    this._mmTimer = setTimeout(() => {
      if (this.matchmaking && this.net.connected) {
        document.getElementById('loading-sub').textContent = `No squadmates found: deploying solo to ${mName}...`;
        this.net.send('lobby_create', { missionId: targetMission, visibility: 'private' });
        setTimeout(() => {
          if (this.matchmaking) { this.net.send('pick_hero', { heroId: this.selectedHero }); setTimeout(() => this.net.send('lobby_start'), 250); }
        }, 200);
      }
    }, 6000);
  }

  startTraining() {
    this.audio.init(); this.audio.resume();
    // Training runs purely client-side on the local simulation? No: training uses
    // the same authoritative room in survival mode so abilities remain server-valid.
    this.ui.toast('Training: deploying to Trial arena', 'good');
    this.matchmaking = true;
    this.ui.showScreen('loading');
    document.getElementById('loading-text').textContent = 'Training Arena';
    document.getElementById('loading-sub').textContent = 'Solo survival trial…';
    this.net.send('lobby_create', { missionId: 'survival_trial', visibility: 'private' });
    setTimeout(() => {
      if (this.net.connected) { this.net.send('pick_hero', { heroId: this.selectedHero }); setTimeout(() => this.net.send('lobby_start'), 200); }
    }, 250);
  }

  startMissionFromLobby() {
    // Called when the user deploys from the lobby UI (hero must be picked first)
    this.net.send('pick_hero', { heroId: this.selectedHero });
    setTimeout(() => this.net.send('lobby_start'), 150);
  }

  startMissionUI(missionId, players, joinInProgress) {
    clearTimeout(this._mmTimer);
    this.inMission = true;
    this.paused = false;
    this.ui.showScreen(null); // hide all screens
    this.game.stopMission();  // clears actors/snapshots (does NOT touch HUD class)
    this.game.initRenderer();
    document.getElementById('hud').classList.add('active');
    if (!players.some((p) => String(p.userId) === String(this.profile.userId))) {
      players.push({ userId: this.profile.userId, username: this.profile.username, heroId: this.selectedHero });
    }
    this.game.myId = this.profile.userId;
    this.game.startMission({ missionId, myId: this.profile.userId, players });
    this.game.missionEndCallback = (payload) => this.onMissionEnd(payload);
    this.game.hudSync = (snap) => this.ui.syncHud(snap, this.game);
    this.input.enabled = true;
    this.input.setSensitivity(this.settings.sensitivity);
    if (!('ontouchstart' in window)) this.input.requestPointerLock();
    this.input.showTouch('ontouchstart' in window);
    // configure ability names in HUD
    this.ui.configureAbilityHud(this.selectedHero);
    this.ui.toast(joinInProgress ? 'Joined mission in progress' : 'Mission deployed', 'good');
    this.game.showCenterMessage(MISSIONS[missionId]?.name || 'MISSION START', '#5fc9ff');
  }

  onMissionEnd(payload) {
    this.inMission = false;
    this.input.enabled = false;
    this.input.exitPointerLock();
    this.input.showTouch(false);
    document.getElementById('hud').classList.remove('active');
    if (this.resultPayload) this.ui.showResults(this.resultPayload, this.profile);
    else this.ui.showResults(payload, this.profile);
    this.refreshProfile();
  }

  abandonMission() {
    this.net.send('lobby_leave');
    this.inMission = false;
    this.paused = false;
    this.input.enabled = false;
    this.input.exitPointerLock();
    document.getElementById('pause-menu').classList.remove('active');
    document.getElementById('hud').classList.remove('active');
    document.getElementById('downed-overlay').classList.remove('active');
    this.game.stopMission();
    this.ui.showScreen('hub');
    this.ui.showView('home');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
  // Restore session automatically if a token exists
  if (window.app.net.token) {
    window.app.net.api('/api/profile').then((profile) => {
      window.app.profile = profile;
      window.app.net.connect().catch(() => {});
    }).catch(() => { window.app.net.setToken(null); });
  }
});
