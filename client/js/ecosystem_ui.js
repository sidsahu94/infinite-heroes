/**
 * INFINITE HEROES: Ecosystem UI Controllers
 * ------------------------------------------
 * Powers the expanded universe views matching the reference design:
 *  - Command Daily Missions + Featured Mode Cards
 *  - Hero Suit Customizer Lab + Local Palette Sampler (zero biometric upload)
 *  - Weapon Loadout, Armory, Crafting Station & Credit Store
 *  - Battle Pass (Season 01: Forbidden Realms)
 *  - Social Hub (Friends, Direct Chat, Guilds, Intelligence Quizzes, Block/Report)
 *  - Hero Headquarters Personal Sanctuary (3D Hologram Showcase)
 *  - Creator Studio (Sandboxed Map & Logic Node Builder + Real Room Playtest)
 *  - Account Lifecycle, Support Tickets & Staff Admin Portal
 */

import * as THREE from '../vendor/three/three.module.js';
import { HEROES, HERO_LIST, ARENA_BIOMES, MISSIONS } from '../../shared/content.js';
import {
  HELMET_STYLES, BACK_STYLES, MATERIAL_FINISHES, RARITY_COLORS,
  sanitizeCustomization, numToHex,
} from '../../shared/customization.js';
import {
  CREATOR_PALETTE, CREATOR_BIOMES, CREATOR_ACTIONS, validateCustomMap,
} from '../../shared/creator.js';
import { buildHero, buildWeapon3D } from './models.js';
import { esc } from './components.js';

