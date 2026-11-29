'use strict';

// Lane 67au (29 Nov 2026): install/docs release-readiness guard. The
// documented install path must not break silently: every local markdown
// link in README/CHANGELOG/docs resolves, every `npm run <script>` the
// install- and release-facing docs name is defined in package.json, and
// every repo script they invoke exists. The checker is validated
// red-first against synthetic broken fixtures before the repo is pinned
// green. Nothing here builds, signs, publishes or distributes anything.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkReferences } = require('../scripts/doc-reference-check');

function makeFixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docref-'));
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

test('red: the checker refuses broken links, missing npm scripts and missing repo scripts', () => {
  const root = makeFixture({
    'package.json': JSON.stringify({ scripts: { pack: 'echo ok' } }),
    'README.md': 'Install: [guide](docs/GONE.md) then `npm run notascript` then `node scripts/missing.js`.',
    'docs/real.md': 'see [other](./also-gone.md)',
  });
  try {
    const r = checkReferences({ files: ['README.md', 'docs/real.md'], root, scripts: { pack: 'echo ok' } });
    assert.equal(r.ok, false);
    assert.equal(r.problems.length, 4);
    assert.match(r.problems.join('\n'), /README\.md links to "docs\/GONE\.md"/);
    assert.match(r.problems.join('\n'), /npm run notascript/);
    assert.match(r.problems.join('\n'), /documents "scripts\/missing\.js"/);
    assert.match(r.problems.join('\n'), /docs\/real\.md links to "\.\/also-gone\.md"/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: a clean fixture passes, including a missing doc file being named', () => {
  const root = makeFixture({
    'package.json': JSON.stringify({ scripts: { pack: 'echo ok', test: 'echo t' } }),
    'README.md': '[guide](docs/real.md) `npm run pack` `npm test` `node scripts/here.js`',
    'docs/real.md': 'back to [readme](../README.md)',
    'scripts/here.js': '// exists',
  });
  try {
    const r = checkReferences({ files: ['README.md', 'docs/real.md', 'docs/absent.md'], root, scripts: { pack: 'x', test: 'x' } });
    assert.equal(r.ok, false);
    assert.deepEqual(r.problems, ['docs/absent.md itself is missing (ENOENT)']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: the current repo state passes the doc reference check', () => {
  const { DOC_FILES } = require('../scripts/doc-reference-check');
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const r = checkReferences({ files: DOC_FILES, root, scripts: pkg.scripts || {} });
  assert.deepEqual(r.problems, []);
});
