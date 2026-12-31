/**
 * INFINITE HEROES: FF / PUBG-Grade TPS & Touch Input Controller
 * ----------------------------------------------------------------
 * Upgrades:
 *  - Seamless PointerLock + Drag/Hover Free-Look fallback (never gets stuck)
 *  - Right-Shoulder Over-the-Shoulder (OTS) TPS aim + Precision ADS Zoom (RMB/Z)
 *  - Hold-to-Combo continuous light attack + Alt cursor-release toggle
 *  - Auto-Sprint latch (CapsLock / =) + Ctrl or Double-Space Dodge + Quick-Lock (Tab)
 *  - Ergonomic Free Fire / PUBG Mobile HUD: floating dynamic joystick with top
 *    auto-sprint zone, primary Drag-to-Aim FIRE trigger, secondary left FIRE,
 *    Scope/Jump/Dodge/Cover arc + radial skill buttons
 */

import * as THREE from '../vendor/three/three.module.js';

export class InputController {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;
    this.keys = new Set();
    this.mouse = { dx: 0, dy: 0, downLeft: false, downRight: false, wheel: 0, lastX: null, lastY: null };
    this.sensitivity = 1.25;
    this.pointerLocked = false;
    this.enabled = false;
    this.chatOpen = false;
    this.autoSprint = false;
    this.adsHeld = false;
    this.adsToggle = false;
    this.freeCursor = false;
    this._fireAccum = 0;

    this.camYaw = Math.PI;
    this.camPitch = 0.14;
    this.camDist = 5.6;
    this.camTargetDist = 5.6;
    this.lastJumpTime = 0;
    this.lastWTime = 0;
    this.lockTarget = null;
    this.tabHeld = false;

