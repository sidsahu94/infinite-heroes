#!/usr/bin/env node
/**
 * Builds an integrity-verified SHA-256 static asset manifest for Cloudflare Pages / R2 CDN.
 * Zero paid tools or local background daemons required.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'dist-cdn');

const ROOTS = [
  { dir: path.join(ROOT, 'client'), prefix: '' },
  { dir: path.join(ROOT, 'shared'), prefix: 'shared/' },
  { dir: path.join(ROOT, 'node_modules', 'three', 'build'), prefix: 'vendor/three/' },
];

const entries = [];
function walk(dir, prefix) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, `${prefix}${name}/`);
    else if (st.isFile()) {
      const buf = fs.readFileSync(full);
      entries.push({
        key: `${prefix}${name}`,
        bytes: buf.length,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      });
    }
  }
}

for (const r of ROOTS) walk(r.dir, r.prefix);
fs.mkdirSync(OUT_DIR, { recursive: true });
const manifest = {
  generatedAt: new Date().toISOString(),
  totalFiles: entries.length,
  totalBytes: entries.reduce((s, e) => s + e.bytes, 0),
  files: entries,
};
fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Built CDN manifest: ${entries.length} files (${(manifest.totalBytes / 1024).toFixed(1)} KB)`);
