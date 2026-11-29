'use strict';

// Lane 68ai (29 Nov 2026): persistent companion state, spec sections 2 + 10.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionState, STATES } = require('../src/companion-state');

function clock() {
  let t = 0;
  return () => `t${++t}`;
}

test('starts idle; illegal transitions are refused; legal path records history', () => {
  const s = createCompanionState({ now: clock() });
  assert.equal(s.get(), 'idle');
  assert.deepEqual(s.states().sort(), STATES.slice().sort());
  assert.throws(() => s.transition('speaking'), /illegal_transition/);  // idle -> speaking refused
  assert.throws(() => s.transition('dancing'), /unknown state/);
  s.transition('working', 'starting scan');
  s.transition('awaiting_approval', 'needs owner yes');
  s.transition('working', 'approved');
  s.transition('paused');
  s.transition('idle');
  const h = s.history();
  assert.equal(h.length, 5);
  assert.deepEqual(h.map((x) => x.to), ['working', 'awaiting_approval', 'working', 'paused', 'idle']);
  assert.equal(h[0].at, 't1');
});

test('working context survives pause; recap answers what was I doing', () => {
  const s = createCompanionState({ now: clock() });
  assert.equal(s.recap().hasContext, false);
  s.transition('working');
  s.setWorkingContext({ title: 'Indexing project files', detail: 'batch 3 of 7' });
  s.transition('paused');
  const r = s.recap();
  assert.equal(r.hasContext, true);
  assert.equal(r.state, 'paused');
  assert.equal(r.workingContext.title, 'Indexing project files');
  assert.equal(r.workingContext.detail, 'batch 3 of 7');
  assert.throws(() => s.setWorkingContext({ title: '' }), /title is required/);
});

test('snapshot/restore recovers after a crash; approval stays held', () => {
  const s = createCompanionState({ now: clock() });
  s.transition('working');
  s.setWorkingContext({ title: 'Long refactor' });
  s.transition('awaiting_approval', 'delete needs yes');
  const snap = s.snapshot();
  // "Crash": rebuild from the snapshot in a fresh instance.
  const r = createCompanionState({ now: clock() });
  assert.equal(r.restore(snap), 'awaiting_approval');
  assert.equal(r.isAwaitingApproval(), true);            // never silently cleared
  assert.equal(r.recap().workingContext.title, 'Long refactor');
  assert.equal(r.history().length, 2);   // working + awaiting_approval
  assert.throws(() => r.restore({ version: 2 }), /invalid_snapshot/);
  assert.throws(() => r.restore(null), /invalid_snapshot/);
});

test('history ring stays bounded', () => {
  const s = createCompanionState({ now: clock(), limit: 3 });
  for (const to of ['working', 'idle', 'working', 'idle', 'working']) s.transition(to);
  assert.equal(s.history().length, 3);
});
