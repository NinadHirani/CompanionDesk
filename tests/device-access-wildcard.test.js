'use strict';

// Lane 67bd: the Device Access Centre's own contract (Ninad's 24 Nov
// requirement, restated in the module header) is "per-app grants with exact
// least-privilege scopes, no wildcards". The grant path validated scope
// shape only as a string with a length cap, so a wildcard scope ('*',
// 'files:*', 'mi*') passed grant() and was recorded in the grant state and
// the audit trail. authorize() still refuses an ungranted scope (and '*'
// outright), so no authorization is reachable through it, but the policy
// core must not record wildcard scopes at all. These tests fail first.

const test = require('node:test');
const assert = require('node:assert');
const da = require('../src/device-access.js');

const T = () => 1000;

test('red: grant() refuses the bare wildcard scope and stores nothing', () => {
  const c = da.createDeviceAccessCentre({ clock: T, platform: 'darwin' });
  const g = c.grant('appA', 'files_read', { scopes: ['*'], userInitiated: true });
  assert.equal(g.ok, false);
  assert.equal(g.reason, 'wildcard_scope');
  assert.equal(c.list().length, 0);
  assert.equal(c.listAudit().length, 0);
});

test('red: grant() refuses wildcard-shaped scopes, whatever the prefix or suffix', () => {
  const c = da.createDeviceAccessCentre({ clock: T, platform: 'darwin' });
  for (const bad of ['files:*', 'downloads/**', 'mi*ro', '*', '**', ' *']) {
    const g = c.grant('appA', 'files_read', { scopes: [bad], userInitiated: true });
    assert.equal(g.ok, false, bad);
    assert.equal(g.reason, 'wildcard_scope', bad);
  }
  assert.equal(c.list().length, 0);
});

test('red: a refused wildcard grant leaves a prior legitimate grant byte-identical', () => {
  const c = da.createDeviceAccessCentre({ clock: T, platform: 'darwin' });
  assert.equal(c.grant('appA', 'files_read', { scopes: ['downloads'], userInitiated: true }).ok, true);
  const before = c.list();
  const g = c.grant('appA', 'files_read', { scopes: ['downloads', 'files:*'], userInitiated: true });
  assert.equal(g.ok, false);
  assert.equal(g.reason, 'wildcard_scope');
  assert.deepEqual(c.list(), before);
});

test('authorize still refuses a wildcard scope even after the grant-side guard', () => {
  const c = da.createDeviceAccessCentre({ clock: T, platform: 'darwin' });
  assert.equal(c.grant('appA', 'files_read', { scopes: ['downloads'], userInitiated: true }).ok, true);
  assert.equal(c.authorize('appA', 'files_read', { scope: '*' }).allowed, false);
  assert.equal(c.authorize('appA', 'files_read', { scope: 'downloads/*' }).allowed, false);
});
