'use strict';

// Async run steps and visible results (operator core, 12 Dec 2026).
// Real registry, policy engine, orchestrator, driver, persistence and audit.

const test = require('node:test');
const assert = require('node:assert/strict');
const LocalDb = require('../src/db');
const { createRegistry } = require('../src/tool-registry');
const { createPolicyEngine } = require('../src/policy-engine');
const { createApprovalDesk } = require('../src/approval');
const { createAuditLog } = require('../src/audit');
const { createEmergencyStop } = require('../src/emergency-stop');
const { createNotificationDesk } = require('../src/agent-notifications');
const { createReminderBook } = require('../src/agent-reminders');
const { createAgentPersistence } = require('../src/agent-persistence');
const { createOrchestrator } = require('../src/agent-orchestrator');
const { createRunDriver } = require('../src/agent-run-driver');
const { createAwaitStep } = require('../src/async-step-guard');

const NOW = 1_800_000_000_000;
const READ = { name: 'web_read', description: 'async read', capability: 'read_only', schema: { properties: { q: { type: 'string', maxLength: 40 } } } };
const SEND = { name: 'mail_send', description: 'async send', capability: 'sensitive', schema: { properties: { to: { type: 'string', required: true, maxLength: 60 } } } };

async function world(opts) {
  opts = opts || {};
  const state = { bytes: null };
  const db = await LocalDb.open({ storage: { load: async () => state.bytes, save: async (b) => { state.bytes = b; } } });
  const clock = () => NOW;
  const registry = createRegistry();
  for (const d of [READ, SEND]) assert.equal(registry.define(d).ok, true);
  const audit = createAuditLog({ clock });
  const approvals = createApprovalDesk({ clock });
  const stop = createEmergencyStop();
  const engine = createPolicyEngine({ registry, approvals, emergencyStop: stop, clock });
  const notifications = createNotificationDesk({ clock });
  const reminders = createReminderBook({ clock });
  const p = createAgentPersistence({ db, clock, registry, audit, approvals, engine, emergencyStop: stop, notifications, reminders });
  assert.equal(p.load().ok, true);
  const orch = createOrchestrator({ engine, approvals, emergencyStop: stop, audit: opts.audit || p.durableAudit(), clock });
  const driver = createRunDriver({ orchestrator: orch, persistence: p, notifications, registry, clock, randomHex: () => 'abc123', awaitStep: opts.awaitStep });
  assert.equal(engine.grantTool({ tool: 'web_read' }).ok, true);
  assert.equal(engine.grantTool({ tool: 'mail_send' }).ok, true);
  return { registry, audit, approvals, stop, engine, notifications, p, orch, driver };
}
const step = (id, run, extra) => Object.assign({ id, tool: 'web_read', args: {}, run }, extra || {});
const actions = (w) => w.audit.read({}).map((e) => e.action);

test('sync steps behave exactly as before and now keep their data in memory', async () => {
  const w = await world();
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [step('a', () => ({ ok: true, summary: 'fine', rows: [{ t: 1 }], count: 1 }))] });
  assert.equal(r.ok, true);
  assert.equal(r.state, 'completed');
  assert.equal('completion' in r, false);
  const res = w.driver.results(r.runId);
  assert.deepEqual(res, [{ stepId: 'a', tool: 'web_read', ok: true, summary: 'fine', data: { rows: [{ t: 1 }], count: 1 } }]);
});

test('an async step parks in_flight, completes, and its data is visible', async () => {
  const w = await world();
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [step('a', async () => ({ ok: true, summary: 'got it', items: ['x', 'y'] }))] });
  assert.equal(r.ok, true);
  assert.equal(r.state, 'in_flight');
  assert.equal(typeof r.completion.then, 'function');
  const done = await r.completion;
  assert.equal(done.state, 'completed');
  assert.equal(done.ledgerFinished, true);
  assert.equal(w.p.listRuns()[0].status, 'succeeded');
  assert.deepEqual(w.driver.results(r.runId)[0].data, { items: ['x', 'y'] });
  assert.ok(actions(w).includes('run.step_succeeded'));
  assert.equal(JSON.stringify(w.audit.read({})).includes('items'), false, 'rich data never enters the audit log');
});

test('a mixed plan keeps driving after an async step', async () => {
  const w = await world();
  const order = [];
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [
    step('a', () => { order.push('a'); return { ok: true }; }),
    step('b', async () => { order.push('b'); return { ok: true, n: 2 }; }),
    step('c', () => { order.push('c'); return { ok: true }; }),
  ] });
  assert.equal(r.state, 'in_flight');
  assert.deepEqual(order, ['a', 'b']);
  const done = await r.completion;
  assert.equal(done.state, 'completed');
  assert.deepEqual(order, ['a', 'b', 'c']);
});

test('a rejected async step aborts the run and says so in the audit', async () => {
  const w = await world();
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [step('a', async () => { throw new Error('token=SECRET boom'); })] });
  const done = await r.completion;
  assert.equal(done.state, 'aborted');
  assert.equal(w.p.listRuns()[0].status, 'aborted');
  assert.ok(actions(w).includes('run.step_failed'));
  assert.equal(JSON.stringify(w.audit.read({})).includes('SECRET'), false);
});

