/**
 * Screenshot capture for THE FORBIDDEN REALM documentation.
 * Drives a real client through the expedition and photographs each beat.
 */
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:3000';
const OUT = path.join(process.cwd(), 'tests', 'screenshots');
const CHROME = '/opt/playwright/browsers/chromium-1247/chrome-linux64/chrome';
const ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ARGS, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

async function shot(name) {
  await page.evaluate(() => {
    // Freeze entry animations so the captured frame is settled.
    document.querySelectorAll('.view, .realm-tracker, .warden-bar, .puzzle-modal .pm-panel')
      .forEach((el) => { el.style.animation = 'none'; });
  });
  await sleep(280);
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('  ▸', name);
}

/**
 * Walk the hero to a world position using real key input.
 *
 * Navigation here is deliberately simple but NOT naive: when progress stalls it
 * commits to a perpendicular waypoint for a fixed time instead of wiggling the
 * camera (camera jitter oscillates and makes no headway against a wall).
 */
/**
 * Grid A* over the arena, using the SAME collider data the server collides against.
 * Naive "aim at the target and hold W" fails against cover boxes: the hero reaches a
 * wall and stops. This plans a route around them.
 */
const NAV_STEP = 2;
const NAV_MIN = -44;
const NAV_MAX = 44;

async function navPath(from, to) {
  // Ask the page for a collision predicate so tool and game agree exactly.
  return page.evaluate(async (args) => {
    const { from, to, step, min, max } = args;
    const { collides, PHYS } = await import('/shared/world.js');
    const r = (PHYS.playerRadius || 0.55) + 0.35;    // a little clearance
    const blocked = (x, z) => !!collides(x, z, r, 0);

    const n = Math.round((max - min) / step) + 1;
    const idx = (x, z) => {
      const ix = Math.round((x - min) / step);
      const iz = Math.round((z - min) / step);
      if (ix < 0 || iz < 0 || ix >= n || iz >= n) return -1;
      return iz * n + ix;
    };
    const pos = (i) => ({ x: min + (i % n) * step, z: min + Math.floor(i / n) * step });

    const startI = idx(from.x, from.z);
    const goalI = idx(to.x, to.z);
    if (startI < 0 || goalI < 0) return null;

    // Binary min-heap on f = g + h. A linear scan over 900 nodes was slow enough to
    // starve the input pump during mid-walk replans.
    const heap = [];
    const push = (i) => {
      heap.push(i);
      let c = heap.length - 1;
      while (c > 0) {
        const p2 = (c - 1) >> 1;
        if (g.get(heap[p2]) + h(heap[p2]) <= g.get(heap[c]) + h(heap[c])) break;
        [heap[p2], heap[c]] = [heap[c], heap[p2]];
        c = p2;
      }
    };
    const popMin = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = 2 * c + 1, r = l + 1;
          let s2 = c;
          if (l < heap.length && g.get(heap[l]) + h(heap[l]) < g.get(heap[s2]) + h(heap[s2])) s2 = l;
          if (r < heap.length && g.get(heap[r]) + h(heap[r]) < g.get(heap[s2]) + h(heap[s2])) s2 = r;
          if (s2 === c) break;
          [heap[c], heap[s2]] = [heap[s2], heap[c]];
          c = s2;
        }
      }
      return top;
    };
    push(startI);
    const came = new Map();
    const g = new Map([[startI, 0]]);
    const h = (i) => {
      const p = pos(i);
      return Math.hypot(p.x - to.x, p.z - to.z);
    };
    const seen = new Set();
    while (heap.length) {
      const cur = popMin();
      if (seen.has(cur)) continue;
      if (cur === goalI) {
        const path = [];
        let c = cur;
        while (c !== undefined) { path.push(pos(c)); c = came.get(c); }
        return path.reverse();
      }
      seen.add(cur);
      const p = pos(cur);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (!dx && !dz) continue;
          const ni = idx(p.x + dx * step, p.z + dz * step);
          if (ni < 0 || seen.has(ni)) continue;
          const np = pos(ni);
          if (blocked(np.x, np.z)) continue;
          const cost = (dx && dz) ? 1.41421 : 1;
          const ng = g.get(cur) + cost;
          if (!g.has(ni) || ng < g.get(ni)) { g.set(ni, ng); came.set(ni, cur); push(ni); }
        }
      }
    }
    return null;
  }, { from, to, step: NAV_STEP, min: NAV_MIN, max: NAV_MAX });
}

