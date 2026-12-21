#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();

function listTests(dir, suffix = '.test.js') {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full)
    .filter((f) => f.endsWith(suffix))
    .sort()
    .map((f) => path.join(full, f));
}

function runCommand(cmd, args, env) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: ROOT, env, stdio: 'inherit' });
    p.on('exit', (code) => resolve(code ?? 1));
  });
}

async function startServer(port, dbPath) {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', IH_DB_PATH: dbPath };
  const srv = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  srv.stdout.on('data', (d) => { logs += d.toString(); });
  srv.stderr.on('data', (d) => { logs += d.toString(); });

  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return { srv, base, stop: () => stopServer(srv) };
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  await stopServer(srv);
  throw new Error(`Isolated test server failed to start on ${base}:\n${logs}`);
}

function stopServer(srv) {
  return new Promise((resolve) => {
    if (!srv || srv.exitCode !== null) return resolve();
    srv.once('exit', () => resolve());
    srv.kill();
    setTimeout(() => { try { srv.kill('SIGKILL'); } catch {} resolve(); }, 1500);
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ih-suite-'));
  let fail = 0;
  try {
    console.log('════════════════════════════════════════');
    console.log(' INFINITE HEROES — FULL CROSS-PLATFORM TEST SUITE');
    console.log('════════════════════════════════════════\n');

    console.log('── UNIT TESTS ──────────────────────────');
    const unitFiles = listTests('tests/unit', '.test.js');
    if (await runCommand(process.execPath, ['--test', ...unitFiles], process.env) !== 0) fail = 1;

    console.log('\n── INTEGRATION TESTS (real websockets) ─');
    const intDb = path.join(tmpDir, 'int.db');
    const intSrv = await startServer(3123, intDb);
    try {
      const intEnv = { ...process.env, IH_DB_PATH: intDb, TEST_BASE: intSrv.base, IH_URL: intSrv.base, IH_HTTP: intSrv.base };
      const intFiles = listTests('tests/integration', '.test.js');
      if (await runCommand(process.execPath, ['--test', '--test-concurrency=1', ...intFiles], intEnv) !== 0) fail = 1;
    } finally {
      await intSrv.stop();
    }

    const unitIntOnly = process.argv.includes('--unit-int-only');
    if (!unitIntOnly) {
      console.log('\n── BROWSER / UI SUITES ─────────────────');
      const uiDb = path.join(tmpDir, 'ui.db');
      const uiSrv = await startServer(3124, uiDb);
      try {
        const uiEnv = { ...process.env, TEST_BASE: uiSrv.base, IH_URL: uiSrv.base, IH_HTTP: uiSrv.base };
        for (const uiFile of listTests('tests/ui', '.test.mjs')) {
          console.log(`\n→ running ${path.relative(ROOT, uiFile)}`);
          if (await runCommand(process.execPath, [uiFile], uiEnv) !== 0) fail = 1;
        }
      } finally {
        await uiSrv.stop();
      }
    }

    console.log(fail === 0 ? '\n✓ ALL SUITES PASSED' : '\n✗ FAILURES PRESENT');
    process.exitCode = fail;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
