'use strict';

// End to end, with the REAL registry, policy engine, orchestrator, driver,
// persistence and durable audit: request -> local-model plan (fake model)
// -> proposal -> native-dialog confirmation (fake) -> run. This is the
// operator loop, minus Electron and a real Ollama.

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
const { CALENDAR_UPCOMING_DEF, calendarUpcomingRun } = require('../src/agent-tool-calendar');
const { createPlanner } = require('../src/agent-planner');
const { createPlannerSurface } = require('../src/planner-surface');
const { createProposalRunEntry } = require('../src/proposal-run-entry');
const { formatStepOutput } = require('../src/run-output');

const NOW = 1_800_000_000_000;

async function world(extra) {
  const state = { bytes: null };
  const db = await LocalDb.open({ storage: { load: async () => state.bytes, save: async (b) => { state.bytes = b; } } });
  const clock = () => NOW;
  const registry = createRegistry();
  assert.equal(registry.define(CALENDAR_UPCOMING_DEF).ok, true);
  if (extra) for (const d of extra) assert.equal(registry.define(d).ok, true);
  const audit = createAuditLog({ clock });
  const approvals = createApprovalDesk({ clock });
  const stop = createEmergencyStop();
  const engine = createPolicyEngine({ registry, approvals, emergencyStop: stop, clock });
  const notifications = createNotificationDesk({ clock });
  const reminders = createReminderBook({ clock });
  const p = createAgentPersistence({ db, clock, registry, audit, approvals, engine, emergencyStop: stop, notifications, reminders });
  assert.equal(p.load().ok, true);
  const orch = createOrchestrator({ engine, approvals, emergencyStop: stop, audit: p.durableAudit(), clock });
  const parked = [];
  const driver = createRunDriver({ orchestrator: orch, persistence: p, notifications, registry, clock, randomHex: () => 'abc123', onAwaitingApproval: (i) => parked.push(i) });
  return { db, registry, audit, engine, stop, p, driver, parked, orch };
}

const FAKE_CAL = { upcoming: () => ({ ok: true, occurrences: [{ title: 'Standup', date: '2026-12-12', time: '09:00', allDay: false }], unsupportedCount: 0, calendars: ['work'] }) };

function loop(w, executors, modelText, confirmAnswer) {
  const prompts = [];
  const entry = createProposalRunEntry({
    driver: w.driver, audit: w.p.durableAudit(), registry: w.registry, executors,
    confirm: async (pr) => { prompts.push(pr); return confirmAnswer; },
    now: () => NOW, randomHex: () => 'deadbeef', grantTool: (a) => w.engine.grantTool(a),
  });
  const planner = createPlanner({ registry: w.registry, model: async () => modelText });
  const getStatus = (runId) => {
    const run = w.orch.getRun(runId);
    if (!run) return { ok: false, reason: 'run_unknown' };
    const results = w.driver.results(runId) || [];
    return { ok: true, status: { state: String(run.state), stepsDone: run.stepIndex, stepsTotal: run.steps.length, output: results.map((r) => ({ stepId: r.stepId, tool: r.tool, ok: r.ok === true, text: formatStepOutput(r).text })) } };
  };
  const surface = createPlannerSurface({ planner, remember: (p) => entry.remember(p), requestRun: (r) => entry.requestRun(r), getStatus });
  return { entry, surface, prompts };
}

const CAL_PLAN = JSON.stringify({ summary: 'Show my upcoming events', steps: [{ tool: 'calendar_upcoming', args: { days: 7 }, why: 'read calendar' }], clarify: null });

