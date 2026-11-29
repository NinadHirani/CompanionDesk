'use strict';

// Lane 67ba (29 Nov 2026): web build script reference guard. The 67au
// preflight covers the docs, 67ax the package.json scripts, 67ay the
// electron-builder config and 67az the CI workflows, but the web build
// script's own copy list was unchecked: scripts/build-web.sh hard-codes
// every renderer, src and prompts file the browser bundle is assembled
// from, and a renamed or moved file breaks `bash scripts/build-web.sh`
// (and with it the CI step that runs it) with nothing in the preflight
// to catch it first. The same checker now validates those references,
// red-first on synthetic fixtures, then the repo is pinned green.
// Validation only: nothing here builds, signs, publishes or distributes
// anything, and no build script is ever edited by this check.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkBuildScript } = require('../scripts/doc-reference-check');

function makeFixture(script) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'buildweb-'));
  if (script !== undefined) {
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'build-web.sh'), script);
  }
  return root;
}

test('red: a copy of a missing renderer file fails, naming the path', () => {
  const root = makeFixture([
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'cp renderer/format.js renderer/GONE.js web/',
  ].join('\n'));
  try {
    fs.mkdirSync(path.join(root, 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(root, 'renderer', 'format.js'), '// x');
  } catch (e) { throw e; }
  try {
    const r = checkBuildScript({ root });
    assert.equal(r.ok, false);
    assert.deepEqual(r.problems, ['scripts/build-web.sh copies "renderer/GONE.js", which does not exist']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('red: a node invocation of a missing script fails, naming the path', () => {
  const root = makeFixture([
    '#!/usr/bin/env bash',
    'node scripts/web-wrap-missing.js',
  ].join('\n'));
  try {
    const r = checkBuildScript({ root });
    assert.equal(r.ok, false);
    assert.match(r.problems[0], /runs "scripts\/web-wrap-missing\.js", which does not exist/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: globs, build-output and node_modules paths are skipped, existing files pass', () => {
  const root = makeFixture([
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'cp renderer/format.js web/',
    'cp node_modules/sql.js/dist/sql-wasm.js web/vendor/',
    'cp src/web/bridge.js web/bridge.js',
    'cat web/vendor/uint8-hex.js web/vendor/pdf.worker.min.mjs > web/vendor/out.mjs',
    'node scripts/web-wrap.js',
  ].join('\n'));
  try {
    fs.mkdirSync(path.join(root, 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(root, 'renderer', 'format.js'), '// x');
    fs.mkdirSync(path.join(root, 'src', 'web'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'web', 'bridge.js'), '// x');
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'web-wrap.js'), '// x');
    const r = checkBuildScript({ root });
    assert.deepEqual(r.problems, []);
    const missing = checkBuildScript({ root: makeFixture(undefined) });
    assert.deepEqual(missing.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: the current repo build-web.sh passes the reference check', () => {
  const root = path.join(__dirname, '..');
  const r = checkBuildScript({ root });
  assert.deepEqual(r.problems, []);
});