export class EcosystemUI {
  constructor(app, ui) {
    this.app = app;
    this.ui = ui;
    this.selectedBiome = 'neo_metropolis';
    this.activeSocialTab = 'friends';
    this.activeChatFriendId = null;
    this.creatorState = {
      id: null,
      title: 'Forbidden Trial v1',
      biome: 'forbidden_ruins',
      description: 'Custom puzzle & combat trial.',
      selectedTool: 'kinetic_platform',
      objects: [
        { id: 'plat_1', type: 'kinetic_platform', x: 0, y: 0, z: 0, rotY: 0 },
        { id: 'plate_1', type: 'pressure_plate', x: -8, y: 0, z: 4, rotY: 0 },
        { id: 'gate_1', type: 'laser_grid', x: 0, y: 0, z: -10, rotY: 0 },
        { id: 'ob_1', type: 'cipher_obelisk', x: 8, y: 0, z: -4, rotY: 0 },
        { id: 'rew_1', type: 'reward_spawner', x: 0, y: 0, z: -16, rotY: 0 },
      ],
      links: [
        { triggerId: 'plate_1', delaySec: 1.5, targetId: 'gate_1', action: 'deactivate_laser' },
        { triggerId: 'ob_1', delaySec: 0, targetId: 'rew_1', action: 'spawn_reward' },
      ],
    };
    this.hqRenderer = null;
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 1. HOME DAILY MISSIONS & FEATURED MODES                           */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderDailyMissions() {
    const host = document.getElementById('home-daily-missions');
    if (!host || !this.app.net.token) return;
    try {
      const [data, runtime, mailRes] = await Promise.all([
        this.app.net.api('/api/missions/daily'),
        this.app.net.api('/api/config/runtime').catch(() => null),
        this.app.net.api('/api/mail').catch(() => ({ messages: [] })),
      ]);
      const banner = document.getElementById('live-ops-banner');
      if (banner && runtime?.announcements?.length) {
        const a = runtime.announcements[0];
        banner.style.display = 'block';
        banner.innerHTML = `<div class="panel panel-pad" style="border-color:${a.severity === 'critical' ? 'var(--danger)' : 'var(--gold)'};padding:10px 14px">
          <div class="flex between items-center"><strong style="font-size:13px">${esc(a.title)}</strong><span class="chip">${esc(a.severity.toUpperCase())}</span></div>
          <div class="text-faint" style="font-size:12px;margin-top:3px">${esc(a.body)}</div>
        </div>`;
      } else if (banner) {
        banner.style.display = 'none';
      }
      const mailHost = document.getElementById('home-mailbox');
      if (mailHost) {
        const msgs = mailRes?.messages || [];
        mailHost.innerHTML = msgs.length ? msgs.slice(0, 4).map((m) => `
          <div class="stat-row">
            <div>
              <div style="font-size:12px;font-weight:600">${esc(m.title)}</div>
              <div class="text-faint" style="font-size:11px">${esc(m.body)}${m.reward_credits ? ` · +${m.reward_credits} CR` : ''}${m.reward_tokens ? ` · +${m.reward_tokens} TKN` : ''}</div>
            </div>
            ${m.claimed_at ? '<span class="chip good">Claimed</span>' : `<button type="button" class="btn primary sm" data-claim-mail="${m.id}">Claim</button>`}
          </div>`).join('') : '<div class="text-faint" style="font-size:12px">No unread dispatches.</div>';
        mailHost.querySelectorAll('[data-claim-mail]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              const res = await this.app.net.api(`/api/mail/${btn.dataset.claimMail}/claim`, { method: 'POST' });
              this.app.profile = res.profile;
              this.ui.renderProfile(res.profile);
              this.ui.toast(`Claimed reward mail (+${res.credits || 0} CR, +${res.tokens || 0} TKN)`, 'good');
              this.renderDailyMissions();
            } catch (e) { this.ui.toast(e.message, 'error'); }
          });
        });
      }
      host.innerHTML = data.missions.map((m) => {
        const pct = Math.round((m.progress / m.target) * 100);
        return `
          <div class="home-daily-row">
            <div class="flex between items-center">
              <span class="dm-title">${m.title}</span>
              <span class="mono" style="font-size:11px;color:var(--ion)">[${m.progress}/${m.target}]</span>
            </div>
            <div class="dm-track"><i style="width:${pct}%"></i></div>
            <div class="flex between items-center mt-8">
              <span class="text-faint" style="font-size:10px">+${m.rewardXp} XP · +${m.rewardCredits} CR</span>
              ${m.claimed
                ? '<span class="chip good">Claimed</span>'
                : m.complete
                  ? `<button type="button" class="btn primary sm" data-claim-daily="${m.id}">Claim</button>`
                  : '<span class="text-faint" style="font-size:10px">In progress</span>'}
            </div>
          </div>`;
      }).join('');
      host.querySelectorAll('[data-claim-daily]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await this.app.net.api('/api/missions/daily/claim', {
              method: 'POST',
              body: JSON.stringify({ missionKey: btn.dataset.claimDaily }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast(`Daily mission claimed (+${res.rewardCredits} CR)`, 'good');
            this.renderDailyMissions();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });
    } catch {
      host.innerHTML = '<div class="text-faint" style="font-size:12px">Daily missions unavailable offline.</div>';
    }
  }

  biomeArtSvg(id) {
    const vistas = {
      neo_metropolis: `<svg viewBox="0 0 80 48" aria-hidden="true"><rect width="80" height="48" fill="#080B12"/><rect x="8" y="16" width="12" height="32" fill="#101827" stroke="#28D7FF" stroke-width="0.8"/><rect x="24" y="8" width="14" height="40" fill="#191E28" stroke="#D9AD55" stroke-width="0.8"/><rect x="42" y="18" width="11" height="30" fill="#101827" stroke="#28D7FF" stroke-width="0.8"/><rect x="57" y="12" width="15" height="36" fill="#191E28" stroke="#303945" stroke-width="0.8"/><line x1="0" y1="43" x2="80" y2="43" stroke="#28D7FF" stroke-width="1"/></svg>`,
      forbidden_vault: `<svg viewBox="0 0 80 48" aria-hidden="true"><rect width="80" height="48" fill="#080B12"/><polygon points="14,44 22,12 30,44" fill="#191E28" stroke="#D9AD55" stroke-width="0.9"/><polygon points="50,44 58,12 66,44" fill="#191E28" stroke="#D9AD55" stroke-width="0.9"/><circle cx="40" cy="24" r="10" fill="none" stroke="#9278C8" stroke-width="1.2"/><polygon points="40,17 44,24 40,31 36,24" fill="#D9AD55"/></svg>`,
      arctic_citadel: `<svg viewBox="0 0 80 48" aria-hidden="true"><rect width="80" height="48" fill="#080B12"/><polygon points="4,46 18,16 32,46" fill="#101827" stroke="#28D7FF" stroke-width="0.9"/><polygon points="26,46 42,8 58,46" fill="#191E28" stroke="#E8E9E6" stroke-width="0.9"/><polygon points="48,46 62,18 76,46" fill="#101827" stroke="#28D7FF" stroke-width="0.9"/><line x1="0" y1="46" x2="80" y2="46" stroke="#B8C2CE" stroke-width="1"/></svg>`,
      astral_ring: `<svg viewBox="0 0 80 48" aria-hidden="true"><rect width="80" height="48" fill="#050505"/><ellipse cx="40" cy="26" rx="30" ry="10" fill="none" stroke="#9278C8" stroke-width="1.2"/><ellipse cx="40" cy="26" rx="18" ry="6" fill="none" stroke="#28D7FF" stroke-width="1"/><circle cx="40" cy="24" r="6" fill="#101827" stroke="#D9AD55" stroke-width="1.2"/></svg>`,
      harbor_docks: `<svg viewBox="0 0 80 48" aria-hidden="true"><rect width="80" height="48" fill="#080B12"/><polyline points="12,38 12,12 34,12" fill="none" stroke="#F5A623" stroke-width="1.2"/><rect x="44" y="20" width="24" height="16" fill="#191E28" stroke="#303945" stroke-width="0.9"/><path d="M0 40 Q20 36 40 40 T80 40" fill="none" stroke="#28D7FF" stroke-width="1.1"/></svg>`,
    };
    return vistas[id] || vistas.neo_metropolis;
  }

  renderBiomeSelector() {
    const host = document.getElementById('biome-selector');
    if (!host) return;
    host.innerHTML = Object.values(ARENA_BIOMES).map((b) => `
      <button type="button" class="biome-pill ${this.selectedBiome === b.id ? 'active' : ''}" data-biome="${b.id}">
        <div class="biome-vista">${this.biomeArtSvg(b.id)}</div>
        <div class="biome-meta">
          <span class="bp-name">${b.name}</span>
          <span class="bp-sub">${b.subtitle}</span>
        </div>
      </button>
    `).join('');
    host.querySelectorAll('[data-biome]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedBiome = btn.dataset.biome;
        this.app.audio.uiClick();
        this.renderBiomeSelector();
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 2. HERO SUIT CUSTOMIZER LAB                                       */
  /* ══════════════════════════════════════════════════════════════════ */

  renderCustomizer() {
    const host = document.getElementById('hero-customizer-panel');
    if (!host || !this.app.profile) return;
    const hero = HEROES[this.app.selectedHero] || HEROES.vector_warden;
    const saved = this.app.profile.customizations?.[hero.id] || {};
    const cfg = sanitizeCustomization(hero, saved);

    const heroCosmetics = (this.app.profile.cosmetics || []).filter((c) => c.heroId === hero.id || c.heroId === 'any');
    const hp = this.app.profile.heroes.find((h) => h.heroId === hero.id);
    const equippedId = hp?.equippedCosmetic || '';

    host.innerHTML = `
      <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
        <div>
          <div class="label">Appearance & Suit Lab</div>
          <h3 class="h-display" style="font-size:20px;margin-top:2px">${hero.name} Customization</h3>
        </div>
        <button type="button" class="btn primary sm" id="save-custom-btn">Save Suit Config</button>
      </div>
      <div class="custom-grid">
        <div>
          <div class="field">
            <label for="cust-skin">Equipped Skin</label>
            <select id="cust-skin" class="ui-select">
              <option value="">Default Hero Colors</option>
              ${heroCosmetics.map((c) => `<option value="${c.id}" ${equippedId === c.id ? 'selected' : ''}>${c.name} (${c.rarity})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="cust-helmet">Helmet / Visor Profile</label>
            <select id="cust-helmet" class="ui-select">
              ${HELMET_STYLES.map((s) => `<option value="${s}" ${cfg.helmetStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="cust-back">Back Module (Cape / Wings / Thrusters)</label>
            <select id="cust-back" class="ui-select">
              ${BACK_STYLES.map((s) => `<option value="${s}" ${cfg.backStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="cust-finish">Armor Material Finish</label>
            <select id="cust-finish" class="ui-select">
              ${Object.values(MATERIAL_FINISHES).map((f) => `<option value="${f.id}" ${cfg.materialFinish === f.id ? 'selected' : ''}>${f.name}</option>`).join('')}
            </select>
          </div>
        </div>
        <div>
          <div class="field">
            <label for="cust-scale">Suit Scale (${cfg.armorScale}x)</label>
            <input id="cust-scale" type="range" min="0.88" max="1.18" step="0.02" value="${cfg.armorScale}" />
          </div>
          <div class="color-row">
            <label>Primary <input type="color" id="cust-c1" value="${numToHex(cfg.primaryColor)}" /></label>
            <label>Secondary <input type="color" id="cust-c2" value="${numToHex(cfg.secondaryColor)}" /></label>
            <label>Accent <input type="color" id="cust-c3" value="${numToHex(cfg.accentColor)}" /></label>
            <label>Glow <input type="color" id="cust-c4" value="${numToHex(cfg.glowColor)}" /></label>
          </div>
          <div class="mt-16 panel-pad" style="border:1px solid var(--edge);border-radius:3px;background:rgba(95,201,255,0.03)">
            <div class="label">Local Suit Palette Sampler (Privacy-Safe)</div>
            <p style="font-size:11px;color:var(--text-dim);margin:6px 0 10px">Sample suit armor colors locally from an image file on your device. No photo is ever uploaded or stored.</p>
            <input type="file" id="palette-file" accept="image/*" style="font-size:11px;color:var(--text-dim)" />
          </div>
        </div>
      </div>
    `;

    document.getElementById('cust-skin')?.addEventListener('change', async (e) => {
      try {
        const res = await this.app.net.api('/api/heroes/cosmetic', {
          method: 'POST',
          body: JSON.stringify({ heroId: hero.id, cosmeticId: e.target.value || null }),
        });
        this.app.profile = res.profile;
        this.ui.refreshShowcase();
        this.ui.toast('Cosmetic skin equipped', 'good');
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });

    document.getElementById('palette-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        try {
          const cv = document.createElement('canvas');
          cv.width = 16; cv.height = 16;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0, 16, 16);
          const d = ctx.getImageData(0, 0, 16, 16).data;
          const hexAt = (px, py) => {
            const i = (py * 16 + px) * 4;
            return '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
          };
          document.getElementById('cust-c1').value = hexAt(4, 6);
          document.getElementById('cust-c2').value = hexAt(10, 10);
          document.getElementById('cust-c3').value = hexAt(8, 3);
          this.ui.toast('Sampled local palette into suit colors (image stayed on device)', 'good');
        } finally { URL.revokeObjectURL(url); }
      };
      img.src = url;
    });

    document.getElementById('save-custom-btn')?.addEventListener('click', async () => {
      const config = {
        helmetStyle: document.getElementById('cust-helmet').value,
        backStyle: document.getElementById('cust-back').value,
        materialFinish: document.getElementById('cust-finish').value,
        armorScale: Number(document.getElementById('cust-scale').value),
        primaryColor: document.getElementById('cust-c1').value,
        secondaryColor: document.getElementById('cust-c2').value,
        accentColor: document.getElementById('cust-c3').value,
        glowColor: document.getElementById('cust-c4').value,
      };
      try {
        const res = await this.app.net.api('/api/heroes/customize', {
          method: 'POST',
          body: JSON.stringify({ heroId: hero.id, config }),
        });
        this.app.profile = res.profile;
        this.ui.refreshShowcase();
        this.ui.toast('Suit customization saved', 'good');
      } catch (err) { this.ui.toast(err.message, 'error'); }
    });
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 3. WEAPON LOADOUT, CRAFTING STATION & CREDIT STORE                */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderLoadoutView() {
    const host = document.getElementById('loadout-root');
    if (!host) return;
    if (!host.dataset.loaded) {
      host.innerHTML = '<div class="panel panel-pad"><div class="skeleton-line"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>';
    }
    try {
      const [armory, catalog, walletData, petsData] = await Promise.all([
        this.app.net.api('/api/armory'),
        this.app.net.api('/api/commerce/catalog').catch(() => ({ paymentMode: 'sandbox', products: [] })),
        this.app.net.api('/api/commerce/wallets').catch(() => ({ wallets: {}, transactions: [], ledger: [] })),
        this.app.net.api('/api/pets').catch(() => ({ pets: [], owned: [], equippedPet: 'aegis_spark' })),
      ]);
      this.app.net.api('/api/analytics/event', { method: 'POST', body: JSON.stringify({ eventName: 'store_visit', meta: { view: 'loadout' } }) }).catch(() => {});
      const heroId = this.app.selectedHero;
      const cur = armory.loadouts[heroId] || {};
      const byId = new Map(armory.weapons.map((w) => [w.id, w]));
      const eqPrimary = byId.get(cur.primary) || armory.weapons[0];

      host.dataset.loaded = '1';
      host.innerHTML = `
        <div class="armory-grid">
          <div class="panel panel-pad">
            <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
              <div><div class="label">Equipped Loadout</div><h3 class="h-display" style="font-size:22px">${HEROES[heroId]?.name}</h3></div>
              <div class="chip ion">${armory.credits.toLocaleString()} CR · ${armory.tokens} Tokens</div>
            </div>
            ${['primary', 'secondary', 'gadget', 'armor_mod'].map((slot) => {
              const item = byId.get(cur[slot]);
              const col = RARITY_COLORS[item?.rarity || 'common'];
              return `
                <div class="loadout-slot" style="border-color:${col}">
                  <div>
                    <div class="label">${slot.replace('_', ' ')}</div>
                    <div style="font-weight:600;font-size:14px">${item?.name || 'None'}</div>
                  </div>
                  <span class="chip" style="color:${col};border-color:${col}">${(item?.rarity || 'common').toUpperCase()}</span>
                </div>`;
            }).join('')}
          </div>

          <div class="panel panel-pad">
            <div class="flex between items-center">
              <div class="label flex items-center gap-8">Forge &amp; Upgrade · Weapon Telemetry <span class="telemetry-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></div>
              <span class="chip good">SYNC 100%</span>
            </div>
            <h3 class="h-display" style="font-size:24px;margin:6px 0 8px">${eqPrimary?.name}</h3>
            <div class="weapon-3d-stage" id="weapon-3d-stage">
              <canvas id="weapon-3d-canvas" aria-label="Interactive 3D weapon and equipment model"></canvas>
              <div class="w3d-hud-tl">SPECIMEN // ${esc((eqPrimary?.rarity || 'RARE').toUpperCase())}</div>
              <div class="w3d-hud-br">DRAG TO INSPECT · ${esc(String(eqPrimary?.range || '120m').toUpperCase())}</div>
            </div>
            <div class="stat-row"><span class="k">Base Damage</span><span class="v">${eqPrimary?.damage} <span class="text-good">(+12% Mastery Ready)</span></span></div>
            <div class="stat-row"><span class="k">Fire Rate</span><span class="v">${eqPrimary?.fireRate}</span></div>
            <div class="stat-row"><span class="k">Accuracy</span><span class="v">${eqPrimary?.accuracy}</span></div>
            <div class="stat-row"><span class="k">Effective Range</span><span class="v">${eqPrimary?.range}</span></div>
            <div class="stat-row"><span class="k">Crit Multiplier</span><span class="v">${eqPrimary?.critMul}</span></div>
            <div class="stat-bar mt-8"><i style="width:100%;background:var(--gold)"></i></div>
            <div class="flex gap-8 mt-16" style="flex-wrap:wrap">
              ${Object.entries(eqPrimary?.attachments || {}).map(([k, v]) => `<span class="chip">${k.toUpperCase()}: ${v}</span>`).join('')}
            </div>
          </div>
        </div>

        <div class="grid-2 mt-24">
          <div class="panel panel-pad">
            <div class="label mb-16">Armory Inventory (Click to Equip)</div>
            <div class="armory-items">
              ${armory.weapons.map((w) => {
                const isEquipped = Object.values(cur).includes(w.id);
                const col = RARITY_COLORS[w.rarity] || '#5fc9ff';
                return `
                  <button type="button" class="armory-card ${isEquipped ? 'equipped' : ''}" data-equip-slot="${w.slot}" data-equip-id="${w.id}" ${w.owned ? '' : 'disabled'}>
                    <div class="flex between items-center"><span class="label" style="color:${col}">${w.rarity}</span><span class="mono" style="font-size:10px">${w.slot}</span></div>
                    <div style="font-weight:600;margin:4px 0">${w.name}</div>
                    <div class="text-faint" style="font-size:11px">${w.owned ? (isEquipped ? 'EQUIPPED' : 'Click to equip') : 'Craft or unlock'}</div>
                  </button>`;
              }).join('')}
            </div>
          </div>

          <div class="panel panel-pad">
            <div class="label mb-16">Crafting Station & Credit Store</div>
            ${armory.recipes.map((r) => {
              const owned = armory.ownedItems.includes(r.itemId);
              return `
                <div class="stat-row">
                  <div><div style="font-weight:600">${r.name}</div><div class="text-faint" style="font-size:11px">${r.creditsCost} CR · ${r.tokensCost} Tokens</div></div>
                  ${owned ? '<span class="chip good">Owned</span>' : `<button type="button" class="btn primary sm" data-craft="${r.id}">Craft</button>`}
                </div>`;
            }).join('')}
            <div class="divider"></div>
            <div class="label mb-16">Cosmetic Credit Store (Zero Pay-to-Win)</div>
            <div style="max-height:220px;overflow-y:auto">
              ${armory.store.map((s) => `
                <div class="stat-row">
                  <div><div style="font-weight:600">${s.name}</div><div class="text-faint" style="font-size:11px">${s.kind} · ${s.rarity} · ${s.priceCredits} CR</div></div>
                  ${s.owned ? '<span class="chip good">Owned</span>' : `<button type="button" class="btn sm" data-buy="${s.id}">Acquire</button>`}
                </div>`).join('')}
            </div>
          </div>
        </div>

        <div class="grid-2 mt-24">
          <div class="panel panel-pad">
            <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
              <div>
                <div class="label">Digital Catalog (${(catalog.paymentMode || 'sandbox').toUpperCase()} MODE · NO REAL CHARGES)</div>
                <div class="text-faint" style="font-size:11px">Cosmetic-only SKUs · Zero pay-to-win stats · Idempotent receipt verification</div>
              </div>
              <span class="chip ion">₹0 Local Sandbox</span>
            </div>
            ${(catalog.products || []).map((p) => {
              const inr = p.prices?.find((x) => x.currency === 'INR');
              const priceLabel = inr ? `₹${(inr.amountMinor / 100).toFixed(0)} (Sandbox)` : 'Sandbox';
              return `
                <div class="stat-row">
                  <div>
                    <div style="font-weight:600">${p.name}</div>
                    <div class="text-faint" style="font-size:11px">${p.kind} · ${priceLabel} · Zero competitive boost</div>
                  </div>
                  ${p.owned
                    ? '<span class="chip good">Entitled</span>'
                    : `<button type="button" class="btn sm primary" data-sbx-buy="${p.sku}">Sandbox Test</button>`}
                </div>`;
            }).join('')}
          </div>

          <div class="panel panel-pad">
            <div class="label mb-16">Isolated Currency Wallets &amp; Sandbox Receipts</div>
            <div class="stat-row"><span class="k">Gameplay Credits (Earned)</span><span class="v">${(walletData.wallets?.gameplay_credits ?? armory.credits).toLocaleString()} CR</span></div>
            <div class="stat-row"><span class="k">Premium Shards (Cosmetic)</span><span class="v">${walletData.wallets?.premium_shards ?? 0}</span></div>
            <div class="stat-row"><span class="k">Event Tokens</span><span class="v">${armory.tokens}</span></div>
            <div class="stat-row"><span class="k">Creator Ledger (Deferred Legal)</span><span class="v">${walletData.wallets?.creator_earnings ?? 0}</span></div>
            <div class="divider"></div>
            <div class="label mb-16">Recent Transactions</div>
            <div style="max-height:140px;overflow-y:auto">
              ${(walletData.transactions || []).length ? walletData.transactions.map((t) => `
                <div class="stat-row">
                  <div>
                    <div style="font-size:12px;font-weight:600">${esc(t.productName)}</div>
                    <div class="text-faint" style="font-size:10px">${esc(t.tx_uuid.slice(0, 14))} · ${esc(t.status.toUpperCase())}</div>
                  </div>
                  ${t.status === 'verified'
                    ? `<button type="button" class="btn ghost sm" data-sbx-refund="${esc(t.tx_uuid)}">Refund</button>`
                    : `<span class="chip">${esc(t.status)}</span>`}
                </div>`).join('') : '<div class="text-faint" style="font-size:12px">No sandbox transactions yet.</div>'}
            </div>
          </div>
        </div>

        <div class="grid-2 mt-24">
          <div class="panel panel-pad">
            <div class="label mb-16">Companion Drones (Cosmetic Scouts)</div>
            ${(petsData.pets || []).map((pt) => {
              const owned = (petsData.owned || []).includes(pt.id) || pt.priceCredits === 0;
              const eq = petsData.equippedPet === pt.id;
              return `
                <div class="stat-row">
                  <div>
                    <div style="font-weight:600">${esc(pt.name)}</div>
                    <div class="text-faint" style="font-size:11px">${esc(pt.role)} · ${pt.priceCredits ? pt.priceCredits + ' CR' : 'Starter'}</div>
                  </div>
                  ${eq
                    ? '<span class="chip good">Deployed</span>'
                    : `<button type="button" class="btn sm ${owned ? 'primary' : ''}" data-equip-pet="${esc(pt.id)}">${owned ? 'Deploy' : `Acquire (${pt.priceCredits} CR)`}</button>`}
                </div>`;
            }).join('')}
          </div>
          <div class="panel panel-pad">
            <div class="label mb-16">Redeem Promotional Supply Code</div>
            <p class="text-faint" style="font-size:12px;margin-bottom:12px">Enter an official event or launch code (e.g. HEROES2026, CYBERDRONE) to claim server-verified rewards.</p>
            <div class="flex gap-8">
              <input id="redeem-code-input" type="text" class="ui-input" placeholder="Enter code…" maxlength="24" style="text-transform:uppercase" />
              <button type="button" class="btn primary sm" id="redeem-code-btn">Redeem</button>
            </div>
          </div>
        </div>
      `;
      this.#mountWeapon3D(eqPrimary?.id, RARITY_COLORS[eqPrimary?.rarity] || '#28D7FF');

      host.querySelectorAll('[data-sbx-buy]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idem = `ui_${btn.dataset.sbxBuy}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          try {
            const res = await this.app.net.api('/api/commerce/checkout/sandbox', {
              method: 'POST',
              headers: { 'idempotency-key': idem },
              body: JSON.stringify({ sku: btn.dataset.sbxBuy, currency: 'INR', idempotencyKey: idem }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast(`Sandbox entitlement granted (receipt ${res.receipt?.provider_ref})`, 'good');
            this.renderLoadoutView();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });

      host.querySelectorAll('[data-sbx-refund]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await this.app.net.api('/api/commerce/refund', {
              method: 'POST',
              body: JSON.stringify({ txUuid: btn.dataset.sbxRefund, reason: 'user_sandbox_test' }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast('Sandbox transaction refunded & entitlement revoked', 'good');
            this.renderLoadoutView();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });

      host.querySelectorAll('[data-equip-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await this.app.net.api('/api/armory/loadout', {
              method: 'POST',
              body: JSON.stringify({ heroId, loadout: { [btn.dataset.equipSlot]: btn.dataset.equipId } }),
            });
            this.ui.toast('Loadout updated', 'good');
            this.renderLoadoutView();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });

      host.querySelectorAll('[data-craft]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await this.app.net.api('/api/armory/craft', {
              method: 'POST', body: JSON.stringify({ recipeId: btn.dataset.craft }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast(`Crafted ${res.name}`, 'good');
            this.renderLoadoutView();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });

      host.querySelectorAll('[data-buy]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await this.app.net.api('/api/store/buy', {
              method: 'POST', body: JSON.stringify({ itemId: btn.dataset.buy }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast(`Acquired ${res.name}`, 'good');
            this.renderLoadoutView();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });

      host.querySelectorAll('[data-equip-pet]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await this.app.net.api('/api/pets/equip', {
              method: 'POST', body: JSON.stringify({ petId: btn.dataset.equipPet }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast(`Companion drone deployed: ${res.pet?.name || btn.dataset.equipPet}`, 'good');
            this.renderLoadoutView();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });

      document.getElementById('redeem-code-btn')?.addEventListener('click', async () => {
        const code = document.getElementById('redeem-code-input')?.value?.trim();
        if (!code) return this.ui.toast('Enter a code first', 'warn');
        try {
          const res = await this.app.net.api('/api/commerce/redeem', {
            method: 'POST', body: JSON.stringify({ code }),
          });
          this.app.profile = res.profile;
          this.ui.renderProfile(res.profile);
          this.ui.toast(`Redeemed: ${res.description || res.code}`, 'good');
          this.renderLoadoutView();
        } catch (e) { this.ui.toast(e.message, 'error'); }
      });
    } catch (e) {
      host.dataset.loaded = '1';
      host.innerHTML = `<div class="empty-state"><p>${esc(e.message)}</p></div>`;
    }
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 4. BATTLE PASS (SEASON 01: FORBIDDEN REALMS)                      */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderBattlePass() {
    const host = document.getElementById('battlepass-root');
    if (!host) return;
    try {
      const bp = await this.app.net.api('/api/battlepass');
      const pct = Math.round((bp.tierXpProgress / bp.xpPerTier) * 100);
      host.dataset.loaded = '1';
      host.innerHTML = `
        <div class="panel panel-pad mb-16">
          <div class="flex between items-center" style="flex-wrap:wrap;gap:12px">
            <div>
              <div class="label">${bp.seasonName}</div>
              <h3 class="h-display" style="font-size:26px">Tier ${bp.currentTier} · ${bp.tierXpProgress} / ${bp.xpPerTier} BP XP</h3>
              <div class="dm-track" style="width:280px;max-width:100%"><i style="width:${pct}%"></i></div>
            </div>
            <div class="flex gap-8">
              ${bp.premiumUnlocked
                ? '<span class="chip good">Premium Pass Active</span>'
                : `<button type="button" class="btn primary" id="bp-unlock-prem">Unlock Premium (${bp.premiumPriceCredits} CR)</button>`}
              <button type="button" class="btn" id="bp-claim-all">Claim All Unlocked</button>
            </div>
          </div>
        </div>
        <div class="bp-track-grid">
          ${bp.tiers.map((t) => `
            <div class="bp-tier ${t.unlocked ? 'unlocked' : ''}">
              <div class="bp-num">TIER ${t.tier}</div>
              <div class="bp-slot">
                <div class="label">Free</div>
                <div class="bp-lbl">${t.free.label}</div>
                ${t.freeClaimed ? '<span class="chip good">Claimed</span>'
                  : t.unlocked ? `<button type="button" class="btn primary sm" data-bp-tier="${t.tier}" data-bp-track="free">Claim</button>`
                  : '<span class="text-faint" style="font-size:10px">Locked</span>'}
              </div>
              <div class="bp-slot prem">
                <div class="label" style="color:var(--amber)">Premium</div>
                <div class="bp-lbl">${t.premium.label}</div>
                ${t.premiumClaimed ? '<span class="chip good">Claimed</span>'
                  : (t.unlocked && bp.premiumUnlocked) ? `<button type="button" class="btn sm" style="border-color:var(--amber);color:var(--amber)" data-bp-tier="${t.tier}" data-bp-track="premium">Claim</button>`
                  : `<span class="text-faint" style="font-size:10px">${bp.premiumUnlocked ? 'Locked' : 'Pass Req.'}</span>`}
              </div>
            </div>`).join('')}
        </div>
      `;

      document.getElementById('bp-unlock-prem')?.addEventListener('click', async () => {
        try {
          const res = await this.app.net.api('/api/battlepass/unlock', { method: 'POST' });
          this.app.profile = res.profile;
          this.ui.renderProfile(res.profile);
          this.ui.toast('Premium Battle Pass unlocked!', 'good');
          this.renderBattlePass();
        } catch (e) { this.ui.toast(e.message, 'error'); }
      });

      document.getElementById('bp-claim-all')?.addEventListener('click', async () => {
        try {
          const res = await this.app.net.api('/api/battlepass/claim-all', { method: 'POST' });
          this.app.profile = res.profile;
          this.ui.renderProfile(res.profile);
          this.ui.toast(`Claimed ${res.claimedCount} Battle Pass reward(s)`, 'good');
          this.renderBattlePass();
        } catch (e) { this.ui.toast(e.message, 'error'); }
      });

      host.querySelectorAll('[data-bp-tier]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await this.app.net.api('/api/battlepass/claim', {
              method: 'POST',
              body: JSON.stringify({ tier: Number(btn.dataset.bpTier), track: btn.dataset.bpTrack }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            this.ui.toast(`Claimed ${res.reward.label}`, 'good');
            this.renderBattlePass();
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      });
    } catch (e) {
      host.dataset.loaded = '1';
      host.innerHTML = `<div class="empty-state"><p>${esc(e.message)}</p></div>`;
    }
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 5. SOCIAL HUB, FRIENDS, GUILDS, QUIZZES & SAFETY                  */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderSocialView() {
    const host = document.getElementById('social-root');
    if (!host) return;
    const tabs = ['friends', 'guilds', 'quizzes', 'safety'];
    host.innerHTML = `
      <div class="flex gap-8 mb-16" style="flex-wrap:wrap">
        ${tabs.map((t) => `<button type="button" class="btn sm ${this.activeSocialTab === t ? 'primary' : 'ghost'}" data-soc-tab="${t}">${t.toUpperCase()}</button>`).join('')}
      </div>
      <div id="social-tab-body"><div class="panel panel-pad"><div class="skeleton-line"></div><div class="skeleton-line short"></div></div></div>
    `;
    host.querySelectorAll('[data-soc-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this.activeSocialTab = b.dataset.socTab;
        this.renderSocialView();
      });
    });

    const body = document.getElementById('social-tab-body');
    try {
      if (this.activeSocialTab === 'friends') await this.#renderFriendsTab(body);
      else if (this.activeSocialTab === 'guilds') await this.#renderGuildsTab(body);
      else if (this.activeSocialTab === 'quizzes') await this.#renderQuizzesTab(body);
      else await this.#renderSafetyTab(body);
    } catch (e) {
      if (body) body.innerHTML = `<div class="panel panel-pad"><p class="text-faint">${esc(e.message || 'Unable to load social view.')}</p></div>`;
    }
  }

  async #renderFriendsTab(body) {
    const social = await this.app.net.api('/api/social');
    body.innerHTML = `
      <div class="grid-2">
        <div class="panel panel-pad">
          <div class="label mb-16">Add Friend by Callsign</div>
          <div class="flex gap-8 mb-16">
            <input id="friend-add-name" type="text" placeholder="Hero callsign…" class="ui-input" />
            <button type="button" class="btn primary sm" id="friend-add-btn">Send Request</button>
          </div>
          ${social.incoming.length ? `<div class="label mb-16">Incoming Requests</div>` + social.incoming.map((r) => `
            <div class="stat-row">
              <span>${esc(r.username)}</span>
              <div class="flex gap-8">
                <button type="button" class="btn primary sm" data-fr-acc="${r.userId}">Accept</button>
                <button type="button" class="btn ghost sm" data-fr-dec="${r.userId}">Decline</button>
              </div>
            </div>`).join('') : ''}
          <div class="label mb-16 mt-16">Friends (${social.friends.length})</div>
          ${social.friends.length ? social.friends.map((f) => `
            <div class="stat-row">
              <span><span class="dot ${f.online ? 'online' : 'offline'}" style="display:inline-block;margin-right:6px"></span>${esc(f.username)}</span>
              <button type="button" class="btn sm ghost" data-dm-user="${f.userId}" data-dm-name="${esc(f.username)}">Message</button>
            </div>`).join('') : '<div class="text-faint" style="font-size:12px">No friends yet. Add squadmates above.</div>'}
        </div>
        <div class="panel panel-pad">
          <div class="label mb-16" id="dm-header">Direct Messaging</div>
          <div id="dm-thread" style="min-height:180px;max-height:240px;overflow-y:auto;margin-bottom:12px;font-size:12px;color:var(--text-dim)">
            Select a friend to open encrypted squad chat.
          </div>
          <div class="flex gap-8">
            <input id="dm-input" type="text" placeholder="Message friend…" class="ui-input" ${this.activeChatFriendId ? '' : 'disabled'} />
            <button type="button" class="btn primary sm" id="dm-send" ${this.activeChatFriendId ? '' : 'disabled'}>Send</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('friend-add-btn')?.addEventListener('click', async () => {
      const username = document.getElementById('friend-add-name').value.trim();
      try {
        const r = await this.app.net.api('/api/social/friends/request', { method: 'POST', body: JSON.stringify({ username }) });
        this.ui.toast(`Friend request: ${r.status}`, 'good');
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
    body.querySelectorAll('[data-fr-acc]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/social/friends/respond', { method: 'POST', body: JSON.stringify({ userId: b.dataset.frAcc, accept: true }) });
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    }));
    body.querySelectorAll('[data-fr-dec]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/social/friends/respond', { method: 'POST', body: JSON.stringify({ userId: b.dataset.frDec, accept: false }) });
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    }));

    const loadDm = async (fid, fname) => {
      this.activeChatFriendId = fid;
      document.getElementById('dm-header').textContent = `Direct Chat · ${fname}`;
      document.getElementById('dm-input').disabled = false;
      document.getElementById('dm-send').disabled = false;
      const msgs = await this.app.net.api(`/api/social/messages/${fid}`);
      const th = document.getElementById('dm-thread');
      th.innerHTML = msgs.length ? msgs.map((m) => `
        <div style="margin-bottom:6px"><strong style="color:${m.senderId === this.app.profile.userId ? 'var(--ion)' : 'var(--good)'}">${m.senderId === this.app.profile.userId ? 'You' : esc(fname)}:</strong> ${esc(m.body)}</div>
      `).join('') : '<div class="text-faint">No messages yet.</div>';
    };

    body.querySelectorAll('[data-dm-user]').forEach((b) => {
      b.addEventListener('click', () => loadDm(Number(b.dataset.dmUser), b.dataset.dmName));
    });

    document.getElementById('dm-send')?.addEventListener('click', async () => {
      const inp = document.getElementById('dm-input');
      const text = inp.value.trim();
      if (!text || !this.activeChatFriendId) return;
      try {
        await this.app.net.api('/api/social/messages', { method: 'POST', body: JSON.stringify({ recipientId: this.activeChatFriendId, body: text }) });
        inp.value = '';
        await loadDm(this.activeChatFriendId, document.getElementById('dm-header').textContent.replace('Direct Chat · ', ''));
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
  }

  async #renderGuildsTab(body) {
    const data = await this.app.net.api('/api/guilds');
    const g = data.myGuild;
    body.innerHTML = g ? `
      <div class="grid-2">
        <div class="panel panel-pad">
          <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
            <div><div class="label">[${esc(g.tag)}] Guild War-Room</div><h3 class="h-display" style="font-size:24px">${esc(g.name)}</h3></div>
            <button type="button" class="btn danger sm" id="guild-leave">Leave Guild</button>
          </div>
          <div class="stat-row"><span class="k">Invite Code</span><span class="v mono">${esc(g.invite_code)}</span></div>
          <div class="stat-row"><span class="k">Your Role</span><span class="v">${esc(g.myRole.toUpperCase())}</span></div>
          <div class="label mt-16 mb-16">Roster (${g.members.length})</div>
          ${g.members.map((m) => `<div class="stat-row"><span>${esc(m.username)} (${esc(m.role)})</span><span class="v">LVL ${m.level || 1}</span></div>`).join('')}
        </div>
        <div class="panel panel-pad">
          <div class="label mb-16">Guild Channel</div>
          <div style="min-height:180px;max-height:240px;overflow-y:auto;margin-bottom:12px;font-size:12px">
            ${g.messages.length ? g.messages.map((m) => `<div style="margin-bottom:6px"><strong class="text-ion">${esc(m.username)}:</strong> ${esc(m.body)}</div>`).join('') : '<div class="text-faint">No guild transmissions yet.</div>'}
          </div>
          <div class="flex gap-8">
            <input id="guild-chat-input" type="text" placeholder="Message guild…" class="ui-input" />
            <button type="button" class="btn primary sm" id="guild-chat-send">Send</button>
          </div>
        </div>
      </div>
    ` : `
      <div class="grid-2">
        <div class="panel panel-pad">
          <div class="label mb-16">Create a Guild</div>
          <div class="field"><label>Guild Name</label><input id="g-name" type="text" placeholder="Aegis Vanguard" class="ui-input" /></div>
          <div class="field"><label>Tag (2-5 chars)</label><input id="g-tag" type="text" maxlength="5" placeholder="AEGIS" class="ui-input" /></div>
          <button type="button" class="btn primary" id="g-create">Establish Guild</button>
        </div>
        <div class="panel panel-pad">
          <div class="label mb-16">Join by Invite Code</div>
          <div class="flex gap-8 mb-16">
            <input id="g-join-code" type="text" placeholder="Invite code…" class="ui-input" />
            <button type="button" class="btn primary sm" id="g-join-btn">Join</button>
          </div>
          <div class="label mb-16">Active Guilds</div>
          ${data.guilds.map((x) => `<div class="stat-row"><span>[${esc(x.tag)}] ${esc(x.name)} (${x.memberCount})</span><span class="mono" style="font-size:11px">${esc(x.inviteCode)}</span></div>`).join('') || '<div class="text-faint" style="font-size:12px">No guilds created yet.</div>'}
        </div>
      </div>
    `;

    document.getElementById('g-create')?.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/guilds/create', {
          method: 'POST',
          body: JSON.stringify({ name: document.getElementById('g-name').value, tag: document.getElementById('g-tag').value }),
        });
        this.ui.toast('Guild established!', 'good');
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
    document.getElementById('g-join-btn')?.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/guilds/join', {
          method: 'POST', body: JSON.stringify({ inviteCode: document.getElementById('g-join-code').value }),
        });
        this.ui.toast('Joined guild!', 'good');
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
    document.getElementById('guild-leave')?.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/guilds/leave', { method: 'POST' });
        this.ui.toast('Left guild', 'good');
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
    document.getElementById('guild-chat-send')?.addEventListener('click', async () => {
      const txt = document.getElementById('guild-chat-input').value.trim();
      if (!txt) return;
      try {
        await this.app.net.api('/api/guilds/chat', { method: 'POST', body: JSON.stringify({ body: txt }) });
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
  }

  async #renderQuizzesTab(body) {
    const data = await this.app.net.api('/api/quizzes');
    body.innerHTML = `
      <div class="quiz-grid">
        ${data.questions.map((q) => `
          <div class="panel panel-pad">
            <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
              <span class="chip ion">${q.category}</span>
              <span class="chip ${q.answeredToday ? (q.wasCorrect ? 'good' : 'danger') : ''}">${q.answeredToday ? (q.wasCorrect ? 'Solved' : 'Missed') : q.difficulty}</span>
            </div>
            <p style="font-size:13px;line-height:1.5;margin-bottom:12px">${q.question}</p>
            <div class="flex" style="flex-direction:column;gap:6px">
              ${q.options.map((opt, idx) => `
                <button type="button" class="btn ghost sm" style="justify-content:flex-start;text-align:left" data-quiz-id="${q.id}" data-quiz-idx="${idx}" ${q.answeredToday ? 'disabled' : ''}>${opt}</button>
              `).join('')}
            </div>
          </div>`).join('')}
      </div>
    `;
    body.querySelectorAll('[data-quiz-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await this.app.net.api('/api/quizzes/answer', {
            method: 'POST',
            body: JSON.stringify({ questionId: btn.dataset.quizId, choiceIndex: Number(btn.dataset.quizIdx) }),
          });
          this.app.profile = res.profile;
          this.ui.renderProfile(res.profile);
          this.ui.toast(res.correct ? `Correct! +${res.xpGain} XP, +${res.creditsGain} CR` : `Incorrect: ${res.explanation}`, res.correct ? 'good' : 'warn');
          this.renderSocialView();
        } catch (e) { this.ui.toast(e.message, 'error'); }
      });
    });
  }

  async #renderSafetyTab(body) {
    const social = await this.app.net.api('/api/social');
    body.innerHTML = `
      <div class="grid-2">
        <div class="panel panel-pad">
          <div class="label mb-16">Block or Report Player</div>
          <div class="field"><label>Target Callsign</label><input id="rep-user" type="text" class="ui-input" placeholder="Callsign…" /></div>
          <div class="field"><label>Report Reason</label><input id="rep-reason" type="text" class="ui-input" placeholder="Harassment / Cheating / Spam" /></div>
          <div class="flex gap-8">
            <button type="button" class="btn danger sm" id="btn-block-user">Block Player</button>
            <button type="button" class="btn ghost sm" id="btn-report-user">Submit Report</button>
          </div>
          <div class="label mt-16 mb-16">Blocked Accounts (${social.blocked.length})</div>
          ${social.blocked.map((b) => `<div class="stat-row"><span>${esc(b.username)}</span><button type="button" class="btn ghost sm" data-unblock="${b.userId}">Unblock</button></div>`).join('') || '<div class="text-faint" style="font-size:12px">No blocked players.</div>'}
        </div>
        <div class="panel panel-pad">
          <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
            <div class="label">Notifications</div>
            <button type="button" class="btn ghost sm" id="notif-read-all">Mark Read</button>
          </div>
          ${social.notifications.map((n) => `<div class="stat-row"><span><strong>${esc(n.title)}</strong>: ${esc(n.body)}</span><span class="chip">${n.read ? 'Read' : 'New'}</span></div>`).join('') || '<div class="text-faint" style="font-size:12px">No notifications.</div>'}
        </div>
      </div>
    `;
    document.getElementById('btn-block-user')?.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/social/block', { method: 'POST', body: JSON.stringify({ username: document.getElementById('rep-user').value }) });
        this.ui.toast('Player blocked', 'good');
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
    document.getElementById('btn-report-user')?.addEventListener('click', async () => {
      try {
        await this.app.net.api('/api/social/report', { method: 'POST', body: JSON.stringify({ targetUsername: document.getElementById('rep-user').value, reason: document.getElementById('rep-reason').value }) });
        this.ui.toast('Report submitted for moderation review', 'good');
        this.renderSocialView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });
    body.querySelectorAll('[data-unblock]').forEach((b) => b.addEventListener('click', async () => {
      await this.app.net.api('/api/social/unblock', { method: 'POST', body: JSON.stringify({ userId: b.dataset.unblock }) });
      this.renderSocialView();
    }));
    document.getElementById('notif-read-all')?.addEventListener('click', async () => {
      await this.app.net.api('/api/social/notifications/read', { method: 'POST' });
      this.renderSocialView();
    });
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 6. HERO HEADQUARTERS PERSONAL SANCTUARY                           */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderHqView() {
    const host = document.getElementById('hq-root');
    if (!host) return;
    if (!host.dataset.loaded) {
      host.innerHTML = '<div class="panel panel-pad"><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>';
    }
    try {
      const hq = await this.app.net.api('/api/hq');
      host.dataset.loaded = '1';
      host.innerHTML = `
        <div class="grid-2">
          <div class="panel panel-pad">
            <div class="label mb-16">Penthouse Holographic Pedestals</div>
            <div id="hq-stage" style="height:280px;position:relative;border:1px solid var(--edge);border-radius:2px;overflow:hidden;background:var(--bg-0)">
              <div class="skeleton-line" style="margin:24px"></div>
            </div>
          </div>
          <div class="panel panel-pad">
            <div class="label mb-16">Sanctuary Configuration</div>
            <div class="field">
              <label for="hq-theme">HQ Theme</label>
              <select id="hq-theme" class="ui-select">
                <option value="penthouse_skyline" ${hq.theme === 'penthouse_skyline' ? 'selected' : ''}>Neo-Metropolis Skyline Penthouse</option>
                <option value="orbital_command" ${hq.theme === 'orbital_command' ? 'selected' : ''}>Orbital Command Deck</option>
                <option value="vault_sanctuary" ${hq.theme === 'vault_sanctuary' ? 'selected' : ''}>Sundered Sky Sanctuary</option>
              </select>
            </div>
            <div class="field">
              <label>Featured Hologram Pedestals (3 Slots)</label>
              <div class="flex gap-8" style="flex-wrap:wrap">
                ${[0, 1, 2].map((idx) => `
                  <select class="ui-select hq-disp" data-slot="${idx}" aria-label="Pedestal slot ${idx + 1}" style="flex:1;min-width:120px">
                    ${HERO_LIST.map((h) => `<option value="${h.id}" ${hq.displays[idx] === h.id ? 'selected' : ''}>${h.name}</option>`).join('')}
                  </select>`).join('')}
              </div>
            </div>
            <button type="button" class="btn primary mt-16" id="hq-save">Save Headquarters</button>
          </div>
        </div>
      `;

      this.#drawHqStage(hq.displays, hq.theme);
      document.getElementById('hq-save')?.addEventListener('click', async () => {
        try {
          const displays = [...document.querySelectorAll('.hq-disp')].map((s) => s.value);
          const theme = document.getElementById('hq-theme').value;
          const saved = await this.app.net.api('/api/hq', { method: 'POST', body: JSON.stringify({ theme, displays, trophies: hq.trophies }) });
          this.ui.toast('Hero Headquarters saved', 'good');
          this.#drawHqStage(saved.displays, saved.theme);
        } catch (e) { this.ui.toast(e.message, 'error'); }
      });
    } catch (e) {
      host.innerHTML = `<div class="panel panel-pad"><p class="text-faint">${esc(e.message || 'Unable to load Hero HQ.')}</p></div>`;
    }
  }

  #drawHqStage(displays, theme = 'penthouse_skyline') {
    const stage = document.getElementById('hq-stage');
    if (!stage) return;
    const rawW = stage.clientWidth || 480;
    const renderer = this.ui.getOffscreenRenderer();
    const w = renderer.isSoftwareThumb ? Math.min(rawW, 340) : rawW;
    const h = renderer.isSoftwareThumb ? 170 : 280;
    // Mount the shared offscreen WebGL canvas directly inside #hq-stage (avoids ReadPixels GPU stalls)
    const cv = renderer.domElement;
    cv.id = 'hq-canvas';
    cv.style.cssText = 'width:100%;height:100%;display:block';
    renderer.setSize(w, h, false);
    const scene = new THREE.Scene();
    const themeFog = theme === 'orbital_command' ? 0x08131E : theme === 'vault_sanctuary' ? 0x140E0A : 0x080B12;
    scene.background = new THREE.Color(themeFog);
    const cam = new THREE.PerspectiveCamera(36, rawW / 280, 0.1, 50);
    cam.position.set(0, 2.05, 6.4); cam.lookAt(0, 1.15, 0);
    scene.add(new THREE.HemisphereLight(0xB8C2CE, 0x080B12, 1.85));
    const key = new THREE.DirectionalLight(0xD9AD55, 2.2); key.position.set(4, 6, 5); scene.add(key);
    const skyRim = new THREE.DirectionalLight(theme === 'vault_sanctuary' ? 0xF5A623 : 0x28D7FF, 1.7);
    skyRim.position.set(-4, 4, -5); scene.add(skyRim);

    // Penthouse architectural deck, perimeter gold rail & skyline backdrop silhouettes
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 0.14, 5.2),
      new THREE.MeshStandardMaterial({ color: 0x101827, metalness: 0.86, roughness: 0.22 }),
    );
    deck.position.set(0, -0.07, -0.4);
    scene.add(deck);
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(9.4, 0.04, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xD9AD55 }),
    );
    rail.position.set(0, 0.55, -2.85);
    scene.add(rail);
    const towerMat = new THREE.MeshBasicMaterial({ color: 0x191E28 });
    const winMat = new THREE.MeshBasicMaterial({ color: theme === 'vault_sanctuary' ? 0xD9AD55 : 0x28D7FF });
    for (const [tx, th, tw] of [[-4.2, 4.4, 0.9], [-2.5, 5.6, 1.1], [-0.9, 3.8, 0.8], [1.1, 6.1, 1.2], [2.9, 4.8, 1.0], [4.5, 5.2, 0.9]]) {
      const tMesh = new THREE.Mesh(new THREE.BoxGeometry(tw, th, 0.5), towerMat);
      tMesh.position.set(tx, th * 0.45 - 0.6, -6.5);
      scene.add(tMesh);
      const beacon = new THREE.Mesh(new THREE.BoxGeometry(tw * 0.55, 0.06, 0.52), winMat);
      beacon.position.set(tx, th * 0.86 - 0.6, -6.48);
      scene.add(beacon);
    }

    displays.slice(0, 3).forEach((hid, i) => {
      const hero = HEROES[hid] || HEROES.vector_warden;
      const x = (i - 1) * 1.85;
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 0.78, 0.12, 16),
        new THREE.MeshStandardMaterial({ color: 0x191E28, emissive: hero.colors.glow, emissiveIntensity: 0.35, metalness: 0.85, roughness: 0.25 }),
      );
      disc.position.set(x, 0.06, 0);
      scene.add(disc);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.68, 0.015, 6, 28),
        new THREE.MeshBasicMaterial({ color: 0xD9AD55 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0.13, 0);
      scene.add(ring);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.64, 2.3, 14, 1, true),
        new THREE.MeshBasicMaterial({ color: hero.colors.glow, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }),
      );
      beam.position.set(x, 1.25, 0);
      scene.add(beam);
      const custom = this.app.profile?.customizations?.[hid];
      const hp = this.app.profile?.heroes?.find((x2) => x2.heroId === hid);
      const { root } = buildHero(hid, hero.colors, { equippedCosmetic: hp?.equippedCosmetic, customization: custom });
      root.position.set(x, 0.12, 0);
      scene.add(root);
    });
    renderer.render(scene, cam);
    stage.replaceChildren(cv);
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 7. CREATOR STUDIO (MAP & LOGIC NODE BUILDER)                      */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderCreatorView() {
    const host = document.getElementById('creator-root');
    if (!host) return;
    const maps = await this.app.net.api('/api/creator/maps').catch(() => []);
    const s = this.creatorState;

    host.innerHTML = `
      <div class="creator-layout">
        <div class="panel panel-pad">
          <div class="label mb-16">Asset Palette</div>
          <div class="palette-list">
            ${Object.values(CREATOR_PALETTE).map((p) => `
              <button type="button" class="btn sm ${s.selectedTool === p.id ? 'primary' : 'ghost'}" data-tool="${p.id}" style="justify-content:flex-start">${p.name}</button>
            `).join('')}
          </div>
          <div class="divider"></div>
          <div class="field"><label for="cr-title">Map Title</label><input id="cr-title" type="text" class="ui-input" value="${esc(s.title)}" /></div>
          <div class="field">
            <label>Biome</label>
            <select id="cr-biome" class="ui-select">
              ${CREATOR_BIOMES.map((b) => `<option value="${b}" ${s.biome === b ? 'selected' : ''}>${ARENA_BIOMES[b]?.name || b}</option>`).join('')}
            </select>
          </div>
          <div class="flex gap-8" style="flex-wrap:wrap">
            <button type="button" class="btn primary sm" id="cr-save">Save & Validate</button>
            <button type="button" class="btn sm" id="cr-publish" ${s.id ? '' : 'disabled'}>Publish</button>
            <button type="button" class="btn sm" id="cr-playtest" ${s.id ? '' : 'disabled'}>Playtest Solo</button>
            <button type="button" class="btn ghost sm" id="cr-clear">Clear</button>
          </div>
        </div>

        <div class="panel panel-pad">
          <div class="flex between items-center mb-16" style="flex-wrap:wrap;gap:10px">
            <div class="label">Arena Blueprint Grid (Click to Place ${CREATOR_PALETTE[s.selectedTool]?.name})</div>
            <span class="mono" style="font-size:11px;color:var(--ion)">Objects: ${s.objects.length}/64 · Links: ${s.links.length}/24</span>
          </div>
          <canvas id="creator-grid-canvas" width="520" height="360" style="width:100%;max-height:360px;background:#080c16;border:1px solid var(--edge);cursor:crosshair"></canvas>
          <div class="label mt-16 mb-16">Logic Node Links</div>
          <div class="flex gap-8" style="flex-wrap:wrap">
            <select id="ln-trig" class="ui-select" style="flex:1">${s.objects.map((o) => `<option value="${o.id}">${o.id} (${o.type})</option>`).join('')}</select>
            <select id="ln-act" class="ui-select" style="flex:1">${CREATOR_ACTIONS.map((a) => `<option value="${a}">${a}</option>`).join('')}</select>
            <select id="ln-targ" class="ui-select" style="flex:1">${s.objects.map((o) => `<option value="${o.id}">${o.id} (${o.type})</option>`).join('')}</select>
            <button type="button" class="btn sm" id="ln-add">Add Link</button>
          </div>
          <div class="mt-8" style="font-size:11px;color:var(--text-dim)">
            ${s.links.map((l, i) => `<span class="chip" style="margin:2px">${l.triggerId} → ${l.action} → ${l.targetId} <button type="button" data-del-link="${i}" aria-label="Remove link" style="color:var(--danger);margin-left:4px">×</button></span>`).join('')}
          </div>
        </div>
      </div>

      <div class="panel panel-pad mt-24">
        <div class="label mb-16">Community & My Published Maps</div>
        <div class="creator-maps-grid">
          ${maps.length ? maps.map((m) => `
            <div class="panel panel-pad" style="background:rgba(95,201,255,0.03)">
              <div class="flex between items-center"><span class="label">${esc(ARENA_BIOMES[m.biome]?.name || m.biome)}</span><span class="chip ${m.published ? 'good' : ''}">${m.published ? 'Published' : 'Draft'}</span></div>
              <div style="font-weight:600;font-size:16px;margin:6px 0">${esc(m.title)}</div>
              <div class="text-faint" style="font-size:11px">by ${esc(m.authorName)} | Likes: ${m.likes}</div>
              <div class="flex gap-8 mt-16">
                <button type="button" class="btn primary sm" data-play-map="${m.id}">Play</button>
                ${m.published ? `<button type="button" class="btn ghost sm" data-like-map="${m.id}">Like</button>` : ''}
                ${m.authorId === this.app.profile?.userId ? `<button type="button" class="btn ghost sm" data-edit-map="${m.id}">Edit</button>` : ''}
              </div>
            </div>`).join('') : '<div class="text-faint" style="font-size:12px">No custom maps saved yet. Save your blueprint above!</div>'}
        </div>
      </div>
    `;

    this.#drawCreatorGrid();
    host.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
      s.selectedTool = b.dataset.tool;
      this.renderCreatorView();
    }));

    document.getElementById('creator-grid-canvas')?.addEventListener('click', (ev) => {
      const cv = ev.currentTarget;
      const rect = cv.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const nz = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
      const x = Math.round(nx * 40);
      const z = Math.round(nz * 40);
      const id = `${s.selectedTool.slice(0, 4)}_${s.objects.length + 1}`;
      s.objects.push({ id, type: s.selectedTool, x, y: 0, z, rotY: 0 });
      this.renderCreatorView();
    });

    document.getElementById('ln-add')?.addEventListener('click', () => {
      const triggerId = document.getElementById('ln-trig').value;
      const action = document.getElementById('ln-act').value;
      const targetId = document.getElementById('ln-targ').value;
      if (triggerId && targetId) s.links.push({ triggerId, delaySec: 0, targetId, action });
      this.renderCreatorView();
    });

    host.querySelectorAll('[data-del-link]').forEach((b) => b.addEventListener('click', () => {
      s.links.splice(Number(b.dataset.delLink), 1);
      this.renderCreatorView();
    }));

    document.getElementById('cr-clear')?.addEventListener('click', () => {
      s.id = null; s.objects = []; s.links = [];
      this.renderCreatorView();
    });

    const ensureSaved = async () => {
      s.title = document.getElementById('cr-title').value;
      s.biome = document.getElementById('cr-biome').value;
      const check = validateCustomMap(s);
      if (!check.ok) { this.ui.toast(check.errors[0], 'error'); return null; }
      const saved = await this.app.net.api('/api/creator/maps', { method: 'POST', body: JSON.stringify(s) });
      s.id = saved.id;
      return saved;
    };

    document.getElementById('cr-save')?.addEventListener('click', async () => {
      try {
        const saved = await ensureSaved();
        if (!saved) return;
        this.ui.toast(`Map "${saved.title}" validated & saved!`, 'good');
        this.renderCreatorView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });

    document.getElementById('cr-publish')?.addEventListener('click', async () => {
      try {
        if (!s.id) {
          const saved = await ensureSaved();
          if (!saved) return;
        }
        await this.app.net.api(`/api/creator/maps/${s.id}/publish`, { method: 'POST', body: JSON.stringify({ publish: true }) });
        this.ui.toast('Map published to Community Discovery!', 'good');
        this.renderCreatorView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    });

    const playMap = async (mapId, biome) => {
      try {
        let targetId = mapId;
        if (!targetId) {
          const saved = await ensureSaved();
          if (!saved) return;
          targetId = saved.id;
        }
        this.app.matchmaking = true;
        this.ui.showScreen('loading');
        document.getElementById('loading-text').textContent = 'Custom Arena';
        document.getElementById('loading-sub').textContent = 'Deploying sandboxed community blueprint…';
        this.app.net.send('lobby_create', { missionId: 'survival_trial', biome: biome || s.biome, customMapId: targetId, visibility: 'private' });
        setTimeout(() => {
          this.app.net.send('pick_hero', { heroId: this.app.selectedHero });
          setTimeout(() => this.app.net.send('lobby_start'), 200);
        }, 250);
      } catch (e) {
        this.app.matchmaking = false;
        this.ui.toast(e.message, 'error');
      }
    };

    document.getElementById('cr-playtest')?.addEventListener('click', () => playMap(s.id, s.biome));
    host.querySelectorAll('[data-play-map]').forEach((b) => b.addEventListener('click', () => playMap(Number(b.dataset.playMap))));
    host.querySelectorAll('[data-like-map]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await this.app.net.api(`/api/creator/maps/${b.dataset.likeMap}/like`, { method: 'POST' });
        this.renderCreatorView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    }));
    host.querySelectorAll('[data-edit-map]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const m = await this.app.net.api(`/api/creator/maps/${b.dataset.editMap}`);
        this.creatorState = { ...this.creatorState, id: m.id, title: m.title, biome: m.biome, description: m.description, objects: m.data.objects, links: m.data.links };
        this.renderCreatorView();
      } catch (e) { this.ui.toast(e.message, 'error'); }
    }));
  }

  #drawCreatorGrid() {
    const cv = document.getElementById('creator-grid-canvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(95,201,255,0.12)';
    for (let i = 1; i < 10; i++) {
      ctx.beginPath(); ctx.moveTo((W * i) / 10, 0); ctx.lineTo((W * i) / 10, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, (H * i) / 10); ctx.lineTo(W, (H * i) / 10); ctx.stroke();
    }
    const tx = (x) => ((x + 44) / 88) * W;
    const tz = (z) => ((z + 44) / 88) * H;
    for (const l of this.creatorState.links) {
      const a = this.creatorState.objects.find((o) => o.id === l.triggerId);
      const b = this.creatorState.objects.find((o) => o.id === l.targetId);
      if (a && b) {
        ctx.strokeStyle = '#ffb03a';
        ctx.beginPath(); ctx.moveTo(tx(a.x), tz(a.z)); ctx.lineTo(tx(b.x), tz(b.z)); ctx.stroke();
      }
    }
    for (const o of this.creatorState.objects) {
      ctx.fillStyle = o.type === 'laser_grid' ? '#ff5566' : o.type === 'reward_spawner' ? '#ffb03a' : o.type === 'pressure_plate' ? '#46e6a0' : '#5fc9ff';
      ctx.fillRect(tx(o.x) - 8, tz(o.z) - 8, 16, 16);
      ctx.fillStyle = '#e9f1ff';
      ctx.font = '10px monospace';
      ctx.fillText(o.id, tx(o.x) + 10, tz(o.z) + 4);
    }
  }

  /* ══════════════════════════════════════════════════════════════════ */
  /* 8. ACCOUNT SECURITY, SUPPORT & ADMIN                              */
  /* ══════════════════════════════════════════════════════════════════ */

  async renderSettingsExtras() {
    const upgCard = document.getElementById('guest-upgrade-card');
    if (upgCard) {
      upgCard.style.display = this.app.profile?.isGuest ? 'block' : 'none';
      const upgForm = document.getElementById('guest-upgrade-form');
      if (upgForm && !upgForm.dataset.bound) {
        upgForm.dataset.bound = '1';
        upgForm.addEventListener('submit', (e) => e.preventDefault());
      }
      const upgBtn = document.getElementById('guest-upgrade-btn');
      if (upgBtn && !upgBtn.dataset.bound) {
        upgBtn.dataset.bound = '1';
        upgBtn.addEventListener('click', async () => {
          const username = document.getElementById('upg-username')?.value?.trim();
          const password = document.getElementById('upg-password')?.value;
          try {
            const res = await this.app.net.api('/api/auth/upgrade-guest', {
              method: 'POST', body: JSON.stringify({ username, password }),
            });
            this.app.profile = res.profile;
            this.ui.renderProfile(res.profile);
            upgCard.style.display = 'none';
            this.ui.toast('Guest account upgraded permanently!', 'good');
          } catch (e) { this.ui.toast(e.message, 'error'); }
        });
      }
    }
    const sup = document.getElementById('support-tickets-list');
    if (sup && this.app.net.token) {
      const tickets = await this.app.net.api('/api/support/tickets').catch(() => []);
      sup.innerHTML = tickets.length ? tickets.map((t) => `
        <div class="stat-row"><span>[${esc(t.category)}] ${esc(t.subject)}</span><span class="chip">${esc(t.status)}</span></div>
      `).join('') : '<div class="text-faint" style="font-size:12px">No support tickets filed.</div>';
    }
    const admCard = document.getElementById('admin-portal-card');
    if (admCard) {
      const isStaff = this.app.profile?.role === 'admin' || this.app.profile?.role === 'moderator';
      admCard.style.display = isStaff ? 'block' : 'none';
      if (isStaff) {
        const [ov, biz, diag, rt] = await Promise.all([
          this.app.net.api('/api/admin/overview').catch(() => null),
          this.app.net.api('/api/admin/business-analytics').catch(() => null),
          this.app.net.api('/api/admin/diagnostics').catch(() => null),
          this.app.net.api('/api/config/runtime').catch(() => null),
        ]);
        if (ov) {
          document.getElementById('admin-overview-body').innerHTML = `
            <div class="stat-row"><span class="k">Total Accounts</span><span class="v">${ov.totals.users}</span></div>
            <div class="stat-row"><span class="k">Matches Logged</span><span class="v">${ov.totals.matches}</span></div>
            <div class="stat-row"><span class="k">Open Reports</span><span class="v">${ov.totals.openReports}</span></div>
            <div class="stat-row"><span class="k">Open Support Tickets</span><span class="v">${ov.totals.openTickets}</span></div>
            ${diag ? `
              <div class="divider"></div>
              <div class="label mb-16">Engine Runtime &amp; Room Telemetry</div>
              <div class="stat-row"><span class="k">Server Uptime / Memory</span><span class="v">${diag.uptimeSec}s · ${diag.memoryMb} MB RSS</span></div>
              <div class="stat-row"><span class="k">Active Simulation Rooms</span><span class="v">${diag.activeRooms.length}</span></div>
            ` : ''}
            ${rt?.flags ? `
              <div class="divider"></div>
              <div class="label mb-16">Live-Ops Kill Switches</div>
              ${Object.entries(rt.flags).map(([k, f]) => `
                <div class="stat-row">
                  <span class="k">${esc(k)}</span>
                  <button type="button" class="btn sm ${f.killSwitched ? 'danger' : 'ghost'}" data-kill-flag="${esc(k)}" data-kill-val="${f.killSwitched ? '0' : '1'}">${f.killSwitched ? 'KILLED (Enable)' : 'ACTIVE (Kill)'}</button>
                </div>`).join('')}
            ` : ''}
            ${biz ? `
              <div class="divider"></div>
              <div class="label mb-16">Actual Business &amp; Operations Telemetry (${biz.dataOrigin})</div>
              <div class="stat-row"><span class="k">DAU / MAU</span><span class="v">${biz.users.dau} / ${biz.users.mau}</span></div>
              <div class="stat-row"><span class="k">Store Visits</span><span class="v">${biz.engagement.storeVisits}</span></div>
              <div class="stat-row"><span class="k">Verified Sandbox Tx (INR)</span><span class="v">${biz.sandboxCommerce.verifiedTransactionsInr} (₹${(biz.sandboxCommerce.grossSandboxInrPaise / 100).toFixed(2)})</span></div>
              <div class="stat-row"><span class="k">Infrastructure Spend</span><span class="v">₹${biz.operatingCostsInr}</span></div>
            ` : ''}
          `;
          document.getElementById('admin-overview-body').querySelectorAll('[data-kill-flag]').forEach((btn) => {
            btn.addEventListener('click', async () => {
              try {
                await this.app.net.api('/api/admin/flags/killswitch', {
                  method: 'POST',
                  body: JSON.stringify({ flagKey: btn.dataset.killFlag, killSwitched: btn.dataset.killVal === '1' }),
                });
                this.ui.toast(`Kill switch updated for ${btn.dataset.killFlag}`, 'warn');
                this.renderSettingsExtras();
              } catch (e) { this.ui.toast(e.message, 'error'); }
            });
          });
        }
      }
    }
  }

  #mountWeapon3D(itemId, accentColorCss = '#28D7FF') {
    const stage = document.getElementById('weapon-3d-stage');
    const canvas = document.getElementById('weapon-3d-canvas');
    if (!stage || !canvas) return;
    try {
      const hex = parseInt(String(accentColorCss || '#28D7FF').replace('#', ''), 16) || 0x28d7ff;
      // Reuse the shared offscreen WebGLRenderer so Loadout never opens an extra GPU context
      const renderer = this.ui.getOffscreenRenderer();
      const w = stage.clientWidth || 380;
      const h = 152;
      canvas.width = w;
      canvas.height = h;

      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(27, w / h, 0.1, 30);
      cam.position.set(0.08, 0.34, 2.25);
      cam.lookAt(0.14, 0, 0);

      scene.add(new THREE.HemisphereLight(0xE8E9E6, 0x0B101A, 2.4));
      const key = new THREE.DirectionalLight(0xD9AD55, 3.1); key.position.set(3, 5, 4); scene.add(key);
      const rim = new THREE.DirectionalLight(hex, 2.9); rim.position.set(-3, 2, -2); scene.add(rim);

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.18, 1.28, 0.04, 36),
        new THREE.MeshStandardMaterial({ color: 0x0c1320, metalness: 0.9, roughness: 0.2 }),
      );
      pad.position.y = -0.62;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.20, 0.016, 8, 48),
        new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.82 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.59;
      scene.add(pad, ring);

      const weapon = buildWeapon3D(itemId, hex);
      scene.add(weapon);

      let rotY = -0.45;
      let dragging = false;
      let lastX = 0;
      const ctx2d = canvas.getContext('2d');
      const renderOnce = () => {
        if (!document.getElementById('view-loadout')?.classList.contains('active')) return;
        weapon.rotation.y = rotY;
        renderer.setSize(w, h, false);
        renderer.render(scene, cam);
        if (ctx2d) {
          ctx2d.clearRect(0, 0, canvas.width, canvas.height);
          ctx2d.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
        }
      };
      renderOnce();

      canvas.style.touchAction = 'none';
      canvas.onpointerdown = (e) => { dragging = true; lastX = e.clientX; };
      canvas.onpointermove = (e) => {
        if (!dragging) return;
        rotY += (e.clientX - lastX) * 0.018;
        lastX = e.clientX;
        renderOnce();
      };
      const stopDrag = () => { dragging = false; };
      canvas.onpointerup = stopDrag;
      canvas.onpointerleave = stopDrag;

      // Skip continuous spin loop on software renderers so UI interactions remain instant; still updates on drag.
      if (renderer.isSoftwareThumb) return;

      const token = (this._weaponToken = (this._weaponToken || 0) + 1);
      let t = 0;
      let lastDraw = 0;
      const tick = (now = 0) => {
        if (this._weaponToken !== token) return;
        requestAnimationFrame(tick);
        if (!document.getElementById('view-loadout')?.classList.contains('active')) return;
        if (now - lastDraw < 45) return;
        lastDraw = now;
        t += 0.025;
        if (!dragging && !this.app.reduceMotion) rotY += 0.01;
        weapon.position.y = this.app.reduceMotion ? 0 : Math.sin(t * 1.4) * 0.035;
        ring.rotation.z = t * 0.35;
        renderOnce();
      };
      tick();
    } catch {}
  }
}

export default EcosystemUI;
