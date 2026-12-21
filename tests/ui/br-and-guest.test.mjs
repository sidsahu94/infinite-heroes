/**
 * BR & GUEST FLOW BROWSER TEST — headless Chromium drives the real client
 * -----------------------------------------------------------------------
 * Verifies:
 *   1. Guest Access one-tap sign-in works without username/password
 *   2. Guest -> Permanent Account upgrade works in Settings UI
 *   3. Deploying battle_royale renders shrinking safeZone telemetry & responds to KeyG Aegis Cover Wall
 *   4. Zero uncaught JS/page errors throughout
 */

import assert from 'node:assert/strict';
import { launchBrowser } from './_browser.mjs';

const BASE = process.env.TEST_BASE || process.env.IH_HTTP || process.env.IH_URL || 'http://127.0.0.1:3000';
const errors = [];

async function main() {
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push('PAGEERROR: ' + err.message));

  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('#screen-splash.active', { timeout: 10000 });

  // 1. Guest Access click
  await page.click('#guest-login-btn');
  await page.waitForSelector('#screen-hub.active', { timeout: 15000 });
  const guestName = await page.textContent('#hub-username');
  assert.match(guestName, /^Guest_/, `expected Guest_* username, got "${guestName}"`);
  console.log(`  ✓ guest quick-play entered (${guestName})`);

  // 2. Settings -> Guest Upgrade UI
  await page.click('.nav-item[data-view="settings"]');
  await page.waitForSelector('#guest-upgrade-card', { state: 'visible', timeout: 5000 });
  const permanentName = `BrHero_${Math.floor(Math.random() * 90000 + 10000)}`;
  await page.fill('#upg-username', permanentName);
  await page.fill('#upg-password', 'StrongBrPass99!');
  await page.click('#guest-upgrade-btn');
  await page.waitForFunction(
    (expected) => document.getElementById('hub-username')?.textContent === expected,
    permanentName,
    { timeout: 10000 },
  );
  const upgVisible = await page.isVisible('#guest-upgrade-card');
  assert.equal(upgVisible, false, 'guest upgrade card should hide after permanent upgrade');
  console.log(`  ✓ guest upgraded permanently to ${permanentName}`);

  // 3. Deploy Battle Royale (battle_royale) & cast KeyG Cover Wall
  await page.click('.nav-item[data-view="missions"]');
  await page.waitForSelector('.mission-card button[data-deploy="battle_royale"]', { timeout: 8000 });
  await page.click('.mission-card button[data-deploy="battle_royale"]');
  await page.waitForSelector('#hud.active', { timeout: 20000 });
  await page.waitForFunction(
    () => !!window.app?.game?.hudState?.safeZone && !!window.app?.game?.safeZoneMesh,
    null,
    { timeout: 15000 },
  );

  const brSnap = await page.evaluate(() => ({
    safeZone: window.app.game.hudState.safeZone,
    lootCount: window.app.game.hudState.loot?.length || 0,
    hasDome: !!window.app.game.safeZoneMesh,
  }));
  assert.ok(brSnap.safeZone && brSnap.safeZone.radius > 0, 'Battle Royale safeZone present');
  assert.ok(brSnap.lootCount > 0, 'Battle Royale ground loot spawned');
  assert.ok(brSnap.hasDome, 'Battle Royale 3D storm dome mesh built');
  console.log(`  ✓ battle_royale deployed (radius=${brSnap.safeZone.radius}m, loot=${brSnap.lootCount})`);

  await page.keyboard.press('KeyG');
  await page.waitForFunction(
    () => {
      const snap = window.app?.game?.hudState;
      const me = snap?.players?.find((p) => String(p.id) === String(window.app.game.myId));
      return (me?.cooldowns?.coverCd || 0) > 0 && (snap?.barriers?.length || 0) > 0;
    },
    null,
    { timeout: 6000 },
  );
  console.log('  ✓ KeyG deployed authoritative Aegis Cover Wall barrier');

  assert.equal(errors.length, 0, `unexpected browser errors: ${errors.join(' | ')}`);
  console.log('✓ BR & GUEST BROWSER TEST PASSED');
  await browser.close();
}

main().catch((err) => {
  console.error('✗ BR & GUEST BROWSER TEST FAILED:', err);
  process.exit(1);
});
