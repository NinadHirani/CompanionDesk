'use strict';

// Lane 68al (29 Nov 2026): task-engine exposure, spec section 11.

const test = require('node:test');
const assert = require('node:assert');
const { createTaskCards } = require('../src/companion-task-cards');

const FIXED_NOW = Date.parse('2026-11-29T22:50:00+05:30');

function base(over) {
  return Object.assign({
    id: 't1',
    goal: 'Index project files',
    status: 'running',
    progress: 40,
    currentActivity: 'reading batch 3',
    model: 'local-gemma',
    agent: 'orchestrator',
    files: ['src/a.js'],
    startedAt: '2026-11-29T22:40:00+05:30',
    requiresApproval: false,
  }, over);
}

test('card exposes every spec field including live elapsed', () => {
  const c = createTaskCards({ now: () => FIXED_NOW });
  c.register(base());
  const card = c.card('t1');
  for (const field of ['goal', 'status', 'progress', 'currentActivity', 'model', 'agent', 'files', 'startedAt', 'elapsedMs', 'errors', 'requiresApproval', 'result']) {
    assert.ok(Object.prototype.hasOwnProperty.call(card, field), field);
  }
  assert.equal(card.elapsedMs, FIXED_NOW - Date.parse('2026-11-29T22:40:00+05:30'));
  assert.throws(() => c.card('nope'), /unknown_task/);
  assert.throws(() => c.register(base({ status: 'dreaming' })), /invalid_status/);
});

test('allowed actions follow status', () => {
  const c = createTaskCards({ now: () => FIXED_NOW });
  c.register(base({ status: 'running' }));
  assert.deepEqual(c.allowedActions('t1'), ['inspect', 'pause', 'stop', 'cancel']);
  c.update('t1', { status: 'paused' });
  assert.deepEqual(c.allowedActions('t1'), ['inspect', 'continue', 'stop', 'cancel']);
  c.update('t1', { status: 'failed' });
  assert.deepEqual(c.allowedActions('t1'), ['inspect', 'continue', 'retry', 'cancel']);
  c.update('t1', { status: 'completed', result: { ok: true } });
  assert.deepEqual(c.allowedActions('t1'), ['inspect']);
  assert.equal(c.card('t1').result.ok, true);
  assert.throws(() => c.perform('t1', 'pause'), /illegal_action/);
});

test('destructive actions on approval-gated tasks wait; safe ones proceed', () => {
  const c = createTaskCards({ now: () => FIXED_NOW });
  c.register(base({ requiresApproval: true }));
  const stop = c.perform('t1', 'stop');
  assert.deepEqual(stop, { ok: false, action: 'stop', reason: 'approval_required', requiresApproval: true, nextStatus: null });
  assert.equal(c.card('t1').status, 'running');      // nothing changed
  const pause = c.perform('t1', 'pause');
  assert.deepEqual(pause, { ok: true, action: 'pause', requiresApproval: false, nextStatus: 'paused' });

  const d = createTaskCards({ now: () => FIXED_NOW });
  d.register(base({ requiresApproval: false }));
  assert.equal(d.perform('t1', 'cancel').nextStatus, 'cancelled');   // owner already cleared it
});

test('resume after restart is safe only with a checkpoint', () => {
  const c = createTaskCards({ now: () => FIXED_NOW });
  c.register(base({ status: 'pending', checkpoint: false }));
  const r = c.perform('t1', 'resume');
  assert.deepEqual(r, { ok: false, action: 'resume', reason: 'no_safe_checkpoint', requiresApproval: false, nextStatus: null });
  c.update('t1', { checkpoint: true });
  assert.equal(c.perform('t1', 'resume').nextStatus, 'running');
});
