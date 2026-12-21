/**
 * INFINITE HEROES: Procedural character models
 * ---------------------------------------------
 * Every hero is built from primitives at load time with a DISTINCT silhouette
 * and distinctive kit, not a recolour of the same mesh:
 *
 *   Vector Warden : slim armoured suit, shoulder thruster pods, gauntlet blades,
 *                    visor slit, antenna fin
 *   Bulwark Seven : wide heavy frame, oversized shoulder plates, back-mounted
 *                    shield crest, exposed arms, helmet with jaw guard
 *   Voltgar       : tall lean build, bolt-shaped shoulder spikes, braided
 *                    conductor dreadlocks, arcing coil on the chest
 *   Whisper       : low crouched stance, hood + face wrap, twin blade sheaths,
 *                    scarf, no helmet crest
 *
 * The rigs are simple hierarchical groups (hips → torso → head/arms) which the
 * animator module drives procedurally. This is entirely original geometry.
 */

import * as THREE from '../vendor/three/three.module.js';
import { COSMETIC_CATALOG, MATERIAL_FINISHES } from '../../shared/customization.js';

const MAT_CACHE = new Map();
let SUIT_TEX = null;
function getSuitTexture() {
  if (SUIT_TEX || typeof document === 'undefined') return SUIT_TEX;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, 0, 128, 128);
    // Micro carbon-hex & armor panel seams
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < 128; y += 16) {
      for (let x = 0; x < 128; x += 16) {
        const ox = (y / 16) % 2 === 0 ? 0 : 8;
        ctx.strokeRect(x + ox, y, 14, 14);
      }
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 64); ctx.lineTo(128, 64);
    ctx.moveTo(64, 0); ctx.lineTo(64, 128);
    ctx.stroke();
  }
  SUIT_TEX = new THREE.CanvasTexture(c);
  SUIT_TEX.wrapS = THREE.RepeatWrapping;
  SUIT_TEX.wrapT = THREE.RepeatWrapping;
  SUIT_TEX.repeat.set(2, 2);
  return SUIT_TEX;
}

function mat(color, opts = {}) {
  const key = `${color}_${JSON.stringify(opts)}`;
  if (MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  const m = new THREE.MeshStandardMaterial({
    color,
    map: opts.textured ? getSuitTexture() : null,
    roughness: opts.roughness ?? 0.48,
    metalness: opts.metalness ?? 0.45,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
  });
  if (opts.fresnelColor !== undefined) {
    const rimCol = new THREE.Color(opts.fresnelColor);
    m.customProgramCacheKey = () => `fresnel_${rimCol.getHexString()}`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: rimCol };
      shader.fragmentShader = `uniform vec3 uRimColor;\n` + shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `vec3 _vDir = normalize(vViewPosition);
         float _rim = pow(1.0 - clamp(abs(dot(normal, _vDir)), 0.0, 1.0), 2.6);
         gl_FragColor.rgb += uRimColor * _rim * 0.55;
         #include <dithering_fragment>`,
      );
    };
  }
  MAT_CACHE.set(key, m);
  return m;
}

