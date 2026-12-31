/**
 * INFINITE HEROES: UI layer
 * --------------------------
 * Renders every screen: hub, hero selection (with live 3D previews), missions,
 * lobby, skills, cosmetics, records, settings, HUD, results.
 * Pure DOM + Three.js preview canvases. No fake data: everything renders from
 * the authenticated profile returned by the server.
 */

import * as THREE from '../vendor/three/three.module.js';
import { HEROES, HERO_LIST, MISSIONS, PROGRESSION } from '../../shared/content.js';
import { DISTRICT_ZONES } from '../../shared/world.js';
import { COSMETIC_CATALOG, RARITY_COLORS, numToHex } from '../../shared/customization.js';
import { buildHero, buildPetDrone } from './models.js';
import { announce as announceView } from './a11y.js';
import { EcosystemUI } from './ecosystem_ui.js';
import { esc } from './components.js';

const LOADING_TIPS = [
  'Follow glowing cyan conduit lanes toward active Null Relay Pylons and objective markers.',
  'Press [G] to deploy an Aegis Cover Wall when absorbing boss salvos or reviving downed teammates.',
  'Tap [C] just before an enemy strike lands to trigger a Precision Parry and refund energy.',
  'In Battle Royale, stay inside the shrinking red perimeter ring and loot crates with [E].',
  'Press [Tab] to lock onto priority hostiles, and [H] anytime in combat to open the Controls Guide.',
];

const HERO_FACTION_LIGHTING = {
  vector_warden: { key: 0x28D7FF, rim: 0x1D4ED8, tag: 'COBALT // KINETIC SUITE' },
  bulwark_seven: { key: 0xD9AD55, rim: 0xA52D42, tag: 'CRIMSON // AEGIS LINEBREAKER' },
  voltgar: { key: 0x9278C8, rim: 0x28D7FF, tag: 'ARC // ULTRAVIOLET COIL' },
  whisper: { key: 0x34D399, rim: 0x0F766E, tag: 'STEALTH // EMERALD PHANTOM' },
};

export class UI {
  constructor(app) {
    this.app = app;
    this.previewRenderers = [];
    this.previewAnimId = null;
    this.currentHeroForSkills = null;
    this.hudCache = {};
    this.ecosystem = new EcosystemUI(app, this);
  }

  /* ------------------------------ screen helpers ------------------------------ */

