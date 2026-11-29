'use strict';

// Lane 68ax (interview Q2): the memory dashboard's pause/clear control
// shaping. Pure view-model only; the wiring in renderer/about.js consumes it.

const test = require('node:test');
const assert = require('node:assert');
const { shapePauseControl } = require('../src/memory-view');

test('capture on offers the Pause action', () => {
  const r = shapePauseControl({ ok: true, paused: false, reason: null, since: null });
  assert.equal(r.ok, true);
  assert.equal(r.line, 'memory capture: on');
  assert.equal(r.action, 'pause');
});

test('capture on with an unreadable pause state still fails open but says so', () => {
  const r = shapePauseControl({ ok: false, paused: false, reason: null, since: null, error: 'malformed_state' });
  assert.equal(r.ok, true);
  assert.equal(r.line, 'memory capture: on (pause state unreadable)');
  assert.equal(r.action, 'pause');
});

test('paused reports the since stamp and reason, and offers Resume', () => {
  const r = shapePauseControl({ ok: true, paused: true, reason: 'exam week', since: '2026-11-29T23:10+05:30' });
  assert.equal(r.ok, true);
  assert.equal(r.action, 'resume');
  assert.ok(r.line.startsWith('memory capture: paused since 2026-11-29T23:10+05:30 (exam week)'));
});

test('paused with no reason or since is a bare line', () => {
  const r = shapePauseControl({ ok: true, paused: true, reason: null, since: null });
  assert.equal(r.line, 'memory capture: paused');
  assert.equal(r.action, 'resume');
});

test('malformed input is refused, never guessed into a state', () => {
  assert.equal(shapePauseControl(null).ok, false);
  assert.equal(shapePauseControl('paused').ok, false);
  assert.equal(shapePauseControl({ paused: 'yes' }).ok, false);
  assert.equal(shapePauseControl([1]).ok, false);
});

test('an overlong reason is clipped, not dropped or passed through raw', () => {
  const r = shapePauseControl({ paused: true, reason: 'x'.repeat(500), since: null });
  assert.ok(r.line.includes('(' + 'x'.repeat(200)));
  assert.ok(!r.line.includes('x'.repeat(201)));
});
