/**
 * INFINITE HEROES: Sculpted Procedural Character & Combatant Rigs
 * ----------------------------------------------------------------
 * Builds high-silhouette, multi-layered metallic/emissive armor rigs at load
 * time using LatheGeometry, beveled ExtrudeGeometry armor plates, articulated
 * joints, and Fresnel rim-lit PBR materials.
 *
 * Exports the exact hierarchical joint interface expected by Animator:
 *   { root, parts: { hips, torso, head, armL, armR, legL, legR, chestFx, bladeFx } }
 */

import * as THREE from '../vendor/three/three.module.js';
import { COSMETIC_CATALOG, MATERIAL_FINISHES } from '../../shared/customization.js';

const MAT_CACHE = new Map();
let SUIT_MAPS = null;

function getSuitMaps() {
  if (SUIT_MAPS || typeof document === 'undefined') return SUIT_MAPS;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  const rc = document.createElement('canvas');
  rc.width = S; rc.height = S;
  const rctx = rc.getContext('2d');
  if (ctx && rctx) {
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, 0, S, S);
    rctx.fillStyle = '#787878'; // ~0.47 base roughness
    rctx.fillRect(0, 0, S, S);

    // Carbon-hex weave & armored plate grooves + specular bevel ridges
    for (let y = 0; y < S; y += 24) {
      for (let x = 0; x < S; x += 24) {
        const ox = (y / 24) % 2 === 0 ? 0 : 12;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + ox, y, 20, 20);
        rctx.fillStyle = '#9a9a9a'; // slightly matte grooves
        rctx.fillRect(x + ox + 1, y + 1, 18, 2);
      }
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1.5;
    rctx.strokeStyle = '#383838'; // glossy chamfered armor seams
    rctx.lineWidth = 2;
    for (let i = 0; i <= S; i += 64) {
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
      rctx.beginPath(); rctx.moveTo(0, i); rctx.lineTo(S, i); rctx.moveTo(i, 0); rctx.lineTo(i, S); rctx.stroke();
    }

    // Build tangent-space normalMap from luminance heightmap via Sobel
    const src = ctx.getImageData(0, 0, S, S).data;
    const normBuf = new Uint8Array(S * S * 4);
    const lum = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (lum(x + 1, y) - lum(x - 1, y)) * 2.2;
        const dy = (lum(x, y + 1) - lum(x, y - 1)) * 2.2;
        const invLen = 1 / Math.hypot(dx, dy, 1);
        const idx = (y * S + x) * 4;
        normBuf[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        normBuf[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        normBuf[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
        normBuf[idx + 3] = 255;
      }
    }
    const normalMap = new THREE.DataTexture(normBuf, S, S, THREE.RGBAFormat);
    normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
    normalMap.repeat.set(2, 2);
    normalMap.needsUpdate = true;

    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 2);

    const roughnessMap = new THREE.CanvasTexture(rc);
    roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(2, 2);

    SUIT_MAPS = { map, normalMap, roughnessMap };
    return SUIT_MAPS;
  }
  return null;
}

function mat(color, opts = {}) {
  const key = `${color}_${JSON.stringify(opts)}`;
  if (MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  const maps = opts.textured ? getSuitMaps() : null;
  const m = new THREE.MeshStandardMaterial({
    color,
    map: maps ? maps.map : null,
    normalMap: maps ? maps.normalMap : null,
    normalScale: maps ? new THREE.Vector2(0.48, 0.48) : undefined,
    roughnessMap: maps ? maps.roughnessMap : null,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.55,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (opts.fresnelColor !== undefined) {
    const rimCol = new THREE.Color(opts.fresnelColor);
    m.customProgramCacheKey = () => `fresnel_${rimCol.getHexString()}`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: rimCol };
      shader.fragmentShader = `uniform vec3 uRimColor;\n` + shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `vec3 _vDir = normalize(vViewPosition);
         float _rim = pow(1.0 - clamp(abs(dot(normal, _vDir)), 0.0, 1.0), 2.3);
         gl_FragColor.rgb += uRimColor * _rim * 0.68;
         #include <dithering_fragment>`,
      );
    };
  }
  MAT_CACHE.set(key, m);
  return m;
}

function box(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, seg, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function sphere(r, material, segW = 20, segH = 14) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, segW, segH), material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Tapered beveled armor plate using ExtrudeGeometry for non-boxy silhouettes. */
function bevelPlate(w, h, d, bevel, material) {
  const s = new THREE.Shape();
  const hw = w * 0.5, hh = h * 0.5, cut = Math.min(hw, hh) * 0.28;
  s.moveTo(-hw + cut, -hh);
  s.lineTo(hw - cut, -hh);
  s.lineTo(hw, -hh + cut);
  s.lineTo(hw * 1.08, hh - cut);
  s.lineTo(hw - cut * 1.4, hh);
  s.lineTo(-hw + cut * 1.4, hh);
  s.lineTo(-hw * 1.08, hh - cut);
  s.lineTo(-hw, -hh + cut);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  g.center();
  const m = new THREE.Mesh(g, material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Sculpted curved blade / dagger geometry. */
function sculptedBlade(length, width, material) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(width * 0.65, length * 0.24);
  s.lineTo(width * 0.45, length * 0.68);
  s.lineTo(0, length);
  s.lineTo(-width * 0.3, length * 0.52);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.009,
    bevelSegments: 1,
  });
  g.center();
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}

