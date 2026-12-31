/**
 * UI RENDER TEST — headless Chromium drives the real client
 * ---------------------------------------------------------
 * Verifies with a REAL browser (headless Chromium + WebGL2/SwiftShader):
 *   1. page loads with no uncaught JS errors
 *   2. registration works and the hub renders
 *   3. a mission deploys and the Three.js scene actually renders pixels
 *   4. gameplay input is processed (hero moves)
 *   5. screenshots are captured for visual inspection
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './_browser.mjs';

const BASE = process.env.TEST_BASE || process.env.IH_HTTP || process.env.IH_URL || 'http://127.0.0.1:3000';
const OUT = path.join(process.cwd(), 'tests', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const errors = [];

async function main() {
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push('PAGEERROR: ' + err.message));

  console.log('→ loading client…');
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('#screen-splash.active', { timeout: 10000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, '01-splash.png') });
  console.log('  ✓ splash rendered');

  // Register
  const uname = 'render_' + Math.floor(Math.random() * 100000);
  await page.click('.auth-tab[data-tab="register"]');
  await page.fill('#auth-username', uname);
  await page.fill('#auth-password', 'renderpass123');
  await page.click('#auth-submit');
  try {
    await page.waitForSelector('#screen-hub.active', { timeout: 20000 });
  } catch (e) {
    const authErr = await page.textContent('#auth-error').catch(() => '');
    const active = await page.evaluate(() => [...document.querySelectorAll('.screen.active')].map((s) => s.id)).catch(() => []);
    throw new Error(`${e.message} | authErr="${authErr}" | active=${JSON.stringify(active)} | errors=${JSON.stringify(errors)}`);
  }
  await page.waitForTimeout(1800); // let showcase WebGL draw
  await page.screenshot({ path: path.join(OUT, '02-hub.png') });
  console.log('  ✓ hub rendered after registration');

  const hubName = await page.textContent('#hub-username');
  assert.equal(hubName, uname, 'profile username rendered from server');

  // Check WebGL actually drew on the showcase canvas
  const showcaseDrawn = await page.evaluate(() => {
    const c = document.querySelector('#showcase-preview canvas');
    if (!c) return false;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return !!gl && c.width > 0;
  });
  assert.ok(showcaseDrawn, 'hero showcase WebGL context active');
  console.log('  ✓ hero showcase WebGL active');

  // Heroes view
  await page.click('.nav-item[data-view="heroes"]');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, '03-heroes.png') });
  const heroCards = await page.$$eval('.hero-card', (els) => els.length);
  assert.ok(heroCards >= 4, `hero roster shows ${heroCards} heroes (expected >=4)`);
  console.log(`  ✓ hero roster: ${heroCards} cards`);

  // Missions view
  await page.click('.nav-item[data-view="missions"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '04-missions.png') });
  const missions = await page.$$eval('.mission-card', (els) => els.length);
  assert.ok(missions >= 2, 'mission board populated');
  console.log(`  ✓ mission board: ${missions} missions`);

  // Deploy the first mission
  console.log('→ deploying mission…');
  await page.click('.mission-card button');
  await page.waitForSelector('#hud.active', { timeout: 20000 });
  await page.waitForTimeout(3500); // let scene build + snapshots arrive
  await page.screenshot({ path: path.join(OUT, '05-ingame.png') });

  // Verify the 3D scene is actually rendering.
  // NOTE: gl.readPixels returns zeros here because the drawing buffer has already
  // been swapped after the frame; we therefore validate the REAL captured screenshot
  // bitmap instead, which is what the player actually sees.
  const gameState = await page.evaluate(() => {
    const app = window.app;
    return {
      hasRenderer: !!app.game.renderer,
      triangles: app.game.renderer?.info.render.triangles || 0,
      actors: app.game.actors.size,
      enemies: app.game.enemies.size,
      snapshots: app.game.snapshots.length,
      inMission: app.inMission,
      fps: app.game.fps,
    };
  });
  const shot = await page.screenshot();
  const imgStats = await analyseImage(shot);
  console.log('  scene:', JSON.stringify(gameState), 'pixels:', JSON.stringify(imgStats));
  assert.ok(gameState.hasRenderer, 'renderer initialised');
  assert.ok(gameState.triangles > 5000, `scene has geometry (${gameState.triangles} tris drawn)`);
  assert.ok(gameState.actors >= 1, 'player actor spawned');
  assert.ok(gameState.snapshots > 0, 'authoritative snapshots received');
  assert.ok(imgStats.distinctColours > 40, `frame contains varied rendered content (${imgStats.distinctColours} distinct colours)`);
  assert.ok(imgStats.brightRatio > 0.05, `frame is not a black screen (${(imgStats.brightRatio * 100).toFixed(1)}% lit pixels)`);
  console.log('  ✓ 3D scene renders real geometry and pixels');

  // Cast abilities and confirm the AUTHORITATIVE server accepted them
  // (ability_cast events arriving in snapshots) and that cooldowns engage.
  // This runs BEFORE the movement test, while the hero is still at full health:
  // the server correctly rejects actions from downed players.
  await page.evaluate(() => {
    window.__castEvents = [];
    window.app.net.on('snapshot', (m) => {
      for (const e of (m.events || [])) if (e.type === 'ability_cast') window.__castEvents.push(e.abilityId);
    });
  });
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(500);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => window.__castEvents.length >= 1, null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(400);
  const castInfo = await page.evaluate(() => {
    const snap = window.app.game.hudState;
    const me = snap?.players.find((p) => String(p.id) === String(window.app.game.myId));
    return { casts: window.__castEvents.slice(), cooldowns: me?.cooldowns, state: me?.state, hp: me?.hp };
  });
  assert.equal(castInfo.state, 'alive', `hero must be alive to cast (state=${castInfo.state}, hp=${castInfo.hp})`);
  assert.ok(castInfo.casts.length >= 1, `server accepted ability casts (${JSON.stringify(castInfo.casts)})`);
  const anyCd = Object.values(castInfo.cooldowns || {}).some((v) => v > 0);
  assert.ok(anyCd, `authoritative cooldowns engaged (${JSON.stringify(castInfo.cooldowns)})`);
  console.log(`  \u2713 authoritative ability casts: ${castInfo.casts.join(', ')} with live cooldowns`);

  // Move the hero and confirm the AUTHORITATIVE position changes.
  // The camera is aimed at open floor first so the assertion cannot fail merely
  // because the hero spawned against a collider; then real keys are driven.
  const startPos = await page.evaluate(() => {
    window.app.input.camYaw = Math.PI;
    const snap = window.app.game.hudState;
    const me = snap?.players.find((p) => String(p.id) === String(window.app.game.myId));
    return me ? { x: me.x, z: me.z } : null;
  });
  await page.mouse.move(720, 450);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  let moved = 0;
  for (let i = 0; i < 22; i++) {
    await page.waitForTimeout(200);
    const now = await page.evaluate(() => {
      const snap = window.app.game.hudState;
      const me = snap?.players.find((p) => String(p.id) === String(window.app.game.myId));
      return me ? { x: me.x, z: me.z } : null;
    });
    moved = Math.hypot(now.x - startPos.x, now.z - startPos.z);
    if (moved > 1.5) break;
    if (i === 7) await page.keyboard.down('KeyA'); // sidestep if we hit geometry
  }
  await page.keyboard.up('KeyW').catch(() => {});
  await page.keyboard.up('KeyA').catch(() => {});
  await page.keyboard.up('ShiftLeft').catch(() => {});
  // Note: this sandbox renders WebGL in software (SwiftShader) at ~12 FPS, so the hero
  // covers less ground per wall-clock second than on real GPU hardware. What matters is
  // that real keyboard input reaches the authoritative server and changes the position.

  assert.ok(moved > 1.0, `hero moved under player input (${moved.toFixed(2)} units)`);
  console.log(`  \u2713 hero moved ${moved.toFixed(2)} units from real keyboard input`);


  await page.screenshot({ path: path.join(OUT, '06-combat.png') });

  // HUD sanity: health, objectives, ability slots present & populated
  const hud = await page.evaluate(() => ({
    health: document.getElementById('health-text').textContent,
    objectives: document.querySelectorAll('.obj-item').length,
    abilityNames: [...document.querySelectorAll('.ability-slot .nm')].map((e) => e.textContent),
    minimap: !!document.getElementById('minimap-canvas'),
  }));
  assert.match(hud.health, /^\d+ \/ \d+( \+\d+)?$/, `health HUD shows current/max (got "${hud.health}")`);
  assert.equal(hud.objectives, 3, 'all mission objectives listed in HUD');
  assert.ok(hud.abilityNames.every((n) => n && n.length > 0), 'ability names rendered');
  console.log('  ✓ HUD populated:', JSON.stringify(hud));

  // Let the fight run a little so we capture combat VFX
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, '07-combat-later.png') });

  // Settings view
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, '08-pause.png') });

  console.log('\nErrors captured during session:', errors.length);
  for (const e of errors.slice(0, 20)) console.log('   !', e);
  assert.equal(errors.filter((e) => e.includes('PAGEERROR')).length, 0, 'no uncaught page errors');

  await browser.close();
  console.log('\nUI RENDER TEST PASSED');
}

main().catch((e) => { console.error('UI RENDER TEST FAILED:', e.message); process.exit(1); });

/**
 * Analyse a PNG screenshot buffer without extra dependencies:
 * parse the IHDR + IDAT, inflate, and sample pixels to measure brightness and
 * colour variety. This proves the renderer produced real imagery, not a blank canvas.
 */
