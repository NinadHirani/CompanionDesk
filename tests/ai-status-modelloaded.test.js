'use strict';

// Red-first tests for status()'s modelLoaded fact. It used startsWith(family),
// which matches across family boundaries (qwen2 vs qwen2.5) and accepts a
// same-family different-tag model the router's isPresent() would refuse, so
// the status panel claimed the configured model was loaded while every ask
// would be refused for a missing model. status() now uses the same matching
// semantics as isPresent/hasModel: a configured id WITH a tag matches
// exactly; without a tag, the family is enough.

const test = require('node:test');
const assert = require('node:assert');
const { createAi } = require('../src/ai');

function mockFetch(routes) {
  return async (url, opts) => {
    for (const [match, handler] of routes) {
      const hit = typeof match === 'string' ? url.includes(match) : match(url, opts);
      if (hit) return handler(opts || {});
    }
    throw new Error('unrouted: ' + url);
  };
}

async function statusFor(localModel, installedNames) {
  const ai = createAi({
    fetchImpl: mockFetch([['/api/tags', () => ({ ok: true, json: async () => ({ models: installedNames.map((name) => ({ name })) }) })]]),
    localModel,
  });
  return ai.status();
}

test('a tagged configured model does not match a same-family different-tag install', async () => {
  const s = await statusFor('qwen2:7b', ['qwen2:8b']);
  assert.equal(s.ollama, true);
  assert.equal(s.modelLoaded, false); // startsWith said true
});

test('a tagged configured model does not match a neighbour family install', async () => {
  const s = await statusFor('qwen2:7b', ['qwen2.5:7b']);
  assert.equal(s.modelLoaded, false); // startsWith said true
});

test('a tagged configured model matches its exact install', async () => {
  const s = await statusFor('qwen2:7b', ['qwen2:7b']);
  assert.equal(s.modelLoaded, true);
});

test('an untagged configured model matches any install of its family', async () => {
  const s = await statusFor('qwen2', ['qwen2:3b', 'gemma3:4b']);
  assert.equal(s.modelLoaded, true);
});

test('an untagged configured model does not match a neighbour family install', async () => {
  const s = await statusFor('qwen2', ['qwen2.5:7b']);
  assert.equal(s.modelLoaded, false); // startsWith said true
});

test('status agrees with the router: nothing installed means modelLoaded false', async () => {
  const s = await statusFor('llama3.2:latest', []);
  assert.equal(s.modelLoaded, false);
});
