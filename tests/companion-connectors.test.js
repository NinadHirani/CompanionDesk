'use strict';

// Lane 68at (29 Nov 2026): modular connector integration, spec section 14.

const test = require('node:test');
const assert = require('node:assert');
const { createConnectorHub } = require('../src/companion-connectors');

test('nothing is connected by default; unknown connectors refuse honestly', () => {
  const hub = createConnectorHub({});
  assert.deepEqual(hub.list(), []);
  const r = hub.invoke('calendar', 'listEvents', {});
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not_connected');
});

test('least privilege: operations outside a connector\'s declared scopes are refused', () => {
  const hub = createConnectorHub({});
  hub.register({
    id: 'calendar', scopes: ['calendar.read'],
    client: { call: () => ({ ok: true }) },
  });
  assert.equal(hub.invoke('calendar', 'calendar.read', {}).ok, true);
  const r = hub.invoke('calendar', 'calendar.write', {});
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'scope_exceeded');        // write scope never granted
});

test('secure credentials: the hub never fabricates success; client errors propagate', () => {
  const hub = createConnectorHub({});
  hub.register({
    id: 'email', scopes: ['email.read', 'email.send'],
    requiresCredentials: true,
    client: null,                                   // credential client not wired
  });
  const noCreds = hub.invoke('email', 'email.read', {});
  assert.equal(noCreds.ok, false);
  assert.equal(noCreds.reason, 'credentials_unavailable');

  hub.register({
    id: 'github', scopes: ['repos.read'],
    client: { call: () => { throw new Error('401 upstream'); } },
  });
  const err = hub.invoke('github', 'repos.read', {});
  assert.equal(err.ok, false);
  assert.equal(err.reason, 'client_error');
  assert.match(err.detail, /401 upstream/);         // verbatim, not swallowed
});

test('success is reported only from client success, with the connector named', () => {
  const hub = createConnectorHub({});
  hub.register({
    id: 'tasks', scopes: ['tasks.read', 'tasks.write'],
    client: { call: (op, args) => (op === 'tasks.write' && args.title ? { ok: true, id: 'w1' } : { ok: false }) },
  });
  const good = hub.invoke('tasks', 'tasks.write', { title: 'Prep' });
  assert.equal(good.ok, true);
  assert.equal(good.connector, 'tasks');
  assert.equal(good.result.id, 'w1');
  const bad = hub.invoke('tasks', 'tasks.write', {});
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'client_refused');       // a client "no" is a no, never a success
});
