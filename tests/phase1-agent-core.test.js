'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMultiProviderModel, buildProviderRequest } = require('../src/cloud-providers');
const { createApprovalCenter, tierForCapability } = require('../src/approval-center');
const { createRunTimeline } = require('../src/run-timeline');
const { verifyStepResult, buildAuditExport } = require('../src/step-verifier');
const { createRunSteerController } = require('../src/run-steer');
const { createScheduledAgentRunner } = require('../src/scheduled-agent-runs');
const { createRegistry } = require('../src/tool-registry');
const { mountApprovalModal } = require('../renderer/approval-center');

// --- Multi-provider fallback (G1.1 + Decision 9) ---
test('cloud-providers tries Ollama first and never calls cloud when disabled', async () => {
  const seen = [];
  const model = createMultiProviderModel({
    cloudEnabled: false,
    cloudConfigs: { gemini: { apiKey: 'secret-gem-123456' } },
    fetchImpl: async (url) => {
      seen.push(url);
      return { ok: false, status: 503 };
    },
  });
  const res = await model.generate({ prompt: 'hi' });
  assert.equal(res.ok, false);
  assert.deepEqual(res.tried, ['ollama']);
  assert.equal(seen.length, 1);
  assert.match(seen[0], /127\.0\.0\.1:11434/);
});

test('cloud-providers falls back Gemini -> OpenAI-compat -> Anthropic when opted in', async () => {
  const seen = [];
  const model = createMultiProviderModel({
    cloudEnabled: true,
    cloudConfigs: {
      gemini: { apiKey: 'gem-key-111111' },
      openai_compat: { apiKey: 'oai-key-222222', endpoint: 'https://example.invalid/v1' },
      anthropic: { apiKey: 'ant-key-333333' },
    },
    fetchImpl: async (url) => {
      seen.push(url);
      if (url.includes('11434')) throw new Error('ECONNREFUSED');
      if (url.includes('generativelanguage')) return { ok: false, status: 429 };
      if (url.includes('example.invalid')) return { ok: false, status: 500 };
      return { ok: true, json: async () => ({ content: [{ type: 'text', text: '{"ok":true}' }] }) };
    },
  });
  const res = await model.generate({ prompt: 'plan' });
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'anthropic');
  assert.equal(res.fallbackFrom, 'ollama');
  assert.deepEqual(res.tried, ['ollama', 'gemini', 'openai_compat', 'anthropic']);
  assert.equal(res.text, '{"ok":true}');
});

test('Gemini request keeps API key out of URL query string', () => {
  const req = buildProviderRequest('gemini', { prompt: 'hi', apiKey: 'super-secret-key' });
  assert.equal(req.ok, true);
  assert.equal(req.url.includes('super-secret-key'), false);
  assert.equal(req.headers['x-goog-api-key'], 'super-secret-key');
});

// --- Approval Center (G1.3 + Decision 10) ---
test('approval-center enforces single-use, expiry, replay rejection, and edit diff', () => {
  let clock = 1000;
  const center = createApprovalCenter({ now: () => clock, ttlMs: 5000 });
  assert.equal(tierForCapability('read_only', false).tier, 'T0');
  assert.equal(tierForCapability('reversible_write', false).tier, 'T1');
  assert.equal(tierForCapability('sensitive', false).tier, 'T2');
  assert.equal(tierForCapability('sensitive', true).tier, 'T3');

  const req = center.requestApproval({
    runId: 'r1',
    stepId: 's1',
    tool: 'gmail_send',
    capability: 'sensitive',
    payload: { to: 'a@example.com', subject: 'Hello', body: 'Draft 1' },
  });
  assert.equal(req.ok, true);

  // Refuses without userInitiated gesture
  assert.equal(center.decide(req.approval.id, { approved: true }).reason, 'user_gesture_required');

  const decided = center.decide(req.approval.id, {
    approved: true,
    userInitiated: true,
    editedPayload: { body: 'Edited body' },
  });
  assert.equal(decided.ok, true);
  assert.equal(decided.approval.diff.length, 1);
  assert.equal(decided.approval.diff[0].field, 'body');

  // Wrong scope refused
  assert.equal(center.consume({ id: req.approval.id, token: decided.token, runId: 'r2', stepId: 's1', tool: 'gmail_send' }).reason, 'approval_scope_mismatch');

  // Valid consume succeeds once
  const first = center.consume({ id: req.approval.id, token: decided.token, runId: 'r1', stepId: 's1', tool: 'gmail_send' });
  assert.equal(first.ok, true);
  assert.equal(first.payload.body, 'Edited body');

  // Replay refused
  assert.equal(center.consume({ id: req.approval.id, token: decided.token, runId: 'r1', stepId: 's1', tool: 'gmail_send' }).reason, 'approval_replayed');

  // Expiry refused
  const req2 = center.requestApproval({ runId: 'r1', stepId: 's2', tool: 'gmail_send', payload: { to: 'b@example.com' } });
  clock += 6000;
  assert.equal(center.decide(req2.approval.id, { approved: true, userInitiated: true }).reason, 'approval_expired');
});

test('approval-center modal supports Escape reject and restores focus', () => {
  const listeners = new Map();
  let restored = false;
  const trigger = { focus: () => { restored = true; } };
  function makeEl(tag) {
    const el = {
      tagName: tag,
      children: [],
      attrs: {},
      textContent: '',
      value: '',
      parentNode: null,
      className: '',
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { c.parentNode = this; this.children.push(c); },
      removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; },
      addEventListener(ev, fn) { listeners.set(el.tagName + ':' + ev, fn); },
      focus() { doc.activeElement = this; },
    };
    return el;
  }
  const doc = { activeElement: trigger, body: makeEl('body'), createElement: makeEl };
  let decision = null;
  mountApprovalModal({
    doc,
    approval: { tool: 'gmail_send', tier: 'T2', tierLabel: 'Sensitive', summary: 'Send email', editableFields: ['body'], originalPayload: { body: 'Hi' } },
    onDecision: (d) => { decision = d; },
  });
  listeners.get('div:keydown')({ key: 'Escape', preventDefault() {} });
  assert.equal(decision.approved, false);
  assert.equal(decision.userInitiated, true);
  assert.equal(restored, true);
});

