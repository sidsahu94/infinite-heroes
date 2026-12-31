/**
 * BROWSER TEST — Rewards: Battle Pass, Daily Operations, cosmetic equip
 * ==========================================================================
 * Drives the real client in headless Chromium through the same server-side
 * reward path a player uses:
 *   Rewards view → Battle Pass tiers render with both tracks → claim the
 *   free tier-1 reward through the UI (paid once) → premium track stays
 *   gated → answer the intelligence quizzes (real API) → the daily quiz
 *   objective completes and claims through the UI → own a skin (level-up
 *   unlock or store purchase) → equip it in Cosmetics and see it persist.
 *
 * Asserts:
 *   • All 10 Battle Pass tiers render, season + progress shown.
 *   • Daily operations render with a live UTC reset countdown.
 *   • Tier-1 free claim pays exactly once through the UI.
 *   • Premium rewards show no claim button until the pass is owned.
 *   • Quiz answers complete the daily quiz objective; claiming pays once.
 *   • A purchased skin equips from the Cosmetics view and persists on the
 *     profile; locked skins show their unlock requirement.
 *   • Zero uncaught page errors throughout.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './_browser.mjs';
import { QUIZ_BANK } from '../../shared/content.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'screenshots');
const BASE = process.env.IH_HTTP || process.env.TEST_BASE || process.env.IH_URL || 'http://127.0.0.1:3000';

let failures = 0;
function assert(cond, label) {
  if (cond) { console.log(`  ✓ ${label}`); }
  else { console.log(`  ✗ FAILED: ${label}`); failures++; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });

const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`CONSOLE: ${m.text()}`); });

try {
  /* ───────────── 1. register a fresh hero ───────────── */
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const username = `REWARDS${Math.floor(Math.random() * 900000 + 100000)}`;
  await page.evaluate(async (u) => {
    const r = await fetch('/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: u, password: 'rewardspass1' }),
    });
    const j = await r.json();
    localStorage.setItem('ih_token', j.token);
  }, username);
  await page.reload({ waitUntil: 'networkidle' });
  await sleep(2200);

  /* ───────────── 2. Rewards view: battle pass + dailies render ───────────── */
  await page.evaluate(() => window.app.ui.showView('rewards'));
  await page.waitForSelector('.bp-tier-row', { timeout: 15000 });
  const bp = await page.evaluate(() => ({
    season: document.getElementById('bp-season')?.textContent,
    summary: document.getElementById('bp-summary')?.textContent,
    tiers: document.querySelectorAll('.bp-tier-row').length,
    premiumChip: document.getElementById('bp-premium-state')?.textContent,
    unlockVisible: !!document.getElementById('bp-unlock-premium') && document.getElementById('bp-unlock-premium').offsetParent !== null,
    dailyRows: document.querySelectorAll('.daily-row').length,
    resetTimer: document.getElementById('daily-reset-timer')?.textContent,
    tier1PremiumHasButton: !!document.querySelector('[data-claim-tier="1"][data-claim-track="premium"]'),
    credits: window.app.profile?.credits,
  }));
  assert(/Season 01/.test(bp.season || ''), `season named: "${bp.season}"`);
  assert(bp.tiers === 10, `all 10 Battle Pass tiers render (${bp.tiers})`);
  assert(bp.dailyRows === 3, `three daily operations render (${bp.dailyRows})`);
  assert(/Resets in \d\d:\d\d:\d\d UTC/.test(bp.resetTimer || ''), `live reset countdown: "${bp.resetTimer}"`);
  assert(bp.premiumChip === 'Free track', 'fresh account starts on the free track');
  assert(!bp.tier1PremiumHasButton, 'premium tier shows no claim button before purchase');
  await page.screenshot({ path: path.join(OUT, 'rewards-01-battlepass.png') });

  /* ───────────── 3. claim free tier 1 through the UI — pays once ───────────── */
  const creditsBefore = bp.credits;
  await page.click('[data-claim-tier="1"][data-claim-track="free"]');
  await page.waitForFunction(
    () => !document.querySelector('[data-claim-tier="1"][data-claim-track="free"]'),
    { timeout: 10000 },
  );
  const afterClaim = await page.evaluate(() => ({
    credits: window.app.profile?.credits,
    tier1Cell: document.querySelector('.bp-tier-row')?.textContent || '',
  }));
  assert(afterClaim.credits === creditsBefore + 150, `tier-1 free reward paid 150 CR (${creditsBefore} → ${afterClaim.credits})`);
  assert(/Claimed/.test(afterClaim.tier1Cell), 'tier-1 free cell flips to Claimed (button gone — no double-claim path)');

  /* ───────────── 4. quizzes complete the daily; claim it through the UI ───────────── */
  const answers = QUIZ_BANK.map((q) => ({ id: q.id, correctIndex: q.correctIndex }));
  await page.evaluate(async (bank) => {
    for (const q of bank) {
      await window.app.net.api('/api/quizzes/answer', {
        method: 'POST', body: JSON.stringify({ questionId: q.id, choiceIndex: q.correctIndex }),
      });
    }
    window.app.profile = await window.app.net.api('/api/profile');
    window.app.ui.renderProfile(window.app.profile);
  }, answers);
  await page.evaluate(() => window.app.ui.showView('rewards'));
  await page.waitForSelector('[data-claim-daily="daily_quiz"]', { timeout: 15000 });
  const creditsBeforeDaily = await page.evaluate(() => window.app.profile.credits);
  await page.click('[data-claim-daily="daily_quiz"]');
  await page.waitForFunction(
    () => !document.querySelector('[data-claim-daily="daily_quiz"]'),
    { timeout: 10000 },
  );
  const afterDaily = await page.evaluate(() => window.app.profile.credits);
  assert(afterDaily === creditsBeforeDaily + 120, `daily quiz reward paid 120 CR (${creditsBeforeDaily} → ${afterDaily})`);
  await page.screenshot({ path: path.join(OUT, 'rewards-02-dailies.png') });

  /* ───────────── 5. own a skin, equip it in Cosmetics ─────────────
     The quiz XP usually levels the account to 3, which unlocks
     warden_pristine by level — in that case the store correctly refuses a
     duplicate purchase. Either path must end with the skin owned. */
  await page.evaluate(async () => {
    try {
      await window.app.net.api('/api/store/buy', {
        method: 'POST', body: JSON.stringify({ itemId: 'warden_pristine' }),
      });
    } catch { /* already owned via level — store rejects duplicates by design */ }
    window.app.profile = await window.app.net.api('/api/profile');
    window.app.ui.renderProfile(window.app.profile);
  });
  await page.evaluate(() => window.app.ui.showView('cosmetics'));
  await page.waitForFunction(
    () => [...document.querySelectorAll('.cosmetic-card')].some((c) => c.textContent.includes('Pristine Alloy')),
    { timeout: 10000 },
  );
  const cosmeticCards = await page.evaluate(() =>
    [...document.querySelectorAll('.cosmetic-card')].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
  assert(cosmeticCards.some((t) => /Ion Burn/.test(t) && /Locked/.test(t)), 'locked skins show their unlock requirement');
  assert(cosmeticCards.some((t) => /Pristine Alloy/.test(t) && /Unlocked/.test(t)), 'the purchased skin shows as Unlocked with an Equip action');

  await page.evaluate(() => {
    const card = [...document.querySelectorAll('.cosmetic-card')]
      .find((c) => c.textContent.includes('Pristine Alloy'));
    card.querySelector('[data-actions] button').click();
  });
  await page.waitForFunction(
    () => window.app.profile?.heroes?.find((h) => h.heroId === 'vector_warden')?.equippedCosmetic === 'warden_pristine',
    { timeout: 10000 },
  );
  assert(true, 'equip persisted on the server profile (vector_warden → warden_pristine)');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.cosmetic-card')]
      .find((c) => c.textContent.includes('Pristine Alloy'))?.textContent.includes('Equipped'),
    { timeout: 10000 },
  );
  assert(true, 'cosmetics card flips to Equipped after the UI equip');
  await page.screenshot({ path: path.join(OUT, 'rewards-03-cosmetics-equipped.png') });

  /* ───────────── 6. home widget reflects the claimed daily ───────────── */
  await page.evaluate(() => window.app.ui.showView('home'));
  await page.waitForFunction(
    () => /Claimed/.test(document.getElementById('home-daily')?.textContent || ''),
    { timeout: 10000 },
  );
  assert(true, 'Command Center daily widget shows the claimed daily');
} catch (e) {
  failures++;
  console.log(`  ✗ EXCEPTION: ${e.message}`);
  try { await page.screenshot({ path: path.join(OUT, 'rewards-error.png') }); } catch {}
} finally {
  const pageErrors = errors.filter((e) => e.startsWith('PAGEERROR'));
  assert(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.join(' | ') || 'none'})`);
  if (errors.length > pageErrors.length) {
    console.log(`  · console errors observed: ${errors.filter((e) => !e.startsWith('PAGEERROR')).join(' | ')}`);
  }
  await browser.close();
}

console.log(failures === 0 ? '\n✓ REWARDS UI PASSED' : `\n✗ ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
