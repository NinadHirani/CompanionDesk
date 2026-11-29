'use strict';

// Red-first guards for resolveModelSelection's probe loop (28 Nov 2026):
// one flaky /api/show probe (a thrown error from modelCapabilities or
// modelCapabilitiesDetailed) must degrade to the documented unreadable
// contract, caps null plus a typed sanitized fault, instead of rejecting
// the whole resolution and leaving the routing layer and Settings with
// nothing at all.

const { test } = require('node:test');
const assert = require('node:assert');
const MS = require('../src/model-selection');

const INSTALLED = ['llama3.2:latest', 'gemma3:4b', 'qwen2.5:7b'];

function aiWithThrowingProbe(failName, capsByModel) {
  return {
    listModels: async () => INSTALLED.map((name) => ({ name })),
    modelCapabilities: async (n) => {
      if (n === failName) throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
      return (capsByModel && capsByModel[n]) || null;
    },
  };
}

test('one throwing capability probe degrades to caps null plus a typed fault, never rejects', async () => {
  const res = await MS.resolveModelSelection({
    settings: { ai_model_local: 'llama3.2:latest' },
    ai: aiWithThrowingProbe('gemma3:4b', { 'llama3.2:latest': null, 'qwen2.5:7b': ['tools'] }),
  });
  assert.equal(res.ollama, true);
  assert.deepEqual(res.installed, INSTALLED);
  assert.deepEqual(res.caps['qwen2.5:7b'], ['tools']);
  assert.equal(res.caps['gemma3:4b'], null);
  const f = res.capsFaults['gemma3:4b'];
  assert.ok(f, 'the failed probe records a typed fault');
  assert.equal(f.code, 'unreachable');
  assert.deepEqual(res.chat, { model: 'llama3.2:latest', resolved: 'configured' });
});

test('every probe throwing still resolves fail-closed, per model', async () => {
  const res = await MS.resolveModelSelection({
    settings: {},
    ai: {
      listModels: async () => INSTALLED.map((name) => ({ name })),
      modelCapabilities: async () => { throw new Error('boom'); },
    },
  });
  assert.equal(res.ollama, true);
  assert.deepEqual(res.caps, { 'llama3.2:latest': null, 'gemma3:4b': null, 'qwen2.5:7b': null });
  for (const n of INSTALLED) {
    assert.ok(res.capsFaults[n] && res.capsFaults[n].code === 'unreachable');
  }
  assert.equal(res.vision.resolved, 'fallback');
  assert.equal(res.vision.visionVerified, null);
});

test('the detailed probe path is caught the same way', async () => {
  const res = await MS.resolveModelSelection({
    settings: {},
    ai: {
      listModelsDetailed: async () => ({ models: [{ name: 'llama3.2:latest' }], fault: null }),
      modelCapabilitiesDetailed: async () => { throw Object.assign(new Error('EAI_AGAIN'), { code: 'EAI_AGAIN' }); },
    },
  });
  assert.equal(res.ollama, true);
  assert.equal(res.caps['llama3.2:latest'], null);
  assert.ok(res.capsFaults['llama3.2:latest'] && res.capsFaults['llama3.2:latest'].code === 'unreachable');
});

// Red-first (29 Nov 2026, lane 67bh): the model-list LOADER itself
// rejecting (listModels or listModelsDetailed throws) is the same class of
// out-of-contract failure the 29 Nov totality fix covered for non-array
// VALUES: resolveModelSelection used to reject, killing the whole ask
// path. It must degrade to the same fail-closed ollama_down shape with a
// typed sanitized fault instead.
test('a throwing listModels degrades to ollama_down, never rejects', async () => {
  const res = await MS.resolveModelSelection({
    settings: {},
    ai: {
      listModels: async () => { throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); },
    },
  });
  assert.equal(res.ollama, false);
  assert.equal(res.installed, null);
  assert.equal(res.caps, null);
  assert.deepEqual(res.capsFaults, {});
  assert.deepEqual(res.chat, { model: 'llama3.2:latest', resolved: 'ollama_down' });
  assert.equal(res.vision.resolved, 'ollama_down');
  assert.ok(res.fault && res.fault.code === 'unreachable', 'the loader rejection records a typed sanitized fault');
});

test('a throwing listModelsDetailed degrades to ollama_down the same way', async () => {
  const res = await MS.resolveModelSelection({
    settings: {},
    ai: {
      listModelsDetailed: async () => { throw new Error('boom'); },
    },
  });
  assert.equal(res.ollama, false);
  assert.equal(res.installed, null);
  assert.equal(res.chat.resolved, 'ollama_down');
  assert.equal(res.vision.resolved, 'ollama_down');
  assert.ok(res.fault && res.fault.code === 'unreachable');
});
