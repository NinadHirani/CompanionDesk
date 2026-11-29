'use strict';

// Lane 68ap (29 Nov 2026): floating shell state machine, spec sections 2 + 10.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionShell } = require('../src/companion-shell');

function fakeStore() {
  const data = new Map();
  return {
    get: (k) => data.get(k),
    set: (k, v) => data.set(k, v),
  };
}

test('the full state ring works and every transition is announced', () => {
  const seen = [];
  const s = createCompanionShell({ persist: fakeStore() });
  s.onTransition((from, to) => seen.push(`${from}>${to}`));
  assert.equal(s.state(), 'idle');
  assert.equal(s.to('listening'), true);       // wake or push-to-talk
  assert.equal(s.to('thinking'), true);        // transcript in
  assert.equal(s.to('speaking'), true);        // answer voiced
  assert.equal(s.to('idle'), true);            // done
  assert.deepEqual(seen, ['idle>listening', 'listening>thinking', 'thinking>speaking', 'speaking>idle']);
});

test('illegal transitions are refused and the state holds', () => {
  const s = createCompanionShell({ persist: fakeStore() });
  assert.equal(s.to('working'), false);        // cannot jump from idle to working
  assert.equal(s.state(), 'idle');
  s.to('listening');
  assert.equal(s.to('speaking'), false);       // must think first
  assert.equal(s.state(), 'listening');
});

test('working branch: approval gating, pause, resume, error, dismiss', () => {
  const s = createCompanionShell({ persist: fakeStore() });
  s.to('listening'); s.to('thinking'); s.to('working');
  assert.equal(s.to('awaiting_approval'), true);
  assert.equal(s.to('listening'), false);      // an approval holds the line
  assert.equal(s.to('working'), true);         // approved -> continue
  assert.equal(s.to('paused'), true);
  assert.equal(s.to('working'), true);         // resume
  assert.equal(s.to('error'), true);
  assert.equal(s.to('idle'), true);            // dismissed
});

test('appearance persists through the injected store and restores on a fresh shell', () => {
  const store = fakeStore();
  const a = createCompanionShell({ persist: store });
  a.appearance({ x: 120, y: 240, width: 320, height: 200, opacity: 0.9, alwaysOnTop: true, theme: 'midnight' });
  const b = createCompanionShell({ persist: store });
  assert.deepEqual(b.appearance(), { x: 120, y: 240, width: 320, height: 200, opacity: 0.9, alwaysOnTop: true, theme: 'midnight' });
  const partial = createCompanionShell({ persist: fakeStore() });
  assert.deepEqual(partial.appearance(), null);   // nothing stored yet: null, never invented defaults
});