function box(w, h, d, material) {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, seg, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function sphere(r, material) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/**
 * Build a hero model. Returns { root, parts } where parts are the animatable
 * joint groups: hips, torso, head, armL, armR, legL, legR, plus FX anchors.
 */
export function buildHero(heroId, colors, appearance = null) {
  if (!colors) throw new Error('buildHero requires hero colors');
  const cosmeticDef = appearance?.equippedCosmetic ? COSMETIC_CATALOG[appearance.equippedCosmetic] : null;
  const custom = appearance?.customization || null;
  const baseC = cosmeticDef?.colors ? { ...colors, ...cosmeticDef.colors } : { ...colors };
  const C = custom ? {
    primary: custom.primaryColor ?? baseC.primary,
    secondary: custom.secondaryColor ?? baseC.secondary,
    accent: custom.accentColor ?? baseC.accent,
    glow: custom.glowColor ?? baseC.glow,
  } : baseC;
  const finishKey = custom?.materialFinish || cosmeticDef?.finish || 'standard';
  const finish = MATERIAL_FINISHES[finishKey] || MATERIAL_FINISHES.standard;
  const suit = mat(C.primary, { textured: true, fresnelColor: C.glow, roughness: finish.roughness, metalness: Math.max(0.42, finish.metalness) });
  const dark = mat(C.secondary, { textured: true, fresnelColor: C.accent, roughness: Math.min(0.8, finish.roughness + 0.16), metalness: Math.max(0.25, finish.metalness - 0.12) });
  const accent = mat(C.accent, { roughness: 0.26, metalness: 0.85, emissive: C.glow, emissiveIntensity: 0.65 * (finish.emissiveBoost || 1) });
  const glow = mat(C.glow, { roughness: 0.18, metalness: 0.15, emissive: C.glow, emissiveIntensity: 1.9 * (finish.emissiveBoost || 1) });
  const goldTrim = mat(0xe6b856, { roughness: 0.24, metalness: 0.9, emissive: 0x5c3d08, emissiveIntensity: 0.35 });
  const skin = mat(0x8d5a3b, { roughness: 0.85, metalness: 0.0 });

  const root = new THREE.Group();
  root.name = `hero_${heroId}`;

  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);

  const torso = new THREE.Group();
  hips.add(torso);

  const head = new THREE.Group();
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  const legL = new THREE.Group();
  const legR = new THREE.Group();

  const parts = { hips, torso, head, armL, armR, legL, legR, chestFx: [], bladeFx: [] };

  // Helper for sculpted V-taper armored torso + belt + collar
  const addCoreRig = (chestW, chestH, chestD, waistW, waistD) => {
    const chest = cyl(chestW * 0.56, waistW * 0.48, chestH, 8, suit);
    chest.scale.set(1, 1, chestD / chestW);
    chest.position.y = 0.36;
    torso.add(chest);

    const sternum = box(chestW * 0.62, chestH * 0.52, chestD * 1.08, dark);
    sternum.position.set(0, 0.4, 0.02);
    torso.add(sternum);

    const belt = cyl(waistW * 0.5, waistW * 0.53, 0.16, 8, dark);
    belt.scale.set(1, 1, (waistD * 1.08) / waistW);
    belt.position.y = 0.04;
    torso.add(belt);

    const buckle = box(0.14, 0.09, 0.06, goldTrim);
    buckle.position.set(0, 0.04, waistD * 0.55);
    torso.add(buckle);

    const collar = cyl(0.16, 0.21, 0.09, 8, accent);
    collar.position.y = 0.64;
    torso.add(collar);
  };

  /* ------------------------ per-hero silhouettes ------------------------ */

  if (heroId === 'vector_warden') {
    addCoreRig(0.64, 0.58, 0.36, 0.44, 0.28);
    const spine = box(0.1, 0.46, 0.12, goldTrim); spine.position.set(0, 0.36, -0.19); torso.add(spine);
    const arc = cyl(0.095, 0.095, 0.06, 16, glow);
    arc.rotation.x = Math.PI / 2; arc.position.set(0, 0.43, 0.19); torso.add(arc);
    const arcBezel = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 8, 18), goldTrim);
    arcBezel.position.set(0, 0.43, 0.205); torso.add(arcBezel);
    parts.chestFx.push(arc);

    // Sculpted tactical helmet + V-visor + comm fins
    const helm = cyl(0.13, 0.145, 0.24, 10, suit); helm.position.y = 0.1; helm.scale.set(0.95, 1, 1.12); head.add(helm);
    const crown = sphere(0.132, suit); crown.position.set(0, 0.19, 0); crown.scale.set(0.95, 0.72, 1.1); head.add(crown);
    const visor = box(0.21, 0.05, 0.07, glow); visor.position.set(0, 0.11, 0.135); head.add(visor);
    const jaw = box(0.18, 0.08, 0.16, dark); jaw.position.set(0, 0.01, 0.05); head.add(jaw);
    parts.chestFx.push(visor);
    for (const side of [-1, 1]) {
      const earFin = box(0.025, 0.14, 0.09, goldTrim);
      earFin.position.set(side * 0.145, 0.16, -0.02); earFin.rotation.x = -0.25; head.add(earFin);
    }
    head.position.y = 0.72;

    // Angled shoulder pauldrons & thruster pods
    for (const side of [-1, 1]) {
      const pauldron = cyl(0.13, 0.16, 0.16, 6, accent);
      pauldron.position.set(side * 0.39, 0.54, 0); pauldron.rotation.z = side * 0.36; torso.add(pauldron);
      const pod = cyl(0.085, 0.11, 0.24, 10, dark);
      pod.position.set(side * 0.26, 0.38, -0.22); pod.rotation.x = 0.16; torso.add(pod);
      const nozzle = cyl(0.055, 0.075, 0.05, 8, glow);
      nozzle.position.set(side * 0.26, 0.23, -0.24); torso.add(nozzle);
      parts.chestFx.push(nozzle);
    }

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.4, 0.5, 0);
      const upper = cyl(0.078, 0.066, 0.32, 8, suit); upper.position.y = -0.16; arm.add(upper);
      const gauntlet = cyl(0.082, 0.062, 0.32, 8, dark); gauntlet.position.y = -0.5; arm.add(gauntlet);
      const cuff = box(0.11, 0.09, 0.12, goldTrim); cuff.position.y = -0.35; arm.add(cuff);
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.34, 4), glow);
      blade.rotation.x = Math.PI / 2; blade.position.set(0, -0.66, 0.18); arm.add(blade);
      parts.bladeFx.push(blade);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.17, -0.1, 0);
      const hipPlate = box(0.06, 0.22, 0.18, dark); hipPlate.position.set(side * 0.09, -0.06, 0); leg.add(hipPlate);
      const thigh = cyl(0.105, 0.082, 0.4, 8, suit); thigh.position.y = -0.21; leg.add(thigh);
      const knee = box(0.12, 0.1, 0.14, goldTrim); knee.position.set(0, -0.43, 0.04); leg.add(knee);
      const shin = cyl(0.088, 0.068, 0.38, 8, dark); shin.position.y = -0.62; leg.add(shin);
      const boot = box(0.16, 0.12, 0.27, suit); boot.position.set(0, -0.86, 0.05); leg.add(boot);
    }
  }

  else if (heroId === 'bulwark_seven') {
    addCoreRig(0.84, 0.64, 0.44, 0.56, 0.34);
    const reactor = cyl(0.12, 0.12, 0.07, 8, glow);
    reactor.rotation.x = Math.PI / 2; reactor.position.set(0, 0.4, 0.23); torso.add(reactor);
    parts.chestFx.push(reactor);
    const crest = cyl(0.32, 0.36, 0.08, 6, dark); crest.rotation.x = Math.PI / 2; crest.position.set(0, 0.36, -0.26); torso.add(crest);
    const star = cyl(0.15, 0.15, 0.05, 6, goldTrim); star.rotation.x = Math.PI / 2; star.position.set(0, 0.36, -0.31); torso.add(star);

    const helm = cyl(0.15, 0.165, 0.24, 8, suit); helm.position.y = 0.1; head.add(helm);
    const brow = box(0.26, 0.05, 0.07, goldTrim); brow.position.set(0, 0.17, 0.14); head.add(brow);
    const visor = box(0.22, 0.045, 0.05, glow); visor.position.set(0, 0.11, 0.15); head.add(visor);
    const jaw = box(0.24, 0.1, 0.22, dark); jaw.position.set(0, -0.01, 0.06); head.add(jaw);
    parts.chestFx.push(visor);
    head.position.y = 0.75;

    for (const side of [-1, 1]) {
      const plate = box(0.32, 0.24, 0.4, suit); plate.position.set(side * 0.5, 0.53, 0); plate.rotation.z = side * 0.18; torso.add(plate);
      const trim = box(0.34, 0.06, 0.42, goldTrim); trim.position.set(side * 0.5, 0.64, 0); trim.rotation.z = side * 0.18; torso.add(trim);
    }

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.48, 0.46, 0);
      const upper = cyl(0.105, 0.09, 0.32, 8, skin); upper.position.y = -0.16; arm.add(upper);
      const fore = cyl(0.098, 0.082, 0.34, 8, dark); fore.position.y = -0.5; arm.add(fore);
      const glove = box(0.15, 0.15, 0.17, accent); glove.position.y = -0.7; arm.add(glove);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.2, -0.1, 0);
      const thigh = cyl(0.125, 0.1, 0.4, 8, dark); thigh.position.y = -0.21; leg.add(thigh);
      const shin = cyl(0.11, 0.09, 0.4, 8, suit); shin.position.y = -0.62; leg.add(shin);
      const boot = box(0.21, 0.14, 0.31, dark); boot.position.set(0, -0.87, 0.05); leg.add(boot);
    }
  }

  else if (heroId === 'voltgar') {
    addCoreRig(0.6, 0.62, 0.34, 0.42, 0.26);
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.028, 8, 20), glow);
    coil.position.set(0, 0.44, 0.19); torso.add(coil); parts.chestFx.push(coil);
    const coil2 = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 8, 18), goldTrim);
    coil2.position.set(0, 0.44, 0.2); torso.add(coil2); parts.chestFx.push(coil2);

    const skull = sphere(0.155, suit); skull.scale.set(0.95, 1.12, 1.05); skull.position.y = 0.09; head.add(skull);
    const mask = box(0.22, 0.075, 0.06, glow); mask.position.set(0, 0.1, 0.14); head.add(mask);
    parts.chestFx.push(mask);
    for (let i = 0; i < 5; i++) {
      const dread = cyl(0.022, 0.03, 0.34, 6, dark);
      dread.position.set((i - 2) * 0.055, 0.02, -0.13);
      dread.rotation.x = 0.35 + (i % 2) * 0.1;
      head.add(dread);
      const tip = sphere(0.028, glow); tip.position.set((i - 2) * 0.055, -0.12, -0.24); head.add(tip);
      parts.chestFx.push(tip);
    }
    head.position.y = 0.73;

    for (const side of [-1, 1]) {
      const pCap = cyl(0.11, 0.13, 0.14, 6, dark);
      pCap.position.set(side * 0.36, 0.54, 0); torso.add(pCap);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.28, 4), accent);
      spike.position.set(side * 0.4, 0.65, 0); spike.rotation.z = side * -0.45; torso.add(spike);
      parts.chestFx.push(spike);
    }

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.37, 0.5, 0);
      const upper = cyl(0.07, 0.06, 0.34, 8, suit); upper.position.y = -0.17; arm.add(upper);
      const bracer = cyl(0.082, 0.07, 0.24, 8, accent); bracer.position.y = -0.48; arm.add(bracer);
      const arcTip = sphere(0.06, glow); arcTip.position.y = -0.68; arm.add(arcTip);
      parts.bladeFx.push(arcTip);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.16, -0.1, 0);
      const thigh = cyl(0.088, 0.072, 0.42, 8, dark); thigh.position.y = -0.22; leg.add(thigh);
      const shin = cyl(0.076, 0.062, 0.4, 8, suit); shin.position.y = -0.63; leg.add(shin);
      const boot = box(0.15, 0.11, 0.25, goldTrim); boot.position.set(0, -0.87, 0.04); leg.add(boot);
    }
  }

  else { // whisper (Syndicate Assassin aesthetic matching reference Image #2)
    addCoreRig(0.54, 0.56, 0.3, 0.38, 0.24);
    const scarf = box(0.42, 0.14, 0.28, accent); scarf.position.set(0, 0.58, -0.02); torso.add(scarf);
    // Split trench coat-tails
    for (const side of [-1, 1]) {
      const coatTail = box(0.24, 0.62, 0.04, dark);
      coatTail.position.set(side * 0.16, -0.22, -0.17);
      coatTail.rotation.x = 0.22;
      coatTail.rotation.z = side * 0.14;
      torso.add(coatTail);
      const sheath = box(0.04, 0.48, 0.05, goldTrim);
      sheath.position.set(side * 0.12, 0.34, -0.18); sheath.rotation.z = side * 0.38; torso.add(sheath);
    }

    // Sleek stealth helmet + twin comms fins + glowing eyes
    const hood = cyl(0.125, 0.14, 0.23, 8, suit); hood.position.set(0, 0.1, 0); hood.scale.set(0.95, 1, 1.15); head.add(hood);
    const visor = box(0.18, 0.04, 0.05, glow); visor.position.set(0, 0.11, 0.14); head.add(visor);
    for (const side of [-1, 1]) {
      const ear = box(0.02, 0.14, 0.06, accent); ear.position.set(side * 0.135, 0.17, -0.02); head.add(ear);
    }
    parts.chestFx.push(visor);
    head.position.y = 0.69;

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.33, 0.46, 0);
      const upper = cyl(0.065, 0.055, 0.32, 8, suit); upper.position.y = -0.16; arm.add(upper);
      const fore = cyl(0.062, 0.05, 0.3, 8, dark); fore.position.y = -0.49; arm.add(fore);
      const dagger = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.28, 4), glow);
      dagger.rotation.x = Math.PI / 2; dagger.position.set(0, -0.66, 0.15); arm.add(dagger);
      parts.bladeFx.push(dagger);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.15, -0.1, 0);
      const thigh = cyl(0.08, 0.066, 0.4, 8, dark); thigh.position.y = -0.21; leg.add(thigh);
      const shin = cyl(0.07, 0.056, 0.4, 8, suit); shin.position.y = -0.62; leg.add(shin);
      const boot = box(0.14, 0.11, 0.24, accent); boot.position.set(0, -0.86, 0.04); leg.add(boot);
    }
  }

  // Optional parametric attachments (back pack / cape / energy wings & helmet crest/hood)
  const backStyle = custom?.backStyle || 'default';
  if (backStyle === 'cape') {
    const cape = box(0.56, 0.92, 0.04, dark);
    cape.position.set(0, 0.08, -0.24);
    cape.rotation.x = 0.14;
    torso.add(cape);
    const trim = box(0.58, 0.06, 0.05, accent);
    trim.position.set(0, -0.35, -0.29);
    torso.add(trim);
  } else if (backStyle === 'wings') {
    for (const side of [-1, 1]) {
      const wing = box(0.68, 0.22, 0.03, glow);
      wing.position.set(side * 0.48, 0.44, -0.22);
      wing.rotation.z = side * 0.32;
      wing.rotation.y = side * -0.22;
      torso.add(wing);
      parts.chestFx.push(wing);
    }
  } else if (backStyle === 'thruster') {
    for (const side of [-1, 1]) {
      const pack = cyl(0.08, 0.11, 0.34, 10, dark);
      pack.position.set(side * 0.18, 0.34, -0.24);
      torso.add(pack);
      const jet = cyl(0.05, 0.07, 0.08, 8, glow);
      jet.position.set(side * 0.18, 0.14, -0.24);
      torso.add(jet);
      parts.chestFx.push(jet);
    }
  }
  const helmetStyle = custom?.helmetStyle || 'default';
  if (helmetStyle === 'crest') {
    const crest = box(0.04, 0.18, 0.22, glow);
    crest.position.set(0, 0.27, -0.02);
    head.add(crest);
    parts.chestFx.push(crest);
  } else if (helmetStyle === 'visor') {
    const visor = box(0.28, 0.07, 0.06, glow);
    visor.position.set(0, 0.11, 0.155);
    head.add(visor);
    parts.chestFx.push(visor);
  } else if (helmetStyle === 'hood') {
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.36, 10), dark);
    hood.position.set(0, 0.15, -0.02);
    head.add(hood);
  }

  // Attach limb groups
  torso.add(head);
  torso.add(armL); torso.add(armR);
  hips.add(legL); hips.add(legR);

  if (custom?.armorScale && custom.armorScale !== 1) {
    root.scale.setScalar(custom.armorScale);
  }

  root.userData = { parts, heroId, colors: C, appearance };
  return { root, parts };
}

