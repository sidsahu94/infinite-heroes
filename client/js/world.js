/**
 * INFINITE HEROES: Arena environment (Sector 9: Relay Spire Ruins)
 * ---------------------------------------------------------------
 * Builds the Three.js level from the SHARED collider list so what you see is
 * exactly what you collide with. Includes sky, lighting, ground, ruined relay
 * pylons, cover, scatter debris, volumetric-ish fog and weather.
 */

import * as THREE from '../vendor/three/three.module.js';
import { ARENA_COLLIDERS, EXTENDED_DISTRICT_COLLIDERS, ARENA_DECOR } from '../../shared/world.js';
import { PYLONS, GAME, ARENA_BIOMES } from '../../shared/content.js';
import { CREATOR_PALETTE } from '../../shared/creator.js';

function makeSkylineRng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function makeCanvasTex(draw, rep = 1, withNormal = false) {
  if (typeof document === 'undefined') return withNormal ? { map: null, normalMap: null } : null;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  if (!withNormal || !ctx) return t;

  const src = ctx.getImageData(0, 0, S, S).data;
  const normBuf = new Uint8Array(S * S * 4);
  const lum = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * 2.4;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * 2.4;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * S + x) * 4;
      normBuf[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normBuf[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normBuf[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normBuf[idx + 3] = 255;
    }
  }
  const n = new THREE.DataTexture(normBuf, S, S, THREE.RGBAFormat);
  n.wrapS = n.wrapT = THREE.RepeatWrapping;
  n.repeat.set(rep, rep);
  n.needsUpdate = true;
  return { map: t, normalMap: n };
}

