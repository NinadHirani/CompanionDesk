'use strict';

// Lane 67co (M0-M9 section 4: local AI reliability). Two rules the shipped
// failure posture depends on:
//   1. A stream that ends without Ollama's terminal { done: true } event is
//      an interrupted generation, never a complete answer. The partial text
//      rides the typed error (err.partial) instead of being returned as if
//      the answer finished.
//   2. A stream that stalls between chunks fails fast with a typed timeout
//      (streamIdleTimeoutMs, measured from the last chunk), instead of
//      holding the ask open until the full chat bound. Time-to-first-chunk
//      stays bounded by the overall chat timeout, because a cold model load
//      legitimately takes tens of seconds before the first token.

const test = require('node:test');
const assert = require('node:assert');
const { createAi } = require('../src/ai');
const F = require('../src/provider-faults');
const { makeTestRegistry } = require('./fixtures/registry-fixtures');

function mockFetch(routes) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url: String(url), opts: opts || {} });
    for (const [match, handler] of routes) {
      const hit = typeof match === 'string' ? String(url).includes(match) : match(url, opts);
      if (hit) return handler(opts || {});
    }
    throw new Error('unrouted: ' + url);
  };
  fetch.calls = calls;
  return fetch;
}

const OLLAMA_UP = ['/api/tags', () => ({
  ok: true,
  json: async () => ({ models: [{ name: 'llama3.2:latest' }] }),
})];

const CLOUD_OK = ['generativelanguage.googleapis.com', () => ({
  ok: true,
  json: async () => ({ candidates: [{ content: { parts: [{ text: 'cloud answer' }] } }] }),
})];

// A reader that serves the given NDJSON lines, then ends the stream.
function streamBody(lines) {
  let i = 0;
  return {
    getReader() {
      return {
        read: async () => (i < lines.length
          ? { done: false, value: new TextEncoder().encode(lines[i++]) }
          : { done: true, value: undefined }),
        cancel: async () => {},
      };
    },
  };
}

// A reader that serves its lines and then stalls forever: the connection is
// alive but nothing ever arrives again.
function stallingBody(lines) {
  let i = 0;
  const state = { cancelled: false };
  const body = {
    get cancelled() { return state.cancelled; },
    getReader() {
      return {
        read: async () => (i < lines.length
          ? { done: false, value: new TextEncoder().encode(lines[i++]) }
          : new Promise(() => {})),
        cancel: async () => { state.cancelled = true; },
      };
    },
  };
  return body;
}

test('a stream cut before the terminal event is a typed interruption, not a silent answer', async () => {
  const body = streamBody([JSON.stringify({ message: { content: 'Hello' } }) + '\n']);
  const ai = createAi({ fetchImpl: mockFetch([['/api/chat', () => ({ ok: true, body })]]) });
  const tokens = [];
  await assert.rejects(
    () => ai.chat({ prompt: 'hi', onToken: (t) => tokens.push(t) }),
    (err) => {
      if (err.reason !== 'stream_interrupted') return false;
      assert.deepEqual(err.fault, { code: 'stream_interrupted', detail: null });
      return err.partial === 'Hello';
    }
  );
  assert.deepEqual(tokens, ['Hello'], 'tokens already delivered stay delivered');
});

test('the terminal event may arrive as an unterminated final line', async () => {
  const body = streamBody([
    JSON.stringify({ message: { content: 'Hello' } }) + '\n',
    JSON.stringify({ done: true }),
  ]);
  const ai = createAi({ fetchImpl: mockFetch([['/api/chat', () => ({ ok: true, body })]]) });
  const full = await ai.chat({ prompt: 'hi' });
  assert.equal(full, 'Hello');
});

test('a stalled stream fails fast with a typed timeout instead of the full chat bound', async () => {
  const body = stallingBody([JSON.stringify({ message: { content: 'Hello' } }) + '\n']);
  const ai = createAi({
    streamIdleTimeoutMs: 20,
    fetchImpl: mockFetch([['/api/chat', () => ({ ok: true, body })]]),
  });
  const t0 = Date.now();
  await assert.rejects(
    () => ai.chat({ prompt: 'hi' }),
    (err) => {
      if (err.reason !== 'stream_stalled') return false;
      assert.deepEqual(err.fault, { code: 'timeout', detail: null });
      return true;
    }
  );
  assert.ok(Date.now() - t0 < 5000, `stall must fail fast, took ${Date.now() - t0}ms`);
  assert.equal(body.cancelled, true, 'the hung reader is released');
});

test('a complete stream still returns every token in order', async () => {
  const body = streamBody([
    JSON.stringify({ message: { content: 'Hello' } }) + '\n',
    JSON.stringify({ message: { content: ' world' } }) + '\n',
    JSON.stringify({ done: true }) + '\n',
  ]);
  const ai = createAi({ fetchImpl: mockFetch([['/api/chat', () => ({ ok: true, body })]]) });
  const tokens = [];
  const full = await ai.chat({ prompt: 'hi', onToken: (t) => tokens.push(t) });
  assert.equal(full, 'Hello world');
  assert.deepEqual(tokens, ['Hello', ' world']);
});

test('an interrupted local stream can still fall back to the consented cloud', async () => {
  const fetch = mockFetch([
    OLLAMA_UP,
    ['/api/chat', () => ({ ok: true, body: streamBody([JSON.stringify({ message: { content: 'Hello' } }) + '\n']) })],
    CLOUD_OK,
  ]);
  const ai = createAi({
    fetchImpl: fetch,
    geminiKey: () => 'k-test',
    cloudEnabled: true,
    registryOverride: makeTestRegistry(),
  });
  const answer = await ai.completeRouted({ system: 's', prompt: 'p', cloudConsent: true });
  assert.equal(answer, 'cloud answer');
});

test('interruption diagnostics live in the fault vocabulary, not raw error text', () => {
  assert.ok(F.FAULT_CODES.includes('stream_interrupted'));
  assert.deepEqual(F.fault({ code: 'stream_interrupted' }), { code: 'stream_interrupted', detail: null });
  assert.equal(F.faultDisplay.stream_interrupted, 'Response interrupted');
  const typed = Object.assign(new Error('ollama_stream_interrupted'), { code: 'stream_interrupted' });
  assert.deepEqual(F.classifyFailure({ err: typed }), { code: 'stream_interrupted', detail: null });
});
