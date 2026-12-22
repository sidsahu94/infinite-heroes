/**
 * INFINITE HEROES: Input + third-person camera controller
 * -------------------------------------------------------
 * Responsibilities:
 *  - keyboard/mouse capture (WASD move relative to camera, look, attacks)
 *  - sprint, jump, dodge (double-tap or Space), block/parry, lock-on cycling
 *  - ability hotkeys Q/E/F/R, interact E (context), chat Enter, pause Esc
 *  - touch controls: virtual stick + action buttons for tablets/phones
 *  - third-person orbit camera with occlusion avoidance and cinematic spring
 *  - mouse wheel zoom, controller support via Gamepad API
 */

import * as THREE from '../vendor/three/three.module.js';

export class InputController {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;
    this.keys = new Set();
    this.mouse = { dx: 0, dy: 0, downLeft: false, downRight: false, wheel: 0 };
    this.sensitivity = 1.2;
    this.pointerLocked = false;
    this.enabled = false;
    this.chatOpen = false;

    this.camYaw = Math.PI;
    this.camPitch = 0.16;
    this.camDist = 7.0;
    this.camTargetDist = 7.0;
    this.lastJumpTime = 0;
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
      if (['Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
      if (this.keys.has(e.code)) return; // ignore repeat
      this.keys.add(e.code);

      if (!this.enabled) return;
      switch (e.code) {
        case 'Space': {
          const now = performance.now();
          if (now - this.lastJumpTime < 280) { this.game.doDodge(); }
          else { this.game.doJump(); }
          this.lastJumpTime = now;
          break;
        }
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
      if (!this.enabled) return;
      if (e.code === 'KeyC') this.game.endBlock();
      if (e.code === 'Tab') this.tabHeld = false;
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.chatOpen) return;
      if (!this.pointerLocked && !('ontouchstart' in window)) this.requestPointerLock();
      if (e.button === 0) { this.mouse.downLeft = true; this.game.lightAttack(); }
      if (e.button === 2) { this.mouse.downRight = true; this.game.heavyAttack(); }
      if (e.button === 1) { e.preventDefault(); this.game.cycleLockOn(); }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.downLeft = false;
      if (e.button === 2) this.mouse.downRight = false;
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.camTargetDist = Math.max(3.5, Math.min(16, this.camTargetDist + e.deltaY * 0.01));
    }, { passive: false });