/** Sculpted muscular armored torso using LatheGeometry + segmented plates. */
function buildSculptedTorso(torso, scaleW, scaleD, scaleH, suit, dark, accent, goldTrim) {
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.18 * scaleW, 0.02),
    new THREE.Vector2(0.16 * scaleW, 0.14 * scaleH), // waist taper
    new THREE.Vector2(0.22 * scaleW, 0.32 * scaleH), // ribs
    new THREE.Vector2(0.29 * scaleW, 0.50 * scaleH), // broad chest
    new THREE.Vector2(0.24 * scaleW, 0.60 * scaleH), // traps
    new THREE.Vector2(0.13 * scaleW, 0.65 * scaleH), // neck base
    new THREE.Vector2(0.01, 0.66 * scaleH),
  ];
  const coreGeo = new THREE.LatheGeometry(pts, 18);
  const core = new THREE.Mesh(coreGeo, suit);
  core.scale.set(1, 1, scaleD);
  core.castShadow = true; core.receiveShadow = true;
  torso.add(core);

  // Layered chest carapace + abdominal armor ribs
  const chestPlate = bevelPlate(0.42 * scaleW, 0.25 * scaleH, 0.14 * scaleD, 0.025, dark);
  chestPlate.position.set(0, 0.42 * scaleH, 0.13 * scaleD);
  chestPlate.rotation.x = -0.14;
  torso.add(chestPlate);

  for (let i = 0; i < 2; i++) {
    const ab = bevelPlate((0.26 - i * 0.03) * scaleW, 0.075 * scaleH, 0.08 * scaleD, 0.015, dark);
    ab.position.set(0, (0.24 - i * 0.09) * scaleH, 0.13 * scaleD);
    torso.add(ab);
  }

  // Spine power conduit + brushed gold belt
  const spine = cyl(0.055 * scaleW, 0.045 * scaleW, 0.48 * scaleH, 10, dark);
  spine.position.set(0, 0.36 * scaleH, -0.17 * scaleD);
  torso.add(spine);
  const spineTrim = cyl(0.022, 0.022, 0.44 * scaleH, 8, goldTrim);
  spineTrim.position.set(0, 0.36 * scaleH, -0.20 * scaleD);
  torso.add(spineTrim);

  const belt = cyl(0.19 * scaleW, 0.205 * scaleW, 0.10, 16, dark);
  belt.scale.set(1, 1, scaleD * 0.96);
  belt.position.y = 0.04;
  torso.add(belt);
  const buckle = bevelPlate(0.14, 0.085, 0.05, 0.012, goldTrim);
  buckle.position.set(0, 0.04, 0.18 * scaleD);
  torso.add(buckle);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145 * scaleW, 0.026, 8, 20), accent);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.62 * scaleH, 0.01);
  torso.add(collar);
}

/** Articulated armored arm helper (pauldron -> bicep -> elbow ring -> forearm -> gauntlet). */
function buildArmulatedLimb(arm, side, rTop, rMid, suit, dark, accent, goldTrim, bicepMat = suit) {
  const shoulderJoint = sphere(rTop * 1.15, dark, 14, 10);
  arm.add(shoulderJoint);

  const pauldron = bevelPlate(rTop * 2.9, rTop * 2.0, rTop * 2.8, 0.022, dark);
  pauldron.position.set(side * 0.04, 0.06, 0);
  pauldron.rotation.z = side * 0.34;
  arm.add(pauldron);

  const pTrim = box(rTop * 2.95, 0.028, rTop * 2.5, goldTrim);
  pTrim.position.set(side * 0.04, 0.12, 0);
  pTrim.rotation.z = side * 0.34;
  arm.add(pTrim);

  const upper = cyl(rTop, rMid, 0.30, 14, bicepMat);
  upper.position.y = -0.17;
  arm.add(upper);

  const elbow = new THREE.Mesh(new THREE.TorusGeometry(rMid * 1.05, 0.016, 8, 16), goldTrim);
  elbow.rotation.x = Math.PI / 2;
  elbow.position.y = -0.33;
  arm.add(elbow);

  const fore = cyl(rMid * 1.12, rMid * 0.85, 0.30, 14, dark);
  fore.position.y = -0.49;
  arm.add(fore);

  const gauntletStrip = box(rMid * 0.4, 0.24, rMid * 0.4, accent);
  gauntletStrip.position.set(side * rMid * 0.9, -0.49, 0.02);
  arm.add(gauntletStrip);

  const fist = bevelPlate(rMid * 1.6, 0.11, rMid * 1.7, 0.016, suit);
  fist.position.y = -0.66;
  arm.add(fist);
}

/** Articulated armored leg helper (tasset -> thigh -> knee crest -> shin greave -> boot). */
function buildArmoredLeg(leg, side, rThigh, rShin, suit, dark, accent, goldTrim) {
  const tasset = bevelPlate(0.14, 0.24, 0.20, 0.016, dark);
  tasset.position.set(side * (rThigh + 0.03), -0.05, 0);
  tasset.rotation.z = side * -0.14;
  leg.add(tasset);

  const thigh = cyl(rThigh, rShin * 1.08, 0.40, 16, suit);
  thigh.position.y = -0.21;
  leg.add(thigh);

  const knee = bevelPlate(rShin * 2.1, 0.11, 0.10, 0.018, goldTrim);
  knee.position.set(0, -0.42, rShin * 0.95);
  leg.add(knee);

  const shin = cyl(rShin * 1.08, rShin * 0.82, 0.38, 16, dark);
  shin.position.y = -0.62;
  leg.add(shin);

  const shinLine = box(0.026, 0.30, 0.03, accent);
  shinLine.position.set(0, -0.61, rShin * 0.92);
  leg.add(shinLine);

  const boot = bevelPlate(rShin * 2.2, 0.11, 0.28, 0.018, suit);
  boot.position.set(0, -0.85, 0.05);
  leg.add(boot);
}

