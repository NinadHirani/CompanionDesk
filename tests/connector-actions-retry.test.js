'use strict';
// Batch 62 lane A: bounded, read-only-only retry for transient connector
// failures. A read_only action that hits a transport failure or a retryable
// provider status (429/502/503/504) may be retried a bounded number of times;
// send/write actions are NEVER retried (they are not idempotent and a
// single-use approval must not multiply), 401s keep their own single
// refresh-and-retry semantics and are not retry-looped, and the retry budget
// is clamped. The transport stays a fake; no live network anywhere.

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
    sleep: async () => {},
  }, opts || {}));
  return { catalog: catalog, engine: engine };
}

function connectRead(catalog) {
  catalog.connect('slack', { userInitiated: true, scopes: ['channels.read'], credentialRef: 'vault:slack-cred' });
}

function connectSend(catalog) {
  catalog.connect('slack', { userInitiated: true, scopes: ['channels.read', 'message.send'], credentialRef: 'vault:slack-cred' });
}

test('a read-only action retries a transport failure and succeeds', async () => {
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => {
    calls++;
    if (calls < 3) throw new Error('ECONNRESET');
    return { status: 200, body: '{"ok":true}' };
  });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true, 'the third attempt succeeds');
  assert.equal(r.attempts, 3);
  assert.equal(engine.audit().filter((e) => e.action === 'connector_action').length, 3, 'every attempt is audited');
});

test('a read-only action retries retryable provider statuses (503/429) but not 401', async () => {
  const statuses = [503, 429, 200];
  let i = 0;
  const { catalog, engine } = makeEngine(async () => ({ status: statuses[Math.min(i++, statuses.length - 1)], body: '{"ok":true}' }));
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, true, 'recovers across a 503 and a 429');
  assert.equal(r.attempts, 3);

  let calls = 0;
  const second = makeEngine(async () => { calls++; return { status: 401, body: '{"error":"bad token"}' }; });
  connectRead(second.catalog);
  const r2 = await second.engine.run('slack', 'auth_test', {});
  assert.equal(r2.ok, false);
  assert.equal(calls, 1, 'a token-adapter 401 is an auth failure, not a transient one: never retry-looped');
});

test('a send action is never retried, even on a transient failure', async () => {
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => { calls++; throw new Error('ECONNRESET'); });
  connectSend(catalog);
  const a = catalog.approve('slack', 'message.send', { userInitiated: true });
  const r = await engine.run('slack', 'post_message', { channel: 'C1', text: 'x' }, { approvalId: a.approvalId });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'transport_error');
  assert.equal(calls, 1, 'a non-idempotent send runs exactly once per approval');
  assert.equal(r.attempts, 1);
});

test('the retry budget is clamped and a zero budget disables retries', async () => {
  let calls = 0;
  const { catalog, engine } = makeEngine(async () => { calls++; return { status: 503, body: '{}' }; }, { maxRetries: 99 });
  connectRead(catalog);
  const r = await engine.run('slack', 'auth_test', {});
  assert.equal(r.ok, false);
  assert.equal(r.status, 503);
  assert.equal(calls, 6, 'one attempt plus at most five retries no matter what was requested');

  let calls2 = 0;
  const second = makeEngine(async () => { calls2++; throw new Error('down'); }, { maxRetries: 0 });
  connectRead(second.catalog);
  const r2 = await second.engine.run('slack', 'auth_test', {});
  assert.equal(r2.reason, 'transport_error');
  assert.equal(calls2, 1, 'maxRetries 0 means exactly one attempt');
});
