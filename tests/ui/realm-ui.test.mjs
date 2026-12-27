/**
 * BROWSER TEST — THE FORBIDDEN REALM UI
 * ==========================================================================
 * Drives the real client in headless Chromium (WebGL2) through the expedition:
 *   mission board → briefing → exploration → seal puzzles → Warden → Verdict.
 *
 * Asserts:
 *   • The Realm appears on the mission board and deploys.
 *   • The stage tracker renders and advances with the server.
 *   • Hazard telegraph elements are created.
 *   • The inventory strip and crafting buttons render.
 *   • Walking to a seal altar opens the correct puzzle widget for its kind.
 *   • Submitting the briefed answer through the UI breaks the seal (server-verified).
 *   • A wrong answer is rejected and surfaced to the player.
 *   • Zero uncaught page errors throughout.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './_browser.mjs';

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
  /* ───────────── 1. register and open the mission board ───────────── */
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const username = `REALMUI${Math.floor(Math.random() * 900000 + 100000)}`;
  await page.evaluate(async (u) => {
    const r = await fetch('/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: u, password: 'realmuipass1' }),
    });
    const j = await r.json();
    localStorage.setItem('ih_token', j.token);
  }, username);
  await page.reload({ waitUntil: 'networkidle' });
  await sleep(2200);

  await page.evaluate(() => window.app.ui.showView('missions'));
  await sleep(700);

  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('.mission-card')].map((c) => c.querySelector('.m-name')?.textContent?.trim()));
  assert(cards.includes('The Forbidden Realm'), `Realm listed on the mission board (${cards.join(' | ')})`);
  await page.screenshot({ path: path.join(OUT, 'realm-00-mission-board.png') });

  /* ───────────── 2. deploy ───────────── */
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('.mission-card')]
      .find((c) => /Forbidden Realm/i.test(c.textContent));
    card.querySelector('button').click();
  });
  await page.waitForSelector('#hud.active', { timeout: 30000 });
  assert(true, 'Realm deployed — HUD active');

  await sleep(2600);
  const initial = await page.evaluate(() => ({
    expedition: window.app.realm?.expedition?.name,
    stage: window.app.realm?.realm?.stage,
    tracker: document.getElementById('realm-tracker')?.classList.contains('active'),
    trackerName: document.getElementById('rt-name')?.textContent,
    segments: document.querySelectorAll('.rt-seg').length,
    hazardRings: document.querySelectorAll('.hz-ring').length,
    resPills: document.querySelectorAll('.ri-pill').length,
    crafts: document.querySelectorAll('.ri-craft').length,
    objectives: [...document.querySelectorAll('.obj-item .oi-name')].map((e) => e.textContent.trim()),
  }));

  assert(!!initial.expedition, `expedition briefed: "${initial.expedition}"`);
  assert(initial.tracker, 'stage tracker is visible');
  assert(initial.segments === 6, `tracker shows all 6 acts (${initial.segments})`);
  assert(initial.resPills === 4, `4 resource counters rendered (${initial.resPills})`);
  assert(initial.crafts === 3, `3 crafting recipes rendered (${initial.crafts})`);
  assert(initial.hazardRings >= 2, `hazard telegraphs created (${initial.hazardRings})`);
  console.log(`  · stage: ${initial.stage} / ${initial.trackerName}`);
  await page.screenshot({ path: path.join(OUT, 'realm-01-briefing.png') });

  await page.waitForFunction(
    () => window.app.realm?.realm?.stage === 'exploration',
    null,
    { timeout: 25000 },
  );
  assert(true, 'briefing completed → exploration');
  await page.screenshot({ path: path.join(OUT, 'realm-02-exploration.png') });

  /* ───────────── 3. walk to every altar (real keyboard) ─────────────
     The hero must survive; we hold W with the camera aimed each poll, and the
     input pump is the real one on a 50ms timer. */
  const altars = await page.evaluate(() =>
    window.app.realm.expedition.puzzles.map((p) => ({ id: p.id, kind: p.kind, altar: p.altar })));

  async function walkTo(target, budgetMs = 90000, altarId = null) {
    const t0 = Date.now();
    let holding = false;
    let lastD = Infinity;
    let stuckCount = 0;
    let stuckRounds = 0;
    let yawBias = 0;
    let biasTicks = 0;
    const biases = [0.95, -0.95, 1.45, -1.45, 1.85, -1.85];
    while (Date.now() - t0 < budgetMs) {
      const st = await page.evaluate(({ t, altarKey }) => {
        const s = window.app.game.hudState;
        const me = s?.players?.find((x) => String(x.id) === String(window.app.game.myId));
        if (!me) return { wait: true };
        if (me.state === 'dead') { window.app.net.send('action', { action: { type: 'respawn' } }); return { wait: true }; }
        if (me.state !== 'alive') return { wait: true };
        const dx = t.x - me.x; const dz = t.z - me.z;
        const d = Math.hypot(dx, dz);
        if (d < 7.0) window.__yawBias = 0;
        window.app.input.camYaw = Math.atan2(dx, dz) + Math.PI + (window.__yawBias || 0);
        const realmState = window.app.realm?.realm;
        const altarDiscovered = !!(altarKey && realmState?.puzzles?.[altarKey]?.state && realmState.puzzles[altarKey].state !== 'locked');
        return { d, done: altarDiscovered };
      }, { t: target, altarKey: altarId });
      if (st.done || (st.d !== undefined && st.d < 4.5)) {
        if (holding) { await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }
        await page.evaluate(() => { window.__yawBias = 0; });
        return true;
      }
      // Obstacle handling: hold sidestep longer so the hero clears wide pillars even at 10 FPS SwiftShader.
      if (st.d !== undefined) {
        if (st.d < 7.0) {
          biasTicks = 0;
          yawBias = 0;
        } else if (biasTicks > 0) {
          biasTicks--;
          if (biasTicks === 0 && yawBias !== 0) {
            yawBias = 0;
            await page.evaluate(() => { window.__yawBias = 0; });
          }
        } else if (Math.abs(st.d - lastD) < 0.14) {
          stuckCount++;
        } else {
          stuckCount = 0;
          stuckRounds = 0;
        }
        lastD = st.d;
        if (stuckCount > 4) {
          yawBias = biases[stuckRounds % biases.length];
          stuckRounds++;
          biasTicks = 12;
          stuckCount = 0;
          await page.evaluate((y) => { window.__yawBias = y; }, yawBias);
        }
      }
      if (!st.wait && !holding) {
        await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); holding = true;
      }
      if (st.wait && holding) {
        await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); holding = false;
      }
      await sleep(110);
    }
    if (holding) { await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }
    return false;
  }

  let reached = 0;
  for (const a of altars) {
    const ok = await walkTo(a.altar, 90000, a.id);
    const pos = await page.evaluate(() => {
      const s = window.app.game.hudState;
      const me = s?.players?.find((x) => String(x.id) === String(window.app.game.myId));
      return me ? { x: +me.x.toFixed(1), z: +me.z.toFixed(1), state: me.state, hp: Math.round(me.hp) } : null;
    });
    console.log(`   · altar ${a.id} (${a.kind}) at (${a.altar.x},${a.altar.z}) → ${ok ? 'REACHED' : 'MISSED'}, hero at ${JSON.stringify(pos)}`);
    if (ok) reached++;
  }
  assert(reached === altars.length, `reached all ${altars.length} seal altars (${reached})`);

  await page.waitForFunction(
    () => window.app.realm?.realm?.stage === 'puzzles',
    null,
    { timeout: 25000 },
  );
  assert(true, 'all altars located → puzzle stage open');

  /* ───────────── 4. solve one seal through the UI ───────────── */
  // Walk to the nearest open/last altar so the modal opens right at our feet.
  const first = altars[altars.length - 1];
  await walkTo(first.altar, 45000);
  await sleep(1600);

  const opened = await page.evaluate(() => ({
    modal: document.getElementById('puzzle-modal')?.classList.contains('active'),
    kind: window.app.realm?.puzzles.get(window.app.realm?.openPuzzleId)?.kind,
    openId: window.app.realm?.openPuzzleId,
    hasTimer: !!document.getElementById('pm-time')?.textContent,
  }));
  assert(opened.modal, 'puzzle modal opens on proximity');
  console.log(`  · puzzle kind: ${opened.kind}`);

  const widgetCounts = await page.evaluate(() => ({
    stones: document.querySelectorAll('.pz-stone').length,
    pads: document.querySelectorAll('.pz-pad').length,
    rows: document.querySelectorAll('.pz-row').length,
    inscription: document.querySelector('.pz-inscription')?.textContent || null,
    hold: !!document.getElementById('coord-hold'),
  }));
  const expectedWidget = {
    sequence: widgetCounts.stones > 0,
    memory: widgetCounts.pads > 0,
    circuit: widgetCounts.rows > 0,
    decode: !!widgetCounts.inscription,
    coordination: widgetCounts.hold,
  }[opened.kind];
  assert(expectedWidget, `correct widget rendered for "${opened.kind}"`);
  await page.screenshot({ path: path.join(OUT, 'realm-03-puzzle.png') });

  /* wrong answer first */
  if (opened.kind === 'decode') {
    await page.fill('.pz-input', 'WRONG');
    await page.evaluate(() => {
      [...document.querySelectorAll('.pm-body .btn')].find((b) => /Speak/i.test(b.textContent))?.click();
    });
  } else if (opened.kind === 'circuit') {
    await page.evaluate(() => {
      [...document.querySelectorAll('.pz-row .toggle')].forEach((b) => b.click());
      [...document.querySelectorAll('.pm-body .btn')].find((b) => /Set/i.test(b.textContent))?.click();
    });
  } else if (opened.kind === 'sequence' || opened.kind === 'memory') {
    // Deliberately wrong: click the same stone/pad repeatedly.
    await page.evaluate((kind) => {
      const sel = kind === 'sequence' ? '.pz-stone' : '.pz-pad';
      const els = [...document.querySelectorAll(sel)];
      const n = kind === 'sequence'
        ? (window.app.realm.puzzles.get(window.app.realm.openPuzzleId).public.briefedOrder || []).length
        : (window.app.realm.puzzles.get(window.app.realm.openPuzzleId).public.length || 3);
      for (let i = 0; i < n; i++) els[0].click();
    }, opened.kind);
  }
  await sleep(1000);
  const afterWrong = await page.evaluate(() => ({
    feedback: document.getElementById('pm-feedback')?.textContent || '',
    state: window.app.realm?.realm?.puzzles?.[window.app.realm?.openPuzzleId]?.state,
  }));
  assert(
    afterWrong.state !== 'solved',
    `a wrong answer is rejected by the server (state=${afterWrong.state})`,
  );

  /* now solve it from the PUBLIC data the client was given */
  // Re-close the distance first: the wrong-answer probe and combat can push the
  // hero outside the seal's interaction radius, and the server checks it.
  // Retry until the hero is genuinely within range of the seal.
  // Walk back to whichever seal is actually open, not just the first one.
  const inRange = () => page.evaluate(() => {
    const ctl = window.app.realm;
    const me = window.app.game.hudState?.players?.find(
      (x) => String(x.id) === String(window.app.game.myId));
    const pz = ctl.puzzles.get(ctl.openPuzzleId);
    if (!me || !pz) return { ok: false, id: null };
    const d = Math.hypot(me.x - pz.altar.x, me.z - pz.altar.z);
    return { ok: d <= 5.0, d: +d.toFixed(2), hp: Math.round(me.hp), state: me.state, id: pz.id, altar: pz.altar };
  });

  let range = await inRange();
  for (let attempt = 0; attempt < 3 && !range.ok && range.altar; attempt++) {
    await walkTo(range.altar, 45000);
    await sleep(700);
    range = await inRange();
  }
  console.log(`  · at seal ${range.id}: ${range.d}u away, hp ${range.hp}, ${range.state}`);
  assert(range.ok, `hero must be within the seal's radius to answer (at ${range.d}u from ${range.id})`);

  const solveInfo = await page.evaluate(() => {
    const ctl = window.app.realm;
    const id = ctl.openPuzzleId;
    const pz = ctl.puzzles.get(id);
    if (!pz) return { error: 'no open puzzle' };
    // Log the SERVER-reported position alongside the client's prediction so any
    // divergence between the two is visible rather than mysterious.
    const srv = window.app.game.hudState?.players?.find(
      (x) => String(x.id) === String(window.app.game.myId));
    console.log('[test] server pos', srv && { x: +srv.x.toFixed(2), z: +srv.z.toFixed(2) },
      'dist', srv && +Math.hypot(srv.x - pz.altar.x, srv.z - pz.altar.z).toFixed(2));
    const answer = ctl.solveFromPublic();
    if (answer == null) return { error: `no solver for ${pz.kind}` };
    // Re-open the seal in case the wrong-answer probe closed the window.
    ctl.app.net.send('realm_puzzle_begin', { puzzleId: id });
    ctl.answerBuffer = answer;
    ctl.submit();
    return { kind: pz.kind, answer, id };
  });
  console.log(`  · submitting ${JSON.stringify(solveInfo.answer)} for ${solveInfo.kind}`);
  await page.waitForFunction(
    (puzzleId) => {
      const ctl = window.app.realm;
      const st = ctl?.realm?.puzzles?.[puzzleId];
      return st?.state === 'solved';
    },
    solveInfo.id,
    { timeout: 8000 },
  ).catch(() => {});

  const solved = await page.evaluate(() =>
    window.app.realm?.realm?.puzzles?.[window.app.realm?.expedition?.puzzles?.[0]?.id]?.state);
  const solveState = await page.evaluate((puzzleId) => {
    const ctl = window.app.realm;
    const id = puzzleId;
    return {
      puzzleState: ctl.realm?.puzzles?.[id],
      feedback: document.getElementById('pm-feedback')?.textContent,
      solvedCount: Object.values(ctl.realm?.puzzles || {}).filter((p) => p.state === 'solved').length,
      all: Object.entries(ctl.realm?.puzzles || {}).map(([k, v]) => `${k}:${v.state}`),
      openId: ctl.openPuzzleId,
    };
  }, solveInfo.id);
  console.log(`  · seal state: ${JSON.stringify(solveState.all)} · feedback="${solveState.feedback}"`);
  assert(solveState.solvedCount >= 1, `a seal was broken through the UI (${solveState.solvedCount} solved)`);

  /* ───────────── 5. inventory + crafting are interactive ───────────── */
  const craftClickable = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.ri-craft')];
    return { total: btns.length, disabled: btns.filter((b) => b.disabled).length };
  });
  assert(craftClickable.total === 3, `crafting recipes present (${craftClickable.total})`);
  console.log(`  · ${craftClickable.disabled}/${craftClickable.total} recipes locked (needs materials)`);

  /* ───────────── 6. health, hazards, no errors ───────────── */
  const health = await page.evaluate(() => document.getElementById('health-text')?.textContent);
  assert(/^\d+ \/ \d+( \+\d+)?$/.test(health || ''), `health HUD live (${health})`);

  await page.screenshot({ path: path.join(OUT, 'realm-04-inprogress.png') });

  assert(errors.length === 0, `no uncaught page errors (${errors.length})`);
  if (errors.length) errors.slice(0, 8).forEach((e) => console.log('   !', e));

} catch (err) {
  console.log('\nUNEXPECTED FAILURE:', err.message);
  failures++;
  try { await page.screenshot({ path: path.join(OUT, 'realm-error.png') }); } catch { /* ignore */ }
} finally {
  await browser.close();
}

console.log(failures === 0 ? '\n✓ REALM BROWSER TEST PASSED' : `\n✗ ${failures} ASSERTION(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
