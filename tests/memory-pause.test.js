'use strict';

// Lane 67ak (interview Q2): the pure pause-state contract for the memory
// dashboard. The pause is a CAPTURE control, not memory content and never
// a sensitive-storage format: one small record answers whether automatic
// memory capture is paused, why, and since when. Absence of state is the
// pre-lane default (capture on, no error); a malformed record fails closed
// to capture-on with an explicit error, so a corrupt file can never
// silently pin the pause and never silently hides it either (the wiring
// surfaces the error). Pure data only: no fs, no IPC, no DOM.

const test = require('node:test');
const assert = require('node:assert');
const pm = require('../src/memory-pause');

test('make/parse round-trip: a paused record keeps reason and since', () => {
  const r = pm.makeMemoryPauseState({ paused: true, reason: 'travelling', since: '2026-11-29T06:00:00.000Z' });
  assert.equal(r.ok, true);
  const p = pm.parseMemoryPauseState(r.state);
  assert.equal(p.ok, true);
  assert.equal(p.paused, true);
  assert.equal(p.reason, 'travelling');
  assert.equal(p.since, '2026-11-29T06:00:00.000Z');
});

test('parse: absence of state is the pre-lane default (capture on, no error)', () => {
  const p = pm.parseMemoryPauseState(null);
  assert.equal(p.ok, true);
  assert.equal(p.paused, false);
  assert.equal(p.reason, null);
  assert.equal(p.since, null);
});

test('parse fails closed on malformed shapes, never a guess', () => {
  for (const bad of [42, 'paused', [], { paused: 'yes' }, { paused: true, reason: 7 }]) {
    const p = pm.parseMemoryPauseState(bad);
    assert.equal(p.ok, false, JSON.stringify(bad));
    assert.equal(p.paused, false, 'malformed never counts as paused');
    assert.equal(p.error, 'malformed_state');
  }
});

test('a resume clears reason and since; a long reason is clipped to 200', () => {
  const r = pm.makeMemoryPauseState({ paused: false, reason: 'stale', since: '2026-11-29T06:00:00.000Z' });
  assert.equal(r.ok, true);
  assert.equal(r.state.reason, null);
  assert.equal(r.state.since, null);
  const long = pm.makeMemoryPauseState({ paused: true, reason: 'x'.repeat(250) });
  assert.equal(long.ok, true);
  assert.equal(long.state.reason.length, 200);
});