import zlib from 'node:zlib';
async function analyseImage(pngBuffer) {
  // PNG structure walk
  let pos = 8, width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  while (pos < pngBuffer.length) {
    const len = pngBuffer.readUInt32BE(pos);
    const type = pngBuffer.toString('ascii', pos + 4, pos + 8);
    const data = pngBuffer.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (bitDepth !== 8) throw new Error('unexpected PNG bit depth ' + bitDepth);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  if (!channels) throw new Error('unsupported PNG colour type ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  let rp = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rp++];
    const line = raw.subarray(rp, rp + stride); rp += stride;
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      switch (filter) {
        case 1: v += a; break;
        case 2: v += b; break;
        case 3: v += (a + b) >> 1; break;
        case 4: { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); break; }
        default: break;
      }
      cur[x] = v & 0xff;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  // sample the centre 60% of the frame
  const colours = new Set();
  let bright = 0, total = 0, sumLum = 0;
  const x0 = Math.floor(width * 0.2), x1 = Math.floor(width * 0.8);
  const y0 = Math.floor(height * 0.2), y1 = Math.floor(height * 0.8);
  for (let y = y0; y < y1; y += 4) {
    for (let x = x0; x < x1; x += 4) {
      const i = y * stride + x * channels;
      const r = out[i], g = out[i + 1] ?? r, b = out[i + 2] ?? r;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > 22) bright++;
      total++;
      sumLum += lum;
      colours.add((r >> 3) << 10 | (g >> 3) << 5 | (b >> 3));
    }
  }
  return { width, height, distinctColours: colours.size, brightRatio: bright / total, avgLuminance: +(sumLum / total).toFixed(1) };
}