/** Sculpted futuristic combat helmet with curved visor. */
function buildSculptedHelm(head, suit, dark, accent, glow, goldTrim, parts, opts = {}) {
  const cranium = sphere(0.145, suit, 20, 14);
  cranium.scale.set(0.92, 1.12, 1.14);
  cranium.position.y = 0.12;
  head.add(cranium);

  const cheekGuard = cyl(0.12, 0.105, 0.15, 14, dark);
  cheekGuard.scale.set(1.0, 1, 1.12);
  cheekGuard.position.set(0, 0.04, 0.02);
  head.add(cheekGuard);

  const brow = bevelPlate(0.22, 0.045, 0.10, 0.01, opts.goldBrow ? goldTrim : dark);
  brow.position.set(0, 0.18, 0.10);
  brow.rotation.x = 0.2;
  head.add(brow);

  // V-shaped luminous tactical visor
  const visor = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.022, 8, 18, Math.PI * 0.85),
    glow,
  );
  visor.rotation.x = Math.PI / 2 + 0.15;
  visor.rotation.z = Math.PI * 0.075;
  visor.position.set(0, 0.11, 0.055);
  head.add(visor);
  parts.chestFx.push(visor);

  for (const side of [-1, 1]) {
    const fin = bevelPlate(0.02, 0.15, 0.08, 0.008, opts.goldFins ? goldTrim : accent);
    fin.position.set(side * 0.135, 0.17, -0.02);
    fin.rotation.x = -0.35;
    fin.rotation.z = side * -0.15;
    head.add(fin);
  }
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

  const suit = mat(C.primary, { textured: true, fresnelColor: C.glow, roughness: Math.max(0.22, finish.roughness - 0.08), metalness: Math.max(0.55, finish.metalness) });
  const dark = mat(C.secondary, { textured: true, fresnelColor: C.accent, roughness: Math.min(0.68, finish.roughness + 0.06), metalness: Math.max(0.38, finish.metalness - 0.08) });
  const accent = mat(C.accent, { roughness: 0.24, metalness: 0.86, emissive: C.glow, emissiveIntensity: 0.72 * (finish.emissiveBoost || 1) });
  const glow = mat(C.glow, { roughness: 0.14, metalness: 0.2, emissive: C.glow, emissiveIntensity: 2.2 * (finish.emissiveBoost || 1) });
  const goldTrim = mat(0xedc25e, { roughness: 0.22, metalness: 0.92, emissive: 0x6b470c, emissiveIntensity: 0.4 });
  const skin = mat(0x8d5a3b, { roughness: 0.8, metalness: 0.02 });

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

  const parts = { hips, torso, head, armL, armR, legL, legR, chestFx: [], bladeFx: [], capes: [] };

  /* ------------------------ per-hero silhouettes ------------------------ */

  if (heroId === 'vector_warden') {
    buildSculptedTorso(torso, 1.05, 0.65, 1.0, suit, dark, accent, goldTrim);
    const arc = cyl(0.088, 0.088, 0.05, 20, glow);
    arc.rotation.x = Math.PI / 2; arc.position.set(0, 0.43, 0.19); torso.add(arc);
    const arcBezel = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 10, 24), goldTrim);
    arcBezel.position.set(0, 0.43, 0.205); torso.add(arcBezel);
    parts.chestFx.push(arc);

    buildSculptedHelm(head, suit, dark, accent, glow, goldTrim, parts, { goldFins: true });
    head.position.y = 0.70;

    // Aerodynamic wing-jet pods on back
    for (const side of [-1, 1]) {
      const pod = cyl(0.08, 0.105, 0.26, 12, dark);
      pod.position.set(side * 0.24, 0.40, -0.20); pod.rotation.x = 0.18; torso.add(pod);
      const wingFin = bevelPlate(0.26, 0.12, 0.03, 0.01, accent);
      wingFin.position.set(side * 0.36, 0.50, -0.22); wingFin.rotation.z = side * 0.32; torso.add(wingFin);
      const nozzle = cyl(0.05, 0.072, 0.06, 12, glow);
      nozzle.position.set(side * 0.24, 0.24, -0.23); torso.add(nozzle);
      parts.chestFx.push(nozzle);
    }

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.38, 0.50, 0);
      buildArmulatedLimb(arm, side, 0.08, 0.065, suit, dark, accent, goldTrim);
      if (side === 1) {
        // Equipped VX-9 Plasma Carbine in right hand (matches concept artwork silhouette)
        const carbine = new THREE.Group();
        carbine.position.set(0.03, -0.64, 0.24);
        carbine.rotation.x = 0.24;
        const receiver = bevelPlate(0.075, 0.14, 0.52, 0.012, dark);
        const barrel = cyl(0.022, 0.026, 0.44, 10, suit);
        barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, 0.32);
        const plasmaRail = box(0.024, 0.035, 0.38, glow);
        plasmaRail.position.set(0, 0.06, 0.18);
        const optic = box(0.034, 0.04, 0.12, goldTrim);
        optic.position.set(0, 0.09, 0.02);
        const mag = box(0.042, 0.13, 0.075, accent);
        mag.position.set(0, -0.09, 0.10); mag.rotation.x = 0.25;
        carbine.add(receiver, barrel, plasmaRail, optic, mag);
        arm.add(carbine);
        parts.bladeFx.push(plasmaRail);
      } else {
        const blade = sculptedBlade(0.32, 0.065, glow);
        blade.rotation.x = Math.PI / 2;
        blade.position.set(side * 0.02, -0.60, 0.18);
        arm.add(blade);
        parts.bladeFx.push(blade);
      }
    }

    // Crimson tactical shoulder cape/mantle (pivots from left shoulder)
    if (!custom?.backStyle || custom.backStyle === 'default') {
      const capePivot = new THREE.Group();
      capePivot.position.set(-0.22, 0.58, -0.18);
      const mantleMat = mat(0x7e182a, { roughness: 0.72, metalness: 0.14, fresnelColor: 0xd9ad55 });
      const capeGeo = new THREE.PlaneGeometry(0.68, 1.05, 4, 6);
      const pos = capeGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const x = pos.getX(i);
        const frac = (0.525 - y) / 1.05; // 0 top, 1 bottom
        pos.setX(i, x * (0.72 + frac * 0.45));
        pos.setZ(i, -frac * 0.16 + Math.sin(x * 4) * 0.03 * frac);
      }
      capeGeo.computeVertexNormals();
      const capeMesh = new THREE.Mesh(capeGeo, mantleMat.clone());
      capeMesh.material.side = THREE.DoubleSide;
      capeMesh.position.set(-0.08, -0.50, -0.05);
      capeMesh.rotation.y = -0.22;
      capePivot.add(capeMesh);
      const clasp = box(0.14, 0.05, 0.06, goldTrim);
      clasp.position.set(0.06, 0.02, 0.04);
      capePivot.add(clasp);
      torso.add(capePivot);
      parts.capes.push(capePivot);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.16, -0.06, 0);
      buildArmoredLeg(leg, side, 0.10, 0.082, suit, dark, accent, goldTrim);
    }
  }

  else if (heroId === 'bulwark_seven') {
    buildSculptedTorso(torso, 1.32, 0.78, 1.06, suit, dark, accent, goldTrim);
    const reactor = cyl(0.11, 0.11, 0.07, 16, glow);
    reactor.rotation.x = Math.PI / 2; reactor.position.set(0, 0.43, 0.25); torso.add(reactor);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.024, 8, 22), goldTrim);
    bezel.position.set(0, 0.43, 0.26); torso.add(bezel);
    parts.chestFx.push(reactor);

    // Back-mounted Aegis hexagonal tower shield crest
    const crest = cyl(0.36, 0.40, 0.07, 6, dark);
    crest.rotation.x = Math.PI / 2; crest.position.set(0, 0.38, -0.26); torso.add(crest);
    const star = cyl(0.18, 0.18, 0.05, 6, goldTrim);
    star.rotation.x = Math.PI / 2; star.position.set(0, 0.38, -0.30); torso.add(star);

    buildSculptedHelm(head, suit, dark, accent, glow, goldTrim, parts, { goldBrow: true });
    head.position.y = 0.74;

    for (const side of [-1, 1]) {
      const shieldCap = bevelPlate(0.30, 0.24, 0.34, 0.03, suit);
      shieldCap.position.set(side * 0.49, 0.54, 0); shieldCap.rotation.z = side * 0.2; torso.add(shieldCap);
      const trim = bevelPlate(0.31, 0.06, 0.36, 0.015, goldTrim);
      trim.position.set(side * 0.50, 0.65, 0); trim.rotation.z = side * 0.2; torso.add(trim);
    }

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.46, 0.48, 0);
      buildArmulatedLimb(arm, side, 0.105, 0.088, suit, dark, accent, goldTrim, skin);
      if (side === -1) {
        // Aegis forearm riot shield
        const shield = bevelPlate(0.08, 0.56, 0.40, 0.025, dark);
        shield.position.set(-0.12, -0.46, 0.16);
        const sTrim = box(0.09, 0.42, 0.06, goldTrim);
        sTrim.position.set(-0.12, -0.46, 0.16);
        const sCore = box(0.095, 0.22, 0.14, glow);
        sCore.position.set(-0.12, -0.46, 0.16);
        arm.add(shield, sTrim, sCore);
        parts.bladeFx.push(sCore);
      }
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.20, -0.06, 0);
      buildArmoredLeg(leg, side, 0.125, 0.102, dark, suit, accent, goldTrim);
    }
  }

  else if (heroId === 'voltgar') {
    buildSculptedTorso(torso, 1.0, 0.62, 1.04, suit, dark, accent, goldTrim);
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 10, 24), glow);
    coil.position.set(0, 0.45, 0.19); torso.add(coil); parts.chestFx.push(coil);
    const coil2 = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 20), goldTrim);
    coil2.position.set(0, 0.45, 0.20); torso.add(coil2); parts.chestFx.push(coil2);

    buildSculptedHelm(head, suit, dark, accent, glow, goldTrim, parts, { goldFins: true });
    for (let i = 0; i < 5; i++) {
      const dread = cyl(0.022, 0.032, 0.34, 8, dark);
      dread.position.set((i - 2) * 0.055, 0.02, -0.14);
      dread.rotation.x = 0.35 + (i % 2) * 0.1;
      head.add(dread);
      const tip = sphere(0.028, glow, 10, 8); tip.position.set((i - 2) * 0.055, -0.12, -0.25); head.add(tip);
      parts.chestFx.push(tip);
    }
    head.position.y = 0.72;

    for (const side of [-1, 1]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.30, 6), accent);
      spike.position.set(side * 0.40, 0.64, 0); spike.rotation.z = side * -0.45; torso.add(spike);
      parts.chestFx.push(spike);
    }

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.36, 0.50, 0);
      buildArmulatedLimb(arm, side, 0.072, 0.06, suit, dark, accent, goldTrim);
      const arcClaw = new THREE.Mesh(new THREE.OctahedronGeometry(0.075), glow);
      arcClaw.position.set(0, -0.70, 0.05); arm.add(arcClaw);
      parts.bladeFx.push(arcClaw);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.16, -0.06, 0);
      buildArmoredLeg(leg, side, 0.09, 0.074, dark, suit, accent, goldTrim);
    }
  }

  else { // whisper (Syndicate Assassin aesthetic matching reference Image #2)
    buildSculptedTorso(torso, 0.96, 0.58, 1.02, suit, dark, accent, goldTrim);
    // Illuminated chest core seam
    const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.065), glow);
    coreGem.scale.set(0.9, 1.3, 0.5); coreGem.position.set(0, 0.43, 0.18); torso.add(coreGem);
    parts.chestFx.push(coreGem);

    // Tactical draped neck cowl & billowing split assassin coat-tails
    const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.05, 10, 22), dark);
    cowl.rotation.x = Math.PI / 2 + 0.18; cowl.position.set(0, 0.60, -0.01); torso.add(cowl);

    for (const side of [-1, 1]) {
      const coatTail = bevelPlate(0.24, 0.72, 0.03, 0.01, dark);
      coatTail.position.set(side * 0.17, -0.22, -0.18);
      coatTail.rotation.x = 0.25;
      coatTail.rotation.z = side * 0.16;
      torso.add(coatTail);
      const coatEdge = box(0.025, 0.68, 0.035, goldTrim);
      coatEdge.position.set(side * 0.28, -0.22, -0.18);
      coatEdge.rotation.x = 0.25;
      coatEdge.rotation.z = side * 0.16;
      torso.add(coatEdge);
      const sheath = cyl(0.028, 0.022, 0.48, 8, goldTrim);
      sheath.position.set(side * 0.14, 0.34, -0.18); sheath.rotation.z = side * 0.42; torso.add(sheath);
    }

    buildSculptedHelm(head, suit, dark, accent, glow, goldTrim, parts, { goldFins: false });
    head.position.y = 0.69;

    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.position.set(side * 0.33, 0.48, 0);
      buildArmulatedLimb(arm, side, 0.068, 0.056, suit, dark, accent, goldTrim);
      // Curved twin plasma daggers matching Aura-Vixen reference
      const hilt = cyl(0.02, 0.022, 0.14, 8, goldTrim);
      hilt.rotation.x = Math.PI / 2; hilt.position.set(0, -0.66, 0.05); arm.add(hilt);
      const dagger = sculptedBlade(0.36, 0.068, glow);
      dagger.rotation.x = Math.PI / 2;
      dagger.position.set(0, -0.66, 0.26);
      arm.add(dagger);
      parts.bladeFx.push(dagger);
    }

    for (const [leg, side] of [[legL, -1], [legR, 1]]) {
      leg.position.set(side * 0.15, -0.06, 0);
      buildArmoredLeg(leg, side, 0.088, 0.072, dark, suit, accent, goldTrim);
    }
  }

  // Optional parametric attachments (back pack / cape / energy wings & helmet crest/hood)
  const backStyle = custom?.backStyle || 'default';
  if (backStyle === 'cape') {
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.56, -0.22);
    const cape = bevelPlate(0.66, 1.02, 0.03, 0.012, dark);
    cape.position.set(0, -0.48, -0.04);
    cape.rotation.x = 0.15;
    capePivot.add(cape);
    const trim = box(0.64, 0.05, 0.04, goldTrim);
    trim.position.set(0, -0.94, -0.10);
    capePivot.add(trim);
    torso.add(capePivot);
    parts.capes.push(capePivot);
  } else if (backStyle === 'wings') {
    for (const side of [-1, 1]) {
      for (let f = 0; f < 3; f++) {
        const wing = sculptedBlade(0.62 - f * 0.12, 0.13, glow);
        wing.position.set(side * (0.34 + f * 0.13), 0.48 - f * 0.1, -0.22);
        wing.rotation.z = side * (0.75 + f * 0.22);
        wing.rotation.y = side * -0.22;
        torso.add(wing);
        parts.chestFx.push(wing);
      }
    }
  } else if (backStyle === 'thruster') {
    for (const side of [-1, 1]) {
      const pack = cyl(0.08, 0.11, 0.34, 12, dark);
      pack.position.set(side * 0.18, 0.34, -0.24);
      torso.add(pack);
      const jet = cyl(0.05, 0.07, 0.08, 10, glow);
      jet.position.set(side * 0.18, 0.14, -0.24);
      torso.add(jet);
      parts.chestFx.push(jet);
    }
  }
  const helmetStyle = custom?.helmetStyle || 'default';
  if (helmetStyle === 'crest') {
    const crest = sculptedBlade(0.24, 0.08, glow);
    crest.rotation.x = -0.35;
    crest.position.set(0, 0.26, -0.02);
    head.add(crest);
    parts.chestFx.push(crest);
  } else if (helmetStyle === 'visor') {
    const visor = bevelPlate(0.28, 0.06, 0.05, 0.01, glow);
    visor.position.set(0, 0.11, 0.16);
    head.add(visor);
    parts.chestFx.push(visor);
  } else if (helmetStyle === 'hood') {
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.36, 14), dark);
    hood.position.set(0, 0.15, -0.02);
    head.add(hood);
  }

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
  const hull = mat(0x4a5568, { textured: true, fresnelColor: 0xff5a36, roughness: 0.45, metalness: 0.65 });
  const trim = mat(0x1f2937, { roughness: 0.55, metalness: 0.6 });

  if (typeId === 'nulltrooper') {
    const body = bevelPlate(0.46, 0.64, 0.30, 0.025, hull); body.position.y = 1.12; root.add(body);
    const core = sphere(0.08, mat(0xff4455, { emissive: 0xff2233, emissiveIntensity: 2.0 }), 10, 8);
    core.position.set(0, 1.18, 0.16); root.add(core);
    const head = sphere(0.145, trim, 12, 10); head.position.y = 1.62; root.add(head);
    const visor = box(0.21, 0.05, 0.05, mat(0xff4444, { emissive: 0xff2222, emissiveIntensity: 2.0 }));
    visor.position.set(0, 1.64, 0.12); root.add(visor);
    for (const side of [-1, 1]) {
      const arm = cyl(0.06, 0.05, 0.52, 8, trim); arm.position.set(side * 0.32, 1.05, 0); root.add(arm);
      const leg = cyl(0.08, 0.065, 0.70, 8, hull); leg.position.set(side * 0.14, 0.40, 0); root.add(leg);
    }
    parts.body = body;
  } else if (typeId === 'heavy') {
    const body = bevelPlate(0.92, 0.96, 0.54, 0.04, hull); body.position.y = 1.32; root.add(body);
    const core = sphere(0.14, mat(0xff7a00, { emissive: 0xff5500, emissiveIntensity: 2.2 }), 12, 10);
    core.position.set(0, 1.38, 0.30); root.add(core);
    const head = cyl(0.17, 0.20, 0.28, 10, trim); head.position.y = 1.98; root.add(head);
    const visor = box(0.28, 0.07, 0.05, mat(0xff7a00, { emissive: 0xff5500, emissiveIntensity: 2.0 }));
    visor.position.set(0, 2.0, 0.19); root.add(visor);
    for (const side of [-1, 1]) {
      const shoulder = bevelPlate(0.36, 0.30, 0.44, 0.03, trim); shoulder.position.set(side * 0.62, 1.62, 0); root.add(shoulder);
      const arm = cyl(0.12, 0.10, 0.70, 10, hull); arm.position.set(side * 0.6, 1.0, 0); root.add(arm);
      const fist = bevelPlate(0.28, 0.28, 0.28, 0.03, trim); fist.position.set(side * 0.6, 0.6, 0); root.add(fist);
      const leg = cyl(0.15, 0.12, 0.72, 10, hull); leg.position.set(side * 0.26, 0.35, 0); root.add(leg);
    }
    parts.body = body;
  } else if (typeId === 'sentinel') {
    const body = bevelPlate(0.42, 0.68, 0.28, 0.02, mat(0x9a3412, { roughness: 0.45, metalness: 0.65, fresnelColor: 0xfb923c }));
    body.position.y = 1.15; root.add(body);
    const head = sphere(0.16, trim, 14, 10); head.position.y = 1.66; root.add(head);
    const eye = sphere(0.06, mat(0xfb923c, { emissive: 0xea580c, emissiveIntensity: 2.4 }), 10, 8); eye.position.set(0, 1.66, 0.15); root.add(eye);
    const rifle = cyl(0.05, 0.04, 0.76, 8, trim); rifle.rotation.x = Math.PI / 2; rifle.position.set(0.3, 1.2, 0.32); root.add(rifle);
    for (const side of [-1, 1]) {
      const leg = cyl(0.075, 0.06, 0.7, 8, hull); leg.position.set(side * 0.12, 0.38, 0); root.add(leg);
      const arm = cyl(0.055, 0.048, 0.45, 8, trim); arm.position.set(side * 0.28, 1.1, 0); root.add(arm);
    }
    parts.body = body;
  } else if (typeId === 'skitter') {
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), mat(0x22d3ee, { emissive: 0x0891b2, emissiveIntensity: 1.4, metalness: 0.7 }));
    root.add(body);
    const eye = sphere(0.075, mat(0xff2222, { emissive: 0xff0000, emissiveIntensity: 2.4 }), 10, 8); eye.position.z = 0.27; root.add(eye);
    const rotor = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.032, 8, 24), trim);
    rotor.rotation.x = Math.PI / 2; root.add(rotor);
    parts.body = body; parts.rotor = rotor;
    root.userData.rotor = rotor;
  } else if (typeId === 'phantom') {
    const body = bevelPlate(0.42, 0.70, 0.26, 0.02, mat(0x1e293b, { roughness: 0.25, metalness: 0.7, transparent: true, opacity: 0.85, fresnelColor: 0x10b981 }));
    body.position.y = 1.2; root.add(body);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.32, 10), trim); head.position.y = 1.66; root.add(head);
    const eyes = box(0.18, 0.035, 0.04, mat(0x9dffcf, { emissive: 0x2fbf71, emissiveIntensity: 2.4 })); eyes.position.set(0, 1.66, 0.14); root.add(eyes);
    for (const side of [-1, 1]) {
      const blade = sculptedBlade(0.42, 0.08, mat(0x9dffcf, { emissive: 0x2fbf71, emissiveIntensity: 1.6 }));
      blade.position.set(side * 0.3, 1.1, 0.12); blade.rotation.x = Math.PI / 2; root.add(blade);
      const leg = cyl(0.065, 0.052, 0.7, 8, mat(0x10181a)); leg.position.set(side * 0.12, 0.38, 0); root.add(leg);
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
  const stone = mat(0x272a36, { textured: true, fresnelColor: 0xff6b3d, roughness: 0.75, metalness: 0.38 });
  const plate = mat(0x3f4656, { roughness: 0.45, metalness: 0.68 });
  const core = mat(0xff6b3d, { roughness: 0.18, metalness: 0.15, emissive: 0xff4d1a, emissiveIntensity: 2.6 });

  const torso = new THREE.Group(); torso.position.y = 5.2; root.add(torso);
  const chest = bevelPlate(3.5, 3.2, 2.0, 0.18, stone); torso.add(chest);
  for (let i = 0; i < 4; i++) {
    const r = bevelPlate(3.6 - i * 0.15, 0.24, 2.1, 0.05, plate);
    r.position.y = 0.9 - i * 0.6; torso.add(r);
  }
  const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.74, 22, 18), core);
  hollow.position.set(0, 0.3, 1.02); torso.add(hollow);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.11, 10, 28), core);
  coreRing.position.set(0, 0.3, 1.02); torso.add(coreRing);

  const head = bevelPlate(1.15, 0.92, 1.1, 0.12, stone); head.position.y = 1.98; torso.add(head);
  const eyeL = sphere(0.16, core, 12, 10); eyeL.position.set(-0.28, 2.02, 0.56); torso.add(eyeL);
  const eyeR = sphere(0.16, core, 12, 10); eyeR.position.set(0.28, 2.02, 0.56); torso.add(eyeR);

  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(side * 2.15, 1.2, 0); torso.add(shoulder);
    const slab = bevelPlate(1.2, 1.1, 1.2, 0.12, plate); shoulder.add(slab);
    const upper = cyl(0.46, 0.40, 2.0, 12, stone); upper.position.y = -1.3; shoulder.add(upper);
    const fist = bevelPlate(1.35, 1.25, 1.25, 0.12, plate); fist.position.y = -2.6; shoulder.add(fist);
    const knuckle = box(1.38, 0.22, 1.28, core); knuckle.position.y = -2.1; shoulder.add(knuckle);
    arms.push(shoulder);
  }

  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 1.1, -1.6, 0); torso.add(hip);
    const thigh = cyl(0.64, 0.54, 1.8, 12, stone); thigh.position.y = -0.9; hip.add(thigh);
    const foot = bevelPlate(1.5, 0.55, 2.0, 0.08, plate); foot.position.set(0, -1.9, 0.3); hip.add(foot);
    legs.push(hip);
  }
  for (let i = 0; i < 5; i++) {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.4 - i * 0.25, 6), plate);
    shard.position.set((i - 2) * 0.8, 1.7, -1.2); shard.rotation.x = -0.5; torso.add(shard);
  }

  root.userData.parts = { torso, head, arms, legs, hollow, coreRing, eyeL, eyeR };
  return { root, parts: root.userData.parts };
}

