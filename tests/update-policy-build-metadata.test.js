'use strict';

// Offline regression, lane 67ar (29 Nov 2026, standing authorization): the
// version parser's own contract says it "must accept exactly what semver
// accepts", but it rejected semver-VALID build metadata ('1.2.3+build.1').
// electron-updater validates feed versions with the semver package, which
// accepts build metadata, so a feed carrying 'x.y.z+build' would parse as
// null here: compareVersions returns null and the update is silently never
// offered. Semver rules for build metadata: identifiers are non-empty
// alphanumerics/hyphen (leading zeros ALLOWED, unlike prerelease numerics),
// and build metadata is ignored for precedence entirely.
// Test-only until each assertion fails: pure module, no Electron, no network.

const test = require('node:test');
const assert = require('node:assert');
const policy = require('../src/update-policy.js');

test('red: a semver version with build metadata parses like the semver package', () => {
  assert.deepEqual(policy.parseVersion('1.2.3+build.1'), { major: 1, minor: 2, patch: 3, pre: [] });
  assert.deepEqual(policy.parseVersion('2.0.0-rc.1+build.5'), { major: 2, minor: 0, patch: 0, pre: ['rc', '1'] });
  // Build identifiers allow leading zeros (unlike numeric prerelease ids)
  assert.deepEqual(policy.parseVersion('1.2.3+007'), { major: 1, minor: 2, patch: 3, pre: [] });
});

test('red: build metadata is ignored for precedence, exactly like semver', () => {
  assert.equal(policy.compareVersions('1.2.3+build.1', '1.2.3'), 0, 'build metadata must not change precedence');
  assert.equal(policy.compareVersions('2.0.0-rc.1+build.5', '2.0.0-rc.1'), 0);
  assert.equal(policy.compareVersions('1.2.3', '1.2.4+build.7'), -1);
  assert.equal(policy.isNewerVersion('1.2.3', '1.2.4+build.7'), true, 'a real newer version with build metadata must be offered');
  assert.equal(policy.isNewerVersion('1.2.3+build.1', '1.2.3+build.2'), false, 'build-only differences are not an update');
  assert.equal(policy.isNewerVersion('1.2.3+build.9', '1.2.3'), false);
});

test('build metadata that semver rejects stays rejected', () => {
  assert.equal(policy.parseVersion('1.2.3+'), null, 'empty build metadata is invalid semver');
  assert.equal(policy.parseVersion('1.2.3+build..1'), null, 'an empty build identifier is invalid semver');
  assert.equal(policy.parseVersion('1.2.3+bu!ld'), null, 'build identifiers are alphanumerics and hyphen only');
  // The parser's standing contract trims the input, so surrounding
  // whitespace is not part of the version and a trimmed build metadata
  // version parses (mirrors how batch 58 treats '1.02.3 ').
  assert.deepEqual(policy.parseVersion('1.2.3+build.1 '), { major: 1, minor: 2, patch: 3, pre: [] });
});

test('the batch 58 rejections are untouched', () => {
  assert.equal(policy.parseVersion('1.02.3'), null);
  assert.equal(policy.parseVersion('1.0.0-alpha.01'), null);
  assert.equal(policy.parseVersion('1.0.0-alpha.'), null);
});
