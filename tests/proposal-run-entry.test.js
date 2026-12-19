'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRegistry } = require('../src/tool-registry');
const { createProposalRunEntry, createRunnableRegistryView, buildPlanConfirmPrompt, SOURCE } = require('../src/proposal-run-entry');

const T0 = 1_800_000_000_000;
function registry() {
  const r = createRegistry();
  r.define({ name: 'cal_read', description: 'Read events', capability: 'read_only', schema: { properties: { days: { type: 'integer' } } } });
  r.define({ name: 'note_make', description: 'Make a note', capability: 'reversible_write', schema: { properties: { title: { type: 'string', required: true, maxLength: 60 } } } });
  r.define({ name: 'file_put', description: 'Write a file', capability: 'sensitive', schema: { properties: { path: { type: 'string', required: true, maxLength: 80 } } } });
  r.define({ name: 'wipe', description: 'forbidden', capability: 'forbidden', schema: { properties: {} } });
  return r;
}
const proposal = (steps) => ({ kind: 'plan', executable: false, provenance: 'model_proposal', summary: 'Look at my week', clarify: null, steps });
const calStep = (id, args) => ({ id, tool: 'cal_read', args: args || {}, why: 'x', capability: 'read_only', critical: false, needsApproval: false });
const noteStep = (id) => ({ id, tool: 'note_make', args: { title: 'A' }, why: 'x', capability: 'reversible_write', critical: false, needsApproval: false });
const putStep = (id) => ({ id, tool: 'file_put', args: { path: '/tmp/a' }, why: 'x', capability: 'sensitive', critical: false, needsApproval: true });

function rig(over) {
  over = over || {};
  const log = [];
  let clock = T0, n = 0;
  const deps = {
    driver: { run: (a) => { log.push('driver'); rig.lastRun = a; return ('runResult' in over) ? over.runResult : { ok: true, runId: 'run-1' }; } },
    audit: { append: (e) => { log.push('audit'); rig.lastAudit = e; if (over.auditThrows) throw new Error('x'); return ('auditResult' in over) ? over.auditResult : { ok: true }; } },
    registry: over.registry || registry(),
    executors: over.executors || { cal_read: () => () => ({ ok: true }), note_make: () => () => ({ ok: true }), file_put: () => () => ({ ok: true }) },
    confirm: over.confirm || (async (p) => { log.push('confirm'); rig.lastPrompt = p; return true; }),
    now: () => clock,
    randomHex: () => { n++; return ('0000000' + n).slice(-8).replace(/./g, (c) => 'abcdef0123456789'[(Number(c) || 0) % 16]); },
    grantTool: over.grantTool === undefined ? (a) => { log.push('grant:' + a.tool); return { ok: true }; } : over.grantTool,
    ttlMs: over.ttlMs,
    maxStored: over.maxStored,
  };
  return { entry: createProposalRunEntry(deps), log, tick: (ms) => { clock += ms; }, deps };
}

test('construction needs every dependency', () => {
  const good = rig().deps;
  for (const k of ['driver', 'audit', 'registry', 'executors', 'confirm', 'now', 'randomHex']) {
    const d = Object.assign({}, good); d[k] = null;
    assert.throws(() => createProposalRunEntry(d), Error, k);
  }
});

test('remember stores only well-formed non-executable plans', () => {
  const { entry } = rig();
  assert.equal(entry.remember(proposal([calStep('s1')])).ok, true);
  for (const bad of [null, [], {}, { kind: 'clarify', executable: false, steps: [] }, Object.assign(proposal([calStep('s1')]), { executable: true }), proposal([])]) {
    assert.equal(entry.remember(bad).reason, 'proposal_invalid');
  }
});

test('stored proposals are bounded and expire', async () => {
  const r = rig({ maxStored: 2, ttlMs: 1000 });
  const a = r.entry.remember(proposal([calStep('s1')])).proposalId;
  const b = r.entry.remember(proposal([calStep('s1')])).proposalId;
  const c = r.entry.remember(proposal([calStep('s1')])).proposalId;
  assert.deepEqual(await r.entry.requestRun({ proposalId: a }), { ok: false, reason: 'proposal_unknown' });
  r.tick(1001);
  assert.deepEqual(await r.entry.requestRun({ proposalId: b }), { ok: false, reason: 'proposal_unknown' });
  assert.deepEqual(await r.entry.requestRun({ proposalId: c }), { ok: false, reason: 'proposal_unknown' });
});