/* ------------------------------------------------------------------ */
/* ENEMY MODELS                                                        */
/* ------------------------------------------------------------------ */

export function buildEnemy(typeId) {
  const root = new THREE.Group();
  const parts = { hips: null, body: null, arms: [], head: null };
  const hull = mat(0x555c6b, { roughness: 0.65, metalness: 0.45 });
  const trim = mat(0x353b47, { roughness: 0.75, metalness: 0.4 });

  if (typeId === 'nulltrooper') {
    const body = box(0.5, 0.7, 0.34, hull); body.position.y = 1.1; root.add(body);
    const head = box(0.24, 0.24, 0.24, trim); head.position.y = 1.62; root.add(head);
    const visor = box(0.2, 0.05, 0.03, mat(0xff4444, { emissive: 0xff2222, emissiveIntensity: 1.4 }));
    visor.position.set(0, 1.64, 0.13); root.add(visor);
    for (const side of [-1, 1]) {
      const arm = box(0.12, 0.5, 0.12, trim); arm.position.set(side * 0.32, 1.05, 0); root.add(arm);
      const leg = box(0.15, 0.7, 0.16, hull); leg.position.set(side * 0.14, 0.4, 0); root.add(leg);
    }
    parts.body = body;
  } else if (typeId === 'heavy') {
    const body = box(0.95, 1.0, 0.6, hull); body.position.y = 1.3; root.add(body);
    const head = box(0.34, 0.3, 0.34, trim); head.position.y = 1.98; root.add(head);
    const visor = box(0.28, 0.07, 0.03, mat(0xff7a00, { emissive: 0xff5500, emissiveIntensity: 1.6 }));
    visor.position.set(0, 2.0, 0.19); root.add(visor);
    for (const side of [-1, 1]) {
      const shoulder = box(0.4, 0.34, 0.5, trim); shoulder.position.set(side * 0.62, 1.62, 0); root.add(shoulder);
      const arm = box(0.24, 0.7, 0.26, hull); arm.position.set(side * 0.6, 1.0, 0); root.add(arm);
      const fist = box(0.34, 0.34, 0.34, trim); fist.position.set(side * 0.6, 0.6, 0); root.add(fist);
      const leg = box(0.28, 0.7, 0.3, hull); leg.position.set(side * 0.26, 0.35, 0); root.add(leg);
    }
    parts.body = body;
  } else if (typeId === 'sentinel') {
    const body = box(0.44, 0.7, 0.3, mat(0x9a3412, { roughness: 0.5, metalness: 0.6 })); body.position.y = 1.15; root.add(body);
    const head = sphere(0.17, trim); head.position.y = 1.66; root.add(head);
    const eye = sphere(0.06, mat(0xfb923c, { emissive: 0xea580c, emissiveIntensity: 2 })); eye.position.set(0, 1.66, 0.15); root.add(eye);
    const rifle = box(0.1, 0.1, 0.7, trim); rifle.position.set(0.3, 1.2, 0.3); root.add(rifle);
    for (const side of [-1, 1]) {
      const leg = box(0.14, 0.7, 0.15, hull); leg.position.set(side * 0.12, 0.38, 0); root.add(leg);
      const arm = box(0.1, 0.45, 0.11, trim); arm.position.set(side * 0.28, 1.1, 0); root.add(arm);
    }
    parts.body = body;
  } else if (typeId === 'skitter') {
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), mat(0x22d3ee, { emissive: 0x0891b2, emissiveIntensity: 1.2, metalness: 0.6 }));
    root.add(body);
    const eye = sphere(0.07, mat(0xff2222, { emissive: 0xff0000, emissiveIntensity: 2 })); eye.position.z = 0.25; root.add(eye);
    // rotor
    const rotor = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 6, 18), trim);
    rotor.rotation.x = Math.PI / 2; root.add(rotor);
    parts.body = body; parts.rotor = rotor;
    root.userData.rotor = rotor;
  } else if (typeId === 'phantom') {
    const body = box(0.44, 0.72, 0.28, mat(0x1e293b, { roughness: 0.3, metalness: 0.6, transparent: true, opacity: 0.82 }));
    body.position.y = 1.2; root.add(body);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.3, 6), trim); head.position.y = 1.66; root.add(head);
    const eyes = box(0.18, 0.03, 0.03, mat(0x9dffcf, { emissive: 0x2fbf71, emissiveIntensity: 2 })); eyes.position.set(0, 1.66, 0.14); root.add(eyes);
    for (const side of [-1, 1]) {
      const blade = box(0.03, 0.4, 0.1, mat(0x9dffcf, { emissive: 0x2fbf71, emissiveIntensity: 1.2 }));
      blade.position.set(side * 0.3, 1.1, 0.08); root.add(blade);
      const leg = box(0.12, 0.7, 0.14, mat(0x10181a)); leg.position.set(side * 0.12, 0.38, 0); root.add(leg);
    }
    parts.body = body;
  }
  return { root, parts };
}