/**
 * THE VAULT WARDEN: Three glowing chest seams expose its weakness in the Forbidden Realm.
 */
export function buildWarden() {
  const root = new THREE.Group();
  const basalt = mat(0x6b6478, { textured: true, fresnelColor: 0xff7a45, roughness: 0.82, metalness: 0.3 });
  const plateMat = mat(0x9c8a6e, { roughness: 0.48, metalness: 0.68 });
  const bronze = mat(0xe8c48a, { roughness: 0.34, metalness: 0.84 });
  const voidGlow = mat(0x38bdf8, { roughness: 0.18, metalness: 0.15, emissive: 0x38bdf8, emissiveIntensity: 2.5 });
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0xff8a4a, roughness: 0.3, metalness: 0.3,
    emissive: 0xff7a45, emissiveIntensity: 3.6,
  });

  const torso = new THREE.Group();
  torso.position.y = 5.0;
  root.add(torso);

  const chest = bevelPlate(3.9, 3.0, 2.3, 0.16, basalt);
  torso.add(chest);

  for (let i = 0; i < 5; i++) {
    const p = bevelPlate(4.0 - i * 0.12, 0.28, 2.4, 0.04, plateMat);
    p.position.y = 1.15 - i * 0.55;
    torso.add(p);
  }

  const seams = [];
  for (let i = 0; i < 3; i++) {
    const seam = box(0.16, 2.6, 0.12, seamMat.clone());
    seam.position.set(-1.0 + i * 1.0, 0.1, 1.24);
    torso.add(seam);
    seams.push(seam);
  }

  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 16), voidGlow);
  heart.position.set(0, 0.25, 0.78);
  torso.add(heart);
  const heartRing = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.09, 10, 28), bronze);
  heartRing.position.set(0, 0.25, 0.78);
  torso.add(heartRing);

  const hood = bevelPlate(1.35, 1.3, 1.35, 0.12, basalt);
  hood.position.y = 1.95;
  torso.add(hood);
  const visor = box(1.15, 0.16, 0.1, seamMat.clone());
  visor.position.set(0, 1.95, 0.72);
  torso.add(visor);

  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 2.35, 1.1, 0);
    torso.add(shoulder);
    const pad = bevelPlate(1.35, 1.0, 1.35, 0.1, plateMat);
    shoulder.add(pad);
    const upper = cyl(0.48, 0.44, 2.2, 12, basalt);
    upper.position.y = -1.45;
    shoulder.add(upper);
    const cuff = cyl(0.62, 0.62, 0.35, 12, bronze);
    cuff.position.y = -2.55;
    shoulder.add(cuff);
    const fist = bevelPlate(1.5, 1.35, 1.45, 0.12, plateMat);
    fist.position.y = -3.05;
    shoulder.add(fist);
    arms.push(shoulder);
  }

  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 1.2, -1.5, 0);
    torso.add(hip);
    const thigh = cyl(0.66, 0.58, 1.9, 12, basalt);
    thigh.position.y = -0.95;
    hip.add(thigh);
    const shin = bevelPlate(1.5, 0.5, 2.2, 0.08, plateMat);
    shin.position.set(0, -2.05, 0.25);
    hip.add(shin);
    legs.push(hip);
  }

  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.26, 2.0 + (i % 3) * 0.5, 5), plateMat);
    shard.position.set(Math.cos(a) * 1.7, 1.6 + (i % 2) * 0.4, Math.sin(a) * 1.0 - 1.3);
    shard.rotation.x = -0.42;
    shard.rotation.z = Math.cos(a) * 0.2;
    torso.add(shard);
  }

  const parts = { torso, head: hood, arms, legs, heart, heartRing, seams, visor };
  root.userData.parts = parts;
  return { root, parts };
}

