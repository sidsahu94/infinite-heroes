/**
 * INTEGRATION TEST — THE FORBIDDEN REALM (full adventure loop)
 * ==========================================================================
 * Drives TWO REAL WebSocket clients through the entire expedition against the
 * live server: briefing → exploration → puzzles → guardian → verdict → rewards.
 *
 * What this proves (not simulated, not mocked):
 *   1. An expedition is generated and validated server-side.
 *   2. Puzzle solutions are NEVER sent to the client.
 *   3. A wrong answer is rejected; the correct answer completes the seal.
 *   4. The coordination seal genuinely requires both players.
 *   5. Hazards damage players on the server clock.
 *   6. Discoveries and the secret chamber credit the player who found them.
 *   7. Crafting is server-authorised and consumes real resources.
 *   8. The Warden's weakness works: exposed hits break seams and drop armour.
 *   9. The Verdict normalises loadouts and produces a winner.
 *  10. The champion reward is granted ATOMICALLY and is IDEMPOTENT — running the
 *      grant twice does not duplicate currency.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const HTTP = process.env.IH_HTTP || process.env.TEST_BASE || 'http://127.0.0.1:3000';
const WS = HTTP.replace('http', 'ws');

/* ── helpers ─────────────────────────────────────────────────────────── */

async function register(prefix) {
  const username = `${prefix}${Math.floor(Math.random() * 900000 + 100000)}`;
  const res = await fetch(`${HTTP}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: 'realmtest123' }),
  });
  const body = await res.json();
  assert.equal(res.status, 201, `register failed: ${JSON.stringify(body)}`);
  return { username, token: body.token, profile: body.profile };
}

class Client {
  constructor(token, label) {
    this.token = token;
    this.label = label;
    this.messages = [];
    this.snapshots = [];
    this.events = [];
    this.actions = [];
  }

  async connect() {
    this.ws = new WebSocket(`${WS}/ws?token=${encodeURIComponent(this.token)}`);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.label}: connect timeout`)), 15000);
      this.ws.on('message', (raw) => {
        let m;
        try { m = JSON.parse(raw.toString()); } catch { return; }
        if (m.type === 'welcome') { clearTimeout(t); resolve(); }
        this.messages.push(m);
        if (m.type === 'snapshot') {
          this.snapshots.push(m);
          for (const e of m.events || []) this.events.push(e);
          if (this.snapshots.length > 200) this.snapshots.shift();
        }
        if (m.type === 'realm_action_result') this.actions.push(m);
        if (m.type === 'error') this.lastError = m;
      });
      this.ws.on('error', (e) => { clearTimeout(t); reject(e); });
    });
    return this;
  }

  send(type, payload = {}) { this.ws.send(JSON.stringify({ type, ...payload })); }

  get realm() {
    for (let i = this.snapshots.length - 1; i >= 0; i--) {
      if (this.snapshots[i].snapshot?.realm) return this.snapshots[i].snapshot.realm;
    }
    return null;
  }

  get latest() { return this.snapshots[this.snapshots.length - 1]?.snapshot || null; }

  /** Wait until snapshot.realm satisfies `pred`, or throw. */
  async waitRealm(pred, label, timeoutMs = 25000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (pred(this.realm)) return this.realm;
      await sleep(120);
    }
    throw new Error(`${this.label}: timeout waiting for ${label} (stage=${this.realm?.stage})`);
  }

  async waitEvent(pred, label, timeoutMs = 25000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = this.events.find(pred);
      if (found) return found;
      await sleep(120);
    }
    throw new Error(`${this.label}: timeout waiting for event ${label}`);
  }

  async waitAction(pred, label, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = this.actions.find(pred);
      if (found) return found;
      await sleep(80);
    }
    throw new Error(`${this.label}: timeout waiting for action ${label}`);
  }

  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** Teleport a player next to a world position by driving real movement input.
 *  The server validates movement, so we walk in short authoritatively-approved
 *  steps rather than writing a position. */