/* ------------------------------------------------------------------ */
/* BOSS MODEL: Grimslate, the Hollow Titan                            */
/* ------------------------------------------------------------------ */

export function buildBoss() {
  const root = new THREE.Group();
  const stone = mat(0x2b2b33, { roughness: 0.85, metalness: 0.25 });
  const plate = mat(0x3d3d47, { roughness: 0.6, metalness: 0.55 });
  const core = mat(0xff6b3d, { roughness: 0.2, metalness: 0.1, emissive: 0xff4d1a, emissiveIntensity: 2.2 });

  const torso = new THREE.Group(); torso.position.y = 5.2; root.add(torso);
  const chest = box(3.4, 3.2, 2.0, stone); torso.add(chest);
  const ribs = plate; for (let i = 0; i < 4; i++) { const r = box(3.5, 0.24, 2.1, ribs); r.position.y = 0.9 - i * 0.6; torso.add(r); }
  // Hollow core (weak point)
  const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.72, 20, 16), core);
  hollow.position.set(0, 0.3, 1.0); torso.add(hollow);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.1, 8, 24), core);
  coreRing.position.set(0, 0.3, 1.0); torso.add(coreRing);

  // Head fused into shoulders
  const head = box(1.1, 0.9, 1.1, stone); head.position.y = 1.95; torso.add(head);
  const eyeL = sphere(0.16, core); eyeL.position.set(-0.28, 2.0, 0.52); torso.add(eyeL);
  const eyeR = sphere(0.16, core); eyeR.position.set(0.28, 2.0, 0.52); torso.add(eyeR);

  // Massive arms
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(side * 2.1, 1.2, 0); torso.add(shoulder);
    const slab = box(1.1, 1.1, 1.1, plate); shoulder.add(slab);
    const upper = box(0.9, 2.0, 0.9, stone); upper.position.y = -1.3; shoulder.add(upper);
    const fist = box(1.4, 1.3, 1.3, plate); fist.position.y = -2.6; shoulder.add(fist);
    const knuckle = box(1.42, 0.2, 1.32, core); knuckle.position.y = -2.1; shoulder.add(knuckle);
    arms.push(shoulder);
  }

  // Stubby legs
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 1.1, -1.6, 0); torso.add(hip);
    const thigh = box(1.2, 1.8, 1.2, stone); thigh.position.y = -0.9; hip.add(thigh);
    const foot = box(1.5, 0.6, 2.0, plate); foot.position.set(0, -1.9, 0.3); hip.add(foot);
    legs.push(hip);
  }
  // Spire shards on the back
  for (let i = 0; i < 5; i++) {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.3, 2.4 - i * 0.3, 5), plate);
    shard.position.set((i - 2) * 0.8, 1.7, -1.2); shard.rotation.x = -0.5; torso.add(shard);
  }

  root.userData.parts = { torso, head, arms, legs, hollow, coreRing, eyeL, eyeR };
  return { root, parts: root.userData.parts };
}

