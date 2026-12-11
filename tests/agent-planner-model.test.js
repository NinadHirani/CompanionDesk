'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRegistry } = require('../src/tool-registry');
const { createPlanner } = require('../src/agent-planner');
const { createLocalPlannerModel } = require('../src/agent-planner-model');

function registry() {
  const r = createRegistry();
  r.define({ name: 'calendar_upcoming', description: 'Read upcoming events', capability: 'read_only', schema: { properties: { days: { type: 'integer' } } } });
  return r;
}

test('adapter calls only ai.chat, one-shot, temperature 0', async () => {
  const calls = [];
  const ai = { chat: async (a) => { calls.push(a); return 'hello'; }, chatGemini: async () => { throw new Error('cloud must not be used'); } };
  const m = createLocalPlannerModel({ ai });
  assert.equal(await m({ system: 'S', prompt: 'P' }), 'hello');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].temperature, 0);
  assert.equal(calls[0].system, 'S');
  assert.equal(calls[0].prompt, 'P');
  for (const k of ['onToken', 'images', 'history']) assert.equal(k in calls[0], false, k);
});

test('adapter uses the chosen model name when one is supplied', async () => {
  const seen = [];
  const ai = { chat: async (a) => { seen.push(a.model); return 'x'; } };
  await createLocalPlannerModel({ ai, getModel: async () => 'llama3.2' })({ system: 's', prompt: 'p' });
  await createLocalPlannerModel({ ai })({ system: 's', prompt: 'p' });
  assert.deepEqual(seen, ['llama3.2', undefined]);
  await assert.rejects(createLocalPlannerModel({ ai, getModel: async () => 5 })({ system: 's', prompt: 'p' }), /planner_model_name_invalid/);
});

test('adapter rejects bad input and bad output with fixed codes', async () => {
  const ai = { chat: async () => 42 };
  const m = createLocalPlannerModel({ ai });
  await assert.rejects(m({ system: 's', prompt: 'p' }), /planner_model_output_invalid/);
  await assert.rejects(m({ system: 1, prompt: 'p' }), /planner_model_input_invalid/);
  await assert.rejects(m(), /planner_model_input_invalid/);
  assert.throws(() => createLocalPlannerModel({}), /requires ai.chat/);
  assert.throws(() => createLocalPlannerModel({ ai: {} }), /requires ai.chat/);
});

test('adapter honors cancellation before calling the model', async () => {
  let called = 0;
  const ai = { chat: async () => { called++; return 'x'; } };
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(createLocalPlannerModel({ ai, signal: ctl.signal })({ system: 's', prompt: 'p' }), /planner_model_cancelled/);
  assert.equal(called, 0);
});

test('end to end: fake Ollama output flows through the planner as a non-executable proposal', async () => {
  const ai = { chat: async () => '{"summary":"look ahead","steps":[{"tool":"calendar_upcoming","args":{"days":3},"why":"read"}],"clarify":null}' };
  const planner = createPlanner({ registry: registry(), model: createLocalPlannerModel({ ai }) });
  const r = await planner.propose('what is coming up this week');
  assert.equal(r.ok, true);
  assert.equal(r.proposal.executable, false);
  assert.equal(r.proposal.steps[0].tool, 'calendar_upcoming');
});

test('end to end: provider errors become a typed refusal with no leaked text', async () => {
  const ai = { chat: async () => { throw new Error('ollama_http_500 token=SECRET123 at http://127.0.0.1:11434'); } };
  const planner = createPlanner({ registry: registry(), model: createLocalPlannerModel({ ai }) });
  const r = await planner.propose('anything');
  assert.deepEqual(r, { ok: false, reason: 'model_failed' });
  assert.equal(JSON.stringify(r).includes('SECRET123'), false);
});

test('end to end: a model that returns prose or a forbidden tool is refused', async () => {
  const reg = registry();
  reg.define({ name: 'system_wipe', description: 'never', capability: 'forbidden', schema: { properties: {} } });
  for (const out of ['Sure, I will do that!', '{"steps":[{"tool":"system_wipe","args":{}}]}']) {
    const planner = createPlanner({ registry: reg, model: createLocalPlannerModel({ ai: { chat: async () => out } }) });
    assert.equal((await planner.propose('do it')).ok, false);
  }
});

test('adapter source never references the cloud path or the network directly', () => {
  const src = fs.readFileSync(require.resolve('../src/agent-planner-model'), 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const w of ['chatGemini', 'completeRouted', 'fetch(', "require('https')", 'process.env']) assert.equal(code.includes(w), false, w);
});
