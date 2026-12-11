'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createPlannerSurface } = require('../src/planner-surface');

const okPlanner = (extra) => ({ propose: async () => ({ ok: true, proposal: Object.assign({ kind: 'plan', executable: false, steps: [] }, extra || {}) }) });
const call = (s, p) => s.handlers['planner:propose'](p);

test('exposes exactly one channel', () => {
  assert.deepEqual(Object.keys(createPlannerSurface({ planner: okPlanner() }).handlers), ['planner:propose']);
});

test('valid request returns a JSON-safe, non-executable proposal', async () => {
  const s = createPlannerSurface({ planner: okPlanner({ fn: () => 1, steps: [{ id: 's1' }] }) });
  const r = await call(s, { request: 'hello' });
  assert.equal(r.ok, true);
  assert.equal(r.proposal.executable, false);
  assert.equal('fn' in r.proposal, false);
});

test('payload must be a plain object with exactly one string field named request', async () => {
  const s = createPlannerSurface({ planner: okPlanner() });
  for (const bad of [undefined, null, 'hi', 5, [], {}, { request: 5 }, { request: 'a', extra: 1 }, { Request: 'a' }, Object.create({ request: 'a' }), new Map()]) {
    assert.deepEqual(await call(s, bad), { ok: false, reason: 'invalid_payload' });
  }
});

test('missing planner fails closed', async () => {
  assert.deepEqual(await call(createPlannerSurface({}), { request: 'a' }), { ok: false, reason: 'planner_unavailable' });
  assert.deepEqual(await call(createPlannerSurface({ planner: {} }), { request: 'a' }), { ok: false, reason: 'planner_unavailable' });
});

test('planner refusals pass through as typed reasons only', async () => {
  const s = createPlannerSurface({ planner: { propose: async () => ({ ok: false, reason: 'unknown_tool', step: 2, errors: ['secret'] }) } });
  assert.deepEqual(await call(s, { request: 'a' }), { ok: false, reason: 'unknown_tool' });
  const s2 = createPlannerSurface({ planner: { propose: async () => ({ ok: false }) } });
  assert.deepEqual(await call(s2, { request: 'a' }), { ok: false, reason: 'planner_failed' });
});

test('a throwing planner never leaks error text', async () => {
  const s = createPlannerSurface({ planner: { propose: async () => { throw new Error('token=SECRET'); } } });
  const r = await call(s, { request: 'a' });
  assert.deepEqual(r, { ok: false, reason: 'planner_failed' });
});

test('only one proposal in flight; the next call is busy, then it recovers', async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const s = createPlannerSurface({ planner: { propose: async () => { await gate; return { ok: true, proposal: { kind: 'plan', executable: false, steps: [] } }; } } });
  const first = call(s, { request: 'a' });
  assert.deepEqual(await call(s, { request: 'b' }), { ok: false, reason: 'busy' });
  release();
  assert.equal((await first).ok, true);
  assert.equal((await call(s, { request: 'c' })).ok, true);
});

test('a stuck planner times out and frees the surface', async () => {
  const timers = [];
  const s = createPlannerSurface({
    planner: { propose: () => new Promise(() => {}) },
    setTimer: (fn) => { timers.push(fn); return timers.length; },
    clearTimer: () => {},
  });
  const pending = call(s, { request: 'a' });
  await new Promise((r) => setImmediate(r));
  timers[0]();
  assert.deepEqual(await pending, { ok: false, reason: 'timeout' });
  const s2 = createPlannerSurface({ planner: okPlanner() });
  assert.equal((await call(s2, { request: 'a' })).ok, true);
});

test('the surface cannot reach the run machinery', () => {
  const src = fs.readFileSync(require.resolve('../src/planner-surface'), 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const w of ['orchestrator', 'approvals', 'persistence', 'requestRun', 'run-driver', 'emergencyStop', "require('fs')", 'fetch(']) assert.equal(code.includes(w), false, w);
});

// ---- Integration with the REAL tool definitions and the real main.js ----
const vm = require('node:vm');
const path = require('node:path');

test('real tool definitions plan correctly through the proposal planner', async () => {
  const { createRegistry } = require('../src/tool-registry');
  const { createPlanner } = require('../src/agent-planner');
  const { CALENDAR_UPCOMING_DEF } = require('../src/agent-tool-calendar');
  const { SCHEDULING_TOOL_DEFINITION } = require('../src/agent-tool-scheduling');
  const { FILE_ACCESS_TOOL_DEFINITION } = require('../src/agent-tool-file-access');
  const { FILE_OUTPUT_TOOL_DEFINITION } = require('../src/agent-tool-file-output');
  const { CONNECTORS_TOOL_DEFINITION } = require('../src/agent-tool-connectors');
  const reg = createRegistry();
  for (const d of [SCHEDULING_TOOL_DEFINITION, FILE_ACCESS_TOOL_DEFINITION, CONNECTORS_TOOL_DEFINITION, FILE_OUTPUT_TOOL_DEFINITION, CALENDAR_UPCOMING_DEF]) {
    assert.equal(reg.define(d).ok, true, d.name);
  }
  const planner = createPlanner({
    registry: reg,
    model: async ({ system }) => {
      assert.match(system, new RegExp(CALENDAR_UPCOMING_DEF.name));
      return JSON.stringify({ summary: 'look ahead', steps: [{ tool: CALENDAR_UPCOMING_DEF.name, args: {}, why: 'read the calendar' }], clarify: null });
    },
  });
  const r = await planner.propose('what is on my calendar');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.proposal.executable, false);
});

test('main.js compiles and registers planner:propose exactly once', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script('(function (exports, require, module, __filename, __dirname) {' + src + '\n})', { filename: 'main.js' }));
  assert.equal(src.split("ipcMain.handle('planner:propose'").length - 1, 1);
});
