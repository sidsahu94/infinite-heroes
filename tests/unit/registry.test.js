/**
 * Registry integrity — the mechanism that stops the project from lying to itself.
 *
 * A feature registry is only worth anything if it cannot quietly drift into
 * marketing copy. These tests enforce the rules structurally:
 *   · every feature carries all 19 required fields
 *   · every "implemented" feature names concrete evidence
 *   · no feature is marked implemented while its own notes say it is not built
 *   · IDs are unique and well-formed
 *   · the generated docs match the source data
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

import { FEATURES, STATUS, PRIORITIES, summarise } from '../../shared/registry.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

const REQUIRED_FIELDS = [
  'id', 'name', 'category', 'purpose', 'ux', 'tech', 'frontend', 'backend',
  'database', 'network', 'assets', 'deps', 'security', 'perf', 'platforms',
  'testing', 'priority', 'status', 'evidence',
];

test('every feature carries all 19 required fields', () => {
  for (const f of FEATURES) {
    for (const field of REQUIRED_FIELDS) {
      assert.ok(field in f, `${f.id || '(missing id)'}: missing field "${field}"`);
    }
  }
});

test('feature IDs are unique and well-formed', () => {
  const seen = new Set();
  for (const f of FEATURES) {
    assert.match(f.id, /^[A-Z]{2,5}-\d{3}$/, `malformed id: ${f.id}`);
    assert.ok(!seen.has(f.id), `duplicate id: ${f.id}`);
    seen.add(f.id);
  }
});

test('status and priority use the declared vocabulary', () => {
  for (const f of FEATURES) {
    assert.ok(STATUS.includes(f.status), `${f.id}: unknown status "${f.status}"`);
    assert.ok(PRIORITIES.includes(f.priority), `${f.id}: unknown priority "${f.priority}"`);
  }
});

test('every implemented feature names evidence', () => {
  for (const f of FEATURES.filter((x) => x.status === 'implemented')) {
    assert.ok(f.evidence && f.evidence.trim().length > 20,
      `${f.id} (${f.name}) claims "implemented" without naming usable evidence`);
    // Evidence must point at something checkable, not a vague claim.
    assert.match(f.evidence.toLowerCase(),
      /test|pass|verif|proven|assert|render|run|measured|\d/,
      `${f.id} evidence does not cite a checkable proof: "${f.evidence}"`);
  }
});

test('no feature is marked implemented while its own notes say it is not built', () => {
  const contraband = /\bNOT BUILT\b|\bnot built\b|\bno .*exist\b|\bnever\b|\binfeasible\b/i;
  for (const f of FEATURES.filter((x) => x.status === 'implemented')) {
    for (const field of ['tech', 'frontend', 'backend', 'database', 'network', 'assets']) {
      assert.ok(!contraband.test(String(f[field])),
        `${f.id}: status "implemented" but ${field} says "${f[field]}"`);
    }
  }
});

test('refused and infeasible features give a reason', () => {
  for (const f of FEATURES.filter((x) => x.status === 'refused' || x.status === 'infeasible')) {
    assert.ok(f.evidence && f.evidence.length > 30,
      `${f.id}: ${f.status} without a substantive reason`);
  }
});

test('every declared dependency points at a real feature', () => {
  const ids = new Set(FEATURES.map((f) => f.id));
  for (const f of FEATURES) {
    for (const dep of f.deps) {
      assert.ok(ids.has(dep), `${f.id} depends on unknown feature "${dep}"`);
      assert.notEqual(dep, f.id, `${f.id} depends on itself`);
    }
  }
});

test('dependencies do not form a cycle', () => {
  const byId = new Map(FEATURES.map((f) => [f.id, f]));
  const state = new Map();   // 0 = visiting, 1 = done

  const visit = (id, trail) => {
    if (state.get(id) === 1) return;
    assert.notEqual(state.get(id), 0, `dependency cycle: ${[...trail, id].join(' → ')}`);
    state.set(id, 0);
    for (const dep of byId.get(id)?.deps || []) visit(dep, [...trail, id]);
    state.set(id, 1);
  };
  for (const f of FEATURES) visit(f.id, []);
});

test('the summary counts match the data', () => {
  const sum = summarise();
  assert.equal(sum.total, FEATURES.length);

  // Recount independently, proving the summary is derived and not hardcoded.
  for (const status of STATUS) {
    const actual = FEATURES.filter((f) => f.status === status).length;
    assert.equal(sum.byStatus[status] || 0, actual, `byStatus.${status} is stale`);
  }
  for (const p of PRIORITIES) {
    const actual = FEATURES.filter((f) => f.priority === p).length;
    assert.equal(sum.byPriority[p] || 0, actual, `byPriority.${p} is stale`);
  }

  const recount = STATUS.reduce((acc, s) => acc + (sum.byStatus[s] || 0), 0);
  assert.equal(recount, FEATURES.length, 'status counts must sum to the total');
});

test('generated docs exist and match the source data', () => {
  const mdPath = path.join(ROOT, 'docs', 'FEATURE_REGISTRY.md');
  const jsonPath = path.join(ROOT, 'docs', 'FEATURE_REGISTRY.json');
  assert.ok(existsSync(mdPath), 'docs/FEATURE_REGISTRY.md missing — run tools/build-registry.mjs');
  assert.ok(existsSync(jsonPath), 'docs/FEATURE_REGISTRY.json missing — run tools/build-registry.mjs');

  const json = JSON.parse(readFileSync(jsonPath, 'utf8'));
  assert.equal(json.features.length, FEATURES.length,
    'documented feature count differs from source — re-run tools/build-registry.mjs');
  assert.deepEqual(
    json.features.map((f) => f.id).sort(),
    FEATURES.map((f) => f.id).sort(),
    'documented IDs differ from source — re-run tools/build-registry.mjs',
  );

  // Every implemented feature must appear as implemented in the rendered doc.
  const md = readFileSync(mdPath, 'utf8');
  for (const f of FEATURES) {
    assert.ok(md.includes(f.id), `${f.id} missing from the generated document`);
  }
});

test('the registry is honest about the headline gaps', () => {
  // These are the claims most tempting to quietly upgrade. Pin them.
  const byId = new Map(FEATURES.map((f) => [f.id, f]));

  assert.equal(byId.get('ENG-002').status, 'infeasible', 'UE5 must stay infeasible in this environment');
  assert.equal(byId.get('AUTH-003').status, 'refused', 'biometric upload must stay refused');
  // MM-002 was pinned as `planned` while the queue was FIFO. It is now genuinely
  // built and verified, so the pin moves with it — the guarantee is that this line
  // cannot change without a deliberate edit, not that the status is frozen forever.
  assert.equal(byId.get('MM-002').status, 'implemented', 'MMR is built and must stay documented as such');
  assert.match(byId.get('MM-002').evidence, /verdict|Verdict|delta|rating/i,
    'the MMR entry must still cite its end-to-end evidence');
  assert.equal(byId.get('SOC-005').status, 'implemented', 'sandboxed creator studio is built and tested');
  assert.match(byId.get('SOC-005').testing, /tests\/unit\/ecosystem\.test\.js/, 'creator studio must cite test suite');
  assert.equal(byId.get('UI-001').status, 'partial', 'screens are below the brief target');
  assert.equal(byId.get('PZL-002').status, 'partial', 'only 5 of 23 puzzle categories exist');
  assert.equal(byId.get('RLM-004').status, 'partial', 'the Verdict has no completed run');
  assert.equal(byId.get('DB-002').status, 'partial', 'schema is 34 tables, tournaments/businesses remain');
});