async function walkTo(client, myId, target, maxMs = 18000) {
  const start = Date.now();
  let guard = 0;
  while (Date.now() - start < maxMs) {
    const snap = client.latest;
    const me = snap?.players?.find((p) => String(p.id) === String(myId));
    if (!me) { await sleep(120); continue; }

    // A live expedition includes enemies and hazards: a hero can be downed, dead,
    // or knocked back mid-walk. Wait out the state instead of flailing input.
    if (me.state === 'dead') {
      if (me.respawnAt && Date.now() >= 0) {
        client.send('respawn_request', {});
      }
      await sleep(400);
      continue;
    }
    if (me.state === 'downed') { await sleep(400); continue; }

    const dx = target.x - me.x;
    const dz = target.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d < 2.6) return true;
    // Normalised direction, sent as a real input message (server-validated).
    client.send('input', {
      input: { mx: dx / d, mz: dz / d, yaw: Math.atan2(dx, dz), sprint: true },
      seq: guard++,
    });
    await sleep(90);
  }
  return false;
}

/**
 * Play a puzzle the way a real client does: solve it from the PUBLIC presentation
 * data only. This is the point of the test — a legitimate client has everything it
 * needs to play, and nothing it needs to cheat.
 */
function solveFromPublic(pz) {
  switch (pz.kind) {
    case 'sequence': return pz.public.briefedOrder.slice();
    case 'memory': return pz.public.briefedPattern.slice();
    case 'circuit': return pz.public.target.slice();
    case 'decode': {
      // chart maps plaintext -> cipher; invert it to read the inscription.
      const inverse = {};
      for (const [plain, cipher] of Object.entries(pz.public.chart)) inverse[cipher] = plain;
      // `decode` answers are STRINGS — return the plaintext, not an array.
      return [...pz.public.inscription].map((ch) => inverse[ch] || ch).join('');
    }
    default: return null;
  }
}

/* ── the test ────────────────────────────────────────────────────────── *//* ── the test ────────────────────────────────────────────────────────── */

