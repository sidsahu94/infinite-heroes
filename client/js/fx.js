/**
 * INFINITE HEROES: Visual effects layer
 * --------------------------------------
 * Pooled particle bursts, ability VFX (beams, shockwave rings, lightning,
 * barriers), floating damage numbers, telegraphs and camera shake hooks.
 * Everything is driven by authoritative server events: the client only renders.
 */

import * as THREE from '../vendor/three/three.module.js';

export class FX {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.effects = [];        // { mesh, life, ttl, update }
    this.numberPool = [];
    this.numbers = [];
    this.shakeAmount = 0;
    this.shakeDecay = 5;

    // shared geometries/materials
    this.geo = {
      sphere: new THREE.SphereGeometry(1, 10, 8),
      ring: new THREE.TorusGeometry(1, 0.06, 6, 32),
      plane: new THREE.PlaneGeometry(1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 12, 1, true),
      bolt: new THREE.BoxGeometry(1, 1, 1),
    };
  }

  /* ------------------------------ core primitives ------------------------------ */

  add(mesh, ttl, update) {
    mesh.userData.ttl = ttl;
    mesh.userData.life = 0;
    mesh.userData.update = update;
    this.scene.add(mesh);
    this.effects.push(mesh);
    return mesh;
  }

  burst(x, y, z, color, count = 14, speed = 6, size = 0.085) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.geo.sphere, mat.clone());
      m.position.set(x, y, z);
      m.scale.setScalar(size * (0.5 + Math.random() * 0.7));
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize();
      const v = speed * (0.5 + Math.random());
      m.userData.vel = dir.multiplyScalar(v);
      this.add(m, 0.32 + Math.random() * 0.26, (mesh, dt, life, ttl) => {
        mesh.userData.vel.y -= 14 * dt;
        mesh.position.addScaledVector(mesh.userData.vel, dt);
        mesh.material.opacity = Math.max(0, 1 - life / ttl);
        mesh.scale.multiplyScalar(1 - dt * 1.6);
      });
    }
  }

  /** Small bright impact flash at a hit location. */
  impact(x, y, z, color, scale = 1) {
    const m = new THREE.Mesh(this.geo.sphere, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.position.set(x, y, z);
    m.scale.setScalar(0.12 * scale);
    this.add(m, 0.16, (mesh, dt, life, ttl) => {
      const k = life / ttl;
      mesh.scale.setScalar((0.12 + k * 0.6) * scale);
      mesh.material.opacity = 1 - k;
    });
  }

  shockwave(x, z, color, maxRadius = 10, ttl = 0.6) {
    const m = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.15, z);
    m.scale.setScalar(0.4);
    return this.add(m, ttl, (mesh, dt, life, t) => {
      const k = life / t;
      mesh.scale.setScalar(0.4 + maxRadius * k);
      mesh.material.opacity = 0.9 * (1 - k);
    });
  }

  beam(x, z, yaw, range, width, color, ttl = 0.35) {
    const geo = new THREE.BoxGeometry(width, 1.2, range);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.position.set(x + Math.sin(yaw) * range / 2, 1.2, z + Math.cos(yaw) * range / 2);
    m.rotation.y = yaw;
    this.add(m, ttl, (mesh, dt, life, t) => {
      mesh.material.opacity = 0.85 * (1 - life / t);
      mesh.scale.y = 1 + Math.sin(life * 40) * 0.2;
    });
    // core line
    const coreM = new THREE.Mesh(new THREE.BoxGeometry(width * 0.3, 1.4, range), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    coreM.position.copy(m.position); coreM.rotation.y = yaw;
    this.add(coreM, ttl, (mesh, dt, life, t) => { mesh.material.opacity = 1 - life / t; });
  }

  lightning(points, color, ttl = 0.4) {
    if (!points || points.length < 2) return;
    const curvePts = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const segs = 6;
      for (let s = 0; s < segs; s++) {
        const t = s / segs;
        const jitter = (s === 0 ? 0 : 1) * 0.6;
        curvePts.push(new THREE.Vector3(
          a.x + (b.x - a.x) * t + (Math.random() - 0.5) * jitter,
          1.4 + (Math.random() - 0.5) * jitter * 0.6,
          a.z + (b.z - a.z) * t + (Math.random() - 0.5) * jitter,
        ));
      }
    }
    curvePts.push(new THREE.Vector3(points[points.length - 1].x, 1.4, points[points.length - 1].z));
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const geo = new THREE.TubeGeometry(curve, curvePts.length * 2, 0.06, 5, false);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.add(m, ttl, (mesh, dt, life, t) => { mesh.material.opacity = 1 - life / t; });
    if (points.length) this.burst(points[points.length - 1].x, 1.4, points[points.length - 1].z, color, 8, 5, 0.1);
  }

  shieldBubble(x, y, z, radius, color) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 20, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    m.position.set(x, y + 1, z);
    const wire = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 12, 8),
      new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.35 }),
    );
    m.add(wire);
    this.add(m, 5, (mesh, dt, life, t) => {
      mesh.material.opacity = 0.22 * (1 - Math.pow(life / t, 3));
      mesh.rotation.y += dt * 0.6;
    });
  }

  zone(x, z, radius, color, ttl) {
    const m = new THREE.Mesh(this.geo.cyl, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    m.position.set(x, 0.6, z); m.scale.set(radius, 1.4, radius);
    this.add(m, ttl / 1000, (mesh, dt, life, t) => {
      mesh.material.opacity = 0.15 + 0.15 * Math.sin(life * 12);
      mesh.rotation.y += dt * 1.5;
    });
  }

  telegraphCircle(x, z, radius, until, color = 0xff4444) {
    const m = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.1, z);
    m.scale.setScalar(radius);
    const ttl = Math.max(0.2, (until - (performance.now())) / 1000);
    this.add(m, ttl, (mesh, dt, life, t) => {
      mesh.material.opacity = 0.2 + 0.5 * (life / t);
      mesh.scale.setScalar(radius * (0.85 + 0.15 * (life / t)));
    });
    const fill = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.14, depthWrite: false,
    }));
    fill.rotation.x = -Math.PI / 2; fill.position.set(x, 0.09, z);
    this.add(fill, ttl, (mesh, dt, life, t) => { mesh.material.opacity = 0.05 + 0.14 * (life / t); });
  }

  telegraphLine(x, z, yaw, range, width, until, color = 0xff4444) {
    const ttl = Math.max(0.2, (until - performance.now()) / 1000);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, range), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = -yaw;
    m.position.set(x + Math.sin(yaw) * range / 2, 0.09, z + Math.cos(yaw) * range / 2);
    this.add(m, ttl, (mesh, dt, life, t) => { mesh.material.opacity = 0.1 + 0.3 * (life / t); });
  }

  /* ------------------------------ damage numbers ------------------------------ */

  damageNumber(x, y, z, amount, opts = {}) {
    const div = document.createElement('div');
    div.className = 'dmg-number' + (opts.crit ? ' crit' : '') + (opts.ult ? ' ult' : '') + (opts.heal ? ' heal' : '');
    div.textContent = opts.prefix ? `${opts.prefix}${amount}` : amount;
    this.numbers.push({
      el: div, x, y, z, life: 0,
      ttl: 1.1, vy: 2.2 + Math.random() * 0.8,
      vx: (Math.random() - 0.5) * 1.2,
    });
    const layer = document.getElementById('dmg-layer');
    if (!layer) return; // HUD not mounted (e.g. leaving a mission mid-event)
    layer.appendChild(div);
  }

  screenShake(amount) { this.shakeAmount = Math.min(1.4, this.shakeAmount + amount); }

  /* ------------------------------ update ------------------------------ */

  update(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const m = this.effects[i];
      m.userData.life += dt;
      if (m.userData.life >= m.userData.ttl) {
        this.scene.remove(m);
        m.geometry?.dispose?.();
        if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose()); else m.material?.dispose?.();
        this.effects.splice(i, 1);
        continue;
      }
      m.userData.update?.(m, dt, m.userData.life, m.userData.ttl);
    }

    // Project DOM damage numbers onto the screen
    const v = new THREE.Vector3();
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life += dt;
      n.y += n.vy * dt;
      n.x += n.vx * dt;
      n.vy -= 5 * dt;
      if (n.life >= n.ttl) { n.el.remove(); this.numbers.splice(i, 1); continue; }
      v.set(n.x, n.y, n.z).project(this.camera);
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      const scale = 1 - Math.pow(n.life / n.ttl, 2);
      n.el.style.transform = `translate(-50%,-50%) translate(${sx}px,${sy}px) scale(${0.6 + scale * 0.7})`;
      n.el.style.opacity = String(Math.min(1, (1 - n.life / n.ttl) * 1.5));
    }

    this.shakeAmount = Math.max(0, this.shakeAmount - this.shakeDecay * dt);
  }

  getShakeOffset() {
    if (this.shakeAmount <= 0.001) return { x: 0, y: 0 };
    const s = this.shakeAmount * 0.12;
    return { x: (Math.random() - 0.5) * s, y: (Math.random() - 0.5) * s };
  }
}

export default FX;
