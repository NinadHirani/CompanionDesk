'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { formatStepOutput, MAX_TEXT } = require('../src/run-output');
const { lazyExecutor } = require('../src/planner-executors');

test('calendar rows become readable lines', () => {
  const r = formatStepOutput({ tool: 'calendar_upcoming', ok: true, summary: null, data: { rows: [
    { title: 'Standup', date: '2026-12-12', time: '09:00', allDay: false },
    { title: 'Holiday', date: '2026-12-25', time: null, allDay: true },
  ], truncated: true } });
  assert.equal(r.text, '2026-12-12 09:00  Standup\n2026-12-25 all day  Holiday\n(more events were left out)');
  assert.equal(formatStepOutput({ tool: 'calendar_upcoming', ok: true, data: { rows: [] } }).text, 'No upcoming events in that range.');
  assert.equal(formatStepOutput({ tool: 'calendar_upcoming', ok: true, data: null }).text, 'No upcoming events in that range.');
});

test('failed steps say so and never dump data', () => {
  const r = formatStepOutput({ tool: 'x', ok: false, summary: 'approval_required', data: { secret: 1 } });
  assert.equal(r.text, 'This step did not finish: approval_required');
  assert.equal(formatStepOutput({ tool: 'x', ok: false, summary: null }).text, 'This step did not finish.');
});

test('generic tools show summary and data as text', () => {
  assert.equal(formatStepOutput({ tool: 'schedule_create', ok: true, summary: 'Reminder created', data: null }).text, 'Reminder created');
  const g = formatStepOutput({ tool: 'mail_list', ok: true, summary: '2 messages', data: { items: ['a', 'b'] } });
  assert.match(g.text, /^2 messages\n\{/);
  assert.match(g.text, /"items"/);
  assert.equal(formatStepOutput({ tool: 'x', ok: true, summary: null, data: null }).text, 'Done.');
});

test('text is bounded, control characters removed, junk input safe', () => {
  const big = formatStepOutput({ tool: 'x', ok: true, summary: 's', data: { blob: 'y'.repeat(9000) } });
  assert.ok(big.text.length <= MAX_TEXT);
  assert.equal(big.truncated, true);
  const ctl = formatStepOutput({ tool: 'calendar_upcoming', ok: true, data: { rows: [{ title: 'a\u0000b\u001bc', date: '2026-01-01', time: '10:00' }] } });
  assert.equal(/[\u0000-\u0008\u001b]/.test(ctl.text), false);
  for (const bad of [null, undefined, 5, 'x', []]) assert.deepEqual(formatStepOutput(bad), { text: '', truncated: false });
  const rows = Array.from({ length: 500 }, (_, i) => ({ title: 't' + i, date: '2026-01-01', time: '10:00' }));
  assert.ok(formatStepOutput({ tool: 'calendar_upcoming', ok: true, data: { rows } }).text.length <= MAX_TEXT);
});

test('lazyExecutor resolves the live instance and fails closed', () => {
  let tool = null;
  const exec = lazyExecutor(() => tool);
  assert.throws(() => exec(), /executor_unavailable/);
  tool = { execute: (a) => ({ ok: true, got: a }) };
  assert.deepEqual(exec()({ x: 1 }), { ok: true, got: { x: 1 } });
  const old = tool;
  tool = { execute: () => ({ ok: true, which: 'new' }) };
  assert.equal(exec()({}).which, 'new');
  assert.notEqual(old, tool);
  tool = {};
  assert.throws(() => exec(), /executor_unavailable/);
  assert.throws(() => lazyExecutor(5), TypeError);
});
