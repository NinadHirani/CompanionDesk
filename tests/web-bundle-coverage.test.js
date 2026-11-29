'use strict';
// Lane 67bp red-first guard: the web/mobile bundle plan must ACCOUNT for every
// top-level src module. scripts/web-wrap.js wraps a hand-picked list,
// scripts/build-web.sh copies an "already dual-mode" list, and nothing ties
// either list to the actual src/ contents: a new dual-mode module lands in
// src/, is silently absent from web/, and the web/mobile shell breaks at
// runtime (or a desktop-only module is forgotten and the omission is only
// discovered by hand). The guard enforces full accounting: every top-level
// src/*.js is either WRAPPED, COPIED, or named in scripts/web-bundle-manifest.json
// as deliberately desktop-only WITH a reason. Name-level checks only: it never
// opens module bodies.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function srcNames(text) {
  const out = new Set();
  for (const m of text.matchAll(/src\/([a-z0-9-]+\.js)/g)) {
    // only top-level src files: src/web/bridge.js is assembled separately
    if (!m[1].includes('/')) out.add(m[1]);
  }
  return out;
}

const wrapped = srcNames(fs.readFileSync(path.join(ROOT, 'scripts/web-wrap.js'), 'utf8'));
const copied = srcNames(fs.readFileSync(path.join(ROOT, 'scripts/build-web.sh'), 'utf8'));

let manifest = { excluded: [] };
const manifestPath = path.join(ROOT, 'scripts/web-bundle-manifest.json');
if (fs.existsSync(manifestPath)) {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}
const excluded = new Set(manifest.excluded.map((e) => e.file));

test('every wrapped and copied module exists on disk (catches stale list entries)', () => {
  for (const name of [...wrapped, ...copied]) {
    assert.ok(fs.existsSync(path.join(ROOT, 'src', name)), `listed module src/${name} does not exist (stale bundle-plan entry)`);
  }
});

test('every manifest-excluded module exists and carries a reason (decision record, not noise)', () => {
  assert.ok(manifest.excluded.length > 0, 'manifest exists with exclusions');
  for (const e of manifest.excluded) {
    assert.ok(e.file && /^[a-z0-9-]+\.js$/.test(e.file), `bad manifest entry: ${JSON.stringify(e.file)}`);
    assert.ok(typeof e.reason === 'string' && e.reason.trim().length > 10, `manifest entry src/${e.file} needs a real reason`);
    assert.ok(fs.existsSync(path.join(ROOT, 'src', e.file)), `manifest excludes src/${e.file}, which does not exist`);
  }
});

test('every top-level src/*.js is accounted for by the web bundle plan', () => {
  const all = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js'));
  assert.ok(all.length > 40, 'sanity: the src scan actually saw the module set');
  const unaccounted = all.filter((f) => !wrapped.has(f) && !copied.has(f) && !excluded.has(f));
  assert.deepStrictEqual(unaccounted, [], `unaccounted src modules (not wrapped, not copied, not manifest-excluded): ${unaccounted.join(', ')}`);
});