test('requestRun accepts only { proposalId } with a valid id', async () => {
  const { entry } = rig();
  for (const bad of [undefined, null, 'p-aaaaaaaa', [], {}, { proposalId: 5 }, { proposalId: 'nope' }, { proposalId: 'p-aaaaaaaa', plan: [] }, { proposalId: 'p-aaaaaaaa', steps: [] }, { id: 'p-aaaaaaaa' }]) {
    assert.equal((await entry.requestRun(bad)).reason, 'args_invalid');
  }
  assert.equal((await entry.requestRun({ proposalId: 'p-aaaaaaaa' })).reason, 'proposal_unknown');
});

test('happy path: confirm, then audit, then grant, then driver; kind user; single use', async () => {
  const r = rig();
  const id = r.entry.remember(proposal([calStep('s1', { days: 3 })])).proposalId;
  const res = await r.entry.requestRun({ proposalId: id });
  assert.deepEqual(res, { ok: true, runId: 'run-1', steps: 1 });
  assert.deepEqual(r.log, ['confirm', 'audit', 'grant:cal_read', 'driver']);
  assert.equal(rig.lastRun.kind, 'user');
  assert.equal(rig.lastRun.plan[0].tool, 'cal_read');
  assert.equal(typeof rig.lastRun.plan[0].run, 'function');
  assert.deepEqual(rig.lastRun.plan[0].args, { days: 3 });
  assert.equal(rig.lastAudit.actor, 'user');
  assert.equal(rig.lastAudit.action, 'run.request');
  assert.equal(rig.lastAudit.detail.source, SOURCE);
  assert.equal(rig.lastAudit.detail.proposal_id, id);
  assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'proposal_unknown' });
});

test('a cancelled or failed dialog runs nothing and keeps the proposal', async () => {
  for (const confirm of [async () => false, async () => { throw new Error('dialog broke'); }, async () => 'yes', async () => undefined, async () => 1]) {
    const r = rig({ confirm });
    const id = r.entry.remember(proposal([calStep('s1')])).proposalId;
    assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'not_confirmed' });
    assert.deepEqual(r.log, []);
  }
  const r2 = rig({ confirm: async () => false });
  const id2 = r2.entry.remember(proposal([calStep('s1')])).proposalId;
  await r2.entry.requestRun({ proposalId: id2 });
  assert.notEqual((await r2.entry.requestRun({ proposalId: id2 })).reason, 'proposal_unknown');
});

test('no audit entry means no run', async () => {
  for (const over of [{ auditThrows: true }, { auditResult: { ok: false } }, { auditResult: null }]) {
    const r = rig(over);
    const id = r.entry.remember(proposal([calStep('s1')])).proposalId;
    assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'intent_audit_failed' });
    assert.equal(r.log.includes('driver'), false);
  }
});

test('a failed grant means no run', async () => {
  for (const grantTool of [() => ({ ok: false }), () => { throw new Error('x'); }, () => null]) {
    const r = rig({ grantTool });
    const id = r.entry.remember(proposal([calStep('s1')])).proposalId;
    assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'grant_failed' });
    assert.equal(r.log.includes('driver'), false);
  }
});

test('grants follow the policy engine: read-only and reversible get one, sensitive never does', async () => {
  const r = rig();
  const id = r.entry.remember(proposal([calStep('s1'), noteStep('s2'), putStep('s3'), calStep('s4')])).proposalId;
  await r.entry.requestRun({ proposalId: id });
  assert.deepEqual(r.log.filter((x) => x.startsWith('grant')), ['grant:cal_read', 'grant:note_make']);
  assert.deepEqual(rig.lastRun.plan.map((p) => p.needsApproval === true), [false, false, true, false]);
});

test('needsApproval comes from the registry, never from the proposal', async () => {
  const r = rig();
  const lie = Object.assign(putStep('s1'), { needsApproval: false, capability: 'read_only' });
  const id = r.entry.remember(proposal([lie])).proposalId;
  await r.entry.requestRun({ proposalId: id });
  assert.equal(rig.lastRun.plan[0].needsApproval, true);
});

test('a tool with no executor refuses before any dialog', async () => {
  const r = rig({ executors: { cal_read: () => () => ({ ok: true }) } });
  const id = r.entry.remember(proposal([calStep('s1'), putStep('s2')])).proposalId;
  assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'no_executor' });
  assert.deepEqual(r.log, []);
  // An executors map with inherited keys is refused at construction.
  assert.throws(() => rig({ executors: Object.create({ cal_read: () => () => ({}) }) }), /executors map/);
});

