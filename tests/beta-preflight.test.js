'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { assess, probeRuntime, LOOPBACK } = require('../scripts/beta-preflight');

const gib = 1024 ** 3;
const baseline = {
  platform: 'darwin', arch: 'arm64', totalRamBytes: 8 * gib, homeVolumeFreeBytes: 10 * gib,
  customOllamaUrl: false, customModelLocation: false,
  runtime: { running: true, models: ['llama3.2:latest'] },
};

test('supported Mac and installed model only qualify for smoke testing', () => {
  const result = assess(baseline);
  assert.equal(result.readyForSmoke, true);
  assert.match(result.scope, /not a device/);
});
test('missing runtime, missing model and unsupported device prevent readiness', () => {
  for (const change of [
    { runtime: null }, { runtime: { running: true, models: [] } },
    { arch: 'x64' }, { platform: 'linux' }, { totalRamBytes: 4 * gib },
    { customOllamaUrl: true }, { customModelLocation: true }, { homeVolumeFreeBytes: null },
  ]) {
    assert.equal(assess({ ...baseline, ...change }).readyForSmoke, false);
  }
});
test('missing model with insufficient free space identifies the disk gate', () => {
  const report = assess({ ...baseline, homeVolumeFreeBytes: 1000,
    runtime: { running: true, models: [] } });
  assert.equal(report.checks.find(c => c.id === 'disk').state, 'action');
});
test('custom endpoint is not contacted and raw model names are not printed', async () => {
  let called = false;
  const result = await probeRuntime({ configuredUrl: 'https://example.invalid',
    fetchImpl: async () => { called = true; throw new Error(); } });
  assert.equal(result, null);
  assert.equal(called, false);
  const report = assess({ ...baseline, runtime: { running: true, models: ['llama3.2:latest', 'private-custom-model'] } });
  assert.equal(JSON.stringify(report).includes('private-custom-model'), false);
});
test('runtime probe uses only fixed loopback GETs, rejects redirects', async () => {
  const seen = [];
  const result = await probeRuntime({ fetchImpl: async (url, options) => {
    seen.push(url);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    return { ok: true, json: async () => url.endsWith('/tags') ?
      { models: [{ name: 'llama3.2:latest' }] } : { version: 'fixture' } };
  } });
  assert.deepEqual(seen, [LOOPBACK + '/api/tags', LOOPBACK + '/api/version']);
  assert.equal(result.running, true);
});