// --- Execution Timeline & Crash Recovery (G1.4) ---
test('run-timeline handles crash recovery and boundary cancel', () => {
  let clock = 1000;
  const tl = createRunTimeline({ now: () => clock, stuckThresholdMs: 5000 });
  tl.createRun({ runId: 'r1', steps: [{ id: 's1', tool: 'gmail_read' }, { id: 's2', tool: 'gmail_send', needsApproval: true }] });
  tl.stepEvent('r1', 's1', 'start');

  // Simulate app restart mid-run
  const saved = tl.serialize();
  const tl2 = createRunTimeline({ now: () => clock + 6000, stuckThresholdMs: 5000 });
  tl2.hydrate(saved);
  const interrupted = tl2.recoverOnRestart();
  assert.deepEqual(interrupted, ['r1']);
  assert.equal(tl2.snapshot('r1').state, 'interrupted');
  assert.match(tl2.whyStuck('r1').message, /Resume or Abort/);

  // Resume then cancel at step boundary
  assert.equal(tl2.resolveInterrupted('r1', 'resume').ok, true);
  tl2.stepEvent('r1', 's1', 'complete', { summary: 'done' });
  tl2.requestCancel('r1');
  assert.equal(tl2.snapshot('r1').state, 'cancelled');
  assert.equal(tl2.stepEvent('r1', 's2', 'start').ok, false);
});

// --- Step Verifier (G1.5) ---
test('step-verifier catches a lying side-effect tool and verifies real evidence', async () => {
  const lying = await verifyStepResult({ tool: 'gmail_send', capability: 'sensitive', result: { ok: true } });
  assert.equal(lying.ok, false);
  assert.equal(lying.reason, 'missing_evidence');

  const ghost = await verifyStepResult({
    tool: 'gmail_send',
    capability: 'sensitive',
    result: { ok: true, evidence: { messageId: 'm1' } },
    reread: async () => ({ ok: true, exists: false }),
  });
  assert.equal(ghost.ok, false);
  assert.equal(ghost.reason, 'evidence_not_found_on_reread');

  const real = await verifyStepResult({
    tool: 'gmail_send',
    capability: 'sensitive',
    result: { ok: true, evidence: { messageId: 'm1', url: 'https://mail.google.com/sent/m1' } },
    reread: async () => ({ ok: true, exists: true, url: 'https://mail.google.com/sent/m1' }),
  });
  assert.equal(real.ok, true);
  assert.equal(real.verified, true);

  const exported = buildAuditExport([{ tool: 'gmail_send', accessToken: 'secret-123' }], { runId: 'r1' });
  assert.equal(exported.entries[0].accessToken, '[REDACTED]');
});

// --- Interrupt & Steer (G1.9) ---
test('run-steer revised plan never inherits old approvals', () => {
  const ctl = createRunSteerController();
  ctl.register({ runId: 'r1', steps: [{ id: 's1', tool: 'gmail_send' }] });
  const rev = ctl.reviseRemaining('r1', {
    userInitiated: true,
    instruction: 'Change recipient to bob@example.com',
    proposedSteps: [{ tool: 'gmail_send', capability: 'sensitive', approved: true, approvalToken: 'old_tok' }],
  });
  assert.equal(rev.ok, true);
  assert.equal(rev.proposal.executable, false);
  assert.equal(rev.proposal.inheritedApprovals, 0);
  assert.equal(rev.proposal.needsFreshConfirmation, true);
  assert.equal(rev.proposal.steps[0].approved, false);
  assert.equal(rev.proposal.steps[0].approvalToken, null);
});

// --- Scheduled Agent Runs (Decision 7 D-S2) ---
test('scheduled-agent-runs allows opt-in read-only schedules and refuses side effects', async () => {
  const reg = createRegistry();
  reg.define({ name: 'calendar_read', description: 'Read', capability: 'read_only', schema: { properties: {} } });
  reg.define({ name: 'gmail_send', description: 'Send', capability: 'sensitive', schema: { properties: {} } });

  let clock = new Date('2026-12-20T10:00:00').getTime();
  const runner = createScheduledAgentRunner({ registry: reg, now: () => clock });

  assert.equal(runner.createSchedule({ id: 's1', steps: [{ tool: 'calendar_read' }], userOptIn: false }).reason, 'explicit_opt_in_required');
  assert.equal(runner.createSchedule({ id: 's2', steps: [{ tool: 'gmail_send' }], userOptIn: true }).reason, 'side_effect_forbidden_in_schedule');

  assert.equal(runner.createSchedule({ id: 's3', steps: [{ tool: 'calendar_read' }], intervalMs: 3600000, userOptIn: true }).ok, true);

  // Advance by 5 hours -> missed runs collapse to ONE execution
  clock += 5 * 3600000;
  let ran = 0;
  const fired = await runner.tick(async () => { ran += 1; return 'ok'; });
  assert.equal(fired.length, 1);
  assert.equal(ran, 1);
  const firedAgain = await runner.tick(async () => { ran += 1; return 'ok'; });
  assert.equal(firedAgain.length, 0);
  assert.equal(ran, 1);
});