test('a stored plan is re-validated at run time', async () => {
  const reg = registry();
  const r = rig({ registry: reg });
  const a = r.entry.remember(proposal([{ id: 's1', tool: 'wipe', args: {} }])).proposalId;
  assert.equal((await r.entry.requestRun({ proposalId: a })).reason, 'tool_not_allowed');
  const b = r.entry.remember(proposal([{ id: 's1', tool: 'ghost', args: {} }])).proposalId;
  assert.equal((await r.entry.requestRun({ proposalId: b })).reason, 'tool_not_allowed');
  const c = r.entry.remember(proposal([{ id: 's1', tool: 'note_make', args: {} }])).proposalId;
  assert.equal((await r.entry.requestRun({ proposalId: c })).reason, 'args_rejected');
  assert.deepEqual(r.log, []);
});

test('a throwing or non-function executor refuses', async () => {
  for (const ex of [{ cal_read: () => { throw new Error('x'); } }, { cal_read: () => 5 }, { cal_read: 'nope' }]) {
    const r = rig({ executors: ex });
    const id = r.entry.remember(proposal([calStep('s1')])).proposalId;
    assert.notEqual((await r.entry.requestRun({ proposalId: id })).ok, true);
    assert.equal(r.log.includes('driver'), false);
  }
});

test('a second request while the dialog is open is busy', async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const r = rig({ confirm: async () => { await gate; return true; } });
  const id = r.entry.remember(proposal([calStep('s1')])).proposalId;
  const first = r.entry.requestRun({ proposalId: id });
  assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'busy' });
  release();
  assert.equal((await first).ok, true);
});

test('driver refusals come back as typed reasons only', async () => {
  const r = rig({ runResult: { ok: false, reason: 'plan_invalid', detail: 'secret path /etc' } });
  const id = r.entry.remember(proposal([calStep('s1')])).proposalId;
  assert.deepEqual(await r.entry.requestRun({ proposalId: id }), { ok: false, reason: 'plan_invalid' });
  const r2 = rig({ runResult: null });
  const id2 = r2.entry.remember(proposal([calStep('s1')])).proposalId;
  assert.deepEqual(await r2.entry.requestRun({ proposalId: id2 }), { ok: false, reason: 'driver_refused' });
});

test('the dialog copy lists steps, is bounded, and separates read-only from approval steps', () => {
  const p = buildPlanConfirmPrompt({ goal: 'g'.repeat(500), steps: [
    { tool: 'cal_read', capability: 'read_only', needsApproval: false, args: {} },
    { tool: 'note_make', capability: 'reversible_write', needsApproval: true, args: { title: 'x'.repeat(900) } },
    { tool: 'tag_add', capability: 'reversible_write', needsApproval: false, args: {} },
  ] });
  assert.equal(p.buttons[1], 'Cancel');
  assert.ok(p.message.length <= 201);
  assert.match(p.detail, /1\. cal_read \[read_only, read only\]/);
  assert.match(p.detail, /2\. note_make \[reversible_write, asks again before it acts\]/);
  assert.match(p.detail, /3\. tag_add \[reversible_write, small reversible change\]/);
  assert.ok(p.detail.length < 900);
});

test('the module has no I/O, timers or direct run machinery', () => {
  const src = fs.readFileSync(require.resolve('../src/proposal-run-entry'), 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const w of ["require(", 'fetch(', 'setTimeout', 'setInterval', 'process.env', 'orchestrator', 'approvals', 'eval(']) assert.equal(code.includes(w), false, w);
});

test('the runnable registry view only exposes tools main can execute', () => {
  const reg = registry();
  const v = createRunnableRegistryView(reg, ['cal_read']);
  assert.deepEqual(v.list().map((d) => d.name), ['cal_read']);
  assert.equal(v.get('cal_read').name, 'cal_read');
  assert.equal(v.get('note_make'), null);
  assert.equal(v.get('__proto__'), null);
  assert.equal(v.validateArgs('cal_read', { days: 2 }).ok, true);
  assert.equal(v.validateArgs('note_make', { title: 'a' }).ok, false);
  assert.deepEqual(createRunnableRegistryView(reg, 'nope').list(), []);
  assert.throws(() => createRunnableRegistryView({}, []), /registry/);
});
