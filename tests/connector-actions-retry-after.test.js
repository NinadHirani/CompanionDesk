'use strict';
// Lane 67cl red-first guards: the bounded read-only retry loop sleeps a
// linear backoff (100ms x attempt) and ignores the provider's Retry-After
// header entirely, because requestOnce never surfaced response headers at
// all. A rate-limited provider that says "come back in 1 second" was
// retried after 100ms - hammering the exact endpoint that asked us to wait.
// The fix surfaces the header through the transport, honors integer-second
// Retry-After values (bounded), keeps the linear backoff when the header is
// absent or unparseable, and RESPECTS a server that asks longer than the
// cap by stopping instead of shortening its wait. Secrets discipline holds:
// headers and the parsed value never reach the audit trail or the result.
const { test } = require('node:test');
const assert = require('node:assert');
const { createConnectorCatalog } = require('../src/connectors.js');
const adapters = require('../src/connector-adapters.js');
const { createActionEngine } = require('../src/connector-actions.js');

function makeEngine(transport, opts) {
  const catalog = createConnectorCatalog({ clock: () => 0 });
  const engine = createActionEngine(Object.assign({
    catalog: catalog,
    adapters: adapters,
    transport: transport,
    credentialReader: () => 'xoxb-tok',
    sleep: async () => {}, // every test overrides this when it asserts sleeps; nothing ever really sleeps
  }, opts || {}));
  return { catalog: catalog, engine: engine };
}

function connectRead(catalog) {
  catalog.connect('slack', { userInitiated: true, scopes: ['channels.read'], credentialRef: 'vault:slack-cred' });
}

test('a 429 with Retry-After: 1 is retried after the asked second, not after 100ms', async () => {
  const sleeps = [];
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    if (calls === 1) return { status: 429, body: '{}', headers: { 'retry-after': '1' } };
    return { status: 200, body: '{"ok":true}' };
  }, { sleep: async (ms) => { sleeps.push(ms); } });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 2);
  assert.deepEqual(sleeps, [1000], 'the first retry must wait the asked second');
});

test('a Retry-After far beyond the cap is respected by STOPPING, not by a shortened sleep', async () => {
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    return { status: 429, body: '{}', headers: { 'retry-after': '3600' } };
  });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, false);
  assert.equal(r.status, 429);
  assert.equal(r.attempts, 1, 'a server asking an hour gets one attempt, never an early hammer');
  assert.equal(calls, 1);
});

test('a Retry-After slightly beyond the cap is respected too', async () => {
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    return { status: 503, body: '{}', headers: { 'retry-after': '6' } };
  });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, false);
  assert.equal(r.attempts, 1, 'past the 5s cap the server outranks the retry loop');
  assert.equal(calls, 1);
});

test('no Retry-After header keeps the linear backoff exactly as before', async () => {
  const sleeps = [];
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    if (calls <= 2) return { status: 503, body: '{}' };
    return { status: 200, body: '{"ok":true}' };
  }, { sleep: async (ms) => { sleeps.push(ms); } });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true);
  assert.deepEqual(sleeps, [100, 200], 'the linear backoff is unchanged when no header is present');
});

test('an HTTP-date Retry-After is not guessed: it falls back to the linear backoff', async () => {
  const sleeps = [];
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    if (calls === 1) return { status: 429, body: '{}', headers: { 'retry-after': 'Wed, 21 Oct 2015 07:28:00 GMT' } };
    return { status: 200, body: '{"ok":true}' };
  }, { sleep: async (ms) => { sleeps.push(ms); } });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true);
  assert.deepEqual(sleeps, [100], 'date-form Retry-After is honored as unknown, never guessed');
});

test('Retry-After: 0 still waits at least the linear backoff, never a zero-wait hammer', async () => {
  const sleeps = [];
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    if (calls === 1) return { status: 429, body: '{}', headers: { 'retry-after': '0' } };
    return { status: 200, body: '{"ok":true}' };
  }, { sleep: async (ms) => { sleeps.push(ms); } });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true);
  assert.deepEqual(sleeps, [100], 'zero seconds means the linear floor, not an instant retry');
});

test('a write action is never retried even when the provider sends Retry-After', async () => {
  const sleeps = [];
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    return { status: 429, body: '{}', headers: { 'retry-after': '1' } };
  }, { sleep: async (ms) => { sleeps.push(ms); } });
  catalog.connect('slack', { userInitiated: true, scopes: ['channels.read', 'message.send'], credentialRef: 'vault:slack-cred' });
  const a = catalog.approve('slack', 'message.send', { userInitiated: true });
  const r = await engine.run('slack', 'post_message', { channel: 'C1', text: 'x' }, { approvalId: a.approvalId });
  assert.equal(r.ok, false);
  assert.equal(r.attempts, 1, 'non-idempotent writes never enter the retry loop');
  assert.deepEqual(sleeps, [], 'and no retry sleep runs for them');
});

test('the parsed Retry-After value never reaches the audit trail or the result', async () => {
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    if (calls === 1) return { status: 429, body: '{}', headers: { 'retry-after': '2' } };
    return { status: 200, body: '{"ok":true}' };
  });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(r, 'retryAfterMs'), false, 'the parsed header is an internal decision, not a returned field');
  for (const e of engine.audit()) {
    assert.deepEqual(Object.keys(e).sort(), ['action', 'actionId', 'id', 'kind', 'ms', 'scope', 'status', 'ts'].sort(),
      'audit entries carry status and duration only, never headers or the parsed value');
  }
});
