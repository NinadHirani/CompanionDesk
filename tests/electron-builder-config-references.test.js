'use strict';

// Lane 67ay (29 Nov 2026): electron-builder config reference guard. The
// 67au guard covers the docs and (from 67ax) the package.json scripts, but
// the `build` section's own file references were unchecked: an icon path
// that no longer exists or a packaged-in file that was renamed breaks the
// platform build with no document to blame. The same preflight now
// validates those references, red-first on synthetic fixtures, then the
// repo is pinned green. Validation only: nothing here builds, signs,
// publishes or distributes anything.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkBuildConfig } = require('../scripts/doc-reference-check');

function makeFixture() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'builderref-'));
}

test('red: a missing platform icon fails, naming the platform and path', () => {
  const root = makeFixture();
  try {
    fs.mkdirSync(path.join(root, 'build'), { recursive: true });
    fs.writeFileSync(path.join(root, 'build', 'icon.png'), 'png');
    const r = checkBuildConfig({
      root,
      build: { mac: { icon: 'build/icon.png' }, linux: { icon: 'build/GONE.png' } },
    });
    assert.equal(r.ok, false);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0], /"build\/GONE\.png" \(linux icon\) does not exist/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('red: a packaged-in plain file that is missing fails, naming the entry', () => {
  const root = makeFixture();
  try {
    fs.writeFileSync(path.join(root, 'PRIVACY_POLICY.md'), '# privacy');
    fs.writeFileSync(path.join(root, 'LICENSE'), 'mit');
    const r = checkBuildConfig({
      root,
      build: { files: ['src/**/*', 'PRIVACY_POLICY.md', 'GONE.md', 'LICENSE'] },
    });
    assert.equal(r.ok, false);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0], /packaged file "GONE\.md" does not exist/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: globs, existing files and an absent build section all pass', () => {
  const root = makeFixture();
  try {
    fs.mkdirSync(path.join(root, 'build'), { recursive: true });
    fs.writeFileSync(path.join(root, 'build', 'icon.png'), 'png');
    fs.writeFileSync(path.join(root, 'LICENSE'), 'mit');
    fs.writeFileSync(path.join(root, 'package.json'), '{}');
    const r = checkBuildConfig({
      root,
      build: {
        files: ['src/**/*', 'LICENSE', 'package.json'],
        mac: { icon: 'build/icon.png' },
        linux: { icon: 'build/icon.png' },
        win: { icon: 'build/icon.png' },
        directories: { buildResources: 'build', output: 'dist' },
      },
    });
    assert.deepEqual(r.problems, []);
    const empty = checkBuildConfig({ root, build: undefined });
    assert.deepEqual(empty.problems, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('green: optional generated macOS helper is accounted for by its checked-in Swift source', () => {
  const root = makeFixture();
  try {
    fs.mkdirSync(path.join(root, 'helpers/macos'), { recursive: true });
    const source = path.join(root, 'helpers/macos/CompanionHelper.swift');
    fs.writeFileSync(source, '// Swift helper source');
    const build = { files: ['helpers/macos/companion-helper'] };
    assert.deepEqual(checkBuildConfig({ root, build }).problems, []);
    fs.unlinkSync(source);
    assert.deepEqual(checkBuildConfig({ root, build }).problems,
      ['packaged file "helpers/macos/companion-helper" does not exist']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('guard: the current repo build config passes the reference check', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const r = checkBuildConfig({ root, build: pkg.build });
  assert.deepEqual(r.problems, []);
});