  showScreen(name) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    if (name) document.getElementById(`screen-${name}`)?.classList.add('active');
    if (name === 'splash') this.startSplash3D();
    if (name === 'hub') {
      this.startShowcase();
      requestAnimationFrame(() => this.updateNavIndicator());
    }
    if (name === 'loading') {
      const tipEl = document.getElementById('loading-tip-text');
      if (tipEl) tipEl.textContent = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
    }
  }

  buildSkylineBackdrop(scene, { isSoftware = false, moon = true, parapet = false } = {}) {
    if (!this._cityTex) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#090e18';
      g.fillRect(0, 0, 64, 128);
      for (let y = 6; y < 122; y += 7) {
        for (let x = 5; x < 59; x += 9) {
          if ((x * 7 + y * 13) % 5 < 2) {
            g.fillStyle = (x + y) % 11 === 0 ? '#D9AD55' : ((x + y) % 3 === 0 ? '#28D7FF' : '#94b8d6');
            g.globalAlpha = 0.42 + ((x * y) % 5) * 0.12;
            g.fillRect(x, y, 5, 3);
          }
        }
      }
      g.globalAlpha = 1;
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      this._cityTex = tex;
    }

    const group = new THREE.Group();
    const count = isSoftware ? 22 : 42;
    const bMat = new THREE.MeshStandardMaterial({
      color: 0x101827,
      map: this._cityTex,
      emissive: 0x1a3656,
      emissiveMap: this._cityTex,
      emissiveIntensity: 0.78,
      roughness: 0.42,
      metalness: 0.65,
    });
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const frac = i / (count - 1);
      const ang = -Math.PI * 0.88 + frac * Math.PI * 0.76;
      const rad = 11.5 + (i % 3) * 2.4;
      const w = 1.05 + (i % 4) * 0.32;
      const h = 4.2 + ((i * 7) % 9) * 1.15;
      dummy.position.set(Math.cos(ang) * rad, h * 0.36 - 2.6, Math.sin(ang) * rad - 2.2);
      dummy.scale.set(w, h, w * 0.9);
      dummy.lookAt(0, dummy.position.y, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);

    const mist = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 6),
      new THREE.MeshBasicMaterial({ color: 0x1d4e78, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    mist.position.set(0, 0.2, -10.5);
    group.add(mist);

    if (moon) {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(1.15, 24, 18),
        new THREE.MeshStandardMaterial({ color: 0x1f2d44, emissive: 0x1a3854, emissiveIntensity: 0.45, roughness: 0.82 }),
      );
      orb.position.set(-2.4, 3.65, -13.5);
      const orbRim = new THREE.Mesh(
        new THREE.RingGeometry(1.18, 1.24, 48),
        new THREE.MeshBasicMaterial({ color: 0x28D7FF, transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
      );
      orbRim.position.copy(orb.position);
      orbRim.rotation.z = 0.35;

      // Iconic Sector 9 Citadel Spire + Orbital Halo silhouette in the distant plaza horizon
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(0.95, 7.6, 4),
        new THREE.MeshStandardMaterial({ color: 0x13223e, emissive: 0x0e2a4d, emissiveIntensity: 0.45, metalness: 0.85, roughness: 0.25 }),
      );
      spire.position.set(2.9, 1.8, -14.2);
      const spireRing = new THREE.Mesh(
        new THREE.TorusGeometry(2.15, 0.045, 8, 48),
        new THREE.MeshBasicMaterial({ color: 0xD9AD55, transparent: true, opacity: 0.45 }),
      );
      spireRing.position.set(2.9, 2.75, -14.2);
      spireRing.rotation.x = 1.15;
      spireRing.rotation.y = -0.35;
      group.add(orb, orbRim, spire, spireRing);
    }

    if (parapet) {
      const deck = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 8),
        new THREE.MeshStandardMaterial({ color: 0x0b1019, metalness: 0.82, roughness: 0.24 }),
      );
      deck.rotation.x = -Math.PI / 2;
      deck.position.set(0, -0.05, -0.6);
      group.add(deck);
      const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(11.5, 0.72),
        new THREE.MeshBasicMaterial({ color: 0x28D7FF, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false }),
      );
      glass.position.set(0, 0.34, -2.55);
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(11.6, 0.036, 0.06),
        new THREE.MeshStandardMaterial({ color: 0xb8c2ce, metalness: 0.9, roughness: 0.2, emissive: 0x28D7FF, emissiveIntensity: 0.28 }),
      );
      rail.position.set(0, 0.70, -2.55);
      group.add(glass, rail);
    }

    scene.add(group);
    return group;
  }

  startSplash3D() {
    const canvas = document.getElementById('splash-3d-canvas');
    if (!canvas || canvas.dataset.built) return;
    canvas.dataset.built = '1';
    try {
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      let isSoftware = false;
      try {
        const gl = renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const rName = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
        isSoftware = /swiftshader|llvmpipe|software|basic render/i.test(rName);
      } catch {}
      if (isSoftware) document.documentElement.classList.add('gfx-software');
      renderer.setPixelRatio(isSoftware ? 0.55 : Math.min(devicePixelRatio, 1.4));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = isSoftware ? 1.45 : 1.35;

      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(40, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), 0.1, 60);
      cam.position.set(0, 1.55, 6.4);
      cam.lookAt(0, 1.08, 0);

      scene.add(new THREE.HemisphereLight(0x9cebd8, 0x080b12, isSoftware ? 2.0 : 1.5));
      const key = new THREE.DirectionalLight(0xE8C374, 2.6); key.position.set(3.5, 5.5, 4); scene.add(key);
      const rim = new THREE.DirectionalLight(0x28D7FF, 2.4); rim.position.set(-4, 3, -3); scene.add(rim);

      this.buildSkylineBackdrop(scene, { isSoftware, moon: true, parapet: true });

      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 2.05, 0.08, 48),
        new THREE.MeshStandardMaterial({ color: 0x101827, metalness: 0.9, roughness: 0.2 }),
      );
      scene.add(disc);
      const outerRing = new THREE.Mesh(
        new THREE.TorusGeometry(2.15, 0.022, 8, 64),
        new THREE.MeshBasicMaterial({ color: 0x28D7FF, transparent: true, opacity: 0.72 }),
      );
      outerRing.rotation.x = Math.PI / 2; outerRing.position.y = 0.06; scene.add(outerRing);
      const goldOrbital = new THREE.Mesh(
        new THREE.TorusGeometry(2.45, 0.018, 8, 64),
        new THREE.MeshBasicMaterial({ color: 0xD9AD55, transparent: true, opacity: 0.52 }),
      );
      goldOrbital.position.set(0, 1.25, -0.4); goldOrbital.rotation.x = 0.42; scene.add(goldOrbital);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.6, 1.85, 4.2, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x28D7FF, transparent: true, opacity: 0.055, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      beam.position.y = 2.1; scene.add(beam);

      const { root } = buildHero('vector_warden', HEROES.vector_warden.colors, null);
      root.scale.setScalar(1.04);
      root.position.set(-2.12, 0.04, 0.52);
      root.rotation.y = 0.54;
      scene.add(root);

      const drone = buildPetDrone('aegis_spark', 0x28D7FF);
      drone.position.set(-0.92, 1.68, 0.45);
      scene.add(drone);

      const pCount = isSoftware ? 24 : 70;
      const pPos = new Float32Array(pCount * 3);
      for (let i = 0; i < pCount; i++) {
        pPos[i * 3] = (Math.random() - 0.5) * 9;
        pPos[i * 3 + 1] = Math.random() * 3.8;
        pPos[i * 3 + 2] = (Math.random() - 0.5) * 6;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      const embers = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0xD9AD55, size: 0.036, transparent: true, opacity: 0.65 }));
      scene.add(embers);

      let lw = 0, lh = 0;
      const resizeSplash = () => {
        const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
        if (w > 0 && (w !== lw || h !== lh)) {
          lw = w; lh = h;
          renderer.setSize(w, h, false);
          cam.aspect = w / h; cam.updateProjectionMatrix();
        }
      };
      resizeSplash();
      window.addEventListener('resize', resizeSplash);

      let t = 0, lastDraw = 0;
      const tickSplash = (now = 0) => {
        requestAnimationFrame(tickSplash);
        if (!document.getElementById('screen-splash')?.classList.contains('active')) return;
        if (isSoftware && now - lastDraw < 140) return;
        lastDraw = now;
        t += isSoftware ? 0.05 : 0.016;
        resizeSplash();
        goldOrbital.rotation.z = t * 0.22;
        outerRing.rotation.z = -t * 0.18;
        root.visible = window.innerWidth >= 860;
        root.position.x = -2.05;
        root.rotation.y = 0.45 + (this.app.reduceMotion ? 0 : Math.sin(t * 0.4) * 0.22);
        if (root.userData.parts?.capes?.length && !this.app.reduceMotion) {
          for (const cape of root.userData.parts.capes) {
            cape.rotation.x = 0.14 + Math.sin(t * 2.4) * 0.06;
          }
        }
        drone.visible = window.innerWidth >= 860;
        if (drone.visible) {
          drone.position.y = 1.65 + (this.app.reduceMotion ? 0 : Math.sin(t * 2.0) * 0.09);
          drone.rotation.y = -t * 0.7;
        }
        if (!this.app.reduceMotion) {
          const arr = embers.geometry.attributes.position.array;
          for (let i = 0; i < pCount; i++) {
            arr[i * 3 + 1] += 0.005;
            if (arr[i * 3 + 1] > 3.8) arr[i * 3 + 1] = 0.05;
          }
          embers.geometry.attributes.position.needsUpdate = true;
        }
        renderer.render(scene, cam);
      };
      tickSplash();
    } catch {}
  }

  updateNavIndicator() {
    const nav = document.querySelector('.hub-nav');
    const ind = document.getElementById('hub-nav-indicator');
    const active = nav?.querySelector('.nav-item.active');
    if (!nav || !ind || !active) return;
    ind.style.width = `${active.offsetWidth}px`;
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }

  showView(view) {
    document.querySelectorAll('.nav-item').forEach((n) => {
      const isCurrent = n.dataset.view === view;
      n.classList.toggle('active', isCurrent);
      // aria-current tells a screen reader which destination is the active one -
      // the visual `.active` class is invisible to assistive technology.
      if (isCurrent) n.setAttribute('aria-current', 'page');
      else n.removeAttribute('aria-current');
    });
    document.getElementById('mobile-more-drawer')?.classList.remove('open');
    this.updateNavIndicator();
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    const hubMain = document.querySelector('.hub-main');
    if (hubMain) hubMain.scrollTop = 0;
    this.app.currentView = view;
    // Announce the view change so screen-reader users know navigation happened.
    const heading = document.querySelector(`#view-${view} .view-head h2`);
    if (heading) announceView(heading.textContent.trim());
    if (view === 'home' || view === 'heroes' || view === 'loadout') this.setShowcaseCamera?.(view);
    if (view === 'heroes') { this.buildHeroCards(); this.ecosystem.renderCustomizer(); }
    if (view === 'loadout') this.ecosystem.renderLoadoutView();
    if (view === 'missions') { this.ecosystem.renderBiomeSelector(); this.renderMissions(); }
    // Only create a squad if we are not already in one (otherwise we would eject our squadmates)
    if (view === 'lobby' && !this.app.lobby) this.app.net.send('lobby_create', { missionId: 'hollow_signal', biome: this.ecosystem.selectedBiome, visibility: 'private' });
    if (view === 'skills') this.renderSkills();
    if (view === 'cosmetics') this.renderCosmetics();
    if (view === 'rewards') this.renderRewards();
    if (view !== 'rewards' && this._dailyTimer) { clearInterval(this._dailyTimer); this._dailyTimer = null; }
    if (view === 'social') this.ecosystem.renderSocialView();
    if (view === 'hq') this.ecosystem.renderHqView();
    if (view === 'creator') this.ecosystem.renderCreatorView();
    if (view === 'records') this.renderRecords();
    if (view === 'settings') this.ecosystem.renderSettingsExtras();
    if (view === 'home') { this.renderHome(); this.ecosystem.renderDailyMissions(); }
  }

  toast(message, kind = '') {
    const layer = document.getElementById('toast-layer');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    layer.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; setTimeout(() => el.remove(), 300); }, 3200);
  }

  /* ------------------------------ profile ------------------------------ */

  renderProfile(profile) {
    if (!profile) return;
    const ring = document.getElementById('level-ring');
    const pct = Math.round((profile.xp / profile.xpToNext) * 100);
    ring.style.setProperty('--p', `${pct}%`);
    document.getElementById('level-num').textContent = profile.level;
    document.getElementById('hub-username').textContent = profile.username;
    document.getElementById('hub-xp').textContent = `${profile.xp.toLocaleString()} / ${profile.xpToNext.toLocaleString()} XP · ${profile.credits.toLocaleString()} CR`;
    const rankChip = document.getElementById('hub-rank-chip');
    if (rankChip) rankChip.textContent = `${(profile.rating?.tier?.name || 'Bronze').toUpperCase()} · ${profile.rating?.rating ?? 1000}`;
    const curChip = document.getElementById('hub-currency-chip');
    if (curChip) curChip.textContent = `${profile.credits.toLocaleString()} CR · ${profile.tokens ?? 0} TKN`;
    this.renderHome();
  }

  renderHome() {
    const p = this.app.profile;
    if (!p) return;
    const prog = document.getElementById('home-progress');
    prog.innerHTML = `
      <div class="stat-row"><span class="k">Account Level</span><span class="v">${p.level}</span></div>
      <div class="stat-row"><span class="k">Total XP Earned</span><span class="v">${p.totalXp.toLocaleString()}</span></div>
      <div class="stat-row"><span class="k">Missions Completed</span><span class="v">${p.stats.missionsCompleted}</span></div>
      <div class="stat-row"><span class="k">Titan Kills</span><span class="v">${p.stats.bossKills}</span></div>
      <div class="stat-row"><span class="k">Hostiles Neutralised</span><span class="v">${p.stats.enemiesDefeated}</span></div>
    `;
    const now = Date.now();
    if (this._homeFetchAt && now - this._homeFetchAt < 500) {
      // Skip duplicate REST fetches when renderProfile() and showView('home') fire back-to-back
    } else {
      this._homeFetchAt = now;
      const hist = document.getElementById('home-history');
      this.app.net.api('/api/match-history').then((rows) => {
        if (!rows.length) {
          hist.innerHTML = `<div class="empty-state" style="padding:30px"><p style="font-size:13px;color:var(--text-faint)">No operations logged yet. Deploy to Sector 9.</p></div>`;
          return;
        }
        hist.innerHTML = rows.slice(0, 3).map((r) => `
          <div class="stat-row">
            <span class="k">${MISSIONS[r.mission_id]?.name || r.mission_id}</span>
            <span class="v ${r.result === 'victory' ? 'text-good' : 'text-danger'}">${r.result.toUpperCase()} · +${r.xp_awarded} XP</span>
          </div>`).join('');
      }).catch(() => { hist.innerHTML = ''; });

      // Daily operations + Battle Pass strip (live data from the same reward path)
      const dailyEl = document.getElementById('home-daily');
      if (dailyEl) {
        this.app.net.api('/api/missions/daily').then((daily) => {
          if (!dailyEl.isConnected) return;
          dailyEl.innerHTML = daily.missions.map((m) => {
            const right = m.claimed
              ? '<span class="chip good">Claimed</span>'
              : m.complete
                ? `<span class="chip ion">Ready to claim</span>`
                : `<span class="chip">${m.progress}/${m.target}</span>`;
            return `<div class="stat-row"><span class="k">${m.title}</span><span class="v" style="display:flex;gap:8px;align-items:center">${right}</span></div>`;
          }).join('');
          this.app.net.api('/api/battlepass').then((bp) => {
            const bpEl = document.getElementById('home-bp');
            if (bpEl?.isConnected) {
              bpEl.textContent = `${bp.seasonName}: Tier ${bp.currentTier}/${bp.tiers.length} · ${bp.bpXp.toLocaleString()} BP XP${bp.premiumUnlocked ? ' · Premium active' : ''}`;
            }
          }).catch(() => {});
        }).catch(() => { if (dailyEl.isConnected) dailyEl.innerHTML = ''; });
      }
    }

    // Showcase + Sanctuary Left Hero Inspector + Quick Hero Squad Strip
    const hero = HEROES[this.app.selectedHero];
    if (hero) {
      document.getElementById('sc-role').textContent = hero.role;
      document.getElementById('sc-name').textContent = hero.name;
      document.getElementById('sc-tagline').textContent = hero.tagline;

      const hProg = (p.heroes || []).find((x) => x.heroId === hero.id);
      const lRole = document.getElementById('sc-left-role');
      const lName = document.getElementById('sc-left-name');
      const lLvl = document.getElementById('sc-left-lvl');
      const lAbs = document.getElementById('sc-left-abilities');
      const lStats = document.getElementById('sc-left-stats');
      if (lRole) lRole.textContent = hero.role;
      if (lName) lName.textContent = hero.name;
      if (lLvl) lLvl.textContent = `LVL ${hProg?.level || 1} · ${hero.difficulty.toUpperCase()}`;
      if (lAbs) {
        lAbs.innerHTML = Object.values(hero.abilities).map((ab) => `
          <div class="sc-ab-pill" title="${esc(ab.desc)}">
            <span class="sc-ab-key">${esc(ab.key)}</span>
            <div class="sc-ab-info">
              <div class="sc-ab-nm">${esc(ab.name)}</div>
              <div class="sc-ab-cd">${ab === hero.abilities.ultimate ? 'ULTIMATE' : `${ab.cooldown}s CD`}</div>
            </div>
          </div>`).join('');
      }
      if (lStats) {
        const b = hero.base;
        const rows = [
          ['HP', b.maxHp, Math.min(100, Math.round((b.maxHp / 1500) * 100))],
          ['SHD', b.maxShield, Math.min(100, Math.round((b.maxShield / 420) * 100))],
          ['DMG', b.heavyDamage, Math.min(100, Math.round((b.heavyDamage / 120) * 100))],
          ['SPD', b.sprintSpeed, Math.min(100, Math.round((b.sprintSpeed / 12) * 100))],
        ];
        lStats.innerHTML = rows.map(([k, val, pct]) => `
          <div class="sc-stat-mini">
            <div class="sc-stat-mini-hd"><span>${k}</span><span>${val}</span></div>
            <div class="sc-stat-mini-bar"><i style="width:${pct}%"></i></div>
          </div>`).join('');
      }
    }
    const strip = document.getElementById('sc-squad-strip');
    if (strip) {
      const owned = new Set((p.heroes || []).filter((h) => h.unlocked).map((h) => h.heroId));
      strip.innerHTML = HERO_LIST.map((h) => {
        const unlocked = owned.has(h.id) || h.unlockLevel <= (p.level || 1);
        const hProg = (p.heroes || []).find((x) => x.heroId === h.id);
        const active = this.app.selectedHero === h.id;
        return `
          <button type="button" class="squad-tile ${active ? 'active' : ''}" data-pick-home-hero="${h.id}" ${unlocked ? '' : 'disabled'}>
            <span class="st-role">${esc(h.role)}</span>
            <span class="st-name">${esc(h.name)}</span>
            <span class="st-lvl">${unlocked ? `LVL ${hProg?.level || 1}` : `LOCKED LVL ${h.unlockLevel}`}</span>
          </button>`;
      }).join('') + `<button type="button" class="squad-tile add-slot" data-goto="lobby">+ SQUAD LOBBY</button>`;
      strip.querySelectorAll('[data-pick-home-hero]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.app.audio.uiClick();
          this.app.selectHero(btn.dataset.pickHomeHero);
          this.renderHome();
        });
      });
      strip.querySelectorAll('[data-goto]').forEach((btn) => {
        btn.addEventListener('click', () => { this.app.audio.uiClick(); this.showView(btn.dataset.goto); });
      });
    }
  }

  /* ------------------------------ 3D showcase ------------------------------ */

  startShowcase() {
    const container = document.getElementById('showcase-preview');
    if (!container || container.dataset.built) return;
    container.dataset.built = '1';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    container.insertBefore(canvas, container.firstChild);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    cam.position.set(0, 1.46, 5.05); cam.lookAt(0, 1.12, 0);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    let isSoftware = false;
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rName = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
      isSoftware = /swiftshader|llvmpipe|software|basic render/i.test(rName);
    } catch {}
    if (isSoftware) document.documentElement.classList.add('gfx-software');
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(isSoftware ? 0.65 : Math.min(devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isSoftware ? 1.45 : 1.32;

    if (!isSoftware) {
      try {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envScene = new THREE.Scene();
        const envSky = new THREE.Mesh(
          new THREE.SphereGeometry(10, 16, 12),
          new THREE.MeshBasicMaterial({ color: 0x191B23, side: THREE.BackSide }),
        );
        envScene.add(envSky);
        const envKey = new THREE.Mesh(
          new THREE.PlaneGeometry(6, 6),
          new THREE.MeshBasicMaterial({ color: 0xD9AD55, side: THREE.DoubleSide }),
        );
        envKey.position.set(3, 4, 4);
        envKey.lookAt(0, 0, 0);
        envScene.add(envKey);
        const envTarget = pmrem.fromScene(envScene, 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.68;
        pmrem.dispose();
      } catch {}
    }

    scene.add(new THREE.HemisphereLight(0xB9BEC9, 0x101116, isSoftware ? 2.2 : 1.7));
    const key = new THREE.DirectionalLight(0xE8C374, isSoftware ? 2.8 : 2.5); key.position.set(3, 6, 4); scene.add(key);
    const rim = new THREE.DirectionalLight(0x42C9E8, 2.2); rim.position.set(-4, 3, -3); scene.add(rim);
    const heroSpot = new THREE.PointLight(0xD9AD55, 2.6, 8, 2); heroSpot.position.set(0, 3.1, 1.4); scene.add(heroSpot);

    this.buildSkylineBackdrop(scene, { isSoftware, moon: true, parapet: true });

    // Obsidian & Gunmetal Citadel turntable + brushed Champagne Gold rings
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.62, 0.08, 48), new THREE.MeshStandardMaterial({ color: 0x101827, metalness: 0.92, roughness: 0.16 }));
    disc.position.y = 0; scene.add(disc);
    const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.82, 0.06, 48), new THREE.MeshStandardMaterial({ color: 0x080B12, metalness: 0.92, roughness: 0.22 }));
    basePlinth.position.y = -0.07; scene.add(basePlinth);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.46, 0.022, 8, 64), new THREE.MeshBasicMaterial({ color: 0x28D7FF }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.05; scene.add(ring);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.016, 8, 48), new THREE.MeshBasicMaterial({ color: 0xD9AD55 }));
    innerRing.rotation.x = Math.PI / 2; innerRing.position.y = 0.052; scene.add(innerRing);
    const runicRing = new THREE.Mesh(new THREE.RingGeometry(1.56, 1.64, 48), new THREE.MeshBasicMaterial({ color: 0xD9AD55, side: THREE.DoubleSide, transparent: true, opacity: 0.34 }));
    runicRing.rotation.x = -Math.PI / 2; runicRing.position.y = 0.02; scene.add(runicRing);
    const volBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 1.55, 3.6, 28, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x28D7FF, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    volBeam.position.y = 1.85; scene.add(volBeam);

    // Obsidian Sanctuary Arch + Champagne Gold Pillars + Floating Crystals
    const archMat = new THREE.MeshStandardMaterial({ color: 0x191E28, metalness: 0.78, roughness: 0.32 });
    const archGoldMat = new THREE.MeshStandardMaterial({ color: 0xD9AD55, emissive: 0x7c5312, emissiveIntensity: 0.5, metalness: 0.88, roughness: 0.28 });
    const portalArch = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.09, 10, 48, Math.PI), archMat);
    portalArch.position.set(0, 1.5, -2.15); scene.add(portalArch);
    const portalGoldRim = new THREE.Mesh(new THREE.TorusGeometry(2.04, 0.035, 8, 48), archGoldMat);
    portalGoldRim.position.set(0, 1.5, -2.12); scene.add(portalGoldRim);
    for (const px of [-2.15, 2.15]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 3.2, 8), archMat);
      col.position.set(px, 1.5, -2.15); scene.add(col);
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshStandardMaterial({ color: 0x28D7FF, emissive: 0x1582A1, emissiveIntensity: 1.5 }));
      cap.position.set(px, 3.35, -2.15); scene.add(cap);
    }
    for (const sx of [-1.85, 1.85]) {
      const subPad = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 0.05, 28), new THREE.MeshStandardMaterial({ color: 0x080B12, metalness: 0.85, roughness: 0.25 }));
      subPad.position.set(sx, -0.02, -0.95); scene.add(subPad);
      const subRing = new THREE.Mesh(new THREE.TorusGeometry(0.60, 0.015, 8, 32), new THREE.MeshBasicMaterial({ color: 0xD9AD55 }));
      subRing.rotation.x = Math.PI / 2; subRing.position.set(sx, 0.01, -0.95); scene.add(subRing);
    }

    // Subtle ember particles inside the turntable volume
    const pCount = isSoftware ? 28 : 72;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.4 + Math.random() * 1.4;
      pPos[i * 3] = Math.cos(ang) * rad;
      pPos[i * 3 + 1] = Math.random() * 2.8;
      pPos[i * 3 + 2] = Math.sin(ang) * rad;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({ color: 0xD9AD55, size: 0.028, transparent: true, opacity: 0.65 });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    let current = null;
    let petDrone = null;
    let arrivalAge = 0;
    const build = () => {
      if (current) heroGroup.remove(current);
      if (petDrone) heroGroup.remove(petDrone);
      const hero = HEROES[this.app.selectedHero];
      const faction = HERO_FACTION_LIGHTING[hero.id] || { key: 0x28D7FF, rim: 0xD9AD55 };
      const { root } = buildHero(hero.id, hero.colors, this.appearanceFor(hero.id));
      const accentHex = faction.key ?? hero.colors?.glow ?? 0x28D7FF;
      rim.color.setHex(faction.rim ?? accentHex);
      heroSpot.color.setHex(accentHex);
      ring.material.color.setHex(accentHex);
      volBeam.material.color.setHex(accentHex);
      root.scale.setScalar(0.92);
      arrivalAge = 1.0;
      current = root;
      heroGroup.add(root);
      const petId = this.app.profile?.equippedPet || 'aegis_spark';
      petDrone = buildPetDrone(petId, accentHex);
      petDrone.position.set(-0.92, 1.68, 0.35);
      heroGroup.add(petDrone);
    };
    build();
    this.showcaseBuild = build;

    // Full-body Sanctuary framing + 0.65s cubic spline camera blend presets (Play vs Heroes vs Loadout)
    const camPos = new THREE.Vector3(0.0, 1.42, 6.6);
    const camLook = new THREE.Vector3(0, 0.96, 0);
    const targetCamPos = camPos.clone();
    const targetCamLook = camLook.clone();
    this.setShowcaseCamera = (mode) => {
      if (mode === 'heroes') { targetCamPos.set(0.0, 1.38, 4.4); targetCamLook.set(0, 1.18, 0); }
      else if (mode === 'loadout') { targetCamPos.set(1.45, 1.48, 4.3); targetCamLook.set(0, 1.16, 0); }
      else { targetCamPos.set(0.0, 1.42, 6.6); targetCamLook.set(0, 0.96, 0); }
      container.querySelectorAll('.sc-cam-btn').forEach((b) => b.classList.toggle('active', b.dataset.cam === (mode || 'home')));
    };
    container.querySelectorAll('.sc-cam-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setShowcaseCamera(btn.dataset.cam);
      });
    });

    let lastW = 0, lastH = 0;
    const resize = () => {
      const w = container.clientWidth, h = container.clientHeight;
      if (w === 0 || (w === lastW && h === lastH)) return;
      lastW = w; lastH = h;
      this.updateNavIndicator();
      renderer.setSize(w, h);
      cam.aspect = w / h; cam.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);

    let dragRot = 0;
    let dragging = false;
    let lastX = 0;
    container.style.cursor = 'grab';
    container.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; container.style.cursor = 'grabbing'; });
    window.addEventListener('pointermove', (e) => { if (dragging) { dragRot += (e.clientX - lastX) * 0.012; lastX = e.clientX; } });
    window.addEventListener('pointerup', () => { dragging = false; container.style.cursor = 'grab'; });

    let t = 0;
    let lastDraw = 0;
    const animate = (now = 0) => {
      requestAnimationFrame(animate);
      if (!document.getElementById('screen-hub').classList.contains('active')) return;
      if (!document.getElementById('view-home').classList.contains('active')) return;
      if (isSoftware && now - lastDraw < 110) return;
      lastDraw = now;
      t += isSoftware ? 0.06 : 0.016;
      resize();
      // Smooth 0.65s cubic spline camera blend
      camPos.lerp(targetCamPos, 0.09);
      camLook.lerp(targetCamLook, 0.09);
      cam.position.copy(camPos);
      cam.lookAt(camLook);

      runicRing.rotation.z = t * 0.25;
      innerRing.rotation.z = -t * 0.35;
      portalGoldRim.rotation.z = t * 0.14;
      if (!this.app.reduceMotion) {
        const arr = particles.geometry.attributes.position.array;
        for (let i = 0; i < pCount; i++) {
          arr[i * 3 + 1] += 0.004;
          if (arr[i * 3 + 1] > 2.8) arr[i * 3 + 1] = 0.05;
        }
        particles.geometry.attributes.position.needsUpdate = true;
      }
      heroGroup.rotation.y = dragRot + (this.app.reduceMotion ? 0 : Math.sin(t * 0.35) * 0.35);
      if (petDrone) {
        petDrone.position.y = 1.68 + (this.app.reduceMotion ? 0 : Math.sin(t * 2.1) * 0.07);
        petDrone.rotation.y = t * 0.8;
        if (petDrone.userData.ring) petDrone.userData.ring.rotation.z = t * 1.4;
      }
      if (current) {
        if (arrivalAge > 0) {
          arrivalAge = Math.max(0, arrivalAge - 0.04);
          const s = 1.0 - arrivalAge * 0.08;
          current.scale.setScalar(s);
        }
        // idle breathing bob
        current.userData.parts.hips.position.y = 0.95 + Math.sin(t * 1.5) * 0.02;
        current.userData.parts.armR.rotation.z = -0.1 + Math.sin(t * 1.2) * 0.04;
        current.userData.parts.head.rotation.y = Math.sin(t * 0.6) * 0.25;
        if (current.userData.parts.capes?.length && !this.app.reduceMotion) {
          for (const cape of current.userData.parts.capes) {
            cape.rotation.x = 0.14 + Math.sin(t * 2.4) * 0.055;
          }
        }
      }
      renderer.render(scene, cam);
    };
    animate();
  }

  refreshShowcase() {
    if (this.showcaseBuild) this.showcaseBuild();
  }

  /* ------------------------------ hero roster ------------------------------ */

  buildHeroCards() {
    const grid = document.getElementById('hero-grid');
    if (!grid) return;
    const profile = this.app.profile;
    const owned = new Set((profile?.heroes || []).filter((h) => h.unlocked).map((h) => h.heroId));
    grid.innerHTML = '';
    for (const hero of HERO_LIST) {
      const isOwned = owned.has(hero.id) || hero.unlockLevel <= (profile?.level || 1);
      const isSelected = this.app.selectedHero === hero.id;
      const faction = HERO_FACTION_LIGHTING[hero.id] || { key: 0x28D7FF, rim: 0xD9AD55, tag: 'SECTOR 9 OPERATIVE' };
      const card = document.createElement('div');
      card.className = `hero-card ${isSelected ? 'selected' : ''} ${isOwned ? '' : 'locked'}`;
      card.style.borderTop = `2px solid ${numToHex(faction.key)}`;
      card.innerHTML = `
        <div class="card-select-dot"></div>
        ${isOwned ? `<div class="lock-tag chip" style="font-size:8.5px;border-color:${numToHex(faction.key)};color:${numToHex(faction.key)}">${faction.tag.split(' // ')[0]}</div>` : `<div class="lock-tag chip warn">LVL ${hero.unlockLevel}</div>`}
        <div class="hero-card-canvas"><canvas></canvas></div>
        <div class="hero-card-body">
          <div class="role" style="color:${numToHex(faction.key)}">${hero.role}</div>
          <h4>${hero.name}</h4>
          <div class="desc">${hero.blurb.slice(0, 92)}…</div>
        </div>
      `;
      grid.appendChild(card);

      // 3D card preview (chunked creation to avoid blocking)
      const cv = card.querySelector('canvas');
      const rr = this.makeHeroThumb(cv, hero);
      this.previewRenderers.push(rr);

      card.addEventListener('click', () => {
        if (!isOwned) { this.toast(`${hero.name} unlocks at account level ${hero.unlockLevel}.`, 'warn'); return; }
        this.app.audio.uiClick();
        this.app.selectedHero = hero.id;
        if (this.app.lobby) this.app.net.send('pick_hero', { heroId: hero.id });
        this.buildHeroCards();
        this.renderHeroDetail(hero);
        this.ecosystem.renderCustomizer();
        this.refreshShowcase();
        this.app.game.myId && this.configureAbilityHud(hero.id);
      });
      if (isSelected || hero.id === 'vector_warden') {
        // show detail for current selection
        setTimeout(() => this.renderHeroDetail(hero), 0);
      }
    }
  }

  getOffscreenRenderer() {
    if (!this._thumbRenderer) {
      this._thumbRenderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
      this._thumbRenderer.setPixelRatio(1);
      try {
        const gl = this._thumbRenderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const rName = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
        this._thumbRenderer.isSoftwareThumb = /swiftshader|llvmpipe|software|basic render/i.test(rName);
      } catch {}
    }
    return this._thumbRenderer;
  }

  makeHeroThumb(canvas, hero) {
    const container = canvas.parentElement;
    const w = container.clientWidth || 240;
    const h = 200;
    canvas.width = w;
    canvas.height = h;
    // Reuse a single offscreen WebGLRenderer so opening the roster never spawns 4+ GPU contexts.
    const renderer = this.getOffscreenRenderer();
    if (renderer.domElement.parentElement) renderer.domElement.parentElement.removeChild(renderer.domElement);
    renderer.setSize(w, h, false);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(36, w / h, 0.1, 30);
    cam.position.set(0, 1.35, 3.5); cam.lookAt(0, 1.1, 0);
    scene.add(new THREE.HemisphereLight(0xB8C2CE, 0x080B12, 1.8));
    const faction = HERO_FACTION_LIGHTING[hero.id] || { key: hero.colors.glow, rim: hero.colors.accent };
    const key = new THREE.DirectionalLight(faction.key, 2.5); key.position.set(2, 4, 3); scene.add(key);
    const rim = new THREE.DirectionalLight(faction.rim, 2.3); rim.position.set(-3, 2, -2); scene.add(rim);
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.06, 28),
      new THREE.MeshStandardMaterial({ color: 0x0b1019, metalness: 0.9, roughness: 0.2 }),
    );
    const plinthRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.78, 0.02, 8, 36),
      new THREE.MeshBasicMaterial({ color: faction.key }),
    );
    plinthRing.rotation.x = Math.PI / 2; plinthRing.position.y = 0.04;
    scene.add(plinth, plinthRing);
    const { root } = buildHero(hero.id, hero.colors, this.appearanceFor(hero.id));
    root.rotation.y = 0.26;
    scene.add(root);
    renderer.render(scene, cam);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(renderer.domElement, 0, 0, w, h);
    }
    return { renderer, scene, cam, done: true };
  }

  renderHeroDetail(hero) {
    this.currentHeroForSkills = hero.id;
    const b = hero.base;
    const accentHex = numToHex(hero.colors?.accent || 0x4cd8f0);
    // 5-axis normalized metrics from genuine hero base stats
    const axes = [
      { label: 'HP', v: Math.min(1, b.maxHp / 1500) },
      { label: 'SHD', v: Math.min(1, Math.max(0.15, b.maxShield / 420)) },
      { label: 'SPD', v: Math.min(1, b.sprintSpeed / 12) },
      { label: 'DMG', v: Math.min(1, b.heavyDamage / 120) },
      { label: 'DEF', v: Math.min(1, Math.max(0.18, b.armor / 0.35)) },
    ];
    const polyPts = axes.map((a, i) => {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const r = 14 + a.v * 44;
      return `${(70 + Math.cos(ang) * r).toFixed(1)},${(70 + Math.sin(ang) * r).toFixed(1)}`;
    }).join(' ');
    const rings = [24, 41, 58].map((rr) => {
      const pts = axes.map((_, i) => {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        return `${(70 + Math.cos(ang) * rr).toFixed(1)},${(70 + Math.sin(ang) * rr).toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="rgba(110,178,198,0.18)" stroke-width="1"/>`;
    }).join('');
    const labelsSvg = axes.map((a, i) => {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const lx = (70 + Math.cos(ang) * 67).toFixed(1);
      const ly = (73 + Math.sin(ang) * 66).toFixed(1);
      return `<text x="${lx}" y="${ly}" fill="#a5bac9" font-size="8" font-family="monospace" text-anchor="middle">${a.label}</text>`;
    }).join('');

    const left = document.getElementById('hero-detail-left');
    left.innerHTML = `
      <div class="flex between items-center mb-16">
        <div>
          <div class="role" style="font-size:10px;letter-spacing:0.2em;color:${accentHex};text-transform:uppercase">${hero.role}</div>
          <h3 class="h-display" style="font-size:28px;margin:2px 0">${hero.name}</h3>
        </div>
        <div class="chip ion" style="border-color:${accentHex};color:${accentHex}">${hero.difficulty}</div>
      </div>
      <div class="flex gap-16 items-center mb-16" style="flex-wrap:wrap">
        <svg viewBox="0 0 140 140" width="136" height="136" aria-label="Hero Stat Radar" style="flex-shrink:0;background:rgba(6,11,14,0.65);border:1px solid var(--edge);border-radius:3px">
          ${rings}
          <polygon points="${polyPts}" fill="${accentHex}33" stroke="${accentHex}" stroke-width="1.8"/>
          ${labelsSvg}
        </svg>
        <p style="font-size:13px;color:var(--text-dim);line-height:1.6;flex:1;min-width:190px">${hero.blurb}</p>
      </div>
      <div class="stat-row"><span class="k">Max Health</span><span class="v">${b.maxHp}</span></div>
      <div class="stat-row"><span class="k">Max Shield</span><span class="v">${b.maxShield}</span></div>
      <div class="stat-row"><span class="k">Sprint Speed</span><span class="v">${b.sprintSpeed}</span></div>
      <div class="stat-row"><span class="k">Light / Heavy Damage</span><span class="v">${b.lightDamage} / ${b.heavyDamage}</span></div>
      <div class="stat-row"><span class="k">Armor</span><span class="v">${Math.round(b.armor * 100)}%</span></div>
      <div class="inset-band" style="border-left-color:${accentHex}">
        <div class="label" style="color:var(--gold)">Passive · ${hero.passive.name}</div>
        <div style="font-size:12px;color:var(--text);margin-top:4px;line-height:1.5">${hero.passive.desc}</div>
      </div>
    `;
    const right = document.getElementById('hero-detail-right');
    const abilities = Object.values(hero.abilities);
    right.innerHTML = `<div class="label mb-16">Abilities</div>` + abilities.map((ab, i) => {
      const isUlt = ab === hero.abilities.ultimate;
      return `
        <div class="ability-row">
          <div class="ability-key ${isUlt ? 'ult' : ''}">${ab.key}</div>
          <div style="flex:1">
            <div class="flex between items-center">
              <span class="ab-n">${ab.name}</span>
              <span class="ab-cd">${isUlt ? 'ULTIMATE' : ab.cooldown + 's CD'}</span>
            </div>
            <div class="ab-d">${ab.desc}</div>
          </div>
        </div>`;
    }).join('');
  }

  /* ------------------------------ missions ------------------------------ */

  renderMissions() {
    const list = document.getElementById('mission-list');
    const profile = this.app.profile;
    list.innerHTML = '';
    for (const m of Object.values(MISSIONS)) {
      const rec = profile?.missions?.find((x) => x.missionId === m.id);
      const card = document.createElement('div');
      card.className = 'mission-card';
      card.dataset.mission = m.id;
      card.innerHTML = `
        <div>
          <div class="m-loc">${m.location} · Rec. LVL ${m.recommendedLevel}</div>
          <div class="m-name">${m.name}</div>
          <div class="m-desc">${m.desc}</div>
          <div class="m-obj">${m.objectives.map((o) => `<span class="chip">${o.name}</span>`).join('')}</div>
          ${rec ? `<div class="mt-8 text-faint" style="font-size:11px">Clears: ${rec.clears} · Best: ${rec.bestTimeMs ? (rec.bestTimeMs / 1000).toFixed(1) + 's' : '-'}</div>` : ''}
        </div>
        <div class="m-rewards">
          <div class="reward-pill">+${m.rewards.xp} XP</div>
          <div class="reward-pill">+${m.rewards.credits} CR</div>
          <button type="button" class="btn primary sm mt-8" data-deploy="${m.id}">Deploy</button>
        </div>
      `;
      card.querySelector('button').addEventListener('click', (e) => {
        e.stopPropagation();
        this.app.audio.uiClick();
        this.deployMission(m.id);
      });
      list.appendChild(card);
    }
  }

  deployMission(missionId) {
    this.app.matchmaking = true;
    this.app.net.send('lobby_create', { missionId, biome: this.ecosystem?.selectedBiome, visibility: 'private' });
    setTimeout(() => {
      this.app.net.send('pick_hero', { heroId: this.app.selectedHero });
      setTimeout(() => this.app.net.send('lobby_start'), 200);
    }, 250);
    this.toast('Deploying…', 'good');
  }

  /* ------------------------------ lobby ------------------------------ */

  renderLobby(lobby) {
    if (!lobby) {
      document.getElementById('lobby-code').textContent = '------';
      document.getElementById('lobby-members').innerHTML = `<div class="empty-state" style="padding:30px"><p style="font-size:13px;color:var(--text-faint)">No squad yet: create one below.</p></div>`;
      document.getElementById('deploy-btn').disabled = true;
      return;
    }
    document.getElementById('lobby-code').textContent = lobby.code;
    this.renderSquadStage(lobby);
    const members = document.getElementById('lobby-members');
    members.innerHTML = '';
    for (const m of lobby.members) {
      const hero = m.heroId ? HEROES[m.heroId] : null;
      const faction = hero ? (HERO_FACTION_LIGHTING[hero.id] || { key: 0x28D7FF }) : { key: 0xD9AD55 };
      const el = document.createElement('div');
      el.className = 'lobby-member';
      el.style.borderTop = `2px solid ${numToHex(faction.key)}`;
      el.innerHTML = `
        <div class="avatar">${esc(m.username.slice(0, 2).toUpperCase())}</div>
        <div class="info">
          <div class="n">${esc(m.username)} ${m.isHost ? '<span class="chip gold" style="padding:2px 6px;font-size:8px">LEADER</span>' : ''}</div>
          <div class="h">${hero ? `${hero.name} · ${hero.role}` : 'Selecting hero…'}</div>
        </div>
        <div class="chip ${m.ready ? 'good' : ''}"><span class="pulse-dot" style="background:${m.ready ? 'var(--good)' : 'var(--gold)'}" aria-hidden="true"></span>${m.ready ? 'Ready' : 'Waiting'}</div>
      `;
      members.appendChild(el);
    }
    // empty slots
    for (let i = lobby.members.length; i < 4; i++) {
      const el = document.createElement('div');
      el.className = 'lobby-member empty';
      el.innerHTML = `<div class="avatar">+</div><div class="info"><div class="n">Open Slot</div><div class="h">Awaiting hero</div></div>`;
      members.appendChild(el);
    }
    const isHost = lobby.hostId === this.app.profile?.userId;
    const allHeroes = lobby.members.every((m) => m.heroId);
    document.getElementById('deploy-btn').disabled = !isHost || !allHeroes;
    document.getElementById('deploy-btn').textContent = isHost ? (allHeroes ? 'Deploy Squad' : 'Heroes Not Ready') : 'Waiting for Leader';
  }

  renderSquadStage(lobby) {
    const membersEl = document.getElementById('lobby-members');
    if (!membersEl) return;
    let stage = document.getElementById('squad-3d-stage');
    if (!stage) {
      stage = document.createElement('div');
      stage.id = 'squad-3d-stage';
      stage.className = 'squad-3d-stage mb-16';
      stage.innerHTML = `<canvas id="squad-stage-canvas" aria-label="Squad 3D holographic pedestals"></canvas><div class="squad-stage-cap">SECTOR 9 STAGING BAY · ${lobby?.members?.length || 0} / 4 CONNECTED</div>`;
      membersEl.parentElement.insertBefore(stage, membersEl);
    } else {
      const cap = stage.querySelector('.squad-stage-cap');
      if (cap) cap.textContent = `SECTOR 9 STAGING BAY · ${lobby?.members?.length || 0} / 4 CONNECTED`;
    }
    const cv = document.getElementById('squad-stage-canvas');
    if (!cv) return;
    try {
      const w = stage.clientWidth || 440, h = 160;
      cv.width = w; cv.height = h;
      const renderer = this.getOffscreenRenderer();
      renderer.setSize(w, h, false);
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(24, w / h, 0.1, 40);
      cam.position.set(0, 1.34, 4.85); cam.lookAt(0, 0.88, 0);
      scene.add(new THREE.HemisphereLight(0xE8E9E6, 0x080B12, 2.2));
      const key = new THREE.DirectionalLight(0xD9AD55, 2.8); key.position.set(2, 5, 4); scene.add(key);
      const rim = new THREE.DirectionalLight(0x28D7FF, 2.2); rim.position.set(-3, 2, -3); scene.add(rim);
      const xs = [-1.55, -0.52, 0.52, 1.55];
      for (let i = 0; i < 4; i++) {
        const m = lobby?.members?.[i];
        const col = m ? (HERO_FACTION_LIGHTING[m.heroId]?.key || 0x28D7FF) : 0x303945;
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.46, 0.54, 0.06, 24),
          new THREE.MeshStandardMaterial({ color: 0x0d1422, metalness: 0.88, roughness: 0.24 }),
        );
        pad.position.set(xs[i], 0, 0);
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(0.50, 0.018, 8, 32),
          new THREE.MeshBasicMaterial({ color: col, transparent: !m, opacity: m ? 0.95 : 0.4 }),
        );
        r.rotation.x = Math.PI / 2; r.position.set(xs[i], 0.04, 0);
        scene.add(pad, r);
        if (m) {
          const heroId = m.heroId || 'vector_warden';
          const hDef = HEROES[heroId] || HEROES.vector_warden;
          const { root } = buildHero(heroId, hDef.colors, heroId === this.app.selectedHero ? this.appearanceFor(heroId) : null);
          root.scale.setScalar(0.76);
          root.position.set(xs[i], 0.03, 0);
          root.rotation.y = i < 2 ? 0.2 : -0.2;
          scene.add(root);
        }
      }
      renderer.render(scene, cam);
      const ctx = cv.getContext('2d');
      if (ctx) { ctx.clearRect(0, 0, w, h); ctx.drawImage(renderer.domElement, 0, 0, w, h); }
    } catch {}
  }

  /* ------------------------------ skills ------------------------------ */

  renderSkills() {
    const p = this.app.profile;
    if (!p) return;
    const heroId = this.currentHeroForSkills || this.app.selectedHero;
    const hero = HEROES[heroId];
    const hp = p.heroes.find((h) => h.heroId === heroId);
    if (!hero || !hp) return;
    document.getElementById('skill-points').textContent = `${hp.skillPoints} Skill Point${hp.skillPoints === 1 ? '' : 's'}`;
    document.getElementById('skill-hero').textContent = hero.name;

    const list = document.getElementById('skill-list');
    list.innerHTML = '';

    // Orbital specialization diagram tying the hero's real skill tree nodes together
    const entries = Object.entries(hero.skillTree);
    const pts = [[70, 34], [190, 26], [310, 34]];
    const nexusSvg = document.createElement('div');
    nexusSvg.className = 'panel panel-pad mb-16';
    nexusSvg.innerHTML = `
      <div class="label mb-16">Specialization Nexus · ${esc(hero.name)}</div>
      <svg viewBox="0 0 380 112" width="100%" height="106" aria-hidden="true" style="display:block">
        <circle cx="190" cy="86" r="14" fill="#080B12" stroke="#28D7FF" stroke-width="2"/>
        <circle cx="190" cy="86" r="6" fill="#D9AD55"/>
        ${entries.map(([id, node], i) => {
          const [x, y] = pts[i] || [190, 30];
          const unl = hp.unlockedSkills.includes(id);
          const avail = hp.skillPoints >= node.cost;
          const col = unl ? '#D9AD55' : avail ? '#34D399' : '#303945';
          return `
            <line x1="190" y1="74" x2="${x}" y2="${y + 12}" stroke="${col}" stroke-width="${unl ? 2.4 : 1.4}" stroke-dasharray="${unl ? '' : '4 3'}"/>
            <circle cx="${x}" cy="${y}" r="14" fill="#080B12" stroke="${col}" stroke-width="2"/>
            <text x="${x}" y="${y + 4}" fill="${col}" font-size="11" font-weight="700" text-anchor="middle">${unl ? 'ON' : i + 1}</text>
            <text x="${x}" y="${y + 26}" fill="#B8C2CE" font-size="9" font-family="sans-serif" text-anchor="middle">${esc(node.name)}</text>
          `;
        }).join('')}
      </svg>
    `;
    list.appendChild(nexusSvg);

    for (const [skillId, node] of entries) {
      const unlocked = hp.unlockedSkills.includes(skillId);
      const canAfford = hp.skillPoints >= node.cost;
      const el = document.createElement('div');
      el.className = `skill-node ${unlocked ? 'unlocked' : canAfford ? 'available' : ''}`;
      el.innerHTML = `
        <div class="node-ic">${unlocked ? 'ON' : 'SK'}</div>
        <div style="flex:1">
          <div class="n">${node.name}</div>
          <div class="d">${node.desc}</div>
          <div class="cost">${unlocked ? 'UNLOCKED' : node.cost + ' point' + (node.cost > 1 ? 's' : '')}</div>
        </div>
        ${unlocked ? '' : '<button class="btn sm ' + (canAfford ? 'primary' : 'ghost') + '">Unlock</button>'}
      `;
      if (!unlocked) {
        el.querySelector('button')?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.app.net.send('skill_unlock', { heroId, skillId });
        });
        if (canAfford) el.addEventListener('click', () => this.app.net.send('skill_unlock', { heroId, skillId }));
      }
      list.appendChild(el);
    }
  }

  /* ------------------------------ cosmetics ------------------------------ */

  /** The appearance the server has on file for a hero: equipped skin + saved customization. */
  appearanceFor(heroId) {
    const p = this.app.profile;
    if (!p || !heroId) return null;
    const heroRow = (p.heroes || []).find((h) => h.heroId === heroId);
    const customization = p.customizations?.[heroId] || null;
    if (!heroRow?.equippedCosmetic && !customization) return null;
    return { equippedCosmetic: heroRow?.equippedCosmetic || null, customization };
  }

  renderCosmetics() {
    const p = this.app.profile;
    const grid = document.getElementById('cosmetic-grid');
    if (!p) return;
    const unlockedIds = new Set((p.cosmetics || []).map((c) => c.id));
    const equippedOn = new Map();
    for (const h of p.heroes || []) {
      if (h.equippedCosmetic) equippedOn.set(h.equippedCosmetic, h.heroId);
    }
    grid.innerHTML = '';
    // Render the FULL shared catalog (the same one the server validates
    // against): not the older progression subset: so Battle Pass skins,
    // store items and realm rewards all appear with their real state.
    for (const c of Object.values(COSMETIC_CATALOG)) {
      const hero = c.heroId === 'any' ? null : HEROES[c.heroId];
      const has = unlockedIds.has(c.id);
      const isSkin = c.kind === 'skin';
      const wearerHeroId = equippedOn.get(c.id);
      const targetHeroId = c.heroId === 'any' ? this.app.selectedHero : c.heroId;
      const el = document.createElement('div');
      el.className = 'cosmetic-card';
      const rCol = RARITY_COLORS[c.rarity] || '#4cd8f0';
      el.style.opacity = has ? '1' : '0.68';
      el.style.borderColor = rCol;
      const swatch = c.colors
        ? numToHex(c.colors.primary)
        : rCol;
      el.innerHTML = `
        <div class="c-sw" style="background:${swatch}"></div>
        <div class="label" style="color:${rCol}">${hero ? hero.name : 'Any Hero'} · ${c.rarity || c.kind}</div>
        <div style="font-size:15px;font-weight:600;margin:4px 0">${c.name}</div>
        <div style="font-size:11px;color:var(--text-faint)">${c.desc || ''}</div>
        <div class="flex gap-8 items-center mt-8" data-actions></div>
      `;
      const actions = el.querySelector('[data-actions]');
      if (!has) {
        const hint = c.unlockAtLevel < 99 ? `Level ${c.unlockAtLevel}` : 'Battle Pass · Store · Realm';
        actions.innerHTML = `<span class="chip warn">Locked · ${hint}</span>`;
      } else if (!isSkin) {
        actions.innerHTML = `<span class="chip good">Owned</span><span class="chip">Collectible</span>`;
      } else if (wearerHeroId) {
        actions.innerHTML = `<span class="chip good">Equipped${c.heroId === 'any' ? ` on ${HEROES[wearerHeroId]?.name?.split(' ')[0] || wearerHeroId}` : ''}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'btn ghost sm'; btn.textContent = 'Unequip';
        btn.addEventListener('click', () => this.equipCosmeticFlow(wearerHeroId, null, c.name));
        actions.appendChild(btn);
      } else {
        actions.innerHTML = `<span class="chip good">Unlocked</span>`;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'btn primary sm';
        btn.textContent = c.heroId === 'any' ? `Equip on ${HEROES[targetHeroId]?.name?.split(' ')[0] || 'selected hero'}` : 'Equip';
        btn.addEventListener('click', () => this.equipCosmeticFlow(targetHeroId, c.id, c.name));
        actions.appendChild(btn);
      }
      grid.appendChild(el);
    }
  }

  async equipCosmeticFlow(heroId, cosmeticId, name) {
    try {
      const res = await this.app.net.api('/api/heroes/cosmetic', {
        method: 'POST', body: JSON.stringify({ heroId, cosmeticId }),
      });
      if (res.profile) { this.app.profile = res.profile; this.renderProfile(res.profile); }
      this.renderCosmetics();
      this.refreshShowcase();
      this.toast(cosmeticId ? `${name} equipped on ${HEROES[heroId]?.name || heroId}` : `${name} unequipped`, 'good');
    } catch (err) {
      this.toast(err.message || 'Could not change cosmetic.', 'warn');
    }
  }

  /* ------------------------------ rewards: battle pass & dailies ------------------------------ */

  /** Live countdown to the next UTC midnight: the same day key the server uses. */
  startDailyCountdown() {
    if (this._dailyTimer) clearInterval(this._dailyTimer);
    const tick = () => {
      const el = document.getElementById('daily-reset-timer');
      if (!el) return;
      const now = new Date();
      const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
      const ms = Math.max(0, midnight - now.getTime());
      const hh = String(Math.floor(ms / 3600000)).padStart(2, '0');
      const mm = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
      const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
      el.textContent = `Resets in ${hh}:${mm}:${ss} UTC`;
    };
    tick();
    this._dailyTimer = setInterval(tick, 1000);
  }

  async renderRewards() {
    const tiersEl = document.getElementById('bp-tiers');
    const dailyEl = document.getElementById('daily-list');
    if (!tiersEl || !dailyEl) return;
    let bp, daily;
    try {
      [bp, daily] = await Promise.all([
        this.app.net.api('/api/battlepass'),
        this.app.net.api('/api/missions/daily'),
      ]);
    } catch {
      tiersEl.innerHTML = `<div class="text-faint" style="font-size:12px">Could not load the Battle Pass. Check your connection and reopen this view.</div>`;
      dailyEl.innerHTML = tiersEl.innerHTML;
      return;
    }

    document.getElementById('bp-season').textContent = bp.seasonName;
    document.getElementById('bp-summary').textContent =
      `Tier ${bp.currentTier} of ${bp.tiers.length} · ${bp.bpXp.toLocaleString()} BP XP · ${bp.tierXpProgress}/${bp.xpPerTier} XP into the current tier`;
    const pct = Math.min(100, Math.round((bp.tierXpProgress / bp.xpPerTier) * 100));
    document.getElementById('bp-progress-fill').style.width = `${pct}%`;

    const premiumState = document.getElementById('bp-premium-state');
    const unlockBtn = document.getElementById('bp-unlock-premium');
    premiumState.textContent = bp.premiumUnlocked ? 'Premium track active' : 'Free track';
    premiumState.className = `chip ${bp.premiumUnlocked ? 'ion' : ''}`;
    unlockBtn.style.display = bp.premiumUnlocked ? 'none' : '';
    unlockBtn.textContent = `Unlock Premium · ${bp.premiumPriceCredits.toLocaleString()} CR`;
    unlockBtn.onclick = async () => {
      try {
        const res = await this.app.net.api('/api/battlepass/unlock', { method: 'POST', body: '{}' });
        if (res.profile) { this.app.profile = res.profile; this.renderProfile(res.profile); }
        this.toast('Premium Battle Pass unlocked', 'good');
        this.renderRewards();
      } catch (err) { this.toast(err.message || 'Could not unlock Premium.', 'warn'); }
    };

    const claimableCount = bp.tiers.reduce((n, t) => n + (t.unlocked && !t.freeClaimed ? 1 : 0) + (t.unlocked && bp.premiumUnlocked && !t.premiumClaimed ? 1 : 0), 0);
    const claimAllBtn = document.getElementById('bp-claim-all');
    claimAllBtn.disabled = claimableCount === 0;
    claimAllBtn.classList.toggle('btn-shimmer', claimableCount > 0);
    claimAllBtn.textContent = claimableCount > 0 ? `Claim All (${claimableCount})` : 'Nothing to Claim';
    claimAllBtn.onclick = async () => {
      try {
        const res = await this.app.net.api('/api/battlepass/claim-all', { method: 'POST', body: '{}' });
        if (res.profile) { this.app.profile = res.profile; this.renderProfile(res.profile); }
        this.toast(res.claimedCount > 0 ? `Claimed ${res.claimedCount} reward${res.claimedCount === 1 ? '' : 's'}` : 'Nothing new to claim', 'good');
        this.renderRewards();
      } catch (err) { this.toast(err.message || 'Could not claim rewards.', 'warn'); }
    };

    const trackCell = (tier, track) => {
      const reward = tier[track];
      const claimed = track === 'free' ? tier.freeClaimed : tier.premiumClaimed;
      let action;
      if (claimed) action = `<span class="chip good">Claimed</span>`;
      else if (!tier.unlocked) action = `<span class="chip warn">Tier ${tier.tier} locked</span>`;
      else if (track === 'premium' && !bp.premiumUnlocked) action = `<span class="chip ion">Premium</span>`;
      else action = `<button type="button" class="btn ${track === 'premium' ? '' : 'primary'} sm" data-claim-tier="${tier.tier}" data-claim-track="${track}">Claim</button>`;
      return `<div class="bp-track"><div class="bp-track-name">${track === 'free' ? 'Free' : 'Premium'}</div><div class="bp-reward">${reward.label}</div>${action}</div>`;
    };
    tiersEl.innerHTML = bp.tiers.map((t) => `
      <div class="bp-tier-row ${t.unlocked ? '' : 'locked'}">
        <div class="bp-tier-num">${t.tier}</div>
        ${trackCell(t, 'free')}
        ${trackCell(t, 'premium')}
      </div>`).join('');
    tiersEl.querySelectorAll('[data-claim-tier]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await this.app.net.api('/api/battlepass/claim', {
            method: 'POST',
            body: JSON.stringify({ tier: Number(btn.dataset.claimTier), track: btn.dataset.claimTrack }),
          });
          if (res.profile) { this.app.profile = res.profile; this.renderProfile(res.profile); }
          this.toast(`Claimed: ${res.reward?.label || 'reward'}`, 'good');
          this.renderRewards();
        } catch (err) { this.toast(err.message || 'Could not claim that tier.', 'warn'); }
      });
    });

    dailyEl.innerHTML = daily.missions.map((m) => {
      const pctM = Math.min(100, Math.round((m.progress / m.target) * 100));
      let action;
      if (m.claimed) action = `<span class="chip good">Claimed</span>`;
      else if (m.complete) action = `<button type="button" class="btn primary sm" data-claim-daily="${m.id}">Claim</button>`;
      else action = `<span class="chip">${m.progress}/${m.target}</span>`;
      return `
        <div class="daily-row">
          <div style="flex:1">
            <div style="font-weight:600;font-size:13px">${m.title}</div>
            <div class="stat-bar mt-8" role="progressbar" aria-valuenow="${m.progress}" aria-valuemax="${m.target}" aria-label="${m.title} progress"><i style="width:${pctM}%"></i></div>
            <div style="font-size:11px;color:var(--text-faint);margin-top:4px">+${m.rewardXp} XP · +${m.rewardCredits} CR</div>
          </div>
          ${action}
        </div>`;
    }).join('');
    dailyEl.querySelectorAll('[data-claim-daily]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await this.app.net.api('/api/missions/daily/claim', {
            method: 'POST', body: JSON.stringify({ missionKey: btn.dataset.claimDaily }),
          });
          if (res.profile) { this.app.profile = res.profile; this.renderProfile(res.profile); }
          this.toast(`Daily claimed: +${res.rewardXp} XP · +${res.rewardCredits} CR`, 'good');
          this.renderRewards();
        } catch (err) { this.toast(err.message || 'Could not claim that daily.', 'warn'); }
      });
    });
    this.startDailyCountdown();
  }

  /* ------------------------------ records ------------------------------ */

  renderRecords() {
    const p = this.app.profile;
    if (!p) return;
    document.getElementById('career-stats').innerHTML = `
      <div class="stat-row"><span class="k">Missions Completed</span><span class="v">${p.stats.missionsCompleted}</span></div>
      <div class="stat-row"><span class="k">Titan Kills</span><span class="v">${p.stats.bossKills}</span></div>
      <div class="stat-row"><span class="k">Hostiles Neutralised</span><span class="v">${p.stats.enemiesDefeated}</span></div>
      <div class="stat-row"><span class="k">Deaths</span><span class="v">${p.stats.deaths}</span></div>
      <div class="stat-row"><span class="k">Time in Field</span><span class="v">${Math.floor(p.stats.playtimeSeconds / 60)}m</span></div>
    `;
    const ach = document.getElementById('achievements-list');
    const unlocked = new Set(p.achievements.map((a) => a.id));
    ach.innerHTML = Object.values(PROGRESSION.achievements).map((a) => `
      <div class="stat-row">
        <span class="k" style="color:${unlocked.has(a.id) ? 'var(--good)' : 'var(--text-faint)'}">${unlocked.has(a.id) ? '[EARNED] ' : '[LOCKED] '}${a.name}</span>
        <span class="v" style="font-size:10px;color:var(--text-faint)">${a.xp} XP</span>
      </div>
    `).join('');

    const histEl = document.getElementById('history-table');
    const lbEl = document.getElementById('leaderboard-table');
    if (histEl) histEl.innerHTML = '<div class="skeleton-line"></div><div class="skeleton-line short"></div>';
    if (lbEl) lbEl.innerHTML = '<div class="skeleton-line"></div><div class="skeleton-line short"></div>';

    this.app.net.api('/api/match-history').then((rows) => {
      const tbl = document.getElementById('history-table');
      if (!tbl) return;
      if (!rows.length) { tbl.innerHTML = `<div class="empty-state"><div class="ic">◈</div><p>No matches recorded yet.</p></div>`; return; }
      tbl.innerHTML = `<table class="table"><thead><tr><th>Mission</th><th>Result</th><th>Duration</th><th>Squad</th><th>XP</th></tr></thead><tbody>${rows.map((r) => `
        <tr><td>${MISSIONS[r.mission_id]?.name || r.mission_id}</td>
        <td class="${r.result === 'victory' ? 'win' : 'loss'}">${r.result.toUpperCase()}</td>
        <td>${Math.round(r.duration_ms / 1000)}s</td>
        <td>${r.squad_size}</td>
        <td class="text-amber">+${r.xp_awarded}</td></tr>`).join('')}</tbody></table>`;
    }).catch(() => {});

    this.app.net.api('/api/leaderboard').then((rows) => {
      const tbl = document.getElementById('leaderboard-table');
      if (!tbl) return;
      if (!rows.length) { tbl.innerHTML = `<div class="empty-state"><p>No ranked heroes yet.</p></div>`; return; }
      tbl.innerHTML = `<table class="table"><thead><tr><th>#</th><th>Hero Callsign</th><th>Level</th><th>Total XP</th><th>Missions</th><th>Titans</th></tr></thead><tbody>${rows.map((r, i) => `
        <tr><td class="mono">${i + 1}</td><td>${esc(r.username)}</td><td>${r.level}</td><td class="text-amber">${r.total_xp.toLocaleString()}</td><td>${r.missions_completed}</td><td>${r.boss_kills}</td></tr>`).join('')}</tbody></table>`;
    }).catch(() => {});
  }

  /* ------------------------------ ability HUD setup ------------------------------ */

  configureAbilityHud(heroId) {
    const hero = HEROES[heroId];
    if (!hero) return;
    document.getElementById('hud-hero-name').textContent = hero.name;
    document.getElementById('ab1-name').textContent = hero.abilities.ability1.name;
    document.getElementById('ab2-name').textContent = hero.abilities.ability2.name;
    document.getElementById('ab3-name').textContent = hero.abilities.ability3.name;
    document.getElementById('ab4-name').textContent = hero.abilities.ultimate.name;
  }

  /* ------------------------------ live HUD update ------------------------------ */

  updateHud(game, net) {
    const snap = game.hudState;
    if (!snap) return;
    const nowMs = performance.now();
    const doMinimap = !this._lastMinimap || nowMs - this._lastMinimap > 160;
    if (doMinimap) this._lastMinimap = nowMs;
    const me = snap.players.find((p) => String(p.id) === String(game.myId));
    if (!me) return;

    // Health/shield
    const hero = HEROES[me.heroId];
    const heroNameEl = document.getElementById('hud-hero-name');
    if (heroNameEl && hero) {
      heroNameEl.textContent = game.spectatingName ? `SPECTATING · ${game.spectatingName}` : hero.name;
    }
    const hpPct = (me.hp / me.maxHp) * 100;
    const healthFill = document.getElementById('health-fill');
    healthFill.style.width = hpPct + '%';
    healthFill.classList.toggle('low', hpPct < 30);
    document.getElementById('shield-fill').style.width = (me.shield / me.maxShield * 100) + '%';
    document.getElementById('health-text').textContent = `${Math.round(me.hp)} / ${me.maxHp}${me.shield > 0 ? ' +' + Math.round(me.shield) : ''}`;

    // Cooldowns
    for (const slot of ['ability1', 'ability2', 'ability3', 'cover', 'ultimate']) {
      const cdVal = slot === 'cover' ? (me.cooldowns.coverCd || 0) : (me.cooldowns[slot] || 0);
      const slotEl = document.querySelector(`.ability-slot[data-slot="${slot}"]`);
      if (!slotEl) continue;
      if (slot === 'ultimate') {
        document.getElementById('ult-fill').style.width = me.ultimate + '%';
        const ready = me.ultimate >= 100;
        slotEl.classList.toggle('ready', ready);
        document.getElementById('cdt-ultimate').textContent = ready ? '' : '';
      } else {
        const baseCd = slot === 'cover' ? 14 : (hero?.abilities[slot]?.cooldown || 1);
        const frac = cdVal / baseCd;
        const overlay = document.getElementById(`cd-${slot}`);
        if (overlay) overlay.style.transform = `scaleY(${Math.min(1, frac)})`;
        const txt = document.getElementById(`cdt-${slot}`);
        if (txt) txt.textContent = cdVal > 0.05 ? Math.ceil(cdVal) : '';
        slotEl.classList.toggle('ready', cdVal <= 0.05);
      }
    }

    // Objectives
    const objList = document.getElementById('obj-list');
    const objKey = JSON.stringify(snap.objectives.map((o) => [o.id, o.progress, o.done]));
    if (this.hudCache.objKey !== objKey) {
      this.hudCache.objKey = objKey;
      objList.innerHTML = snap.objectives.map((o) => `
        <div class="obj-item ${o.done ? 'done' : ''}">
          <span class="box">${o.done ? 'X' : ''}</span>
          <span>${o.name}${o.count > 1 ? ` (${o.progress}/${o.count})` : ''}</span>
        </div>`).join('');
    }

    // Enemy count, active district & Battle Royale Safe Zone status
    const szPrefix = snap.safeZone ? `Zone ${Math.round(snap.safeZone.radius)}m · Ph ${snap.safeZone.phase} · ` : '';
    document.getElementById('hud-enemy-count').textContent = szPrefix + (snap.enemiesRemaining > 0 ? `${snap.enemiesRemaining} hostiles active` : 'Sector momentarily clear');
    const distEl = document.getElementById('hud-district');
    if (distEl) {
      let zoneName = 'Sector 9 Core';
      if ((snap.arenaHalf || 46) > 50) {
        let bestD = Infinity;
        for (const dz of DISTRICT_ZONES) {
          const d = Math.hypot(me.x - dz.x, me.z - dz.z);
          if (d < dz.radius && d < bestD) { bestD = d; zoneName = dz.name; }
        }
        if (bestD === Infinity) zoneName = 'Outer Sector Perimeter';
      }
      distEl.textContent = `${zoneName} · ${(snap.arenaHalf || 46) * 2}m Sector`;
    }

    // Team members
    const teamEl = document.getElementById('hud-team');
    const others = snap.players.filter((p) => String(p.id) !== String(game.myId));
    const teamKey = others.map((p) => `${p.id}:${Math.round(p.hp)}:${p.state}`).join('|');
    if (this.hudCache.teamKey !== teamKey) {
      this.hudCache.teamKey = teamKey;
      teamEl.innerHTML = others.map((p) => {
        const h = HEROES[p.heroId];
        const pct = p.hp / p.maxHp * 100;
        return `<div class="team-member ${p.state === 'downed' ? 'downed' : ''}">
          <div style="flex:1">
            <div class="flex between"><span class="tm-name">${esc(p.username)}</span><span class="tm-hero">${h?.name.split(' ')[0] || ''}</span></div>
            <div class="tm-bar"><div class="tm-fill ${pct < 30 ? 'low' : ''}" style="width:${pct}%"></div></div>
          </div>
        </div>`;
      }).join('');
    }

    // Interact prompt
    const prompt = document.getElementById('interact-prompt');
    const target = game.interactTargetId;
    if (target) {
      prompt.classList.add('active');
      document.getElementById('interact-text').textContent = target.type === 'loot'
        ? `Collect ${target.name}`
        : target.type === 'pylon' ? 'Sever pylon link' : `Revive ${target.name}`;
    } else prompt.classList.remove('active');

    // Downed timer
    if (me.state === 'downed' && me.downedUntil) {
      const remaining = Math.max(0, (me.downedUntil - snap.t) / 1000);
      document.getElementById('downed-timer').textContent = Math.ceil(remaining);
    }

    // lock reticle
    document.getElementById('lock-reticle').classList.toggle('active', !!game.lockedId);

    // dynamic compass from player facing yaw
    const compDir = document.getElementById('hud-compass-dir');
    const compDeg = document.getElementById('hud-compass-deg');
    if (compDir && compDeg) {
      const deg = ((Math.round((me.yaw || 0) * (180 / Math.PI)) % 360) + 360) % 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      compDir.textContent = dirs[Math.round(deg / 45) % 8];
      compDeg.textContent = `${deg}°`;
    }

    // Live Tactical Director Guidance + Distance/Bearing
    this.updateTacticalDirector(game, snap, me);

    // minimap (throttled: it is the most expensive HUD element)
    if (doMinimap) this.drawMinimap(game, snap, me);
  }

  updateTacticalDirector(game, snap, me) {
    const tagEl = document.getElementById('director-tag');
    const txtEl = document.getElementById('director-text');
    const distEl = document.getElementById('director-dist');
    if (!tagEl || !txtEl || !distEl) return;

    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const target = game.interactTargetId;
    const hpFrac = me.hp / Math.max(1, me.maxHp);

    // Find nearest primary objective coordinate for live distance + bearing
    let navPt = null;
    let navLabel = 'OBJECTIVE';
    let bestD = Infinity;
    for (const py of snap.pylons || []) {
      if (!py.alive) continue;
      const d = Math.hypot(py.x - me.x, py.z - me.z);
      if (d < bestD) { bestD = d; navPt = py; navLabel = 'Null Relay Pylon'; }
    }
    if (!navPt && snap.boss && snap.boss.hp > 0) {
      bestD = Math.hypot(snap.boss.x - me.x, snap.boss.z - me.z);
      navPt = snap.boss;
      navLabel = snap.boss.name || 'Boss Guardian';
    }
    if (!navPt && snap.enemies?.length) {
      for (const e of snap.enemies) {
        if (e.hp <= 0) continue;
        const d = Math.hypot(e.x - me.x, e.z - me.z);
        if (d < bestD) { bestD = d; navPt = e; navLabel = 'Hostile'; }
      }
    }
    if (!navPt && snap.safeZone) {
      bestD = Math.hypot(snap.safeZone.x - me.x, snap.safeZone.z - me.z);
      navPt = snap.safeZone;
      navLabel = 'Safe Zone Center';
    }

    let bearingStr = '--';
    if (navPt && Number.isFinite(bestD)) {
      const deg = ((Math.round((Math.atan2(navPt.x - me.x, navPt.z - me.z) * 180) / Math.PI) % 360) + 360) % 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      bearingStr = `${Math.round(bestD)}m ${dirs[Math.round(deg / 45) % 8]}`;
    }
    distEl.textContent = bearingStr;

    let tag = 'TACTICAL GUIDE';
    let msg = '';
    if (me.state === 'downed') {
      tag = 'DOWNED';
      msg = 'You are downed. Wait for a squadmate to revive you or respawn if lives remain.';
    } else if (!isTouch && !this.app.input?.pointerLocked && (snap.t || 0) < 12000) {
      tag = 'STEP 1 · AIM';
      msg = 'Click anywhere on the arena to lock mouse aim. Move with WASD, Sprint with Shift, press H for all controls.';
    } else if (target) {
      tag = 'INTERACT [E]';
      msg = target.type === 'pylon'
        ? 'In range of Null Relay Pylon! Press [E] to sever the link or Left-Click to strike.'
        : target.type === 'loot'
          ? `Supply crate in range (${target.name}). Press [E] to equip upgrade.`
          : `Ally ${target.name} is downed! Press [E] to revive.`;
    } else if (snap.safeZone && Math.hypot(me.x - snap.safeZone.x, me.z - snap.safeZone.z) > snap.safeZone.radius - 3) {
      tag = 'STORM ALERT';
      msg = isTouch
        ? 'Outside Safe Ring! Drag Left Stick toward the Safe Zone center before storm damage hits.'
        : 'Outside Safe Ring! Hold [Shift] + [WASD] toward Safe Zone center immediately.';
    } else if (hpFrac < 0.35) {
      tag = 'LOW HEALTH';
      msg = isTouch
        ? 'Health critical! Tap [DGE] to dodge and [COV] to deploy Cover Wall.'
        : 'Health critical! Double-tap [Space] to dodge, press [G] for Aegis Cover Wall, or [C] to block.';
    } else if (me.ultimate >= 100) {
      tag = 'ULTIMATE READY';
      msg = isTouch
        ? 'Ultimate at 100%! Tap [R] on the right pad to unleash your signature Ultimate.'
        : 'Ultimate at 100%! Press [R] to unleash your hero Ultimate.';
    } else if (snap.boss && snap.boss.hp > 0) {
      tag = 'BOSS ENCOUNTER';
      msg = isTouch
        ? `Target ${snap.boss.name || 'Guardian'}! Tap ATK/HVY + skills (Q/E/F) and dodge slams.`
        : `Target ${snap.boss.name || 'Guardian'}! Press [Tab] to lock camera, Left/Right Click to strike, Double-Space to dodge.`;
    } else if (game.missionId === 'forbidden_realm') {
      tag = 'FORBIDDEN REALM';
      msg = 'Follow the glowing stage prompts on the left. Walk up to Relic Obelisks and press [E] to decode Cipher Seals.';
    } else if (game.missionId === 'survival_trial' || game.missionId === 'training') {
      tag = 'TRAINING TRIAL';
      msg = isTouch
        ? 'Test movement, ATK/HVY combos, and abilities (Q/E/F/COV/R) against live hostiles.'
        : 'Practice [WASD] movement, [Click] aim & strikes, [Q/E/F/G] skills, [R] Ult, and [Tab] target lock.';
    } else if ((snap.pylons || []).some((p) => p.alive)) {
      const done = snap.pylons.filter((p) => !p.alive).length;
      tag = `PYLONS (${done}/${snap.pylons.length})`;
      msg = isTouch
        ? `Follow glowing floor rails & cyan beam to ${navLabel} (${bearingStr}). Tap ATK or [E] up close.`
        : `Follow floor conduits & cyan beacon to ${navLabel} (${bearingStr}). Left-Click or press [E] up close to destroy.`;
    } else if (snap.enemiesRemaining > 0) {
      tag = 'HOSTILES ACTIVE';
      msg = isTouch
        ? `${snap.enemiesRemaining} hostiles left. Aim right side & tap ATK/HVY or skills (Q/E/F).`
        : `${snap.enemiesRemaining} hostiles active. Follow ${bearingStr} (${navLabel}) · Left-Click attack, [Q/E/F] skills, [Tab] lock-on.`;
    } else {
      tag = 'SECTOR SECURED';
      msg = 'Hold position and prepare for next wave or extraction!';
    }

    if (this.hudCache.dirKey !== `${tag}|${msg}`) {
      this.hudCache.dirKey = `${tag}|${msg}`;
      tagEl.textContent = tag;
      txtEl.textContent = msg;
    }
  }

  /* ------------------------------ minimap ------------------------------ */

  drawMinimap(game, snap, me) {
    const canvas = document.getElementById('minimap-canvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const half = (snap.arenaHalf || 46) + 2;
    const worldWidth = half * 2;
    const scale = W / worldWidth;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(8, 11, 18, 0.92)';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(184, 194, 206, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath(); ctx.moveTo(i * W / 4, 0); ctx.lineTo(i * W / 4, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * H / 4); ctx.lineTo(W, i * H / 4); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(217, 173, 85, 0.22)';
    for (const f of [0.18, 0.34, 0.48]) {
      ctx.beginPath(); ctx.arc(W / 2, H / 2, W * f, 0, Math.PI * 2); ctx.stroke();
    }
    const tx = (x) => (x + half) * scale;
    const tz = (z) => (z + half) * scale;

    if (half > 60) {
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      for (const dz of DISTRICT_ZONES) {
        if (dz.id === 'citadel_core') continue;
        ctx.strokeStyle = 'rgba(56,189,248,0.22)';
        ctx.beginPath(); ctx.arc(tx(dz.x), tz(dz.z), dz.radius * scale, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(231,196,109,0.75)';
        ctx.fillText(dz.name.split(' ')[0].toUpperCase(), tx(dz.x), tz(dz.z) + 3);
      }
    }

    // safe zone ring & loot crates (Battle Royale)
    if (snap.safeZone) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tx(snap.safeZone.x), tz(snap.safeZone.z), snap.safeZone.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,229,255,0.6)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(tx(snap.safeZone.x), tz(snap.safeZone.z), snap.safeZone.targetRadius * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const l of snap.loot || []) {
      ctx.fillStyle = l.isAirdrop ? '#f5c451' : '#10b981';
      ctx.fillRect(tx(l.x) - 3, tz(l.z) - 3, 6, 6);
    }

    // pylons
    for (const py of snap.pylons) {
      ctx.fillStyle = py.alive ? '#ff4d6d' : '#333';
      ctx.beginPath(); ctx.arc(tx(py.x), tz(py.z), 5, 0, Math.PI * 2); ctx.fill();
    }
    // enemies
    for (const e of snap.enemies) {
      ctx.fillStyle = e.stealthed ? 'rgba(200,200,200,0.3)' : '#A52D42';
      ctx.beginPath(); ctx.arc(tx(e.x), tz(e.z), 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#FF6B4A'; ctx.lineWidth = 1; ctx.stroke();
    }
    // boss
    if (snap.boss) {
      ctx.fillStyle = '#D6455D';
      ctx.beginPath(); ctx.arc(tx(snap.boss.x), tz(snap.boss.z), 7, 0, Math.PI * 2); ctx.fill();
    }
    // team
    for (const p of snap.players) {
      const isMe = String(p.id) === String(game.myId);
      const px = tx(p.x), pz = tz(p.z);
      ctx.fillStyle = isMe ? '#28D7FF' : '#34D399';
      if (isMe) {
        const ang = -(p.yaw || 0);
        ctx.save();
        ctx.translate(px, pz);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 7); ctx.lineTo(-5, -5); ctx.lineTo(5, -5); ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath(); ctx.arc(px, pz, 4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(px, pz);
        ctx.lineTo(px + Math.sin(p.yaw) * 9, pz + Math.cos(p.yaw) * 9); ctx.stroke();
      }
    }
  }

  /* ------------------------------ results ------------------------------ */

  showResults(payload, profile) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    document.getElementById('screen-results').classList.add('active');
    document.getElementById('hud').classList.remove('active');
    const win = payload.result === 'victory';
    const title = document.getElementById('result-title');
    title.textContent = win ? 'VICTORY' : payload.result === 'defeat' ? 'DEFEAT' : 'MISSION ENDED';
    title.className = 'r-title ' + (win ? 'win' : 'lose');
    document.getElementById('result-sub').textContent = `${MISSIONS[payload.missionId]?.name || payload.missionId} · ${Math.round(payload.durationMs / 1000)}s · Squad of ${payload.squadSize}`;

    const me = payload.results.find((r) => String(r.playerId) === String(profile?.userId)) || payload.results[0];
    this.app.profile = this.app.profile; // keep
    const gradeEl = document.getElementById('result-grade');
    if (gradeEl) {
      const score = (me?.kills || 0) * 120 + (me?.damageDealt || 0) * 0.25 + (win ? 5000 : 1000) - (me?.deaths || 0) * 400;
      const grade = !win ? 'SECTOR FALLBACK' : score >= 9000 ? 'RATING SSS · APEX CLEAR' : score >= 6500 ? 'RATING SS · ELITE CLEAR' : 'RATING S · SECTOR CLEAR';
      gradeEl.textContent = grade;
    }
    document.getElementById('results-stats').innerHTML = me ? `
      <div class="result-stat"><div class="v">${me.kills}</div><div class="k">Eliminations</div></div>
      <div class="result-stat"><div class="v">${me.damageDealt.toLocaleString()}</div><div class="k">Damage Dealt</div></div>
      <div class="result-stat"><div class="v">${me.bossDamage.toLocaleString()}</div><div class="k">Titan Damage</div></div>
      <div class="result-stat"><div class="v">${me.deaths}</div><div class="k">Deaths</div></div>
    ` : '';
    const lootRow = document.getElementById('result-loot-row');
    if (lootRow && me) {
      const mDef = MISSIONS[payload.missionId];
      const crEarned = win ? (mDef?.rewards?.credits || 260) : Math.round((mDef?.rewards?.credits || 200) * 0.25);
      lootRow.innerHTML = `
        <div class="loot-card" style="border-top-color:var(--rarity-legendary)">
          <div class="lc-tier">LEGENDARY</div>
          <div class="lc-name">Combat XP</div>
          <div class="lc-val">+${(me.xpEarned || 0).toLocaleString()} XP</div>
        </div>
        <div class="loot-card" style="border-top-color:var(--rarity-rare)">
          <div class="lc-tier">RARE</div>
          <div class="lc-name">Sector Credits</div>
          <div class="lc-val">+${crEarned.toLocaleString()} CR</div>
        </div>
        <div class="loot-card" style="border-top-color:var(--rarity-epic)">
          <div class="lc-tier">TACTICAL</div>
          <div class="lc-name">Squad Revives</div>
          <div class="lc-val">${me.revives || 0} Assisted</div>
        </div>`;
    }

    // XP bar from progression
    const prog = me?.progression;
    if (prog) {
      document.getElementById('xp-label').textContent = `Account XP · Level ${prog.level}${prog.levelUps ? ` (+${prog.levelUps} level${prog.levelUps > 1 ? 's' : ''})` : ''}`;
      document.getElementById('xp-val').textContent = `${prog.xp.toLocaleString()} / ${prog.xpToNext.toLocaleString()} · +${prog.xpGain} earned`;
      setTimeout(() => { document.getElementById('xp-fill').style.width = Math.min(100, (prog.xp / prog.xpToNext) * 100) + '%'; }, 100);
    } else {
      document.getElementById('xp-label').textContent = 'Account XP';
      document.getElementById('xp-val').textContent = '-';
      document.getElementById('xp-fill').style.width = '0%';
    }

    // Team breakdown
    const teamEl = document.getElementById('result-team');
    if (payload.results.length > 1) {
      teamEl.innerHTML = `<div class="label mb-16">Squad Breakdown</div><table class="table"><thead><tr><th>Hero</th><th>Eliminations</th><th>Damage</th><th>Revives</th><th>XP</th></tr></thead><tbody>${payload.results.map((r) => `
        <tr><td>${esc(r.username)}</td><td>${r.kills}</td><td>${r.damageDealt.toLocaleString()}</td><td>${r.revives}</td><td class="text-amber">+${r.xpEarned}</td></tr>`).join('')}</tbody></table>`;
    } else teamEl.innerHTML = '';

    // achievements
    const achEl = document.getElementById('result-achievements');
    const newAch = me?.achievements?.filter((a) => PROGRESSION.achievements[a]) || [];
    if (newAch.length) {
      achEl.innerHTML = `<div class="label mb-16">Achievements Unlocked</div>` + newAch.map((a) => `
        <div class="chip good" style="margin:0 6px 6px 0">${PROGRESSION.achievements[a].name}</div>`).join('');
    } else achEl.innerHTML = '';

    // Audio sting
    if (win) this.app.audio.victory(); else this.app.audio.defeat();
  }

  syncHud(snap, game) {
    // Solo missions show a lives pill next to the squad panel.
    const pill = document.getElementById('lives-pill');
    if (!pill) return;
    const solo = snap && snap.players && snap.players.length === 1;
    const lives = snap?.lives;
    if (!solo || typeof lives !== 'number') { pill.classList.remove('active'); return; }
    pill.classList.add('active');
    pill.textContent = `LIVES ${lives}`;
    pill.classList.toggle('critical', lives <= 1);
  }
}

export default UI;