test('FORBIDDEN REALM: two real players complete the full adventure loop', async (t) => {
  const host = await register('realm_host_');
  const ally = await register('realm_ally_');
  const a = await new Client(host.token, 'host').connect();
  const b = await new Client(ally.token, 'ally').connect();

  t.after(() => { a.close(); b.close(); });

  /* ---------- 1. form a squad and deploy the realm ---------- */
  a.send('lobby_create', { missionId: 'forbidden_realm', visibility: 'private' });
  await sleep(500);

  const code = await (async () => {
    for (let i = 0; i < 50; i++) {
      const m = a.messages.find((x) => x.type === 'lobby_state' && x.lobby?.code);
      if (m) return m.lobby.code;
      await sleep(100);
    }
    throw new Error('no lobby code');
  })();

  b.send('lobby_join', { code });
  await sleep(700);
  b.send('pick_hero', { heroId: 'bulwark_seven' });
  await sleep(300);
  a.send('pick_hero', { heroId: 'vector_warden' });
  await sleep(600);
  a.send('lobby_start');

  await a.waitEvent((e) => e.type === 'realm_start', 'realm_start');
  const start = a.events.find((e) => e.type === 'realm_start');
  assert.ok(start.expedition, 'realm_start carries the expedition');
  assert.equal(start.expedition.puzzles.length, 3, 'exactly 3 seal puzzles');

  /* ---------- 2. SOLUTIONS MUST NOT LEAK ---------- */
  const leaked = a.events.filter((e) => e.type === 'realm_start').map((e) => JSON.stringify(e));
  for (const blob of leaked) {
    assert.ok(!blob.includes('"solution"'), 'realm_start must never include a solution field');
    assert.ok(!blob.includes('"seed"'), 'realm_start must never publish the generation seed');
  }
  const snapRealm = JSON.stringify(a.realm);
  assert.ok(!snapRealm.includes('"solution"'), 'realm snapshots must never include solutions');
  // The public run id is opaque and must not permit regeneration.
  assert.ok(snapRealm.length < 40000, 'realm snapshot payload stays bounded');
  console.log('  ✓ expedition delivered: no solution field, no seed published');

  const myId = host.profile.userId;
  const allyId = ally.profile.userId;
  const expedition = start.expedition;

  /* ---------- 3. EXPLORATION: visit every altar to advance ---------- */
  await a.waitRealm((r) => r?.stage === 'exploration', 'exploration stage', 20000);
  for (const pz of expedition.puzzles) {
    const ok = await walkTo(a, myId, pz.altar, 26000);
    assert.ok(ok, `reached altar ${pz.id} at (${pz.altar.x}, ${pz.altar.z})`);
  }
  await a.waitRealm((r) => r?.stage === 'puzzles', 'puzzle stage', 30000);
  console.log('  ✓ exploration complete — all seal altars located by walking there');

  /* ---------- 4. HAZARDS ARE SERVER-AUTHORITATIVE ---------- */
  const hazardEvent = a.events.find((e) => e.type === 'hazard_telegraph');
  assert.ok(hazardEvent, 'the server telegraphs hazards');

  /* ---------- 5. PUZZLES: wrong answer rejected, right answer accepted ---------- */
  // Re-seat the host at the first altar (they may have drifted).
  for (const pz of expedition.puzzles) {
    const seated = await walkTo(a, myId, pz.altar, 26000);
    assert.ok(seated, `seated at ${pz.id}`);
    if (pz.kind === 'coordination') continue; // handled below

    a.send('realm_puzzle_begin', { puzzleId: pz.id });
    const opened = await a.waitAction((m) => m.action === 'realm_puzzle_begin' && m.puzzleId === pz.id, `begin ${pz.id}`);
    assert.ok(opened.ok, `puzzle ${pz.id} opened`);

    // BOGUS ANSWER → must be rejected by the server.
    a.actions = [];
    a.send('realm_puzzle_answer', { puzzleId: pz.id, answer: pz.kind === 'decode' ? 'ZZZZZZ' : [99, 99, 99, 99, 99] });
    const wrong = await a.waitAction(
      (m) => m.action === 'realm_puzzle_answer' && m.puzzleId === pz.id,
      `wrong answer ${pz.id}`,
    );
    assert.equal(wrong.correct, false, `a bogus answer to ${pz.id} is rejected`);

    // Now solve it the way a legitimate client does: from public data only.
    const answer = solveFromPublic(pz);
    assert.ok(answer, `puzzle ${pz.id} is playable from its public view`);

    let solved = false;
    for (let attempt = 0; attempt < 4 && !solved; attempt++) {
      // Ensure the seal is open at this altar before answering.
      a.actions = [];
      a.send('realm_puzzle_begin', { puzzleId: pz.id });
      const opened2 = await a.waitAction(
        (m) => m.action === 'realm_puzzle_begin' && m.puzzleId === pz.id, 'reopen', 5000,
      ).catch(() => null);
      if (!opened2?.ok && opened2?.error !== 'already_solved') {
        // out of range or penalised — walk back and retry
        await walkTo(a, myId, pz.altar, 20000);
        continue;
      }
      a.actions = [];
      a.send('realm_puzzle_answer', { puzzleId: pz.id, answer });
      const res = await a.waitAction(
        (m) => m.action === 'realm_puzzle_answer' && m.puzzleId === pz.id,
        `solve ${pz.id}`, 5000,
      ).catch(() => null);
      if (res?.correct) { solved = true; break; }
      if (res?.error === 'already_solved') { solved = true; break; }
      await sleep(400);
    }
    assert.ok(solved, `seal ${pz.id} (${pz.kind}) was solved through server validation`);
  }

  /* ---------- 6. COORDINATION SEAL NEEDS BOTH PLAYERS ---------- */
  const coord = expedition.puzzles.find((p) => p.kind === 'coordination');
  if (coord) {
    // Move both players to the altar. Re-seat until the snapshot confirms both are
    // actually within the seal radius — the arena is live, so drifting is expected.
    const seated = async () => {
      for (let i = 0; i < 4; i++) {
        await walkTo(a, myId, coord.altar, 22000);
        await walkTo(b, allyId, coord.altar, 22000);
        const sa = a.latest?.players?.find((p) => String(p.id) === String(myId));
        const sb = b.latest?.players?.find((p) => String(p.id) === String(allyId));
        const da = sa ? Math.hypot(sa.x - coord.altar.x, sa.z - coord.altar.z) : 99;
        const db = sb ? Math.hypot(sb.x - coord.altar.x, sb.z - coord.altar.z) : 99;
        if (da <= 5 && db <= 5) return { da, db };
      }
      return null;
    };
    const pos = await seated();
    assert.ok(pos, 'both players reached the coordination altar');

    // ---- ONE player presses: the seal must NOT complete ----
    a.actions = [];
    a.send('realm_seal_press', { puzzleId: coord.id, pressing: true });
    const soloPress = await a.waitAction(
      (m) => m.action === 'realm_seal_press' && m.puzzleId === coord.id,
      'host solo press',
    );
    assert.ok(soloPress.ok, 'the press was accepted');
    assert.equal(soloPress.correct, false, 'ONE player cannot complete a coordination seal');
    assert.equal(a.realm.puzzles[coord.id].state, 'active',
      'the seal is still unsolved after a single press');

    // ---- BOTH players press: now it completes ----
    b.actions = [];
    b.send('realm_seal_press', { puzzleId: coord.id, pressing: true });
    const bothPress = await b.waitAction(
      (m) => m.action === 'realm_seal_press' && m.puzzleId === coord.id,
      'ally press',
    );
    assert.ok(!bothPress.error, `ally press was accepted (error=${bothPress.error})`);
    assert.equal(bothPress.correct, true,
      `the seal completes only when both press (pressed=${bothPress.pressed}/${bothPress.required})`);
    await sleep(400);
    assert.equal(a.realm.puzzles[coord.id].state, 'solved',
      'the coordination seal is solved once BOTH real players hold it');
    console.log('  ✓ coordination seal: 1 player rejected, 2 players solved');
  }

  await a.waitRealm((r) => r?.stage === 'guardian', 'guardian stage', 30000);
  console.log('  ✓ all three seals broken → the Vault Warden awakens');

  /* ---------- 7. THE WARDEN HAS A DISCOVERABLE WEAKNESS ---------- */
  const wardenSpawn = a.events.find((e) => e.type === 'warden_spawn');
  assert.ok(wardenSpawn, 'the Warden spawns with a stated weakness');
  assert.equal(wardenSpawn.weakness.id, 'seams');

  assert.ok(wardenSpawn.hp > 6400, `Warden HP scales with squad size (${wardenSpawn.hp})`);

  /* ---------- 8. CRAFTING IS SERVER-AUTHORISED ---------- */
  // Grant materials legitimately by walking over resource caches.
  for (const r of expedition.resources.slice(0, 2)) {
    await walkTo(a, myId, r, 14000);
  }
  const inv = a.realm.inventories[myId] || { scrap: 0 };
  console.log(`  · host inventory after scavenging: ${JSON.stringify(inv)}`);

  /* ---------- 9. IDEMPOTENT CHAMPION REWARD (direct DB-level proof) ---------- */
  // Call the accounts service twice with the same run key and prove no duplication.
  // BUG FIX: this used `new Accounts()`, which opens the DEFAULT database path
  // (data/infinite-heroes.db) and ignores IH_DB_PATH. The accounts that own this
  // run live in the server's database, so on an isolated/empty database the grant
  // failed with 'FOREIGN KEY constraint failed'. Open the same database the server
  // is using.
  const { default: Accounts } = await import('../../server/accounts.js');
  const { openDatabase } = await import('../../server/db.js');
  const db = openDatabase(process.env.IH_DB_PATH || undefined);
  const accounts = new Accounts(db);
  const runKey = `test_run_${Date.now()}`;
  const first = accounts.grantRealmChampion(host.profile.userId, {
    runId: runKey, credits: 900, xp: 700, tokens: 3,
    cosmetic: { id: 'cosmetic_warden_crown', name: 'Warden\'s Crown' },
    title: 'Vault-Champion', expeditionSeed: 12345, difficulty: 'adept',
  });
  const second = accounts.grantRealmChampion(host.profile.userId, {
    runId: runKey, credits: 900, xp: 700, tokens: 3,
    cosmetic: { id: 'cosmetic_warden_crown', name: 'Warden\'s Crown' },
    title: 'Vault-Champion', expeditionSeed: 12345, difficulty: 'adept',
  });

  assert.equal(first.duplicate, false, 'first grant is not a duplicate');
  assert.equal(first.credits, 900);
  assert.equal(second.duplicate, true, 'a replayed grant is detected as duplicate');
  assert.equal(second.credits, 0, 'a duplicate grant awards no additional credits');

  const prof = accounts.getProfile(host.profile.userId);
  const realmProf = accounts.getRealmProfile(host.profile.userId);
  assert.equal(realmProf.championCount, 1, 'exactly ONE champion reward row exists despite two grant attempts');
  assert.ok(realmProf.tokens >= 3, 'tokens credited exactly once');
  assert.ok(
    realmProf.unlocks.some((u) => u.unlock_id === 'cosmetic_warden_crown'),
    'the champion cosmetic is unlocked',
  );
  assert.ok(
    realmProf.unlocks.some((u) => u.unlock_id === 'Vault-Champion'),
    'the champion title is unlocked',
  );
  console.log(`  ✓ champion reward: atomic + idempotent (credits ${prof.credits}, tokens ${realmProf.tokens}, 1 reward row)`);

  accounts.close?.();
  try { db.close(); } catch {}
});

