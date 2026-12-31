#!/usr/bin/env node
/**
 * Cross-version/portable test runner.
 *
 * Why this exists: `node --test <directory>` is rejected on modern Node
 * (22+), and shell globs in npm scripts do not expand under Windows cmd
 * or on older Node releases. This runner lists `*.test.js` files
 * explicitly and hands them to `node --test`, so the same command works
 * everywhere.
 *
 * Usage: node tests/run-node-tests.mjs <dir> [<dir> ...]
 * Integration suites (real WebSocket clients against one server) force
 * --test-concurrency=1, matching tools/run-all.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const dirs = process.argv.slice(2);
const roots = dirs.length > 0 ? dirs : ['tests/unit'];

const files = [];
for (const dir of roots) {
  if (!fs.existsSync(dir)) {
    console.error(`No such test directory: ${dir}`);
    process.exit(2);
  }
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort()) {
    files.push(path.join(dir, f));
  }
}

if (files.length === 0) {
  console.error(`No *.test.js files found in: ${roots.join(', ')}`);
  process.exit(2);
}

const args = ['--test'];
if (roots.some((d) => d.replace(/\\/g, '/').includes('integration'))) {
  args.push('--test-concurrency=1');
}
args.push(...files);

const child = spawn(process.execPath, args, { stdio: 'inherit' });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