    // Pointer lock for smooth mouse look
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });
    window.addEventListener('mousemove', (e) => {
      if (this.chatOpen) return;
      if (this.pointerLocked || this.enabled) {
        this.mouse.dx += e.movementX || 0;
        this.mouse.dy += e.movementY || 0;
      }
    });

    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.downLeft = false; this.mouse.downRight = false; });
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

  /* ------------------------------ touch ------------------------------ */

  _initTouch() {
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (!isTouch) return;
    this.touch = { moveId: null, moveX: 0, moveY: 0, lookId: null, lookLastX: 0, lookLastY: 0, moveActive: false };

    // Build mobile control overlay
    const container = document.createElement('div');
    container.id = 'touch-controls';
    container.style.cssText = 'position:absolute;inset:0;z-index:55;pointer-events:none;display:none';
    container.innerHTML = `
      <div id="joy-base" style="position:absolute;bottom:40px;left:40px;width:140px;height:140px;border-radius:50%;border:2px solid rgba(95,201,255,0.3);background:rgba(5,7,13,0.4);pointer-events:auto;touch-action:none">
        <div id="joy-knob" style="position:absolute;top:50%;left:50%;width:56px;height:56px;border-radius:50%;background:rgba(95,201,255,0.5);transform:translate(-50%,-50%);pointer-events:none"></div>
      </div>
      <div id="touch-buttons" style="position:absolute;bottom:30px;right:24px;display:flex;flex-direction:column;gap:12px;align-items:flex-end;pointer-events:none"></div>
    `;
    document.getElementById('hud').appendChild(container);
    this.touchContainer = container;

    const buttons = [
      { label: 'ATK', act: () => this.game.lightAttack(), size: 64 },
      { label: 'HVY', act: () => this.game.heavyAttack(), size: 56 },
      { label: 'JMP', act: () => this.game.doJump(), size: 52 },
      { label: 'DGE', act: () => this.game.doDodge(), size: 52 },
      { label: 'Q', act: () => this.game.castAbility('ability1'), size: 48 },
      { label: 'E', act: () => this.game.interactOrAbility2(), size: 48 },
      { label: 'F', act: () => this.game.castAbility('ability3'), size: 48 },
      { label: 'COV', act: () => this.game.deployCover(), size: 48 },
      { label: 'R', act: () => this.game.castAbility('ultimate'), size: 52 },
    ];
    const btnRow = container.querySelector('#touch-buttons');
    // arrange in a grid-ish flow
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end;max-width:230px';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      el.style.cssText = `width:${b.size}px;height:${b.size}px;border-radius:50%;background:rgba(16,23,37,0.8);border:1.5px solid rgba(95,201,255,0.5);color:#e9f1ff;font-family:var(--font-display);font-weight:700;font-size:13px;pointer-events:auto;touch-action:none`;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); b.act(); });
      wrap.appendChild(el);
    }
    btnRow.appendChild(wrap);

    const joyBase = container.querySelector('#joy-base');
    const joyKnob = container.querySelector('#joy-knob');

    joyBase.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.touch.moveId = t.identifier; this.touch.moveActive = true;
    }, { passive: false });
    window.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.moveId) {
          e.preventDefault();
          const rect = joyBase.getBoundingClientRect();
          const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
          let dx = t.clientX - cx, dy = t.clientY - cy;
          const max = 55;
          const mag = Math.hypot(dx, dy);
          if (mag > max) { dx = dx / mag * max; dy = dy / mag * max; }
          joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
          this.touch.moveX = dx / max;
          this.touch.moveY = dy / max;
        } else if (t.identifier === this.touch.lookId) {
          this.mouse.dx += (t.clientX - this.touch.lookLastX) * 1.4;
          this.mouse.dy += (t.clientY - this.touch.lookLastY) * 1.4;
          this.touch.lookLastX = t.clientX; this.touch.lookLastY = t.clientY;
        }
      }
    }, { passive: false });
    window.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.moveId) {
          this.touch.moveId = null; this.touch.moveActive = false;
          this.touch.moveX = 0; this.touch.moveY = 0;
          joyKnob.style.transform = 'translate(-50%,-50%)';
        }
        if (t.identifier === this.touch.lookId) this.touch.lookId = null;
      }
    });

    // right half of screen = look
    this.canvas.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      if (t.clientX > window.innerWidth * 0.4 && this.touch.lookId === null) {
        this.touch.lookId = t.identifier;
        this.touch.lookLastX = t.clientX; this.touch.lookLastY = t.clientY;
      }
    }, { passive: true });
  }

  showTouch(show) {
    if (this.touchContainer) this.touchContainer.style.display = show ? 'block' : 'none';
  }

  applyHudStyle({ scale = 1, opacity = 0.85 } = {}) {
    if (!this.touchContainer) return;
    this.touchContainer.style.opacity = String(opacity);
    const joy = this.touchContainer.querySelector('#joy-base');
    const btns = this.touchContainer.querySelector('#touch-buttons');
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

    // Camera rotation from mouse
    const sens = this.sensitivity * 0.0022;
    this.camYaw -= this.mouse.dx * sens;
    this.camPitch = Math.max(-0.6, Math.min(0.9, this.camPitch + this.mouse.dy * sens));
    this.mouse.dx = 0; this.mouse.dy = 0;
    this.camDist += (this.camTargetDist - this.camDist) * (1 - Math.exp(-10 * dt));
  }

  /** Movement vector in world space (camera-relative). */
  getMoveVector() {
    let f = 0, s = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.touch?.moveActive) { f -= this.touch.moveY; s += this.touch.moveX; }
    if (this.padMove) { f -= this.padMove.y; s += this.padMove.x; }

    // camera-relative basis
    const forward = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    const v = forward.multiplyScalar(f).add(right.multiplyScalar(s));
    if (v.lengthSq() > 1) v.normalize();
    return { x: v.x, z: v.z, mag: Math.min(1, Math.hypot(v.x, v.z)) };
  }

  isSprinting() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'); }
  isBlocking() { return this.keys.has('KeyC'); }

  /** Camera yaw used as the hero's facing when moving. */
  getYaw() { return this.camYaw + Math.PI; }
}

export default InputController;