/**
 * THE VAULT WARDEN: a distinct silhouette from Grimslate.
 * Built around its WEAKNESS: three glowing seams run down the chest plating.
 * When a seam breaks, the corresponding seam light goes dark and a plate falls away,
 * so the player can SEE their progress against the mechanic.
 */
export function buildWarden() {
  const root = new THREE.Group();

  // Palette tuned for this arena's low-key lighting: the scene is dark, so the
  // Warden must be mid-value stone with strong emissive accents to read at all.
  const basalt = mat(0x6b6478, { roughness: 0.88, metalness: 0.25 });
  const plateMat = mat(0x9c8a6e, { roughness: 0.5, metalness: 0.65 });
  const bronze = mat(0xe8c48a, { roughness: 0.38, metalness: 0.8 });
  const voidGlow = mat(0x8a5cff, { roughness: 0.2, metalness: 0.1, emissive: 0xa06cff, emissiveIntensity: 2.6 });
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0xff8a4a, roughness: 0.3, metalness: 0.3,
    emissive: 0xff7a45, emissiveIntensity: 3.6,
  });

  // A hunched, top-heavy colossus: broader and lower than Grimslate.
  const torso = new THREE.Group();
  torso.position.y = 5.0;
  root.add(torso);

  const chest = box(3.9, 3.0, 2.3, basalt);
  torso.add(chest);

  // Layered bronze plating
  for (let i = 0; i < 5; i++) {
    const p = box(4.0 - i * 0.12, 0.3, 2.4, plateMat);
    p.position.y = 1.15 - i * 0.55;
    torso.add(p);
  }

  // ── THE THREE SEAMS (the weakness) ──
  const seams = [];
  for (let i = 0; i < 3; i++) {
    const seam = box(0.16, 2.6, 0.12, seamMat.clone());
    seam.position.set(-1.0 + i * 1.0, 0.1, 1.2);
    torso.add(seam);
    seams.push(seam);
  }

  // Void heart behind the ribs
  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 16), voidGlow);
  heart.position.set(0, 0.25, 0.75);
  torso.add(heart);
  const heartRing = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.09, 8, 26), bronze);
  heartRing.position.set(0, 0.25, 0.75);
  torso.add(heartRing);

  // Cowled head with a single horizontal visor
  const hood = box(1.35, 1.3, 1.35, basalt);
  hood.position.y = 1.95;
  torso.add(hood);
  const visor = box(1.15, 0.16, 0.1, seamMat.clone());
  visor.position.set(0, 1.95, 0.7);
  torso.add(visor);

  // Long heavy arms with bronze cuffs
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 2.35, 1.1, 0);
    torso.add(shoulder);
    const pad = box(1.35, 1.0, 1.35, plateMat);
    shoulder.add(pad);
    const upper = box(0.95, 2.2, 0.95, basalt);
    upper.position.y = -1.45;
    shoulder.add(upper);
    const cuff = box(1.2, 0.35, 1.2, bronze);
    cuff.position.y = -2.55;
    shoulder.add(cuff);
    const fist = box(1.5, 1.35, 1.45, plateMat);
    fist.position.y = -3.05;
    shoulder.add(fist);
    arms.push(shoulder);
  }

  // Thick pillar legs
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 1.2, -1.5, 0);
    torso.add(hip);
    const thigh = box(1.3, 1.9, 1.3, basalt);
    thigh.position.y = -0.95;
    hip.add(thigh);
    const shin = box(1.5, 0.5, 2.2, plateMat);
    shin.position.set(0, -2.05, 0.25);
    hip.add(shin);
    legs.push(hip);
  }

  // Broken halo of standing stones
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.26, 2.0 + (i % 3) * 0.5, 4), plateMat);
    shard.position.set(Math.cos(a) * 1.7, 1.6 + (i % 2) * 0.4, Math.sin(a) * 1.0 - 1.3);
    shard.rotation.x = -0.42;
    shard.rotation.z = Math.cos(a) * 0.2;
    torso.add(shard);
  }

  const parts = { torso, head: hood, arms, legs, heart, heartRing, seams, visor };
  root.userData.parts = parts;
  root.userData.parts = parts;
  return { root, parts };
}

/** Holographic companion drone orbiting hero's shoulder. */
export function buildPetDrone(petId = 'aegis_spark', colorHex = 0x00e5ff) {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x161f2e, metalness: 0.72, roughness: 0.28,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: colorHex, emissive: colorHex, emissiveIntensity: 2.1, roughness: 0.2,
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), hullMat);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 8, 20), glowMat);
  ring.rotation.x = Math.PI / 2;
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), glowMat);
  eye.position.z = 0.14;
  root.add(core, ring, eye);
  root.userData.petId = petId;
  root.userData.ring = ring;
  return root;
}

export default { buildHero, buildEnemy, buildBoss, buildWarden, buildPetDrone };
