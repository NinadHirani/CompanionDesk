'use strict';

// Lane 68ao (29 Nov 2026): screen-awareness architecture, spec section 8.

const test = require('node:test');
const assert = require('node:assert');
const { createScreenPolicy } = require('../src/companion-screen-policy');

const BASE = Date.parse('2026-11-29T23:00:00+05:30');
const engine = { capture: () => ({ ok: true, bytes: '<png bytes>' }) };

test('disabled by default; capture refused and nothing is recorded', () => {
  let now = BASE;
  const p = createScreenPolicy({ config: {}, captureEngine: engine, now: () => now });
  assert.equal(p.capture('screenshot').ok, false);
  assert.equal(p.capture('screenshot').reason, 'screen_disabled');
  assert.equal(p.status().state, 'disabled');
  assert.equal(p.status().entries.length, 0);
});

test('enabled: every capture requires the visible indicator; exclusions guard sensitive apps', () => {
  let now = BASE;
  const p = createScreenPolicy({
    config: { enabled: true, exclusions: ['1Password'] },
    captureEngine: engine,
    now: () => now,
  });
  const r = p.capture({ target: 'desktop', app: 'Finder' });
  assert.equal(r.ok, true);
  assert.equal(r.indicatorRequired, true);       // the renderer MUST show the indicator
  assert.equal(p.status().indicatorVisible, true);
  assert.throws(() => p.capture({ target: 'vault', app: '1Password' }), /excluded/);
  assert.equal(p.status().entries.length, 1);    // excluded capture never happened
  assert.equal(p.status().entries[0].bytes, undefined);   // no image bytes stored, metadata only
});

test('pause is immediate and blocks capture; resume restores; stop is terminal', () => {
  let now = BASE;
  const p = createScreenPolicy({ config: { enabled: true }, captureEngine: engine, now: () => now });
  p.pause();
  assert.equal(p.capture({ target: 'x' }).ok, false);
  assert.equal(p.status().state, 'paused');
  p.resume();
  assert.equal(p.capture({ target: 'x' }).ok, true);
  p.stop();
  assert.equal(p.status().state, 'stopped');
  assert.equal(p.capture({ target: 'x' }).ok, false);
});

test('retention: old entries expire against the injected clock; recent ones stay', () => {
  let now = BASE;
  const p = createScreenPolicy({ config: { enabled: true, retentionSeconds: 60 }, captureEngine: engine, now: () => now });
  p.capture({ target: 'a' });
  now = BASE + 30 * 1000;
  p.capture({ target: 'b' });
  now = BASE + 61 * 1000;
  const purged = p.sweepRetention();
  assert.equal(purged, 1);                        // 'a' expired at the 60s window
  assert.equal(p.status().entries.length, 1);
  assert.equal(p.status().entries[0].target, 'b');
});
