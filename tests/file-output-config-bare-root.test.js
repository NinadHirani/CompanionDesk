'use strict';
// Red-first hardening (lane 67cg, under the 28 Nov standing authorization):
// the file-output root config is the least-privilege boundary for the
// file_write gate (fullPath = root + '/' + name). A bare filesystem root
// ("/" or "//") or a bare Windows drive root ("C:\\", "C:/") is an
// absolute path, so set() accepted it - designating the filesystem root
// itself as the writable folder. Every allowed call then writes directly
// at the system root, which the gate's containment intent never meant to
// permit. set() must refuse these with bare_root_refused, while real
// folder paths keep storing exactly as before.
const test = require('node:test');
const assert = require('node:assert');
const cfgMod = require('../src/file-output-config.js');

function make() {
  const store = {};
  return cfgMod.createFileOutputRootConfig({
    getSetting: (k, d) => (k in store ? store[k] : d),
    setSetting: (k, v) => { store[k] = v; },
  });
}

const BARE = ['/', '//', 'C:\\', 'C:/', 'c:\\'];

test('set refuses a bare filesystem or drive root', () => {
  for (const bad of BARE) {
    const cfg = make();
    const res = cfg.set(bad);
    assert.equal(res.ok, false, 'set(' + JSON.stringify(bad) + ') must refuse');
    assert.equal(res.reason, 'bare_root_refused');
    const after = cfg.get();
    assert.equal(after.configured, false, 'the store stays unset after ' + JSON.stringify(bad));
    assert.equal(after.root, null);
  }
});

test('a bare root with trailing spaces is refused too', () => {
  const cfg = make();
  const res = cfg.set('  /  ');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bare_root_refused');
});

test('real folder paths still store exactly as before', () => {
  const cfg = make();
  for (const good of ['/tmp/companiondesk-exports', 'C:\\Users\\ninad\\CompanionDesk output', '/Users/ninad/Documents']) {
    const res = cfg.set(good);
    assert.equal(res.ok, true, 'set(' + JSON.stringify(good) + ') must still store');
    assert.equal(res.root, good.trim());
  }
});
