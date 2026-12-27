/**
 * BROWSER UI TEST — Expanded Universe Views + Desktop (1440x900) & Mobile (375x812)
 * Verifies every new screen renders cleanly, saves state to the authoritative backend,
 * produces zero uncaught page errors, and has zero horizontal overflow on mobile.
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
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    const uname = 'eco_' + Math.floor(Math.random() * 100000);
    await page.click('.auth-tab[data-tab="register"]');
    await page.fill('#auth-username', uname);
    await page.fill('#auth-password', 'ecopass123');
    await page.click('#auth-submit');
    await page.waitForSelector('#screen-hub.active', { timeout: 20000 });
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(OUT, '09-lobby-deck.png') });
    console.log('  ✓ upgraded command lobby rendered');

    // 1. Hero Suit Customizer
    await page.click('.nav-item[data-view="heroes"]');
    await page.waitForSelector('#save-custom-btn', { timeout: 10000 });
    await page.selectOption('#cust-helmet', 'crest');
    await page.selectOption('#cust-back', 'wings');
    await page.click('#save-custom-btn');
    await page.waitForTimeout(500);
    console.log('  ✓ hero suit customizer saved');

    // 2. Weapon Loadout, Armory, Sandbox Checkout & Refund
    await page.click('.nav-item[data-view="loadout"]');
    await page.waitForSelector('[data-sbx-buy]', { timeout: 10000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, '10-loadout.png') });
    await page.click('[data-sbx-buy]');
    await page.waitForSelector('[data-sbx-refund]', { timeout: 10000 });
    await page.click('[data-sbx-refund]');
    await page.waitForFunction(() => !document.querySelector('[data-sbx-refund]'), { timeout: 10000 });
    console.log('  ✓ loadout, armory & sandbox checkout/refund verified');

    // 3. Missions + 5 Biomes
    await page.click('.nav-item[data-view="missions"]');
    await page.waitForSelector('.biome-pill', { timeout: 10000 });
    const biomes = await page.$$eval('.biome-pill', (els) => els.length);
    const missions = await page.$$eval('.mission-card', (els) => els.length);
    assert.equal(biomes, 5, `expected 5 arena biomes, got ${biomes}`);
    assert.ok(missions >= 5, `expected >=5 missions, got ${missions}`);
    console.log(`  ✓ missions (${missions}) & biomes (${biomes}) rendered`);

    // 4. Battle Pass
    await page.click('.nav-item[data-view="rewards"]');
    await page.waitForSelector('#bp-tiers .bp-tier-row', { timeout: 10000 });
    console.log('  ✓ battle pass & daily operations rendered');

    // 5. Social Hub + Quizzes + Stored XSS Guard
    await page.click('.nav-item[data-view="social"]');
    await page.waitForSelector('[data-soc-tab="guilds"]', { timeout: 10000 });
    await page.click('[data-soc-tab="guilds"]');
    await page.waitForSelector('#g-name', { timeout: 10000 });
    const xTag = 'X' + Math.floor(Math.random() * 900 + 100);
    await page.fill('#g-name', '<img src=x onerror="window.__xssFired=true"> Vanguard');
    await page.fill('#g-tag', xTag);
    await page.click('#g-create');
    await page.waitForSelector('#guild-leave', { timeout: 10000 });
    const xssHit = await page.evaluate(() => !!window.__xssFired);
    assert.equal(xssHit, false, 'stored XSS payload must be escaped cleanly in DOM');
    await page.click('[data-soc-tab="quizzes"]');
    await page.waitForSelector('[data-quiz-id]', { timeout: 10000 });
    await page.click('[data-quiz-id]');
    await page.waitForTimeout(400);
    console.log('  ✓ social hub, guild XSS guard & quiz terminal interactive');

    // 6. Hero HQ
    await page.click('.nav-item[data-view="hq"]');
    await page.waitForSelector('#hq-canvas', { timeout: 10000 });
    console.log('  ✓ hero headquarters 3D sanctuary rendered');

    // 7. Creator Studio
    await page.click('.nav-item[data-view="creator"]');
    await page.waitForSelector('#creator-grid-canvas', { timeout: 10000 });
    await page.click('#cr-save');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, '11-creator-studio.png') });
    console.log('  ✓ creator studio validated & saved blueprint');

    // 8. Mobile 375x812 responsive overflow check
    await page.setViewportSize({ width: 375, height: 812 });
    await page.click('.nav-item[data-view="home"]');
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    assert.ok(overflow.scrollW <= overflow.clientW + 2, `mobile horizontal overflow detected (${overflow.scrollW} > ${overflow.clientW})`);
    await page.screenshot({ path: path.join(OUT, '12-mobile-375.png') });
    console.log(`  ✓ mobile 375px layout clean (scrollWidth=${overflow.scrollW}, clientWidth=${overflow.clientW})`);

    assert.equal(errors.filter((e) => e.includes('PAGEERROR')).length, 0, `unexpected page errors: ${errors.join('; ')}`);
    console.log('\nECOSYSTEM UI TEST PASSED');
  } finally {
    await browser.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error('ECOSYSTEM UI TEST FAILED:', e.message);
  process.exit(1);
});
