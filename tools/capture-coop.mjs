/**
 * Documentation capture: a real 2-player co-op session.
 * One player is a headless WebSocket client (a genuine second account), the
 * other is a browser client driven by Playwright. Screenshots show both heroes
 * in the same authoritative mission.
 *
 * Run with the server up:  node tools/capture-coop.mjs
 */
import { chromium } from 'playwright-core';
import WebSocket from 'ws';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';
const OUT = path.join(process.cwd(), 'tests', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/opt/playwright/browsers/chromium-1247/chrome-linux64/chrome',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[page error]', e.message));

  await page.goto(BASE, { waitUntil: 'networkidle' });

  // ---- Browser player (host) ----
  const hostName = 'NOVA_' + Math.floor(Math.random() * 9999);
  await page.click('.auth-tab[data-tab="register"]');
  await page.fill('#auth-username', hostName);
  await page.fill('#auth-password', 'capturepass123');
  await page.click('#auth-submit');
  await page.waitForSelector('#screen-hub.active', { timeout: 15000 });
  await sleep(2000);
  await page.screenshot({ path: path.join(OUT, '01-hub.png') });

  // ---- Second real account over raw WebSocket ----
  const allyName = 'RONIN_' + Math.floor(Math.random() * 9999);
  const res = await fetch(BASE + '/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: allyName, password: 'capturepass123' }),
  });
  const ally = await res.json();
  const aws = new WebSocket(`${BASE.replace('http', 'ws')}/ws?token=${ally.token}`);
  const allyState = { snapshots: [], messages: [] };
  aws.on('message', (m) => {
    const msg = JSON.parse(m.toString());
    allyState.messages.push(msg);
    if (msg.type === 'snapshot') allyState.snapshots.push(msg.snapshot);
  });
  await new Promise((r) => aws.on('open', r));
  const allySend = (t, d = {}) => aws.send(JSON.stringify({ type: t, ...d }));

  // ---- Form the squad ----
  await page.evaluate(() => window.app.net.send('lobby_create', { missionId: 'hollow_signal' }));
  await sleep(500);
  const code = await page.evaluate(() => window.app.lobby?.code);
  console.log('lobby code:', code);
  allySend('lobby_join', { code });
  await sleep(700);
  allySend('pick_hero', { heroId: 'bulwark_seven' });
  await sleep(300);
  await page.evaluate(() => window.app.net.send('pick_hero', { heroId: 'vector_warden' }));
  await sleep(600);
  await page.evaluate(() => window.app.ui.showView('lobby'));
  await sleep(700);
  await page.screenshot({ path: path.join(OUT, '02-lobby-two-players.png') });
  const lobbyMembers = await page.evaluate(() => window.app.lobby?.members.map((m) => m.username + '=' + m.heroId));
  console.log('lobby before deploy:', JSON.stringify(lobbyMembers));

  // ---- Deploy ----
  await page.evaluate(() => window.app.net.send('lobby_start'));
  // Wait for the authoritative room to attach instead of a fixed sleep
  await page.waitForSelector('#hud.active', { timeout: 20000 });
  await sleep(3000);

  // The ally moves so the co-op is visibly live in the snapshot
  let seq = 0;
  const allyMove = setInterval(() => {
    seq++;
    allySend('input', { input: { mx: Math.sin(seq / 8) * 0.8, mz: Math.cos(seq / 8) * 0.8, yaw: seq / 8, sprint: false }, seq });
  }, 60);

  await sleep(2000);
  await page.mouse.move(800, 500);
  await page.screenshot({ path: path.join(OUT, '03-coop-both-heroes.png') });

  const players = await page.evaluate(() => window.app.game.hudState?.players.map((p) => ({ name: p.username, hero: p.heroId })));
  console.log('players visible in host HUD snapshot:', JSON.stringify(players));
  const allyPlayers = allyState.snapshots.at(-1)?.players.map((p) => ({ name: p.username, hero: p.heroId }));
  console.log('players visible to the ally client:', JSON.stringify(allyPlayers));

  // ---- Combat capture: fight the wave, then sever a pylon ----
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('KeyQ');
    await sleep(260);
    await page.mouse.down(); await page.mouse.up();
    await sleep(220);
  }
  await page.keyboard.press('KeyF');
  await sleep(700);
  await page.screenshot({ path: path.join(OUT, '04-combat.png') });

  // Walk to the nearest pylon and interact
  await page.evaluate(async () => {
    const app = window.app;
    const snap = app.game.hudState;
    const me = snap.players.find((p) => String(p.id) === String(app.game.myId));
    const py = snap.pylons.find((x) => x.alive);
    if (!py) return;
    // drive input toward the pylon in small steps so the authoritative sim moves us
    for (let i = 0; i < 120; i++) {
      const dx = py.x - me.x, dz = py.z - me.z;
      const d = Math.hypot(dx, dz);
      if (d < 3.5) break;
      app.net.sendInput({ mx: dx / d, mz: dz / d, yaw: Math.atan2(dx, dz), sprint: true });
      await new Promise((r) => setTimeout(r, 55));
    }
  });
  await sleep(600);
  const nearPylon = await page.evaluate(() => window.app.game.interactTargetId);
  if (nearPylon) {
    await page.keyboard.press('KeyE');
    await sleep(500);
    for (let i = 0; i < 6; i++) { await page.keyboard.press('KeyE'); await sleep(420); }
    await sleep(500);
  }
  await page.screenshot({ path: path.join(OUT, '05-objective.png') });

  const pylons = await page.evaluate(() => window.app.game.hudState?.pylons.map((p) => ({ id: p.id, alive: p.alive, hp: p.hp })));
  console.log('pylon state after interaction:', JSON.stringify(pylons));

  // ---- Skill tree / records / settings screens for the docs ----
  clearInterval(allyMove);
  await page.keyboard.press('Escape');
  await sleep(400);
  await page.evaluate(() => window.app.abandonMission());
  await sleep(600);
  for (const view of ['skills', 'cosmetics', 'records', 'settings']) {
    await page.evaluate((v) => window.app.ui.showView(v), view);
    // A heavily loaded headless compositor can freeze the CSS fade-in at opacity 0, so
    // settle the view explicitly before capturing it.
    await page.evaluate((v) => {
      const el = document.getElementById(`view-${v}`);
      if (!el) return;
      el.style.animation = 'none';
      el.style.opacity = '1';
      el.style.transform = 'none';
    }, view);
    await sleep(900);
    const filled = await page.evaluate((v) => {
      const el = document.getElementById(`view-${v}`);
      return { text: (el?.innerText || '').trim().length, boxes: el?.querySelectorAll('div').length || 0 };
    }, view);
    console.log(`  ${view}: ${filled.text} chars rendered, ${filled.boxes} blocks`);
    await page.screenshot({ path: path.join(OUT, `06-${view}.png`) });
  }

  aws.close();
  await browser.close();
  console.log('capture complete →', OUT);
}

main().catch((e) => { console.error(e); process.exit(1); });
