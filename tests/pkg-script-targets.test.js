'use strict';

// Lane 67ax (29 Nov 2026): package.json script-target guard. The 67au
// checker validates the docs, but a package.json script whose own command
// names a missing file, or one that `npm run`s a script package.json never
// defines, breaks the documented install path with no document to blame.
// The checker is extended to validate the scripts themselves, red-first
// against synthetic broken fixtures, then the repo is pinned green.
// Nothing here builds, signs, publishes or distributes anything.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkReferences } = require('../scripts/doc-reference-check');

function makeFixture() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pkgscript-'));
}

test('red: a script that runs a missing file fails the check, naming the script', () => {
  const root = makeFixture();
  try {
    const r = checkReferences({
      files: [],
      root,
      scripts: { dist: 'node scripts/build-dist.js' },
    });
    assert.equal(r.ok, false);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0], /script "dist" runs "scripts\/build-dist\.js", which does not exist/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('red: a script that npm-runs an undefined script fails, naming both', () => {
  const root = makeFixture();
  try {
    const r = checkReferences({
      files: [],
      root,
      scripts: { test: 'node --test tests/*.test.js && npm run test:benchmark' },
    });
    assert.equal(r.ok, false);
    assert.match(r.problems.join('\n'), /script "test" runs "npm run test:benchmark", which package\.json does not define/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: existing targets, npm-run chains and non-file commands all pass', () => {
  const root = makeFixture();
  try {
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'build-dist.js'), '// exists');
    fs.writeFileSync(path.join(root, 'scripts', 'build-web.sh'), '# exists');
    const r = checkReferences({
      files: [],
      root,
      scripts: {
        dist: 'node scripts/build-dist.js',
        'build:web': 'bash scripts/build-web.sh',
        test: 'node --test tests/*.test.js && npm run test:benchmark',
        'test:benchmark': 'echo ok',
        start: 'electron .',
        'dist:mac': 'electron-builder --mac --publish never',
      },
    });
    assert.deepEqual(r.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: the current repo package.json passes the script-target check', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const r = checkReferences({ files: [], root, scripts: pkg.scripts || {} });
  assert.deepEqual(r.problems, []);
});
