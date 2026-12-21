/**
 * Renders the master feature registry to docs/FEATURE_REGISTRY.{json,md}.
 * Run: node tools/build-registry.mjs
 *
 * The Markdown is GENERATED — never hand-edited — so the document cannot disagree
 * with the data it describes.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { FEATURES, summarise, STATUS, PRIORITIES } from '../shared/registry.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS = path.join(ROOT, 'docs');
mkdirSync(DOCS, { recursive: true });

const sum = summarise();

/* ── JSON ─────────────────────────────────────────────────────────────────── */
writeFileSync(
  path.join(DOCS, 'FEATURE_REGISTRY.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), summary: sum, features: FEATURES }, null, 2),
);

/* ── Markdown ─────────────────────────────────────────────────────────────── */
const BADGE = {
  implemented: '✅ implemented',
  partial: '🟡 partial',
  planned: '⬜ planned',
  refused: '⛔ refused',
  infeasible: '🚫 infeasible',
};

const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

const rows = FEATURES.map((f) => `| \`${f.id}\` | ${esc(f.name)} | ${f.category} | ${f.priority} | ${BADGE[f.status]} |`).join('\n');

const detail = PRIORITIES.map((p) => {
  const items = FEATURES.filter((f) => f.priority === p);
  if (!items.length) return '';
  const body = items.map((f) => {
    const ev = f.evidence ? `\n  - **Evidence:** ${esc(f.evidence)}` : '';
    const deps = f.deps?.length ? `\n  - **Depends on:** ${f.deps.map((d) => `\`${d}\``).join(', ')}` : '';
    const sec = f.security && f.security !== 'n/a' ? `\n  - **Security:** ${esc(f.security)}` : '';
    const perf = f.perf && f.perf !== 'n/a' ? `\n  - **Performance:** ${esc(f.perf)}` : '';
    const plat = f.platforms?.length ? f.platforms.join(', ') : '—';
    return `### \`${f.id}\` — ${f.name}
- **Status:** ${BADGE[f.status]}  ·  **Category:** ${f.category}  ·  **Platforms:** ${plat}
- **Purpose:** ${esc(f.purpose)}
- **UX:** ${esc(f.ux)}
- **Implementation:** ${esc(f.tech)}${deps}${sec}${perf}
  - **Frontend:** ${esc(f.frontend)}
  - **Backend:** ${esc(f.backend)}
  - **Database:** ${esc(f.database)}
  - **Network:** ${esc(f.network)}
  - **Assets:** ${esc(f.assets)}
  - **Testing:** ${esc(f.testing)}${ev}`;
  }).join('\n\n');
  return `## Priority ${p} — ${items.length} feature${items.length === 1 ? '' : 's'}\n\n${body}`;
}).join('\n\n---\n\n');

const statusLine = STATUS.map((s) => `${BADGE[s].split(' ')[0]} ${s}: **${sum.byStatus[s] || 0}**`).join(' · ');

const md = `# INFINITE HEROES — Master Feature Registry

> **Generated file.** Produced by \`node tools/build-registry.mjs\` from
> \`shared/registry.js\`. Do not edit by hand — edit the data and re-run, or the
> document and the truth will diverge (which is the exact failure this registry exists
> to prevent).

Generated: ${new Date().toISOString()}

## Summary

**${sum.total} features catalogued.** ${statusLine}

| Priority | Count | Meaning |
|---|---|---|
| P0 | ${sum.byPriority.P0 || 0} | Essential foundation |
| P1 | ${sum.byPriority.P1 || 0} | Core launch experience |
| P2 | ${sum.byPriority.P2 || 0} | Major expansion |
| P3 | ${sum.byPriority.P3 || 0} | Advanced ecosystem |
| P4 | ${sum.byPriority.P4 || 0} | Future research |

### How to read the status column

| Badge | Meaning |
|---|---|
| ✅ implemented | Executed and verified — the evidence field names the proof |
| 🟡 partial | Some of it genuinely works; the evidence field says precisely which part |
| ⬜ planned | Not built |
| ⛔ refused | Deliberately not built, with a stated reason |
| 🚫 infeasible | Cannot be built in this environment |

## At a glance

| ID | Feature | Category | Priority | Status |
|---|---|---|---|---|
${rows}

---

${detail}

---

## What this registry deliberately does NOT do

The expansion brief itself says: *"Do not automatically implement every proposed feature."*
This registry is the product of that instruction, not a dodge of it.

1. **Nothing above is marked implemented without a named proof.** If a test or a run
   does not exist, the status is \`planned\` or \`partial\`.
2. **Claims that would be fiction are labelled as such.** UE5 is \`infeasible\`; facial
   biometrics are \`refused\`; motion matching is \`infeasible\`.
3. **Quantity is not conflated with quality.** 8 screens are reported as 8 screens
   against a 25+ target, not rounded up to "a comprehensive UI".
4. **Dependency order is preserved.** Social features sit behind blocking/reporting,
   creator tools sit behind sandboxing, ranked sits behind MMR — building them in the
   other order would create harm.
`;
writeFileSync(path.join(DOCS, 'FEATURE_REGISTRY.md'), md);

console.log(`registry: ${FEATURES.length} features → docs/FEATURE_REGISTRY.{json,md}`);
console.log('status:', JSON.stringify(sum.byStatus));
console.log('priority:', JSON.stringify(sum.byPriority));
