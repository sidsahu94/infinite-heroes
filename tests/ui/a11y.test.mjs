/**
 * Accessibility — verified in a REAL browser, not by grepping the HTML.
 *
 * A grep for "aria-" proves an attribute exists. It does not prove a screen reader
 * would find a landmark, that the setting persists, or that reduced motion actually
 * stops the camera shaking. These checks run the real client.
 */
import { launchBrowser } from './_browser.mjs';

const BASE = process.env.IH_URL || process.env.TEST_BASE || process.env.IH_HTTP || 'http://localhost:3000';

const results = [];
const check = (name, ok, detail='') => { results.push({name, ok, detail}); console.log(`${ok?'✓':'✗'} ${name}${detail?' — '+detail:''}`); };

const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));

await page.goto(BASE, { waitUntil: 'networkidle' });

// 1. Landmarks exist in the live DOM.
const landmarks = await page.evaluate(() => ({
  main: !!document.querySelector('main'),
  nav: document.querySelectorAll('nav[aria-label]').length,
  canvasLabel: document.querySelector('#game-canvas')?.getAttribute('aria-label') || '',
  livePolite: document.querySelectorAll('[aria-live="polite"]').length,
  liveAssertive: document.querySelectorAll('[aria-live="assertive"]').length,
}));
check('main landmark present', landmarks.main);
check('labelled navigation present', landmarks.nav >= 1, `${landmarks.nav} nav`);
check('canvas has a text alternative', landmarks.canvasLabel.length > 10);
check('polite live region present', landmarks.livePolite >= 1);
check('assertive live region present', landmarks.liveAssertive >= 1);

// 2. Register and log in so the hub is reachable.
const uname = 'a11y' + Date.now().toString().slice(-7);
await page.click('[data-tab="register"]');
await page.fill('input[name="username"], #auth-username', uname);
await page.fill('#auth-password', 'correct-horse-battery-staple');
const emailField = await page.$('#auth-email');
if (emailField) await emailField.fill(uname + '@example.test');
await page.click('#auth-submit');
await page.waitForSelector('#screen-hub.active', { timeout: 10000 }).catch(() => {});
const booted = await page.evaluate(() => document.querySelector('#screen-hub')?.classList.contains('active') ?? false);
check('hub reached after registration', booted);

// 3. Settings controls exist and are operable.
const hasA11y = await page.evaluate(() => !!document.getElementById('motion-toggle'));
check('accessibility settings present', hasA11y);

if (booted && hasA11y) {
  await page.evaluate(() => window.app.ui.showView('settings'));
  await page.waitForTimeout(300);

  // 4. Toggle reduce motion and confirm the class + persistence.
  await page.click('#motion-toggle button[data-m="1"]');
  await page.waitForTimeout(250);
  const afterToggle = await page.evaluate(() => ({
    cls: document.documentElement.classList.contains('a11y-reduce-motion'),
    stored: JSON.parse(localStorage.getItem('ih_a11y') || '{}').reduceMotion,
    gameFlag: window.app.game?.reduceMotion ?? null,
  }));
  check('reduce motion applies to <html>', afterToggle.cls);
  check('reduce motion persists to storage', afterToggle.stored === true, JSON.stringify(afterToggle.stored));
  check('reduce motion reaches the renderer', afterToggle.gameFlag === true, String(afterToggle.gameFlag));

  // 5. High contrast.
  await page.click('#contrast-toggle button[data-c="1"]');
  await page.waitForTimeout(200);
  const hc = await page.evaluate(() => document.documentElement.classList.contains('a11y-high-contrast'));
  check('high contrast applies', hc);

  // 6. Text size.
  await page.click('#textsize-toggle button[data-t="2"]');
  await page.waitForTimeout(200);
  const fs = await page.evaluate(() => ({
    cls: document.documentElement.classList.contains('a11y-text-2'),
    size: getComputedStyle(document.documentElement).fontSize,
  }));
  check('large text applies', fs.cls && parseFloat(fs.size) >= 19, fs.size);

  // 7. Navigation announces and marks aria-current.
  await page.evaluate(() => window.app.ui.showView('heroes'));
  await page.waitForTimeout(400);
  const nav = await page.evaluate(() => ({
    current: document.querySelectorAll('.nav-item[aria-current="page"]').length,
    currentIsHeroes: document.querySelector('.nav-item[data-view="heroes"]')?.getAttribute('aria-current'),
    announced: document.getElementById('sr-status')?.textContent || '',
  }));
  check('exactly one aria-current on the active nav item', nav.current === 1, `${nav.current}`);
  check('aria-current is on the active view', nav.currentIsHeroes === 'page');
  check('view change is announced', nav.announced.length > 0, JSON.stringify(nav.announced));

  // 8. Preferences survive a reload.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const persisted = await page.evaluate(() => ({
    reduce: document.documentElement.classList.contains('a11y-reduce-motion'),
    contrast: document.documentElement.classList.contains('a11y-high-contrast'),
  }));
  check('preferences survive a reload', persisted.reduce && persisted.contrast, JSON.stringify(persisted));
}

// 9. Every visible button has an accessible name.
const unnamed = await page.evaluate(() => {
  const bad = [];
  for (const b of document.querySelectorAll('button')) {
    if (!b.offsetParent) continue; // not visible
    const name = (b.getAttribute('aria-label') || b.textContent || '').trim();
    if (!name) bad.push(b.outerHTML.slice(0, 80));
  }
  return bad;
});
check('every visible button has an accessible name', unnamed.length === 0, unnamed.join(' | '));

check('no uncaught page errors', errors.length === 0, errors.join(' | '));

await browser.close();

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log('FAILURES:', failed.map(f=>f.name).join(', ')); process.exit(1); }
console.log('✓ ACCESSIBILITY TEST PASSED');