test('the full loop: plan, confirm, run, audit, ledger', async () => {
  const w = await world();
  const l = loop(w, { calendar_upcoming: () => calendarUpcomingRun({ service: FAKE_CAL, db: null, todayIso: '2026-12-11' }) }, CAL_PLAN, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'what is on my calendar this week' });
  assert.equal(planned.ok, true);
  assert.equal(planned.proposal.executable, false);
  assert.match(planned.proposalId, /^p-[0-9a-f]{8,32}$/);

  const res = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.match(res.runId, /^run-/);
  assert.equal(l.prompts.length, 1);
  assert.match(l.prompts[0].detail, /calendar_upcoming \[read_only, read only\]/);

  const actions = w.audit.read({}).map((e) => e.action);
  assert.ok(actions.indexOf('run.request') !== -1, 'intent entry present: ' + actions.join(','));
  const intentAt = actions.indexOf('run.request');
  const startAt = actions.findIndex((a) => /^run\./.test(a) && a !== 'run.request');
  assert.ok(intentAt < startAt, 'intent is audited BEFORE the run starts');
  const rows = w.p.listRuns();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'user');
  assert.equal(rows[0].status, 'succeeded');
  assert.equal(w.parked.length, 0);
});

test('Cancel in the dialog starts no run and writes no intent entry', async () => {
  const w = await world();
  const l = loop(w, { calendar_upcoming: () => calendarUpcomingRun({ service: FAKE_CAL, db: null, todayIso: '2026-12-11' }) }, CAL_PLAN, false);
  const planned = await l.surface.handlers['planner:propose']({ request: 'calendar' });
  const res = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.deepEqual(res, { ok: false, reason: 'not_confirmed' });
  assert.equal(w.p.listRuns().length, 0);
  assert.equal(w.audit.read({}).some((e) => e.action === 'run.request'), false);
});

test('emergency stop blocks a confirmed run: the read-only tool never executes', async () => {
  const w = await world();
  let executed = 0;
  const l = loop(w, { calendar_upcoming: () => { const run = calendarUpcomingRun({ service: FAKE_CAL, db: null, todayIso: '2026-12-11' }); return (a) => { executed++; return run(a); }; } }, CAL_PLAN, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'calendar' });
  assert.equal(planned.ok, true);
  assert.equal(w.stop.activate('test stop', { by: 'user' }).ok, true);
  const res = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.equal(executed, 0, 'no tool may execute while the emergency stop is active');
  const rows = w.p.listRuns();
  assert.ok(res.ok === false || (rows[0] && rows[0].status !== 'succeeded'), JSON.stringify({ res, rows }));
});

const PAY = { name: 'pay_invoice', description: 'Pay an invoice (sensitive fixture)', capability: 'sensitive', critical: true, schema: { properties: { amount: { type: 'integer', required: true } } } };
const PAY_PLAN = JSON.stringify({ summary: 'Pay the invoice', steps: [{ tool: 'pay_invoice', args: { amount: 5 }, why: 'pay' }], clarify: null });

test('a sensitive step never runs without approval, with or without a standing grant', async () => {
  const w = await world([PAY]);
  let ran = 0;
  const l = loop(w, { pay_invoice: () => () => { ran++; return { ok: true }; } }, PAY_PLAN, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'pay it' });
  assert.equal(planned.ok, true);
  assert.equal(planned.proposal.steps[0].needsApproval, true);
  const res = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.equal(res.ok, true);
  assert.equal(ran, 0, 'the sensitive tool must not run');
  assert.equal(w.parked.length, 1, 'the run parks and offers the native approval dialog');
  assert.match(l.prompts[0].detail, /asks again before it acts/);
  const actions = w.audit.read({}).map((e) => e.action);
  assert.ok(actions.includes('run.awaiting_approval'), actions.join(','));
});

test('with a standing grant, a sensitive step still parks for its own approval and does not run', async () => {
  const w = await world([PAY]);
  let ran = 0;
  assert.equal(w.engine.grantTool({ tool: 'pay_invoice', ttlMs: 60_000 }).ok, true);
  const l = loop(w, { pay_invoice: () => () => { ran++; return { ok: true }; } }, PAY_PLAN, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'pay it' });
  const res = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.equal(res.ok, true);
  assert.equal(ran, 0, 'no execution before the per-call approval');
  assert.equal(w.parked.length, 1, 'the run parked and offered the native approval dialog');
});

