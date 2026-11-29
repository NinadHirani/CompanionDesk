'use strict';

// Lane 67cb: local chat capability parity. The router's own policy is
// "never guesses, never infers", and its cloud route already enforces it:
// the cloud model's chat capability must be VERIFIED true (unknown refuses,
// unsuitable refuses). The LOCAL route honored an explicit negative for
// vision ("a text model never answers a screenshot question") but never
// consulted the chat capability at all, so an installed model whose
// capability map explicitly lacks chat (e.g. an embedding or embedding-only
// model the user configured) was routed for chat with a silent guess. An
// EXPLICITLY negative capability is now honored on the local chat path the
// same way the local vision path honors it: the candidate is skipped and
// the router falls through. Unknown capability stays permissive on the
// local path (Ollama does not report capabilities by default; the stricter
// cloud verify-true rule is unchanged and unchanged tests pin it).

const test = require('node:test');
const assert = require('node:assert');
const { routeTask } = require('../src/task-router');

const UP = { ollama: true };

test('an installed local model explicitly lacking chat is skipped, not routed', () => {
  const r = routeTask({
    task: 'chat',
    providerHealth: UP,
    installedModels: ['llama3.2:latest'],
    localModel: 'llama3.2:latest',
    capabilities: { 'llama3.2:latest': ['vision'] }, // explicit: no chat
    cloudEnabled: false,
  });
  assert.deepStrictEqual(r, { ok: false, provider: null, model: null, reason: 'no_local_model', cloudUsed: false });
});

test('a requested local model explicitly lacking chat falls through to the next candidate', () => {
  const r = routeTask({
    task: 'chat',
    providerHealth: UP,
    installedModels: ['qwen2.5:7b', 'llama3.2:latest'],
    requestedModel: 'qwen2.5:7b',
    localModel: 'llama3.2:latest',
    capabilities: { 'qwen2.5:7b': ['vision'] }, // explicit: no chat for the requested model
    cloudEnabled: false,
  });
  // The requested model is skipped; the fallback llama3.2:latest has no
  // capabilities entry (unknown stays permissive on the local path).
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.provider, 'ollama');
  assert.strictEqual(r.model, 'llama3.2:latest');
  assert.strictEqual(r.reason, 'local_available');
});

test('unknown chat capability on the local path still routes (permissive pin)', () => {
  const r = routeTask({
    task: 'chat',
    providerHealth: UP,
    installedModels: ['llama3.2:latest'],
    localModel: 'llama3.2:latest',
    capabilities: {},
    cloudEnabled: false,
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.model, 'llama3.2:latest');
});

test('an explicitly chat-capable local model routes (happy pin)', () => {
  const r = routeTask({
    task: 'chat',
    providerHealth: UP,
    installedModels: ['llama3.2:latest'],
    localModel: 'llama3.2:latest',
    capabilities: { 'llama3.2:latest': ['chat'] },
    cloudEnabled: false,
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.model, 'llama3.2:latest');
});
