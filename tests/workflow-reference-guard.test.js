'use strict';

// Lane 67az (29 Nov 2026): CI workflow reference guard. The 67au/67ax/67ay
// preflight covers the docs, package.json scripts and the electron-builder
// config, but the .github/workflows files were unchecked: a workflow step
// that `npm run`s a script package.json never defines, or invokes a repo
// script that no longer exists, breaks CI on the next push with nothing in
// the preflight to catch it first. The same checker now validates those
// files, red-first on synthetic fixtures, then the repo is pinned green.
// Validation only: nothing here builds, signs, publishes or distributes
// anything, and no workflow is ever edited by this check.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkWorkflows } = require('../scripts/doc-reference-check');

function makeFixture(workflows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wfref-'));
  for (const [rel, text] of Object.entries(workflows)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

test('red: an undefined npm script and a missing repo script in a workflow fail', () => {
  const root = makeFixture({
    '.github/workflows/ci.yml': [
      'jobs:',
      '  build:',
      '    steps:',
      '      - run: npm run not-a-script',
      '      - run: node scripts/missing.js',
    ].join('\n'),
  });
  try {
    const r = checkWorkflows({
      root,
      files: ['.github/workflows/ci.yml'],
      scripts: { test: 'node --test tests/*.test.js' },
    });
    assert.equal(r.ok, false);
    assert.equal(r.problems.length, 2);
    assert.match(r.problems.join('\n'), /ci\.yml runs "npm run not-a-script", which package\.json does not define/);
    assert.match(r.problems.join('\n'), /ci\.yml runs "scripts\/missing\.js", which does not exist/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: builtins, defined scripts, existing files and expressions all pass', () => {
  const root = makeFixture({
    '.github/workflows/ci.yml': [
      'jobs:',
      '  build:',
      '    steps:',
      '      - run: npm test',
      '      - run: npm run pack',
      '      - run: node scripts/here.js ${{ github.run_number }}',
      '      - run: bash scripts/gone-but-globbed-*.sh',
    ].join('\n'),
  });
  try {
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'here.js'), '// exists');
    const r = checkWorkflows({
      root,
      files: ['.github/workflows/ci.yml'],
      scripts: { test: 'x', pack: 'x' },
    });
    assert.deepEqual(r.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: no workflow files at all is not a problem', () => {
  const root = makeFixture({});
  try {
    const r = checkWorkflows({ root, files: [], scripts: {} });
    assert.deepEqual(r.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: the current repo workflows pass the reference check', () => {
  const { WORKFLOW_FILES } = require('../scripts/doc-reference-check');
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const r = checkWorkflows({ root, files: WORKFLOW_FILES, scripts: pkg.scripts || {} });
  assert.deepEqual(r.problems, []);
});