test('an async step that reports failure aborts, and retries run again when allowed', async () => {
  const w = await world();
  let calls = 0;
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [step('a', async () => { calls++; return calls < 2 ? { ok: false, summary: 'flaky' } : { ok: true }; }, { retries: 1 })] });
  const done = await r.completion;
  assert.equal(calls, 2);
  assert.equal(done.state, 'completed');
});

test('a hung async step times out; the late result is refused, not applied', async () => {
  const timers = [];
  const awaitStep = createAwaitStep({ timeoutMs: 1000, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {} });
  const w = await world({ awaitStep });
  let late;
  const pending = new Promise((resolve) => { late = resolve; });
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [step('a', () => pending)] });
  assert.equal(r.state, 'in_flight');
  timers[0]();
  const done = await r.completion;
  assert.equal(done.state, 'aborted');
  late({ ok: true, summary: 'too late' });
  await new Promise((res) => setImmediate(res));
  assert.equal(w.p.listRuns()[0].status, 'aborted');
  assert.equal(w.orch.settle(r.runId, { value: { ok: true } }).reason, 'not_in_flight');
  assert.equal(actions(w).filter((a) => a === 'run.step_succeeded').length, 0);
});

test('settle refuses unknown runs, runs not in flight, and double settles', async () => {
  const w = await world();
  assert.equal(w.orch.settle('nope', {}).reason, 'run_unknown');
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [step('a', () => ({ ok: true }))] });
  assert.equal(w.orch.settle(r.runId, {}).reason, 'not_in_flight');
  const r2 = (await world());
  let go;
  const gate = new Promise((res) => { go = res; });
  const run = r2.driver.run({ goal: 'g', kind: 'user', plan: [step('a', () => gate)] });
  go({ ok: true });
  await run.completion;
  assert.equal(r2.orch.settle(run.runId, { value: { ok: true } }).reason, 'not_in_flight');
});

test('the emergency stop still pauses the NEXT step after an async one', async () => {
  const w = await world();
  let ranSecond = 0;
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [
    step('a', async () => { w.stop.activate('stop now', { by: 'user' }); return { ok: true }; }),
    step('b', () => { ranSecond++; return { ok: true }; }),
  ] });
  const done = await r.completion;
  assert.equal(ranSecond, 0);
  assert.equal(done.state, 'paused_stop');
});

test('an approval-gated async step: parks first, runs asynchronously after the approval, data visible', async () => {
  const w = await world();
  let sent = 0;
  const args = { to: 'a@b.c' };
  const r = w.driver.run({ goal: 'send', kind: 'user', plan: [{ id: 'm', tool: 'mail_send', args, needsApproval: true, run: async () => { sent++; return { ok: true, summary: 'sent', id: 'msg-1' }; } }] });
  assert.equal(r.state, 'awaiting_approval');
  assert.equal(sent, 0);
  const approval = w.approvals.request({ tool: 'mail_send', args }).approval;
  const rr = w.driver.resume(r.runId, { approvalId: approval.id });
  assert.equal(rr.ok, true);
  assert.equal(rr.state, 'in_flight');
  const done = await rr.completion;
  assert.equal(done.state, 'completed');
  assert.equal(sent, 1);
  assert.deepEqual(w.driver.results(r.runId)[0].data, { id: 'msg-1' });
});

test('result data is bounded and must be JSON-safe', async () => {
  const w = await world();
  const circular = { ok: true }; circular.self = circular;
  const r = w.driver.run({ goal: 'g', kind: 'user', plan: [
    step('big', () => ({ ok: true, blob: 'x'.repeat(40000) })),
    step('circ', () => circular),
    step('fn', () => ({ ok: true, f: () => 1, n: 5 })),
  ] });
  assert.equal(r.state, 'completed');
  const res = w.driver.results(r.runId);
  assert.equal(res[0].data, null);
  assert.equal(res[1].data, null);
  assert.deepEqual(res[2].data, { n: 5 });
});

test('results(): invalid ids and unknown runs give null', async () => {
  const w = await world();
  assert.equal(w.driver.results('x'), null);
  assert.equal(w.driver.results(5), null);
  assert.equal(w.driver.results('run-20270101T000000000Z-abc123'), null);
});

test('timeout guard: value, rejection, deadline, and no double resolve', async () => {
  const timers = [];
  const cleared = [];
  const g = createAwaitStep({ timeoutMs: 500, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: (t) => cleared.push(t) });
  assert.deepEqual(await g(Promise.resolve(7)), { value: 7 });
  assert.equal(cleared.length, 1);
  const bad = await g(Promise.reject(new Error('x')));
  assert.equal(bad.threw.message, 'x');
  const slow = g(new Promise(() => {}));
  timers[timers.length - 1]();
  assert.equal((await slow).threw.message, 'step_timeout');
  assert.deepEqual(await g(5), { value: 5 });
});
