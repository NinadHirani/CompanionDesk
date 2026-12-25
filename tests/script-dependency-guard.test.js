'use strict';

// Lane 67bc (29 Nov 2026): script dependency declaration guard. The
// preflight so far validates names and paths the docs, package.json
// scripts, electron-builder config, CI workflows and web build reference,
// but not what the repo's own scripts import: a script that requires an
// npm package package.json never declares passes locally (where the
// package happens to be installed transitively) and fails CI's fresh
// install with nothing in the preflight to catch it first. The same
// checker now validates that every non-builtin, non-relative require in
// scripts/*.js is declared in package.json, red-first on synthetic
// fixtures, then the repo is pinned green. Validation only: nothing here
// installs, builds, signs, publishes or distributes anything.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkScriptDeps } = require('../scripts/doc-reference-check');

function makeFixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scriptdeps-'));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

const PKG = JSON.stringify({ name: 'x', dependencies: { declared: '^1.0.0' }, devDependencies: { 'dev-dep': '^2.0.0' } });

test('red: an undeclared package require fails, naming script and package', () => {
  const root = makeFixture({
    'package.json': PKG,
    'scripts/mine.js': "const fs = require('fs');\nconst leftPad = require('left-pad');\n",
  });
  try {
    const r = checkScriptDeps({ root });
    assert.deepEqual(r.problems, ['scripts/mine.js requires "left-pad", which package.json does not declare']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('red: an undeclared scoped package require fails too', () => {
  const root = makeFixture({
    'package.json': PKG,
    'scripts/mine.js': "const x = require('@scope/pkg');\n",
  });
  try {
    const r = checkScriptDeps({ root });
    assert.deepEqual(r.problems, ['scripts/mine.js requires "@scope/pkg", which package.json does not declare']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: builtins, node: prefixes, relative requires and declared deps pass', () => {
  const root = makeFixture({
    'package.json': PKG,
    'scripts/mine.js': [
      "const fs = require('fs');",
      "const p = require('node:path');",
      "const own = require('./other');",
      "const up = require('../lib/thing');",
      "const d = require('declared');",
      "const dd = require('dev-dep');",
    ].join('\n'),
    'scripts/other.js': '// x',
  });
  try {
    const r = checkScriptDeps({ root });
    assert.deepEqual(r.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: prefix-only Node builtins are not mistaken for external packages', { skip: !require('module').isBuiltin?.('node:sqlite') }, () => {
  const root = makeFixture({
    'package.json': PKG,
    'scripts/mine.js': "const { DatabaseSync } = require('node:sqlite');",
  });
  try {
    assert.deepEqual(checkScriptDeps({ root }).problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: a repo without a scripts directory is skipped silently', () => {
  const root = makeFixture({ 'package.json': PKG });
  try {
    const r = checkScriptDeps({ root });
    assert.deepEqual(r.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: every current repo script package require is declared', () => {
  const root = path.join(__dirname, '..');
  const r = checkScriptDeps({ root });
  assert.deepEqual(r.problems, []);
});