test('a hostile plan never reaches a run', async () => {
  const w = await world();
  const l = loop(w, { calendar_upcoming: () => calendarUpcomingRun({ service: FAKE_CAL, db: null, todayIso: '2026-12-11' }) },
    JSON.stringify({ summary: 'x', steps: [{ tool: 'shell_exec', args: { cmd: 'rm -rf /' }, why: 'x' }], clarify: null }), true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'do bad things' });
  assert.equal(planned.ok, false);
  assert.equal(w.p.listRuns().length, 0);
  assert.equal(l.prompts.length, 0);
});


test('the person can read what the run produced (calendar events as text)', async () => {
  const w = await world();
  const l = loop(w, { calendar_upcoming: () => calendarUpcomingRun({ service: FAKE_CAL, db: null, todayIso: '2026-12-11' }) }, CAL_PLAN, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'what is on my calendar' });
  const started = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  const st = await l.surface.handlers['planner:status']({ runId: started.runId });
  assert.equal(st.ok, true);
  assert.equal(st.status.state, 'completed');
  assert.equal(st.status.stepsDone, 1);
  assert.equal(st.status.output[0].text, '2026-12-12 09:00  Standup');
  // Step arguments and approval details never travel through status.
  assert.equal(JSON.stringify(st).includes('days'), false);
});

const ASYNC_READ = { name: 'web_read', description: 'Read a web page (async fixture)', capability: 'read_only', schema: { properties: { q: { type: 'string', maxLength: 40 } } } };

test('an async tool runs through the same loop and its output appears', async () => {
  const w = await world([ASYNC_READ]);
  const plan = JSON.stringify({ summary: 'Look it up', steps: [{ tool: 'web_read', args: { q: 'weather' }, why: 'look up' }], clarify: null });
  const l = loop(w, { web_read: () => async (a) => ({ ok: true, summary: 'read', answer: 'Sunny ' + a.q }) }, plan, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'weather' });
  const started = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.equal(started.ok, true);
  let st;
  for (let i = 0; i < 50; i++) {
    st = await l.surface.handlers['planner:status']({ runId: started.runId });
    if (st.status.state === 'completed') break;
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(st.status.state, 'completed');
  assert.match(st.status.output[0].text, /Sunny weather/);
  assert.equal(w.p.listRuns()[0].status, 'succeeded');
});

test('the north-star read: "summarize my unread email" plans, confirms, runs and shows a digest', async () => {
  const { MAIL_DIGEST_DEF, createMailDigestTool } = require('../src/agent-tool-mail-digest');
  const w = await world([MAIL_DIGEST_DEF]);
  const engine = {
    run: async (id, action, params) => {
      if (action === 'search_messages') return { ok: true, data: { messages: [{ id: 'm1' }, { id: 'm2' }] } };
      return { ok: true, data: { snippet: 'Can we move it?', payload: { headers: [{ name: 'From', value: 'Ana <a@x.io>' }, { name: 'Subject', value: 'Standup ' + params.id }, { name: 'Date', value: 'today' }] } } };
    },
  };
  const tool = createMailDigestTool({ engine, summarize: async () => 'Ana wants to move the standup.' });
  const plan = JSON.stringify({ summary: 'Digest of unread mail', steps: [{ tool: 'mail_digest', args: { max: 2 }, why: 'read mail' }], clarify: null });
  const l = loop(w, { mail_digest: () => (a) => tool.execute(a) }, plan, true);
  const planned = await l.surface.handlers['planner:propose']({ request: 'summarize my unread email' });
  assert.equal(planned.ok, true, JSON.stringify(planned));
  assert.equal(planned.proposal.steps[0].needsApproval, false);
  const started = await l.surface.handlers['planner:requestRun']({ proposalId: planned.proposalId });
  assert.equal(started.ok, true);
  let st;
  for (let i = 0; i < 100; i++) {
    st = await l.surface.handlers['planner:status']({ runId: started.runId });
    if (st.status.state === 'completed') break;
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(st.status.state, 'completed');
  assert.equal(st.status.output[0].text, 'Ana wants to move the standup.');
  assert.equal(w.p.listRuns()[0].status, 'succeeded');
  assert.equal(JSON.stringify(w.audit.read({})).includes('standup'), false, 'mail content never enters the audit log');
});
