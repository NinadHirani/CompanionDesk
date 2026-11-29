'use strict';

// Lane 67cn (29 Nov 2026, standing authorization): offline-simulation
// hardening round 2. The M7 capture simulator validates event shape with
// typeof checks, but two real gaps remain:
//   1. typeof ts === 'number' accepts NaN and Infinity, so a non-finite
//      timestamp lands in the retained audit window and silently corrupts
//      the ordering the window's "oldest dropped" contract relies on.
//   2. source and kind are unbounded strings retained forever in the
//      audit window (up to auditCap entries), while every other pure
//      store in this codebase bounds its retained input.
// It also documents a dead option: autoResetConsent was accepted in the
// defaults but never read - consent is strictly per-call, so auto-reset
// is inherent and the option never had an effect. The option is removed.
// No screen capture, no permission flow, no device API: pure policy only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const sim = require('../src/capture-simulation.js');

const MAX_LABEL_CHARS = 200;

function event(overrides) {
  return Object.assign({ ts: 1, source: 'screen', kind: 'capture', consent: true, sensitive: false }, overrides || {});
}

test('a non-finite ts is rejected instead of entering the audit window', () => {
  const s = sim.createCaptureSimulator({ enabled: true });
  assert.throws(() => s.process(event({ ts: NaN })), /finite/, 'NaN ts must be rejected');
  assert.throws(() => s.process(event({ ts: Infinity })), /finite/, 'Infinity ts must be rejected');
  assert.throws(() => s.process(event({ ts: -Infinity })), /finite/, '-Infinity ts must be rejected');
  assert.equal(s.audit().length, 0, 'no rejected event reaches the audit window');
  assert.deepEqual(s.stats(), { processed: 0, captured: 0, refused: 0 }, 'no rejected event moves a counter');
});

test('an oversized source label is rejected, not retained forever', () => {
  const s = sim.createCaptureSimulator({ enabled: true });
  assert.throws(() => s.process(event({ source: 'x'.repeat(MAX_LABEL_CHARS + 1) })), /length/, 'over-cap source must be rejected');
  assert.equal(s.audit().length, 0, 'no rejected event reaches the audit window');
});

test('an oversized kind label is rejected too', () => {
  const s = sim.createCaptureSimulator({ enabled: true });
  assert.throws(() => s.process(event({ kind: 'y'.repeat(MAX_LABEL_CHARS + 1) })), /length/, 'over-cap kind must be rejected');
  assert.equal(s.audit().length, 0, 'no rejected event reaches the audit window');
});

test('labels exactly at the cap are accepted and decisions are unchanged', () => {
  const s = sim.createCaptureSimulator({ enabled: true });
  const r = s.process(event({ source: 'x'.repeat(MAX_LABEL_CHARS), kind: 'y'.repeat(MAX_LABEL_CHARS) }));
  assert.deepEqual(r, { decision: 'captured', reason: null }, 'at-cap labels capture normally');
  assert.equal(s.audit().length, 1);
  const s2 = sim.createCaptureSimulator({ enabled: false });
  assert.deepEqual(s2.process(event({})), { decision: 'refused', reason: 'capture_disabled' }, 'the disabled default is untouched');
  const s3 = sim.createCaptureSimulator({ enabled: true });
  assert.deepEqual(s3.process(event({ consent: false, sensitive: true })), { decision: 'refused', reason: 'sensitive_consent_required' }, 'the sensitive-consent rule is untouched');
});

test('the dead autoResetConsent option is gone from the module', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'capture-simulation.js'), 'utf8');
  assert.doesNotMatch(src, /autoResetConsent/, 'consent is strictly per-call, so the never-read option must not linger in the API');
});
