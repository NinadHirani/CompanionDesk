'use strict';

// Lane 68am (29 Nov 2026): context/device-awareness abstractions, spec section 3.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionContext, recommendModelClass } = require('../src/companion-context');
const { createCompanionConfig } = require('../src/companion-config');

function ctx(overrides, providers) {
  return createCompanionContext({ config: createCompanionConfig(overrides || undefined), providers });
}

const deviceProvider = { device: () => ({ ramGB: 8, platform: 'darwin' }) };

test('device awareness is permitted by default; everything optional is permission-gated', () => {
  const c = ctx(null, deviceProvider);
  const d = c.device();
  assert.equal(d.available, true);
  assert.equal(d.permission, 'awareness.device');
  for (const area of ['apps', 'windows', 'screen', 'activity', 'resources']) {
    const r = c[area]();
    assert.equal(r.available, false, area);
    assert.equal(r.reason, 'permission_off');
    assert.ok(r.permission.startsWith('awareness.'), area);   // names the flag, never silent
  }
});

test('enabled optional areas need a provider; missing provider fails visibly', () => {
  const noProvider = ctx({ awareness: { app: true, screen: true } });
  assert.equal(noProvider.apps().reason, 'provider_missing');
  assert.equal(noProvider.screen().reason, 'provider_missing');
  const withProvider = ctx(
    { awareness: { app: true, exclusions: ['1Password'] } },
    { apps: () => [{ name: 'Finder' }, { name: '1Password' }] }
  );
  const r = withProvider.apps();
  assert.equal(r.available, true);
  assert.deepEqual(r.data.map((x) => x.name), ['Finder']);
  assert.deepEqual(r.excluded, ['1Password']);                // sensitive app filtered
});

test('exclusions are case-insensitive and cover windows too', () => {
  const c = ctx(
    { awareness: { app: true, exclusions: ['1password', 'banking'] } },
    {
      apps: () => [{ name: 'Mail' }, { name: '1PASSWORD' }],
      windows: () => [{ title: 'Chase Banking - Statement' }, { title: 'Notes' }],
    }
  );
  assert.deepEqual(c.apps().data.map((x) => x.name), ['Mail']);
  assert.deepEqual(c.windows().data.map((x) => x.title), ['Notes']);
});

test('hardware-aware recommendation is local-first; cloud only when configured', () => {
  const small = ctx({}, { device: () => ({ ramGB: 8 }) });
  assert.equal(small.recommendModelClass().modelClass, 'local-small');
  const mid = ctx({}, { device: () => ({ ramGB: 16 }) });
  assert.equal(mid.recommendModelClass().modelClass, 'local-medium');
  const bigNoCloud = ctx({}, { device: () => ({ ramGB: 64 }) });
  assert.equal(bigNoCloud.recommendModelClass().modelClass, 'local-medium');   // stays local
  assert.equal(bigNoCloud.recommendModelClass().cloudAllowed, false);
  const bigCloud = ctx({ awareness: { cloudFallback: true } }, { device: () => ({ ramGB: 64 }) });
  assert.equal(bigCloud.recommendModelClass().cloudAllowed, true);
  assert.equal(recommendModelClass(8, false).modelClass, 'local-small');
});