export function buildWorld(scene, renderer = null) {
  const world = {
    objects: [], pylonMeshes: new Map(), weather: null, lights: [],
    innerWallMeshes: [], extendedGroup: null, isExpanded: false,
    orbitalCrystals: [],
    biomeId: 'neo_metropolis', customGroup: null, skyMat: null, groundMat: null, grid: null,
  };

  /* ---------------------------- sky + fog ---------------------------- */
  scene.background = new THREE.Color(0x101116);
  scene.fog = new THREE.FogExp2(0x14161D, 0.0048);

  // Gradient sky dome
  const skyGeo = new THREE.SphereGeometry(300, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      top: { value: new THREE.Color(0x0B0C10) },
      bottom: { value: new THREE.Color(0x191B23) },
      horizon: { value: new THREE.Color(0x36281E) },
    },
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 bottom; uniform vec3 horizon; varying vec3 vP;
      void main(){
        float h = normalize(vP).y;
        vec3 col = mix(bottom, top, smoothstep(-0.1, 0.8, h));
        col = mix(col, horizon, smoothstep(0.25, -0.05, abs(h)) * 0.5);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);
  world.skyMat = skyMat;

  /* ---------------------------- lighting ---------------------------- */
  // ---- Environment map from the sky (metals need it to read) ----
  if (renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      // Render the gradient sky into a small cube/equirect probe
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), skyMat.clone()));
      const envTarget = pmrem.fromScene(envScene, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.40;
      pmrem.dispose();
    } catch (e) { console.warn('[world] env probe skipped', e.message); }
  }

  const hemi = new THREE.HemisphereLight(0x9cebd8, 0x222c36, 1.5);
  scene.add(hemi);

  const moon = new THREE.DirectionalLight(0xffe9c7, 2.05);
  moon.position.set(-40, 60, 30);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -60; moon.shadow.camera.right = 60;
  moon.shadow.camera.top = 60; moon.shadow.camera.bottom = -60;
  moon.shadow.camera.far = 150;
  moon.shadow.bias = -0.0008;
  moon.shadow.normalBias = 0.02;
  scene.add(moon);
  world.lights.push(moon);

  // Cool teal rim fill from opposite side so silhouettes read clearly
  const fill = new THREE.DirectionalLight(0x52d6eb, 1.0);
  fill.position.set(35, 25, -30);
  scene.add(fill);

  // Accent point lights around the relay ruins
  for (const l of ARENA_DECOR.lights) {
    // Decorative accent lights only: kept low so they read as pools, not floodlights
    const pl = new THREE.PointLight(l.color, 2.2, 18, 2);
    pl.position.set(l.x, 4.5, l.z);
    scene.add(pl);
    world.lights.push(pl);
    // glowing fixture
    const fixture = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 10, 8),
      new THREE.MeshStandardMaterial({ color: l.color, emissive: l.color, emissiveIntensity: 1.8 }),
    );
    fixture.position.set(l.x, 6.4, l.z);
    scene.add(fixture);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.16, 6.4, 6),
      new THREE.MeshStandardMaterial({ color: 0x1c2028, metalness: 0.7, roughness: 0.5 }),
    );
    pole.position.set(l.x, 3.2, l.z); pole.castShadow = true;
    scene.add(pole);
  }

  /* ---------------------------- ground ---------------------------- */
  const { map: deckTex, normalMap: deckNormal } = makeCanvasTex((ctx) => {
    ctx.fillStyle = '#141920';
    ctx.fillRect(0, 0, 256, 256);
    // Rain-reactive subtle specular slate sheen blocks
    ctx.fillStyle = 'rgba(40, 215, 255, 0.035)';
    ctx.fillRect(28, 36, 86, 62);
    ctx.fillRect(142, 148, 78, 56);
    ctx.strokeStyle = 'rgba(8, 11, 18, 0.82)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.strokeStyle = 'rgba(40, 215, 255, 0.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, 220, 220);
    ctx.fillStyle = 'rgba(217, 173, 85, 0.34)';
    for (const [rx, ry] of [[12, 12], [238, 12], [12, 238], [238, 238]]) ctx.fillRect(rx, ry, 6, 6);
  }, 24, true);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x354252, map: deckTex, normalMap: deckNormal, normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.28, metalness: 0.58,
  });
  world.groundMat = groundMat;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(460, 460, 80, 80), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  // subtle vertex displacement for broken outer frontier terrain beyond the citadel core
  const pos = ground.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const distFromCentre = Math.hypot(x, y);
    if (distFromCentre > 122) pos.setZ(i, Math.sin(x * 0.14) * Math.cos(y * 0.12) * 2.2);
  }
  ground.geometry.computeVertexNormals();
  scene.add(ground);

  // Grid inlay (240m full-sector tactical deck grid)
  const grid = new THREE.GridHelper(240, 48, 0xD9AD55, 0x191B23);
  grid.position.y = 0.012;
  grid.material.opacity = 0.16; grid.material.transparent = true;
  scene.add(grid);
  world.grid = grid;

  const steelTex = makeCanvasTex((ctx) => {
    ctx.fillStyle = '#33404d';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(46, 230, 166, 0.12)';
    ctx.fillRect(0, 226, 256, 8);
    ctx.fillStyle = '#d4a33d';
    for (let x = -256; x < 300; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 256); ctx.lineTo(x + 14, 256);
      ctx.lineTo(x + 30, 238); ctx.lineTo(x + 16, 238);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 248);
  }, 1);

  /* ---------------------------- colliders -> meshes ---------------------------- */
  for (const c of ARENA_COLLIDERS) {
    let material;
    let mesh;
    if (c.kind === 'wall') {
      material = new THREE.MeshStandardMaterial({ color: 0x3f4c59, map: steelTex, roughness: 0.68, metalness: 0.45 });
      mesh = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), material);
      mesh.userData.isWall = true;
      world.innerWallMeshes.push(mesh);
    } else if (c.kind === 'platform') {
      material = new THREE.MeshStandardMaterial({ color: 0x1d2530, map: deckTex, roughness: 0.42, metalness: 0.58 });
      mesh = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), material);
      // Brushed-gold perimeter strips + emerald center telemetry conduit
      const stripMat = new THREE.MeshStandardMaterial({ color: 0xe6b856, emissive: 0x9c6e18, emissiveIntensity: 0.9, roughness: 0.35 });
      const topY = c.y + c.h + 0.008;
      const mkStrip = (w, d, ox, oz) => {
        const st = new THREE.Mesh(new THREE.BoxGeometry(w, 0.025, d), stripMat);
        st.position.set(c.x + ox, topY, c.z + oz);
        scene.add(st);
      };
      mkStrip(c.w, 0.22, 0, -c.d / 2 + 0.11);
      mkStrip(c.w, 0.22, 0, c.d / 2 - 0.11);
      mkStrip(0.22, c.d, -c.w / 2 + 0.11, 0);
      mkStrip(0.22, c.d, c.w / 2 - 0.11, 0);
      const centerRing = new THREE.Mesh(
        new THREE.RingGeometry(4.4, 4.82, 48),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }),
      );
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.set(c.x, topY + 0.006, c.z);
      scene.add(centerRing);
      const innerGoldRing = new THREE.Mesh(
        new THREE.RingGeometry(2.6, 2.85, 36),
        new THREE.MeshBasicMaterial({ color: 0xe6b856, side: THREE.DoubleSide }),
      );
      innerGoldRing.rotation.x = -Math.PI / 2;
      innerGoldRing.position.set(c.x, topY + 0.008, c.z);
      scene.add(innerGoldRing);
      // Illuminated energy conduit rails guiding players from center platform toward all 4 Pylons
      const conduitMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 });
      for (const py of PYLONS) {
        const len = Math.hypot(py.x, py.z);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, len), conduitMat);
        rail.position.set(py.x * 0.5, 0.03, py.z * 0.5);
        rail.rotation.y = Math.atan2(py.x, py.z);
        scene.add(rail);
      }
    } else if (c.kind === 'cover') {
      material = new THREE.MeshStandardMaterial({ color: 0x455666, map: steelTex, roughness: 0.6, metalness: 0.52 });
      mesh = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), material);
      const beacon = new THREE.Mesh(
        new THREE.BoxGeometry(c.w * 0.9, 0.06, c.d * 0.9),
        new THREE.MeshStandardMaterial({ color: 0x4cd8f0, emissive: 0x1d8aa3, emissiveIntensity: 0.85 }),
      );
      beacon.position.set(c.x, c.y + c.h + 0.02, c.z);
      scene.add(beacon);
    } else if (c.kind === 'pillar') {
      material = new THREE.MeshStandardMaterial({ color: 0x252b38, roughness: 0.6, metalness: 0.7 });
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(c.w / 2, c.w / 2.6, c.h, 8), material);
      // broken top
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(c.w / 2, 1.2, 8, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x252b38, roughness: 0.7, metalness: 0.6, side: THREE.DoubleSide }),
      );
      cap.position.set(c.x, c.y + c.h, c.z); cap.rotation.x = 0.3;
      scene.add(cap);
    } else { // debris
      material = new THREE.MeshStandardMaterial({ color: 0x2c303a, roughness: 0.95, metalness: 0.2 });
      mesh = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), material);
      mesh.rotation.y = (c.x + c.z) * 0.13;
    }
    mesh.position.set(c.x, c.y + c.h / 2, c.z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    world.objects.push(mesh);
  }

  /* -------- extended 236m sector districts (North Hangar / East Refinery / South Docks / West Gate) -------- */
  const extGroup = new THREE.Group();
  extGroup.visible = false;
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xd4a13e, emissive: 0x8a5e14, emissiveIntensity: 0.65, metalness: 0.85, roughness: 0.3 });
  const extWallMat = new THREE.MeshStandardMaterial({ color: 0x263242, map: steelTex, roughness: 0.62, metalness: 0.5 });
  const extPlatMat = new THREE.MeshStandardMaterial({ color: 0x1d2838, map: deckTex, roughness: 0.58, metalness: 0.52 });

  for (const c of EXTENDED_DISTRICT_COLLIDERS) {
    if (!c.id.startsWith('ext_') && !c.id.startsWith('hangar_') && !c.id.startsWith('refinery_')
        && !c.id.startsWith('docks_') && !c.id.startsWith('gate_') && !c.id.startsWith('tower_')) continue;
    let m;
    if (c.kind === 'platform') {
      m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), extPlatMat);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.4, 0.08, c.d + 0.4), goldTrimMat);
      trim.position.set(c.x, c.y + c.h + 0.01, c.z);
      extGroup.add(trim);
    } else if (c.kind === 'pillar') {
      m = new THREE.Mesh(new THREE.CylinderGeometry(c.w / 2.2, c.w / 1.9, c.h, 8), extWallMat);
      const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.8 }));
      beacon.position.set(c.x, c.y + c.h + 1.4, c.z);
      extGroup.add(beacon);
      world.orbitalCrystals.push(beacon);
    } else {
      m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), extWallMat);
    }
    m.position.set(c.x, c.y + c.h / 2, c.z);
    m.castShadow = true; m.receiveShadow = true;
    extGroup.add(m);
  }
  // West Sanctuary Gate Portal Ring
  const westPortal = new THREE.Mesh(
    new THREE.TorusGeometry(6.8, 0.35, 10, 48),
    new THREE.MeshStandardMaterial({ color: 0xd4a13e, emissive: 0x38bdf8, emissiveIntensity: 0.9, metalness: 0.85, roughness: 0.25 }),
  );
  westPortal.position.set(-92, 7.5, 0);
  westPortal.rotation.y = Math.PI / 2;
  extGroup.add(westPortal);
  world.orbitalCrystals.push(westPortal);
  scene.add(extGroup);
  world.extendedGroup = extGroup;

  world.setExpandedMode = (enabled) => {
    const flag = !!enabled;
    if (world.isExpanded === flag) return;
    world.isExpanded = flag;
    if (world.extendedGroup) world.extendedGroup.visible = flag;
    for (const w of world.innerWallMeshes) w.visible = !flag;
  };

  /* ---------------------------- objective pylons ---------------------------- */
  for (const p of PYLONS) {
    const group = new THREE.Group();
    group.position.set(p.x, 0, p.z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.5, 8),
      new THREE.MeshStandardMaterial({ color: 0x1c2028, metalness: 0.8, roughness: 0.4 }));
    base.position.y = 0.25; base.castShadow = true; group.add(base);

    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 3.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x2b3242, metalness: 0.7, roughness: 0.45 }));
    column.position.y = 2.2; column.castShadow = true; group.add(column);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.75),
      new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0xff2244, emissiveIntensity: 2.4, roughness: 0.2 }));
    crystal.position.y = 4.4; group.add(crystal);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.06, 6, 20),
      new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0xff2244, emissiveIntensity: 1.6 }));
    ring.position.y = 4.4; ring.rotation.x = Math.PI / 2; group.add(ring);

    const light = new THREE.PointLight(0xff2244, 2.6, 14, 2);
    light.position.y = 4.4; group.add(light);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.42, 22, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xff4d6d, transparent: true, opacity: 0.24,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    beam.position.y = 14; group.add(beam);

    scene.add(group);
    world.pylonMeshes.set(p.id, { group, crystal, column, ring, light, beam, destroyed: false });
  }

  /* -------- volumetric citadel spotlight cones & orbital holo rings -------- */
  const volConeMat = new THREE.MeshBasicMaterial({
    color: 0x28D7FF, transparent: true, opacity: 0.045,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  for (const [sx, sz] of [[-18, -18], [18, -18], [-18, 18], [18, 18]]) {
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 5.2, 24, 16, 1, true), volConeMat);
    cone.position.set(sx, 12, sz);
    scene.add(cone);
  }
  const citadelHolo = new THREE.Mesh(
    new THREE.TorusGeometry(26, 0.14, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xD9AD55, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending }),
  );
  citadelHolo.rotation.x = Math.PI / 2;
  citadelHolo.position.y = 26;
  scene.add(citadelHolo);
  world.orbitalCrystals.push(citadelHolo);

  /* ---------------------------- atmospheric particles ---------------------------- */
  // Floating embers / ash
  const particleCount = 600;
  const pGeo = new THREE.BufferGeometry();
  const positions = new Float32Array(particleCount * 3);
  const speeds = new Float32Array(particleCount);
  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 110;
    positions[i * 3 + 1] = Math.random() * 30;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 110;
    speeds[i] = 0.3 + Math.random() * 0.9;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0xff8a5c, size: 0.09, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);
  world.particles = { mesh: particles, speeds, count: particleCount };

  /* ---------------------------- distant skyline ---------------------------- */
  const winTex = makeCanvasTex((ctx) => {
    ctx.fillStyle = '#0d1924';
    ctx.fillRect(0, 0, 256, 256);
    const rng = makeSkylineRng(7711);
    const palette = ['#4cd8f0', '#2ee6a6', '#e6b856', '#79b8ff'];
    for (let y = 12; y < 248; y += 16) {
      for (let x = 10; x < 246; x += 20) {
        if (rng() > 0.48) {
          ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
          ctx.fillRect(x, y, 12, 7);
        }
      }
    }
  }, 1);
  const skylineMat = new THREE.MeshStandardMaterial({
    color: 0x203240, map: winTex, roughness: 0.7, metalness: 0.25,
    emissive: 0x162b38, emissiveMap: winTex, emissiveIntensity: 0.85,
  });
  // One InstancedMesh for the entire skyline: 1 draw call instead of 60
  const SKYLINE_N = 84;
  const skyline = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), skylineMat, SKYLINE_N);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const skyCityRng = makeSkylineRng(4242);
  for (let i = 0; i < SKYLINE_N; i++) {
    const angle = (i / SKYLINE_N) * Math.PI * 2 + skyCityRng() * 0.08;
    const radius = 148 + skyCityRng() * 58;
    const h = 22 + skyCityRng() * 64;
    const w = 8 + skyCityRng() * 14;
    v3.set(Math.cos(angle) * radius, h / 2 - 2, Math.sin(angle) * radius);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), skyCityRng() * Math.PI);
    s3.set(w, h, w);
    m4.compose(v3, q, s3);
    skyline.setMatrixAt(i, m4);
  }
  skyline.instanceMatrix.needsUpdate = true;
  skyline.frustumCulled = false;
  scene.add(skyline);
  // Distant glowing tower beacons + orbital monoliths
  const winMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 });
  const winGeo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
  const windows = new THREE.InstancedMesh(winGeo, winMat, 120);
  for (let i = 0; i < 120; i++) {
    const a = skyCityRng() * Math.PI * 2;
    const r = 152 + skyCityRng() * 52;
    v3.set(Math.cos(a) * r, 10 + skyCityRng() * 58, Math.sin(a) * r);
    q.identity(); s3.set(1, 1, 1);
    m4.compose(v3, q, s3);
    windows.setMatrixAt(i, m4);
  }
  windows.instanceMatrix.needsUpdate = true;
  windows.frustumCulled = false;
  scene.add(windows);

  /* ---------------------------- weather ---------------------------- */
  world.setWeather = (kind) => {
    if (world.weather) scene.remove(world.weather);
    world.weather = null;
    if (kind === 'rain' || kind === 'snow') {
      const isSnow = kind === 'snow';
      const n = isSnow ? 1600 : 2500;
      const g = new THREE.BufferGeometry();
      const p = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        p[i * 3] = (Math.random() - 0.5) * 100;
        p[i * 3 + 1] = Math.random() * 40;
        p[i * 3 + 2] = (Math.random() - 0.5) * 100;
      }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const m = new THREE.PointsMaterial({
        color: isSnow ? 0xdbeafe : 0x8899cc,
        size: isSnow ? 0.22 : 0.12,
        transparent: true,
        opacity: isSnow ? 0.65 : 0.4,
      });
      const precip = new THREE.Points(g, m);
      precip.userData.fallSpeed = isSnow ? 4.5 : 22;
      scene.add(precip); world.weather = precip;
    }
  };

  /* ---------------------------- biome & custom map rendering ---------------------------- */
  world.applyBiome = (biomeId) => {
    const b = ARENA_BIOMES[biomeId];
    if (!b || world.biomeId === biomeId) return;
    world.biomeId = biomeId;
    scene.background = new THREE.Color(b.skyBottom);
    scene.fog = new THREE.FogExp2(b.fogColor, b.fogDensity);
    if (world.skyMat) {
      world.skyMat.uniforms.top.value.setHex(b.skyTop);
      world.skyMat.uniforms.bottom.value.setHex(b.skyBottom);
      world.skyMat.uniforms.horizon.value.setHex(b.skyHorizon);
    }
    if (world.groundMat) {
      world.groundMat.color.setHex(b.groundColor);
      const roughMap = {
        neo_metropolis: 0.24, forbidden_vault: 0.56, arctic_citadel: 0.16,
        astral_ring: 0.30, harbor_docks: 0.18,
      };
      world.groundMat.roughness = roughMap[biomeId] ?? 0.32;
    }
    if (world.lights?.[0]) {
      const sunTone = {
        neo_metropolis: 0xffe9c7, forbidden_vault: 0xffd2a6, arctic_citadel: 0xdff6ff,
        astral_ring: 0xe9d8ff, harbor_docks: 0xcfe2ff,
      };
      world.lights[0].color.setHex(sunTone[biomeId] ?? 0xffe9c7);
    }
    if (pMat) pMat.color.setHex(b.accentColor);
    if (b.weatherDefault) world.setWeather(b.weatherDefault);
  };

  world.renderCustomMap = (customMap) => {
    if (world.customGroup) { scene.remove(world.customGroup); world.customGroup = null; }
    if (!customMap?.objects?.length) return;
    const g = new THREE.Group();
    const colorMap = {
      kinetic_platform: 0x3b82f6, cover_block: 0x475569, pillar: 0x334155,
      cipher_obelisk: 0x66fcf1, pressure_plate: 0x46e6a0, energy_lift: 0x5fc9ff,
      laser_grid: 0xff5566, vault_door: 0xd97706, enemy_spawner: 0xf97316, reward_spawner: 0xffb03a,
    };
    for (const o of customMap.objects) {
      const def = CREATOR_PALETTE[o.type];
      if (!def) continue;
      const col = colorMap[o.type] || 0x5fc9ff;
      const isEmissive = def.interactive || def.hazard || def.trigger || o.type === 'reward_spawner';
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: isEmissive ? col : 0x000000,
        emissiveIntensity: isEmissive ? 0.9 : 0,
        roughness: 0.45,
        metalness: 0.55,
        transparent: o.type === 'laser_grid',
        opacity: o.type === 'laser_grid' ? 0.72 : 1,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, def.d), mat);
      mesh.position.set(o.x, (o.y || 0) + def.h / 2, o.z);
      mesh.rotation.y = o.rotY || 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    scene.add(g);
    world.customGroup = g;
  };

  world.update = (dt) => {
    // Drift embers upward and wrap
    const arr = particles.geometry.attributes.position.array;
    for (let i = 0; i < particleCount; i++) {
      arr[i * 3 + 1] += speeds[i] * dt;
      arr[i * 3] += Math.sin(Date.now() * 0.0004 + i) * dt * 0.3;
      if (arr[i * 3 + 1] > 34) arr[i * 3 + 1] = -2;
    }
    particles.geometry.attributes.position.needsUpdate = true;

    // Pylon & district beacon crystal spin
    for (const [, pylon] of world.pylonMeshes) {
      if (!pylon.destroyed) {
        pylon.crystal.rotation.y += dt * 1.2;
        pylon.crystal.rotation.x += dt * 0.4;
        pylon.crystal.position.y = 4.4 + Math.sin(Date.now() * 0.002) * 0.15;
        pylon.ring.rotation.z += dt * 0.6;
      }
    }
    for (const c of world.orbitalCrystals) {
      c.rotation.y += dt * 0.65;
    }
    // Weather fall
    if (world.weather && world.weather.material) {
      const wp = world.weather.geometry.attributes.position.array;
      const spd = world.weather.userData.fallSpeed || 22;
      for (let i = 0; i < wp.length; i += 3) {
        wp[i + 1] -= dt * spd;
        if (wp[i + 1] < 0) wp[i + 1] = 38;
      }
      world.weather.geometry.attributes.position.needsUpdate = true;
    }
  };

  world.destroyPylon = (id) => {
    const p = world.pylonMeshes.get(id);
    if (!p || p.destroyed) return;
    p.destroyed = true;
    p.crystal.visible = false;
    p.ring.visible = false;
    if (p.beam) p.beam.visible = false;
    p.light.intensity = 0;
    p.column.material = new THREE.MeshStandardMaterial({ color: 0x1a1a20, roughness: 1, metalness: 0.2 });
    p.column.rotation.z = 0.18;
    p.column.position.y = 1.5;
  };

  world.setQuality = (cfg) => {
    const mult = cfg?.particles ?? 1;
    if (particles?.material) {
      particles.visible = mult > 0.1;
      particles.material.opacity = Math.max(0.18, Math.min(0.85, 0.75 * mult));
    }
    if (world.weather) {
      world.weather.visible = mult > 0.25 && Boolean(world.weatherEnabled !== false);
    }
  };

  return world;
}

export default { buildWorld };
