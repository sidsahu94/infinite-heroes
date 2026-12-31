/**
 * INFINITE HEROES: CGI / Volumetric Visual Effects Layer
 * -------------------------------------------------------
 * Multi-stage additive plasma beams, crescent blade slash arcs, double-ring
 * distortion shockwaves, floor-bouncing spark showers, floating damage numbers,
 * and dynamic crosshair hitmarker feedback.
 */

import * as THREE from '../vendor/three/three.module.js';

export class FX {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.effects = [];
    this.numberPool = [];
    this.numbers = [];
    this.shakeAmount = 0;
    this.shakeDecay = 5;

    this.geo = {
      sphere: new THREE.SphereGeometry(1, 10, 8),
      ring: new THREE.TorusGeometry(1, 0.06, 6, 36),
      slash: new THREE.TorusGeometry(1.35, 0.075, 6, 26, Math.PI * 0.88),
      plane: new THREE.PlaneGeometry(1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 14, 1, true),
      bolt: new THREE.BoxGeometry(1, 1, 1),
    };
    this.flashLights = [];
  }

  /** Transient dynamic light flash for explosions, muzzle strikes & ultimates (capped <= 2). */
  flashLight(x, y, z, color = 0x28D7FF, intensity = 5.5, distance = 15, ttl = 0.24) {
    if (this.flashLights.length >= 2) {
      const old = this.flashLights.shift();
      this.scene.remove(old);
    }
    const pl = new THREE.PointLight(color, intensity, distance, 2);
    pl.position.set(x, y, z);
    pl.userData.baseIntensity = intensity;
    this.flashLights.push(pl);
    return this.add(pl, ttl, (mesh, _dt, life, lifeTtl) => {
      mesh.intensity = (mesh.userData.baseIntensity || 5) * Math.max(0, 1 - life / lifeTtl);
      if (life >= lifeTtl) {
        const idx = this.flashLights.indexOf(mesh);
        if (idx >= 0) this.flashLights.splice(idx, 1);
      }
    });
  }

  add(mesh, ttl, update) {
    mesh.userData.ttl = ttl;
    mesh.userData.life = 0;
    mesh.userData.update = update;
    this.scene.add(mesh);
    this.effects.push(mesh);
    return mesh;
  }

  burst(x, y, z, color, count = 14, speed = 6, size = 0.085) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.geo.sphere, mat.clone());
      m.position.set(x, y, z);
      m.scale.setScalar(size * (0.5 + Math.random() * 0.75));
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.95 + 0.1, Math.random() - 0.5).normalize();
      const v = speed * (0.5 + Math.random());
      m.userData.vel = dir.multiplyScalar(v);
      this.add(m, 0.34 + Math.random() * 0.28, (mesh, dt, life, ttl) => {
        mesh.userData.vel.y -= 15 * dt;
        mesh.position.addScaledVector(mesh.userData.vel, dt);
        if (mesh.position.y < 0.08) {
          mesh.position.y = 0.08;
          mesh.userData.vel.y = Math.abs(mesh.userData.vel.y) * 0.42;
        }
        mesh.material.opacity = Math.max(0, 1 - life / ttl);
        mesh.scale.multiplyScalar(Math.max(0.2, 1 - dt * 1.5));
      });
    }
  }

  /** Sweeping glowing crescent slash arc for melee / heavy strikes. */
  slashArc(x, y, z, yaw, color = 0x28D7FF, scale = 1.0, heavy = false) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(this.geo.slash, mat);
    m.position.set(x + Math.sin(yaw) * 0.75, y + 1.15, z + Math.cos(yaw) * 0.75);
    m.rotation.order = 'YXZ';
    m.rotation.y = yaw - Math.PI * 0.42;
    m.rotation.x = Math.PI * 0.5 + (heavy ? 0.28 : (Math.random() - 0.5) * 0.45);
    m.rotation.z = heavy ? -0.35 : 0.25;
    m.scale.setScalar(scale * (heavy ? 1.35 : 0.95));
    this.add(m, heavy ? 0.32 : 0.22, (mesh, dt, life, ttl) => {
      const k = life / ttl;
      mesh.rotation.z += dt * (heavy ? 9.5 : 13.0);
      mesh.scale.setScalar(scale * (heavy ? 1.35 : 0.95) * (1 + k * 0.42));
      mesh.material.opacity = 0.92 * (1 - k);
    });
    const core = new THREE.Mesh(
      this.geo.slash,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    core.position.copy(m.position);
    core.rotation.copy(m.rotation);
    core.scale.setScalar(scale * 0.78);
    this.add(core, 0.16, (mesh, _dt, life, ttl) => { mesh.material.opacity = 0.9 * (1 - life / ttl); });
  }

  /** Bright impact flash + ground ring pulse. */
  impact(x, y, z, color, scale = 1) {
    const m = new THREE.Mesh(this.geo.sphere, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.position.set(x, y, z);
    m.scale.setScalar(0.14 * scale);
    this.add(m, 0.18, (mesh, _dt, life, ttl) => {
      const k = life / ttl;
      mesh.scale.setScalar((0.14 + k * 0.72) * scale);
      mesh.material.opacity = 1 - k;
    });
  }

  shockwave(x, z, color, maxRadius = 10, ttl = 0.6) {
    const m = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.16, z);
    m.scale.setScalar(0.4);
    this.add(m, ttl, (mesh, _dt, life, t) => {
      const k = life / t;
      mesh.scale.setScalar(0.4 + maxRadius * Math.pow(k, 0.78));
      mesh.material.opacity = 0.92 * (1 - k);
    });
    // Secondary trailing plasma echo ring
    const echo = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    echo.rotation.x = -Math.PI / 2;
    echo.position.set(x, 0.2, z);
    echo.scale.setScalar(0.25);
    return this.add(echo, ttl * 0.75, (mesh, _dt, life, t) => {
      const k = life / t;
      mesh.scale.setScalar(0.25 + maxRadius * 0.68 * k);
      mesh.material.opacity = 0.55 * (1 - k);
    });
  }

  beam(x, z, yaw, range, width, color, ttl = 0.35) {
    const geo = new THREE.CylinderGeometry(width * 0.42, width * 0.62, range, 14, 1, true);
    geo.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.position.set(x + Math.sin(yaw) * range / 2, 1.2, z + Math.cos(yaw) * range / 2);
    m.rotation.y = yaw;
    this.add(m, ttl, (mesh, dt, life, t) => {
      const k = life / t;
      mesh.material.opacity = 0.75 * (1 - k);
      mesh.rotation.z += dt * 10;
      const pulse = 1 + Math.sin(life * 45) * 0.16;
      mesh.scale.set(pulse, pulse, 1);
    });
    const coreGeo = new THREE.CylinderGeometry(width * 0.16, width * 0.16, range, 10);
    coreGeo.rotateX(Math.PI / 2);
    const coreM = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    coreM.position.copy(m.position); coreM.rotation.y = yaw;
    this.add(coreM, ttl, (mesh, _dt, life, t) => { mesh.material.opacity = 1 - life / t; });
  }

  lightning(points, color, ttl = 0.4) {
    if (!points || points.length < 2) return;
    const curvePts = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const segs = 6;
      for (let s = 0; s < segs; s++) {
        const t = s / segs;
        const jitter = (s === 0 ? 0 : 1) * 0.65;
        curvePts.push(new THREE.Vector3(
          a.x + (b.x - a.x) * t + (Math.random() - 0.5) * jitter,
          1.4 + (Math.random() - 0.5) * jitter * 0.65,
          a.z + (b.z - a.z) * t + (Math.random() - 0.5) * jitter,
        ));
      }
    }
    curvePts.push(new THREE.Vector3(points[points.length - 1].x, 1.4, points[points.length - 1].z));
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const geo = new THREE.TubeGeometry(curve, curvePts.length * 2, 0.065, 5, false);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.add(m, ttl, (mesh, _dt, life, t) => { mesh.material.opacity = 1 - life / t; });
    if (points.length) this.burst(points[points.length - 1].x, 1.4, points[points.length - 1].z, color, 10, 6, 0.11);
  }

  shieldBubble(x, y, z, radius, color) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 22, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    m.position.set(x, y + 1, z);
    const wire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(radius * 1.01, 2),
      new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.4 }),
    );
    m.add(wire);
    this.add(m, 5, (mesh, dt, life, t) => {
      mesh.material.opacity = 0.24 * (1 - Math.pow(life / t, 3));
      mesh.rotation.y += dt * 0.65;
    });
  }

  zone(x, z, radius, color, ttl) {
    const m = new THREE.Mesh(this.geo.cyl, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    m.position.set(x, 0.6, z); m.scale.set(radius, 1.5, radius);
    this.add(m, ttl / 1000, (mesh, dt, life) => {
      mesh.material.opacity = 0.16 + 0.16 * Math.sin(life * 12);
      mesh.rotation.y += dt * 1.8;
    });
  }

  telegraphCircle(x, z, radius, until, color = 0xff4444) {
    const m = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.1, z);
    m.scale.setScalar(radius);
    const ttl = Math.max(0.2, (until - performance.now()) / 1000);
    this.add(m, ttl, (mesh, _dt, life, t) => {
      mesh.material.opacity = 0.2 + 0.55 * (life / t);
      mesh.scale.setScalar(radius * (0.85 + 0.15 * (life / t)));
    });
    const fill = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.16, depthWrite: false,
    }));
    fill.rotation.x = -Math.PI / 2; fill.position.set(x, 0.09, z);
    this.add(fill, ttl, (mesh, _dt, life, t) => { mesh.material.opacity = 0.06 + 0.16 * (life / t); });
  }

  telegraphLine(x, z, yaw, range, width, until, color = 0xff4444) {
    const ttl = Math.max(0.2, (until - performance.now()) / 1000);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, range), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = -yaw;
    m.position.set(x + Math.sin(yaw) * range / 2, 0.09, z + Math.cos(yaw) * range / 2);
    this.add(m, ttl, (mesh, _dt, life, t) => { mesh.material.opacity = 0.12 + 0.32 * (life / t); });
  }

  /** Flash center reticle hitmarker on confirmed server hit/crit. */
  flashHitmarker(crit = false) {
    const hm = document.getElementById('hitmarker');
    if (!hm) return;
    hm.classList.remove('active', 'crit');
    void hm.offsetWidth;
    hm.classList.add('active');
    if (crit) hm.classList.add('crit');
    clearTimeout(this._hmTimer);
    this._hmTimer = setTimeout(() => hm.classList.remove('active', 'crit'), crit ? 220 : 140);
  }

  damageNumber(x, y, z, amount, opts = {}) {
    const div = document.createElement('div');
    div.className = 'dmg-number' + (opts.crit ? ' crit' : '') + (opts.ult ? ' ult' : '') + (opts.heal ? ' heal' : '');
    div.textContent = opts.prefix ? `${opts.prefix}${amount}` : amount;
    this.numbers.push({
      el: div, x, y, z, life: 0,
      ttl: 1.1, vy: 2.3 + Math.random() * 0.8,
      vx: (Math.random() - 0.5) * 1.2,
    });
    const layer = document.getElementById('dmg-layer');
    if (!layer) return;
    layer.appendChild(div);
  }

  screenShake(amount) { this.shakeAmount = Math.min(1.5, this.shakeAmount + amount); }

  getShakeOffset() {
    if (this.shakeAmount <= 0.01) return { x: 0, y: 0 };
    return {
      x: (Math.random() - 0.5) * this.shakeAmount * 0.35,
      y: (Math.random() - 0.5) * this.shakeAmount * 0.35,
    };
  }

  update(dt) {
    this.shakeAmount = Math.max(0, this.shakeAmount - this.shakeDecay * dt);

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const m = this.effects[i];
      m.userData.life += dt;
      if (m.userData.life >= m.userData.ttl) {
        this.scene.remove(m);
        if (m.geometry && !Object.values(this.geo).includes(m.geometry)) m.geometry.dispose();
        if (m.material) m.material.dispose();
        this.effects.splice(i, 1);
      } else if (m.userData.update) {
        m.userData.update(m, dt, m.userData.life, m.userData.ttl);
      }
    }

    const w = window.innerWidth, h = window.innerHeight;
    const v = new THREE.Vector3();
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life += dt;
      if (n.life >= n.ttl) {
        n.el.remove();
        this.numbers.splice(i, 1);
        continue;
      }
      n.y += n.vy * dt;
      n.vy -= 4.5 * dt;
      n.x += n.vx * dt;
      v.set(n.x, n.y, n.z).project(this.camera);
      if (v.z > 1) { n.el.style.display = 'none'; continue; }
      n.el.style.display = 'block';
      n.el.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
      n.el.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
      n.el.style.opacity = Math.max(0, 1 - Math.pow(n.life / n.ttl, 2));
    }
  }

  clear() {
    for (const m of this.effects) this.scene.remove(m);
    this.effects.length = 0;
    for (const n of this.numbers) n.el.remove();
    this.numbers.length = 0;
    this.shakeAmount = 0;
  }
}

export default FX;