/** Holographic companion drone orbiting hero's shoulder. */
export function buildPetDrone(petId = 'aegis_spark', colorHex = 0x00e5ff) {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x161f2e, metalness: 0.84, roughness: 0.22,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd9ad55, metalness: 0.92, roughness: 0.24,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: colorHex, emissive: colorHex, emissiveIntensity: 2.2, roughness: 0.2,
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 1), hullMat);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.022, 8, 28), glowMat);
  ring.rotation.x = Math.PI / 2;
  const goldBezel = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 8, 20), goldMat);
  goldBezel.position.z = 0.12;
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), glowMat);
  eye.position.z = 0.13;
  for (const s of [-1, 1]) {
    const fin = bevelPlate(0.14, 0.08, 0.22, 0.01, hullMat);
    fin.position.set(s * 0.21, 0.02, -0.02); fin.rotation.z = s * -0.3;
    root.add(fin);
  }
  root.add(core, ring, goldBezel, eye);
  root.userData.petId = petId;
  root.userData.ring = ring;
  return root;
}

/** High-detail 3D Weapon / Gear specimen for the Loadout Armory Inspector. */
export function buildWeapon3D(itemId = 'vx9_plasma_rifle', accentHex = 0x28d7ff) {
  const root = new THREE.Group();
  const id = String(itemId || 'vx9_plasma_rifle').toLowerCase();
  const gunmetal = mat(0x212936, { textured: true, roughness: 0.34, metalness: 0.86, fresnelColor: accentHex });
  const darkAlloy = mat(0x0d121c, { roughness: 0.48, metalness: 0.72 });
  const gold = mat(0xd9ad55, { roughness: 0.22, metalness: 0.92, emissive: 0x5c3c08, emissiveIntensity: 0.35 });
  const glow = mat(accentHex, { roughness: 0.14, metalness: 0.25, emissive: accentHex, emissiveIntensity: 2.3 });

  if (/blade|sword|dagger|knife|katana/.test(id)) {
    const hilt = cyl(0.045, 0.052, 0.56, 12, darkAlloy);
    hilt.rotation.z = Math.PI / 2; hilt.position.x = -0.82;
    const guard = bevelPlate(0.08, 0.34, 0.16, 0.015, gold);
    guard.position.x = -0.52;
    const spine = bevelPlate(1.72, 0.075, 0.045, 0.01, gunmetal);
    spine.position.set(0.36, 0.025, 0);
    const edge = sculptedBlade(1.78, 0.12, glow);
    edge.rotation.z = -Math.PI / 2; edge.position.set(0.36, -0.015, 0);
    root.add(hilt, guard, spine, edge);
    root.userData.fx = [edge];
  } else if (/emp|matrix|gadget|granade|orb/.test(id)) {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 1), glow);
    const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 0), new THREE.MeshStandardMaterial({
      color: 0x9fb0c4, metalness: 0.88, roughness: 0.25, wireframe: true,
    }));
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.045, 10, 32), gold);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 10, 28), gunmetal);
    ring2.rotation.x = Math.PI / 2.6;
    root.add(core, cage, ring1, ring2);
    root.userData.fx = [core, ring1];
  } else if (/chest|armor|plate|chrono|shield/.test(id)) {
    buildSculptedTorso(root, 1.35, 0.92, 1.0, gunmetal, darkAlloy, gold, glow);
    const core = cyl(0.14, 0.14, 0.08, 18, glow);
    core.rotation.x = Math.PI / 2; core.position.set(0, 0.44, 0.28);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 10, 26), gold);
    bezel.position.set(0, 0.44, 0.30);
    root.position.y = -0.35;
    root.add(core, bezel);
    root.userData.fx = [core];
  } else {
    // VX-9 Plasma Rifle / heavy sci-fi rifle
    const receiver = bevelPlate(1.22, 0.26, 0.18, 0.022, gunmetal);
    const stock = bevelPlate(0.64, 0.28, 0.15, 0.02, darkAlloy);
    stock.position.set(-0.82, -0.05, 0);
    const grip = box(0.13, 0.34, 0.12, darkAlloy);
    grip.position.set(-0.32, -0.24, 0); grip.rotation.z = -0.32;
    const mag = box(0.18, 0.42, 0.13, gold);
    mag.position.set(0.14, -0.30, 0); mag.rotation.z = 0.22;
    const shroud = bevelPlate(0.95, 0.21, 0.16, 0.02, darkAlloy);
    shroud.position.set(0.84, 0.03, 0);
    const barrel = cyl(0.038, 0.044, 1.38, 12, gunmetal);
    barrel.rotation.z = Math.PI / 2; barrel.position.set(0.96, 0.05, 0);
    const muzzle = cyl(0.062, 0.05, 0.18, 10, gold);
    muzzle.rotation.z = Math.PI / 2; muzzle.position.set(1.66, 0.05, 0);
    const plasmaCore = box(0.76, 0.085, 0.19, glow);
    plasmaCore.position.set(0.38, 0.07, 0);
    const scope = cyl(0.055, 0.065, 0.46, 12, darkAlloy);
    scope.rotation.z = Math.PI / 2; scope.position.set(-0.06, 0.23, 0);
    const scopeLens = cyl(0.046, 0.046, 0.03, 12, glow);
    scopeLens.rotation.z = Math.PI / 2; scopeLens.position.set(0.18, 0.23, 0);
    root.add(receiver, stock, grip, mag, shroud, barrel, muzzle, plasmaCore, scope, scopeLens);
    root.userData.fx = [plasmaCore, scopeLens];
  }
  return root;
}

export default { buildHero, buildEnemy, buildBoss, buildWarden, buildPetDrone, buildWeapon3D };