async function walkTo(target, budgetMs = 90000) {
  const t0 = Date.now();
  let holding = false;

  const readPos = () => page.evaluate(() => {
    const s = window.app.game.hudState;
    const me = s?.players?.find((x) => String(x.id) === String(window.app.game.myId));
    if (!me) return null;
    return { x: me.x, z: me.z, state: me.state, hp: Math.round(me.hp) };
  });

  // Compute the yaw inside the page from the LIVE position. Passing a snapshot in
  // produced a stale bearing and the hero walked the wrong way.
  const aim = (x, z) => page.evaluate((p) => {
    const s = window.app.game.hudState;
    const me = s?.players?.find((q) => String(q.id) === String(window.app.game.myId));
    if (!me) return null;
    window.app.input.camYaw = Math.atan2(p.x - me.x, p.z - me.z) + Math.PI;
    return { x: me.x, z: me.z };
  }, { x, z });

  const release = async () => {
    if (!holding) return;
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
    holding = false;
  };

  let me = await readPos();
  if (!me) return false;

  // Plan a route around cover. Fall back to a straight line if planning fails.
  await release();
  const rawPath = (await navPath({ x: me.x, z: me.z }, target)) || [target];

  // STRING-PULL + VALIDATE. A coarse grid can produce a corner-clipping segment
  // (e.g. around cover_1) that the hero cannot actually walk. Test each segment
  // with the game's own collider and drop any waypoint whose straight-line entry
  // is blocked.
  const usable = await page.evaluate(async (nodes) => {
    const { collides, PHYS } = await import('/shared/world.js');
    const r = (PHYS.playerRadius || 0.55) + 0.35;   // SAME clearance as the A* grid
    const clearLine = (a, b) => {
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(2, Math.ceil(d / 0.25));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (collides(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, r, 0)) return false;
      }
      return true;
    };
    // String-pulling: from each committed waypoint, advance to the FURTHEST node that
    // still has a clear straight line. Never skip a node that is not directly
    // reachable — that produced routes the hero could not walk.
    const out = [];
    let anchor = nodes[0];
    let i = 1;
    while (i < nodes.length) {
      let furthest = -1;
      for (let j = nodes.length - 1; j >= i; j--) {
        if (clearLine(anchor, nodes[j])) { furthest = j; break; }
      }
      const next = furthest === -1 ? i : furthest;   // fall back to the very next node
      out.push(nodes[next]);
      anchor = nodes[next];
      i = next + 1;
    }
    return out;
  }, rawPath);

  // Keep only waypoints we can actually reach in a straight line from the previous one.
  // Follow the RAW planned nodes. Shortcutting proved unreliable against the
  // arena's cover boxes; walking every node is slower but always valid.
  const waypoints = rawPath.slice(1);
  // ALWAYS finish at the real target, even if string-pulling ended short of it.
  const lastWp = waypoints[waypoints.length - 1];
  if (!lastWp || Math.hypot(lastWp.x - target.x, lastWp.z - target.z) > 0.5) {
    waypoints.push({ x: target.x, z: target.z });
  }
  console.log(`    · route: ${waypoints.length} waypoints`);

  let wi = 0;
  let stuck = 0;
  let lastD = Infinity;

  while (Date.now() - t0 < budgetMs) {
    me = await readPos();
    if (!me) { await release(); await sleep(120); continue; }
    if (me.state === 'dead') {
      await release();
      await page.evaluate(() => window.app.net.send('action', { action: { type: 'respawn' } }));
      await sleep(700);
      continue;
    }
    if (me.state !== 'alive') { await release(); await sleep(150); continue; }

    // Done?
    if (Math.hypot(target.x - me.x, target.z - me.z) < 3.2) { await release(); return true; }

    // Advance past reached waypoints.
    while (wi < waypoints.length - 1
      && Math.hypot(waypoints[wi].x - me.x, waypoints[wi].z - me.z) < NAV_STEP * 1.2) wi++;
    const wp = waypoints[Math.min(wi, waypoints.length - 1)];

    const d = Math.hypot(wp.x - me.x, wp.z - me.z);
    if (Math.abs(d - lastD) < 0.12) {
      stuck++;
      if (stuck > 14) {
        // Release the keys first: A* is synchronous inside the page and would starve
        // the 20 Hz input pump, leaving the hero frozen mid-replan.
        await release();
        const replan = (await navPath({ x: me.x, z: me.z }, target)) || [target];
        waypoints.length = 0; waypoints.push(...replan.slice(1));
        wi = 0; stuck = 0; lastD = Infinity;
      }
    } else { stuck = 0; lastD = d; }

    await aim(wp.x, wp.z);
    if (!holding) { await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); holding = true; }
    if (process.env.NAV_TRACE) {
      const live = await page.evaluate(() => {
        const g = window.app.game;
        const s2 = g.hudState;
        const me2 = s2?.players?.find((x) => String(x.id) === String(g.myId));
        return {
          state: me2?.state, hp: me2 && Math.round(me2.hp),
          camYaw: window.app.input && +window.app.input.camYaw.toFixed(2),
          keys: window.app.input ? [...(window.app.input.keys || [])] : [],
          enabled: window.app.input?.enabled, paused: window.app.paused,
          stage: s2?.realm?.stage, lives: s2?.realm?.lives,
        };
      });
      console.log(`    · wi=${wi}/${waypoints.length} wp=(${wp.x},${wp.z}) hero=(${me.x.toFixed(1)},${me.z.toFixed(1)}) d=${d.toFixed(1)} ${JSON.stringify(live)}`);
    }
    await sleep(100);
  }

  await release();
  const end = await readPos();
  console.log(`    (walk timed out at ${end ? `${end.x.toFixed(1)},${end.z.toFixed(1)}` : '?'} → ${target.x},${target.z})`);
  return false;
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const u = `REALM${Math.floor(Math.random() * 900000 + 100000)}`;
  await page.evaluate(async (name) => {
    const r = await fetch('/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: name, password: 'realmshot123' }),
    });
    const j = await r.json();
    localStorage.setItem('ih_token', j.token);
  }, u);
  await page.reload({ waitUntil: 'networkidle' });
  await sleep(2400);

  // ── mission board with the Realm listed ──
  await page.evaluate(() => window.app.ui.showView('missions'));
  await sleep(700);
  await shot('realm-00-mission-board.png');

  // ── deploy ──
  await page.evaluate(() => {
    const c = [...document.querySelectorAll('.mission-card')].find((x) => /Forbidden Realm/i.test(x.textContent));
    c.querySelector('button').click();
  });
  await page.waitForSelector('#hud.active', { timeout: 30000 });
  await sleep(1800);
  await shot('realm-01-briefing.png');

  await page.waitForFunction(() => window.app.realm?.realm?.stage === 'exploration', { timeout: 25000 });
  await sleep(1200);

  // Walk near a discovery node for the journal card
  const disc = await page.evaluate(() => window.app.realm.expedition.discoveries[0]);
  await walkTo(disc, 45000);
  await sleep(900);
  await shot('realm-02-discovery.png');

  // ── visit altars ──
  const altars = await page.evaluate(() =>
    window.app.realm.expedition.puzzles.map((p) => ({ id: p.id, kind: p.kind, altar: p.altar })));
  for (const a of altars) await walkTo(a.altar, 70000);

  await page.waitForFunction(() => window.app.realm?.realm?.stage === 'puzzles', { timeout: 30000 });
  await sleep(1000);

  // Back to the first altar to photograph the puzzle UI
  await walkTo(altars[0].altar, 45000);
  await sleep(1800);
  await shot('realm-03-puzzle.png');

  // Solve it through the UI
  await page.evaluate(() => {
    const ctl = window.app.realm;
    ctl.app.net.send('realm_puzzle_begin', { puzzleId: ctl.openPuzzleId });
    ctl.answerBuffer = ctl.solveFromPublic();
    ctl.submit();
  });
  await sleep(2200);
  await shot('realm-04-seal-broken.png');

  // ── Solve every remaining seal by walking to its altar and answering ──
  let retries = 0;
  for (let round = 0; round < 8 && retries < 3; round++) {
    const next = await page.evaluate(() => {
      const ctl = window.app.realm;
      const me = window.app.game.hudState?.players?.find(
        (x) => String(x.id) === String(window.app.game.myId));
      const unsolved = Object.entries(ctl.realm?.puzzles || {}).find(([, v]) => v.state !== 'solved');
      if (!unsolved) return null;
      const pz = ctl.puzzles.get(unsolved[0]);
      if (!pz) return null;
      const d = me ? Math.hypot(me.x - pz.altar.x, me.z - pz.altar.z) : 999;
      return { id: unsolved[0], altar: pz.altar, d: +d.toFixed(2) };
    });
    if (!next) break;

    if (next.d > 4.5) {
      // Budget by distance: the browser walks at roughly 1.1 units/second.
      const budget = Math.max(45000, Math.round(next.d * 1600));
      await walkTo(next.altar, budget);
      await sleep(500);
    }

    const res = await page.evaluate((pid) => {
      const ctl = window.app.realm;
      const me = window.app.game.hudState?.players?.find(
        (x) => String(x.id) === String(window.app.game.myId));
      const pz = ctl.puzzles.get(pid);
      if (!me || !pz) return { err: 'missing' };
      const d = Math.hypot(me.x - pz.altar.x, me.z - pz.altar.z);
      if (d > 5.0) return { err: `too far (${d.toFixed(1)}u)` };
      ctl.openPuzzleId = pid;
      ctl.app.net.send('realm_puzzle_begin', { puzzleId: pid });
      ctl.answerBuffer = ctl.solveFromPublic();
      ctl.submit();
      return { ok: true, d: +d.toFixed(2) };
    }, next.id);
    console.log(`    seal ${next.id}: ${res.ok ? `solved from ${res.d}u` : res.err}`);
    if (!res.ok) retries++; else retries = 0;
    await sleep(2400);
  }

  await page.waitForFunction(() => window.app.realm?.realm?.stage === 'guardian', { timeout: 40000 })
    .catch(() => console.log('  (guardian stage not reached — capturing current state)'));
  // Approach the Warden so it is framed, then photograph the confrontation.
  const wpos = await page.evaluate(() => {
    const w = window.app.game.hudState?.realm?.warden;
    return w ? { x: w.x, z: w.z } : null;
  });
  if (wpos) {
    // Stop a respectful distance away so the colossus fills the frame.
    await walkTo({ x: wpos.x, z: wpos.z + 13 }, 70000);
  }
  await sleep(2600);
  await shot('realm-05-warden.png');

  // Strike the Warden to show the weakness mechanic, then finish it.
  let wardenDone = false;
  for (let round = 0; round < 700 && !wardenDone; round++) {
    const st = await page.evaluate(() => {
      const s = window.app.game.hudState;
      const me = s?.players?.find((x) => String(x.id) === String(window.app.game.myId));
      const w = s?.realm?.warden;
      if (!w) return { gone: true };
      if (!me) return { wait: true };
      if (me.state !== 'alive') { window.app.net.send('action', { action: { type: 'respawn' } }); return { wait: true }; }
      const dx = w.x - me.x, dz = w.z - me.z, d = Math.hypot(dx, dz);
      window.app.input.camYaw = Math.atan2(dx, dz) + Math.PI;
      return { d, hp: w.hp };
    });
    if (st.gone) { wardenDone = true; break; }
    if (st.d !== undefined) {
      // Close the gap, then attack. Hold 'W' only when out of melee range.
      if (st.d > 4.5) { await page.keyboard.down('KeyW'); }
      else { await page.keyboard.up('KeyW'); }
      await page.evaluate(() => window.app.net.send('action', { action: { type: 'light' } }));
      if (round % 5 === 0) {
        await page.evaluate(() => window.app.net.send('action', { action: { type: 'ability', slot: 'ability1' } }));
      }
      if (round === 18) {
        // Step back from the Warden and orbit so the colossus is framed, not filling
        // the lens with a leg.
        await page.keyboard.up('KeyW');
        await page.evaluate(() => { window.app.input.camYaw += Math.PI; });
        await page.keyboard.down('KeyW');
        await sleep(1400);
        await page.keyboard.up('KeyW');
        await page.evaluate(() => {
          const s2 = window.app.game.hudState;
          const me2 = s2?.players?.find((x) => String(x.id) === String(window.app.game.myId));
          const w2 = s2?.realm?.warden;
          if (me2 && w2) window.app.input.camYaw = Math.atan2(w2.x - me2.x, w2.z - me2.z) + Math.PI;
        });
        await sleep(900);
        await shot('realm-06-warden-fight.png');
        await page.keyboard.down('KeyW');
      }
    }
    await sleep(140);
  }
  await page.keyboard.up('KeyW');
  await sleep(2200);
  const vstage = await page.evaluate(() => window.app.realm?.realm?.stage);
  console.log('  · stage after the guardian fell:', vstage, '| warden hp:', await page.evaluate(() => window.app.realm?.realm?.warden?.hp ?? 'dead'));
  await sleep(2500);
  await shot('realm-07-verdict.png');

  // The Verdict is a timed arena phase; photograph the outcome.
  await page.waitForFunction(
    () => !!window.app.realm?.realm?.champion || window.app.game.hudState?.result,
    { timeout: 120000 },
  ).catch(() => console.log('  (run did not conclude within the capture window)'));
  await sleep(2200);
  const ended = await page.evaluate(() => !!window.app.game.hudState?.result);
  if (ended) await shot('realm-08-champion.png');

  const stage = await page.evaluate(() => window.app.realm?.realm?.stage);
  console.log('  · final stage captured:', stage);
  console.log('  · errors:', errors.length ? errors.slice(0, 5) : 'none');
} catch (e) {
  console.log('CAPTURE ERROR:', e.message);
  await page.screenshot({ path: path.join(OUT, 'realm-capture-error.png') });
} finally {
  await browser.close();
}
