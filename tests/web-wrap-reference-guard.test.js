'use strict';

// Lane 67bb (29 Nov 2026): web-wrap module reference guard. The 67ba
// preflight extension validates the paths scripts/build-web.sh itself
// copies or invokes, but scripts/web-wrap.js keeps its own hard-coded
// MODULES list (the pure-logic modules wrapped into web/core/) with a
// per-module require map, and three things can drift there with nothing
// in the preflight to catch them: a wrapped src file renamed or moved,
// a require key pointing at a module that is neither wrapped nor copied
// into web/core (the bundle then loses that global at runtime), and a
// module both wrapped and separately copied into web/core (the bundle
// would define the same surface twice). The same checker now validates
// all three, red-first on synthetic fixtures, then the repo is pinned
// green. Validation only: nothing here wraps, builds, signs, publishes
// or distributes anything, and no build script is ever edited.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkWebWrap } = require('../scripts/doc-reference-check');

const BUILD_SH = [
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'cp src/extraction-core.js web/core/',
].join('\n');

function makeFixture(wrapScript, buildScript) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'webwrap-'));
  if (wrapScript !== undefined) {
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'web-wrap.js'), wrapScript);
  }
  if (buildScript !== undefined) {
    fs.writeFileSync(path.join(root, 'scripts', 'build-web.sh'), buildScript);
  }
  return root;
}

test('red: a wrapped src file that does not exist fails, naming the path', () => {
  const root = makeFixture([
    "const MODULES = [",
    "  { src: 'src/dates.js', global: 'CompanionDates', requires: {} },",
    "  { src: 'src/GONE.js', global: 'CompanionGone', requires: {} },",
    "];",
  ].join('\n'), BUILD_SH);
  try {
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'dates.js'), '// x');
    const r = checkWebWrap({ root });
    assert.deepEqual(r.problems, ['scripts/web-wrap.js wraps "src/GONE.js", which does not exist']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('red: a require key pointing at neither wrapped nor copied modules fails', () => {
  const root = makeFixture([
    "const MODULES = [",
    "  { src: 'src/brief.js', global: 'CompanionBrief', requires: { './gone': 'CompanionGone' } },",
    "];",
  ].join('\n'), BUILD_SH);
  try {
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'brief.js'), '// x');
    const r = checkWebWrap({ root });
    assert.deepEqual(r.problems, ['scripts/web-wrap.js requires "./gone", which is neither wrapped nor copied into web/core']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('red: a module both wrapped and separately copied into web/core fails', () => {
  const root = makeFixture([
    "const MODULES = [",
    "  { src: 'src/extraction-core.js', global: 'CompanionCore', requires: {} },",
    "];",
  ].join('\n'), BUILD_SH);
  try {
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'extraction-core.js'), '// x');
    const r = checkWebWrap({ root });
    assert.deepEqual(r.problems, ['scripts/web-wrap.js and scripts/build-web.sh both ship "src/extraction-core.js" into web/core']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: shim keys, copied-set membership and a script-less repo all pass', () => {
  const root = makeFixture([
    "const MODULES = [",
    "  { src: 'src/brief.js', global: 'CompanionBrief', requires: { './extraction-core': 'CompanionCore', path: '__WEB_PATH_SHIM__' } },",
    "];",
  ].join('\n'), BUILD_SH);
  try {
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'brief.js'), '// x');
    const r = checkWebWrap({ root });
    assert.deepEqual(r.problems, []);
    const none = checkWebWrap({ root: makeFixture(undefined, undefined) });
    assert.deepEqual(none.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: the current repo web-wrap.js passes the reference check', () => {
  const root = path.join(__dirname, '..');
  const r = checkWebWrap({ root });
  assert.deepEqual(r.problems, []);
});