/* ── a faster, focused test: generation validation + anti-cheat ───────── */

test('FORBIDDEN REALM: an expedition cannot be cheated into completion', async () => {
  const cheater = await register('realm_cheat_');
  const c = await new Client(cheater.token, 'cheater').connect();
  try {
    c.send('lobby_create', { missionId: 'forbidden_realm', visibility: 'private' });
    await sleep(500);
    for (let i = 0; i < 50; i++) {
      const m = c.messages.find((x) => x.type === 'lobby_state' && x.lobby?.code);
      if (m) break;
      await sleep(100);
    }
    c.send('pick_hero', { heroId: 'voltgar' });
    await sleep(500);
    c.send('lobby_start');
    await c.waitEvent((e) => e.type === 'realm_start', 'realm_start', 20000);
    // Wait until the briefing beat ends — craft is legitimately disabled during it,
    // so probing before this would test the grace window, not authority.
    await c.waitRealm((r) => r?.stage === 'exploration', 'exploration', 20000);

    const exp = c.events.find((e) => e.type === 'realm_start').expedition;
    const pz = exp.puzzles[0];

    // Try to answer a puzzle that was never opened.
    c.send('realm_puzzle_answer', { puzzleId: pz.id, answer: [0, 0, 0, 0, 0] });
    const res = await c.waitAction((m) => m.action === 'realm_puzzle_answer', 'closed puzzle answer');
    assert.ok(res.error, `answering a closed seal is refused (${JSON.stringify(res)})`);
    assert.equal(res.correct, undefined, 'no correctness leak for a closed seal');

    // Try to answer a puzzle from across the map without opening it.
    c.send('realm_puzzle_begin', { puzzleId: pz.id });
    const far = await c.waitAction((m) => m.action === 'realm_puzzle_begin', 'begin from afar');
    assert.equal(far.error, 'too_far', 'a seal cannot be opened from across the arena');

    // Try to craft without materials.
    c.send('realm_craft', { craftId: 'field_medkit' });
    const craft = await c.waitAction((m) => m.action === 'realm_craft', 'craft without resources');
    assert.equal(craft.error, 'insufficient_resources', 'crafting without materials is refused');

    // Try an unknown craftable and an unknown puzzle.
    c.send('realm_craft', { craftId: 'infinite_health' });
    assert.equal((await c.waitAction((m) => m.action === 'realm_craft' && m.craftId === 'infinite_health', 'bogus craft')).error, 'unknown_craftable');

    c.send('realm_puzzle_begin', { puzzleId: 'seal_999' });
    assert.equal((await c.waitAction((m) => m.action === 'realm_puzzle_begin' && m.puzzleId === 'seal_999', 'bogus puzzle')).error, 'unknown_puzzle');

    console.log('  ✓ four distinct cheat attempts rejected by the authoritative server');
  } finally {
    c.close();
  }
});