    this._bindEvents();
    this._initTouch();
    this._pollGamepad = this._pollGamepad.bind(this);
  }

  _bindEvents() {
    const kd = (e) => {
      if (this.chatOpen) {
        if (e.code === 'Escape' || e.code === 'Enter') { e.preventDefault(); this.game.toggleChat(false); }
        return;
      }
      if (e.code === 'Enter' && this.game.inMission) { e.preventDefault(); this.game.toggleChat(true); return; }
      if (e.code === 'Escape') { this.game.togglePause(); return; }
      if (e.key === 'Alt') { this.freeCursor = true; this.exitPointerLock(); return; }
      if (['Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
      if (this.keys.has(e.code)) return;
      this.keys.add(e.code);

      if (!this.enabled) return;
      switch (e.code) {
        case 'KeyW': {
          const now = performance.now();
          if (now - this.lastWTime < 260) this.autoSprint = true;
          this.lastWTime = now;
          break;
        }
        case 'KeyS':
          this.autoSprint = false;
          break;
        case 'CapsLock':
        case 'Equal':
          this.autoSprint = !this.autoSprint;
          break;
        case 'Space': {
          const now = performance.now();
          if (now - this.lastJumpTime < 280) this.game.doDodge();
          else this.game.doJump();
          this.lastJumpTime = now;
          break;
        }
        case 'ControlLeft':
        case 'KeyX':
          this.game.doDodge();
          break;
        case 'KeyZ':
          this.adsToggle = !this.adsToggle;
          break;
        case 'KeyQ': this.game.castAbility('ability1'); break;
        case 'KeyE': this.game.interactOrAbility2(); break;
        case 'KeyF': this.game.castAbility('ability3'); break;
        case 'KeyG': this.game.deployCover(); break;
        case 'KeyR': this.game.castAbility('ultimate'); break;
        case 'KeyC': this.game.beginBlock(); break;
        case 'Tab': e.preventDefault(); this.tabHeld = true; this.game.cycleLockOn(); break;
        case 'Digit1': this.game.emote('wave'); break;
        case 'KeyH': this.game.toggleControlsGuide?.(); break;
        case 'KeyM': this.game.toggleMute(); break;
        case 'KeyV': this.game.cycleWeather(); break;
      }
    };
    const ku = (e) => {
      this.keys.delete(e.code);
      if (e.key === 'Alt') this.freeCursor = false;
      if (!this.enabled) return;
      if (e.code === 'KeyC') this.game.endBlock();
      if (e.code === 'Tab') this.tabHeld = false;
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.chatOpen) return;
      this.mouse.lastX = e.clientX;
      this.mouse.lastY = e.clientY;
      if (!this.pointerLocked && !this.freeCursor && !('ontouchstart' in window)) this.requestPointerLock();
      if (e.button === 0) {
        this.mouse.downLeft = true;
        this._fireAccum = 0;
        this.game.lightAttack();
      }
      if (e.button === 2) {
        this.mouse.downRight = true;
        this.adsHeld = true;
        this.game.heavyAttack();
      }
      if (e.button === 1) { e.preventDefault(); this.game.cycleLockOn(); }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.downLeft = false;
      if (e.button === 2) { this.mouse.downRight = false; this.adsHeld = false; }
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.camTargetDist = Math.max(3.2, Math.min(12, this.camTargetDist + e.deltaY * 0.008));
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked) { this.mouse.lastX = null; this.mouse.lastY = null; }
    });

    // Dual-mode mouse look: PointerLock movementX/Y OR smooth non-locked drag/hover delta
    window.addEventListener('mousemove', (e) => {
      if (this.chatOpen || !this.enabled || this.freeCursor) return;
      if (this.pointerLocked) {
        this.mouse.dx += e.movementX || 0;
        this.mouse.dy += e.movementY || 0;
      } else if (e.target === this.canvas || this.mouse.downLeft || this.mouse.downRight) {
        if (this.mouse.lastX !== null && this.mouse.lastY !== null) {
          const dx = e.clientX - this.mouse.lastX;
          const dy = e.clientY - this.mouse.lastY;
          if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
            this.mouse.dx += dx;
            this.mouse.dy += dy;
          }
        }
        this.mouse.lastX = e.clientX;
        this.mouse.lastY = e.clientY;
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.downLeft = false;
      this.mouse.downRight = false;
      this.adsHeld = false;
      this.freeCursor = false;
      this.mouse.lastX = null;
      this.mouse.lastY = null;
    });
  }

  requestPointerLock() {
    if (this.canvas.requestPointerLock) {
      try {
        const p = this.canvas.requestPointerLock();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  setSensitivity(v) { this.sensitivity = v; }

  /* ------------------------------ FF/PUBG Mobile Touch HUD ------------------------------ */

  _initTouch() {
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (!isTouch) return;
    this.touch = {
      moveId: null, moveX: 0, moveY: 0,
      lookId: null, lookLastX: 0, lookLastY: 0,
      moveActive: false, autoSprint: false, fireHeld: false,
    };

    const container = document.createElement('div');
    container.id = 'touch-controls';
    container.style.cssText = 'position:absolute;inset:0;z-index:55;pointer-events:none;display:none';
    container.innerHTML = `
      <div id="joy-zone" style="position:absolute;left:0;bottom:0;width:44%;height:56%;pointer-events:auto;touch-action:none">
        <div id="joy-base" style="position:absolute;bottom:34px;left:32px;width:128px;height:128px;border-radius:50%;border:2px solid rgba(40,215,255,0.42);background:rgba(8,11,18,0.52);pointer-events:none">
          <div id="joy-sprint-ind" style="position:absolute;top:-22px;left:50%;transform:translateX(-50%);font-size:11px;font-weight:700;letter-spacing:0.12em;color:#D9AD55;opacity:0">SPRINT</div>
          <div id="joy-knob" style="position:absolute;top:50%;left:50%;width:52px;height:52px;border-radius:50%;background:rgba(217,173,85,0.78);border:2px solid #E8E9E6;transform:translate(-50%,-50%);pointer-events:none"></div>
        </div>
      </div>
      <button id="touch-left-fire" type="button" aria-label="Left Fire" style="position:absolute;bottom:188px;left:38px;width:54px;height:54px;border-radius:50%;background:rgba(165,45,66,0.82);border:2px solid #D9AD55;color:#E8E9E6;font-weight:700;font-size:11px;pointer-events:auto;touch-action:none">FIRE</button>
      <div id="touch-right-pad" style="position:absolute;bottom:22px;right:18px;width:270px;height:260px;pointer-events:none"></div>
    `;
    document.getElementById('hud').appendChild(container);
    this.touchContainer = container;

    const rightPad = container.querySelector('#touch-right-pad');
    // Primary Drag-Shot Fire button (right thumb, large, allows aiming while holding)
    const primaryFire = document.createElement('button');
    primaryFire.type = 'button';
    primaryFire.textContent = 'FIRE';
    primaryFire.style.cssText = 'position:absolute;bottom:56px;right:54px;width:78px;height:78px;border-radius:50%;background:rgba(165,45,66,0.88);border:2px solid #EAC472;color:#E8E9E6;font-family:var(--font-display);font-weight:700;font-size:14px;pointer-events:auto;touch-action:none';
    rightPad.appendChild(primaryFire);

    let fireLookStart = null;
    primaryFire.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.touch.fireHeld = true;
      fireLookStart = { id: t.identifier, x: t.clientX, y: t.clientY };
      this.game.lightAttack();
    }, { passive: false });
    primaryFire.addEventListener('touchmove', (e) => {
      if (!fireLookStart) return;
      for (const t of e.changedTouches) {
        if (t.identifier === fireLookStart.id) {
          this.mouse.dx += (t.clientX - fireLookStart.x) * 1.45;
          this.mouse.dy += (t.clientY - fireLookStart.y) * 1.45;
          fireLookStart.x = t.clientX; fireLookStart.y = t.clientY;
        }
      }
    }, { passive: true });
    const releasePrimaryFire = () => { this.touch.fireHeld = false; fireLookStart = null; };
    primaryFire.addEventListener('touchend', releasePrimaryFire);
    primaryFire.addEventListener('touchcancel', releasePrimaryFire);

    const leftFire = container.querySelector('#touch-left-fire');
    leftFire.addEventListener('touchstart', (e) => { e.preventDefault(); this.touch.fireHeld = true; this.game.lightAttack(); }, { passive: false });
    leftFire.addEventListener('touchend', () => { this.touch.fireHeld = false; });

    // Ergonomic arc buttons around Primary Fire (PUBG/FF layout)
    const arcButtons = [
      { label: 'AIM', act: () => { this.adsToggle = !this.adsToggle; this.game.heavyAttack(); }, right: 8, bottom: 146, size: 52, gold: true },
      { label: 'JMP', act: () => this.game.doJump(), right: 14, bottom: 8, size: 50 },
      { label: 'DGE', act: () => this.game.doDodge(), right: 84, bottom: 4, size: 50 },
      { label: 'COV', act: () => this.game.deployCover(), right: 148, bottom: 26, size: 48 },
      { label: 'LCK', act: () => this.game.cycleLockOn(), right: 152, bottom: 92, size: 46 },
      { label: 'Q', act: () => this.game.castAbility('ability1'), right: 140, bottom: 152, size: 46, cyan: true },
      { label: 'E', act: () => this.game.interactOrAbility2(), right: 84, bottom: 178, size: 46, cyan: true },
      { label: 'F', act: () => this.game.castAbility('ability3'), right: 26, bottom: 204, size: 46, cyan: true },
      { label: 'R', act: () => this.game.castAbility('ultimate'), right: 204, bottom: 108, size: 54, gold: true },
    ];
    for (const b of arcButtons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = b.label;
      const border = b.gold ? '#D9AD55' : b.cyan ? '#28D7FF' : 'rgba(184,194,206,0.5)';
      const bg = b.gold ? 'rgba(42,30,12,0.86)' : 'rgba(12,18,30,0.84)';
      el.style.cssText = `position:absolute;right:${b.right}px;bottom:${b.bottom}px;width:${b.size}px;height:${b.size}px;border-radius:50%;background:${bg};border:1.5px solid ${border};color:#E8E9E6;font-family:var(--font-display);font-weight:700;font-size:11px;pointer-events:auto;touch-action:none`;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); b.act(); }, { passive: false });
      rightPad.appendChild(el);
    }

    const joyZone = container.querySelector('#joy-zone');
    const joyBase = container.querySelector('#joy-base');
    const joyKnob = container.querySelector('#joy-knob');
    const sprintInd = container.querySelector('#joy-sprint-ind');

    joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.touch.moveId = t.identifier;
      this.touch.moveActive = true;
      const zr = joyZone.getBoundingClientRect();
      const bx = Math.max(70, Math.min(zr.width - 70, t.clientX - zr.left));
      const by = Math.max(70, Math.min(zr.height - 70, zr.bottom - t.clientY));
      joyBase.style.left = `${bx - 64}px`;
      joyBase.style.bottom = `${by - 64}px`;
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.moveId) {
          e.preventDefault();
          const rect = joyBase.getBoundingClientRect();
          const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
          let dx = t.clientX - cx, dy = t.clientY - cy;
          const max = 56;
          const mag = Math.hypot(dx, dy);
          this.touch.autoSprint = (dy < -max * 1.15);
          if (sprintInd) sprintInd.style.opacity = this.touch.autoSprint ? '1' : '0';
          if (mag > max) { dx = dx / mag * max; dy = dy / mag * max; }
          joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
          this.touch.moveX = dx / max;
          this.touch.moveY = dy / max;
        } else if (t.identifier === this.touch.lookId) {
          this.mouse.dx += (t.clientX - this.touch.lookLastX) * 1.5;
          this.mouse.dy += (t.clientY - this.touch.lookLastY) * 1.5;
          this.touch.lookLastX = t.clientX; this.touch.lookLastY = t.clientY;
        }
      }
    }, { passive: false });

    window.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.moveId) {
          this.touch.moveId = null; this.touch.moveActive = false; this.touch.autoSprint = false;
          this.touch.moveX = 0; this.touch.moveY = 0;
          if (sprintInd) sprintInd.style.opacity = '0';
          joyKnob.style.transform = 'translate(-50%,-50%)';
        }
        if (t.identifier === this.touch.lookId) this.touch.lookId = null;
      }
    });

    this.canvas.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      if (t.clientX > window.innerWidth * 0.42 && this.touch.lookId === null) {
        this.touch.lookId = t.identifier;
        this.touch.lookLastX = t.clientX; this.touch.lookLastY = t.clientY;
      }
    }, { passive: true });
  }

  showTouch(show) {
    if (this.touchContainer) this.touchContainer.style.display = show ? 'block' : 'none';
  }

  applyHudStyle({ scale = 1, opacity = 0.88 } = {}) {
    if (!this.touchContainer) return;
    this.touchContainer.style.opacity = String(opacity);
    const joy = this.touchContainer.querySelector('#joy-base');
    const btns = this.touchContainer.querySelector('#touch-right-pad');
    if (joy) joy.style.transform = `scale(${scale})`;
    if (btns) btns.style.transform = `scale(${scale})`;
  }

  /* ------------------------------ gamepad ------------------------------ */

  _pollGamepad() {
    if (!this.enabled) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const [lx, ly, rx, ry] = p.axes;
      if (Math.abs(rx) > 0.18) this.mouse.dx += rx * 14 * this.sensitivity;
      if (Math.abs(ry) > 0.18) this.mouse.dy += ry * 14 * this.sensitivity;
      this.padMove = { x: lx, y: ly };
      if (p.buttons[0]?.pressed) this.game.lightAttack();
      if (p.buttons[1]?.pressed) this.game.heavyAttack();
      if (p.buttons[2]?.pressed) this.game.doJump();
      if (p.buttons[4]?.pressed) this.game.castAbility('ability1');
      if (p.buttons[5]?.pressed) this.game.castAbility('ability2');
      if (p.buttons[6]?.pressed) this.game.castAbility('ability3');
      if (p.buttons[7]?.pressed) this.game.castAbility('ultimate');
      if (p.buttons[3]?.pressed) this.game.doDodge();
      break;
    }
  }

  /* ------------------------------ per-frame ------------------------------ */

  update(dt) {
    if (!this.enabled) return;
    this._pollGamepad();

    // Hold-to-Fire rapid combo support (desktop LMB held or mobile FIRE held)
    if (this.mouse.downLeft || this.touch?.fireHeld) {
      this._fireAccum += dt;
      if (this._fireAccum >= 0.30) {
        this._fireAccum = 0;
        this.game.lightAttack();
      }
    } else {
      this._fireAccum = 0;
    }

    const adsMult = this.isAiming() ? 0.65 : 1.0;
    const sens = this.sensitivity * 0.0024 * adsMult;
    this.camYaw -= this.mouse.dx * sens;
    this.camPitch = Math.max(-0.55, Math.min(0.85, this.camPitch + this.mouse.dy * sens));
    this.mouse.dx = 0; this.mouse.dy = 0;
    const desiredDist = this.isAiming() ? Math.min(this.camTargetDist, 3.85) : this.camTargetDist;
    this.camDist += (desiredDist - this.camDist) * (1 - Math.exp(-12 * dt));
  }

  /** Movement vector in world space (camera-relative). */
  getMoveVector() {
    let f = 0, s = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.autoSprint && f === 0 && s === 0) f = 1;
    if (this.touch?.moveActive) { f -= this.touch.moveY; s += this.touch.moveX; }
    if (this.padMove) { f -= this.padMove.y; s += this.padMove.x; }

    const forward = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    const v = forward.multiplyScalar(f).add(right.multiplyScalar(s));
    if (v.lengthSq() > 1) v.normalize();
    return { x: v.x, z: v.z, mag: Math.min(1, Math.hypot(v.x, v.z)) };
  }

  isAiming() { return this.adsHeld || this.adsToggle; }
  isSprinting() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.autoSprint || !!this.touch?.autoSprint; }
  isBlocking() { return this.keys.has('KeyC'); }

  /** Camera yaw used as the hero's aim direction. */
  getYaw() { return this.camYaw + Math.PI; }
}

export default InputController;
