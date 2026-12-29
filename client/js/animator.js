/**
 * INFINITE HEROES: Procedural Animator
 * -------------------------------------
 * Drives the hierarchical hero rigs with layered procedural animation:
 *   - locomotion blend (idle ↔ walk ↔ sprint) driven by speed
 *   - airborne pose
 *   - light/heavy attack swings with per-hero timing
 *   - block, dodge-roll, ability cast, stagger, downed poses
 *   - breathing, head look, cape/scarf sway
 *
 * This is authored animation logic (no mocap assets are shipped), designed so
 * every hero reads differently: Bulwark plants and swings wide, Whisper crouches
 * and flicks, Voltgar floats and crackles, Vector holds a bladed guard.
 */

export class Animator {
  constructor() {
    this.t = 0;
  }

  update(actor, dt, remoteState) {
    this.t += dt;
    const { parts } = actor;
    if (!parts) return;
    const t = this.t + (actor.phaseOffset || 0);
    const speed = actor.visualSpeed || 0;
    const maxSpeed = actor.heroStats?.sprintSpeed || 9;
    const moveFrac = Math.min(1, speed / maxSpeed);

    const state = actor.animState || 'idle';
    const heroId = actor.heroId;

    // Reset to neutral each frame
    let hipsY = 0.95, torsoRotX = 0, torsoRotY = 0, torsoRotZ = 0;
    let headRotY = 0, headRotX = 0;
    let armLX = 0, armRX = 0, armLZ = 0.06, armRZ = -0.06;
    let legLX = 0, legRX = 0;

    // ---- Base stance per hero (silhouette personality) ----
    const stance = STANCE[heroId] || STANCE.vector_warden;
    hipsY = stance.hipsY;
    armLZ = stance.armLZ; armRZ = stance.armRZ;
    torsoRotX = stance.torsoRotX;

    // ---- Locomotion ----
    if (state !== 'downed' && state !== 'stagger') {
      const stride = Math.sin(t * (6 + moveFrac * 7)) * moveFrac;
      legLX = stride * 0.9;
      legRX = -stride * 0.9;
      armLX = -stride * 0.8;
      armRX = stride * 0.8;
      hipsY += Math.abs(Math.sin(t * (6 + moveFrac * 7))) * 0.06 * moveFrac;
      torsoRotX += moveFrac * 0.16;
      torsoRotY = Math.sin(t * (6 + moveFrac * 7)) * 0.04 * moveFrac;
      // sprint lean
      if (state === 'sprint') torsoRotX += 0.12;

      // idle breathing / hero-specific idle motion
      const breathe = Math.sin(t * 1.6) * 0.012;
      hipsY += breathe * (1 - moveFrac);
      if (state === 'idle') {
        headRotY = Math.sin(t * 0.5) * 0.18;
        if (heroId === 'vector_warden') { armRZ = -0.5; armRX = -0.35 + Math.sin(t * 1.6) * 0.04; }
        if (heroId === 'bulwark_seven') { armLZ = 0.35; armRZ = -0.35; torsoRotY = Math.sin(t * 0.7) * 0.06; }
        if (heroId === 'voltgar') { armLZ = 0.5 + Math.sin(t * 1.1) * 0.1; armRZ = -0.5 - Math.sin(t * 1.1 + 1) * 0.1; hipsY += Math.sin(t * 1.1) * 0.05; }
        if (heroId === 'whisper') { torsoRotX += 0.14; armLZ = 0.3; armRZ = -0.3; headRotY = Math.sin(t * 0.8) * 0.3; }
      }
    }

    // ---- Airborne ----
    if (state === 'airborne') {
      legLX = 0.5; legRX = -0.25;
      armLZ = 0.9; armRZ = -0.9;
      torsoRotX = -0.08;
    }

    // ---- Attack swings ----
    if (state === 'attack_light' || state === 'attack_heavy') {
      const heavy = state === 'attack_heavy';
      const dur = heavy ? 0.5 : 0.28;
      const k = Math.min(1, (actor.attackElapsed || 0) / dur);
      const swing = Math.sin(k * Math.PI);
      if (actor.attackArm === 'right' || !actor.attackArm) {
        armRX = -2.35 * swing;
        armRZ = -0.35 - swing * 0.55;
        torsoRotY = -0.68 * swing;
        armLX = 0.45 * swing;
      } else {
        armLX = -2.35 * swing;
        armLZ = 0.35 + swing * 0.55;
        torsoRotY = 0.68 * swing;
        armRX = 0.45 * swing;
      }
      if (heavy) {
        torsoRotX += 0.38 * swing;
        hipsY -= swing * 0.14;
        armRX += 0.42 * swing;
      }
      headRotY = 0;
    }

    // ---- Block / Precision Aim ----
    if (state === 'block') {
      armLZ = 1.25; armRZ = -1.25; armLX = -1.2; armRX = -1.2;
      torsoRotX += 0.2; hipsY -= 0.06;
    }
    // ---- Dodge dash spin ----
    if (state === 'dodge') {
      const dk = Math.min(1, (actor.dodgeTimer !== undefined ? (0.3 - actor.dodgeTimer) / 0.3 : 0.5));
      torsoRotX += 1.15 + Math.sin(dk * Math.PI) * 0.5;
      torsoRotY += dk * Math.PI * 2;
      hipsY -= 0.22;
      armLZ = 0.9; armRZ = -0.9;
    }
    // ---- Casting ----
    if (state === 'cast') {
      const k = Math.min(1, (actor.castElapsed || 0) / 0.4);
      const push = Math.sin(k * Math.PI);
      armRZ = -0.35 - push * 0.9;
      armRX = -1.4 * push;
      armLZ = 0.4 + push * 0.3;
      torsoRotX -= 0.15 * push;
    }
    // ---- Stagger ----
    if (state === 'stagger') {
      torsoRotX = -0.4; torsoRotY = Math.sin(t * 20) * 0.2; hipsY -= 0.1;
      armLZ = 1.2; armRZ = -1.2;
    }
    // ---- Downed ----
    if (state === 'downed' || state === 'dead') {
      torsoRotX = -1.4; hipsY = 0.32;
      armLZ = 1.4; armRZ = -1.4; legLX = 0.4; legRX = 0.2;
    }

    // ---- Apply with smoothing ----
    const s = 1 - Math.exp(-16 * dt);
    const lerp = (cur, target) => cur + (target - cur) * s;

    parts.hips.position.y = lerp(parts.hips.position.y, hipsY);
    parts.torso.rotation.x = lerp(parts.torso.rotation.x, torsoRotX);
    parts.torso.rotation.y = lerp(parts.torso.rotation.y, torsoRotY);
    parts.torso.rotation.z = lerp(parts.torso.rotation.z, torsoRotZ);
    parts.head.rotation.y = lerp(parts.head.rotation.y, headRotY);
    parts.head.rotation.x = lerp(parts.head.rotation.x, headRotX);
    parts.armL.rotation.x = lerp(parts.armL.rotation.x, armLX);
    parts.armR.rotation.x = lerp(parts.armR.rotation.x, armRX);
    parts.armL.rotation.z = lerp(parts.armL.rotation.z, armLZ);
    parts.armR.rotation.z = lerp(parts.armR.rotation.z, armRZ);
    parts.legL.rotation.x = lerp(parts.legL.rotation.x, legLX);
    parts.legR.rotation.x = lerp(parts.legR.rotation.x, legRX);

    // Flowing cape / mantle sway & sprint wind billow
    if (parts.capes?.length) {
      const flutter = Math.sin(t * (2.6 + moveFrac * 5.2)) * (0.045 + moveFrac * 0.14);
      const lift = 0.08 + moveFrac * 0.42 + (state === 'airborne' ? 0.28 : 0);
      for (const cape of parts.capes) {
        cape.rotation.x = lerp(cape.rotation.x, lift + flutter);
        cape.rotation.z = lerp(cape.rotation.z, Math.cos(t * 2.1) * 0.04);
      }
    }

    // Glow pulse on emissive parts
    if (actor.glowParts) {
      const pulse = 0.75 + Math.sin(t * 3) * 0.25;
      for (const p of actor.glowParts) {
        if (p.material && p.material.emissiveIntensity !== undefined) {
          p.material.emissiveIntensity = (actor.glowBase || 1.5) * pulse;
        }
      }
    }
  }
}

const STANCE = {
  vector_warden: { hipsY: 0.95, armLZ: 0.06, armRZ: -0.06, torsoRotX: 0.02 },
  bulwark_seven: { hipsY: 0.98, armLZ: 0.18, armRZ: -0.18, torsoRotX: 0.04 },
  voltgar: { hipsY: 1.02, armLZ: 0.1, armRZ: -0.1, torsoRotX: 0.0 },
  whisper: { hipsY: 0.86, armLZ: 0.12, armRZ: -0.12, torsoRotX: 0.16 },
};

export default Animator;
