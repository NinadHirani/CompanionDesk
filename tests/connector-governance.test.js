'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../src/connectors');
const adapters = require('../src/connector-adapters');
const {
  STATUSES,
  classifyEntry,
  classifyCatalog,
  canPromoteToVerified,
} = require('../src/connector-governance');

test('classifyEntry distinguishes verified, incomplete, definition_only, and needs_paid_account', () => {
  const fakeAdapters = { hasAdapter: (id) => id === 'gmail' || id === 'slack' };
  const verified = { gmail: { fixture: 'tests/fixtures/gmail.json', test: 'tests/gmail.test.js', level: 'L' } };

  const g = classifyEntry({ id: 'gmail', name: 'Gmail', cost: 'free_tier' }, { adaptersApi: fakeAdapters, verifiedContracts: verified });
  assert.equal(g.status, STATUSES.VERIFIED);
  assert.equal(g.visibleInDefaultUi, true);
  assert.equal(g.isCore, true);

  const s = classifyEntry({ id: 'slack', name: 'Slack', cost: 'free_tier' }, { adaptersApi: fakeAdapters, verifiedContracts: verified });
  assert.equal(s.status, STATUSES.INCOMPLETE);
  assert.equal(s.visibleInDefaultUi, true);

  const d = classifyEntry({ id: 'unknown-app', name: 'Unknown', cost: 'free_open_source' }, { adaptersApi: fakeAdapters, verifiedContracts: verified });
  assert.equal(d.status, STATUSES.DEFINITION_ONLY);
  assert.equal(d.visibleInDefaultUi, true);

  const p = classifyEntry({ id: 'stripe', name: 'Stripe', cost: 'paid' }, { adaptersApi: fakeAdapters, verifiedContracts: verified });
  assert.equal(p.status, STATUSES.NEEDS_PAID_ACCOUNT);
  assert.equal(p.visibleInDefaultUi, true);
});

test('classifyCatalog keeps ALL real catalog entries visible with honest counts (Decision 6)', () => {
  const catalog = connectors.createConnectorCatalog();
  const entries = typeof catalog.list === 'function' ? catalog.list() : [];
  assert.ok(entries.length > 0, 'real catalog should contain entries');

  const result = classifyCatalog(entries, { adaptersApi: adapters, verifiedContracts: {} });
  assert.equal(result.keepAllVisible, true);
  assert.equal(result.counts.total, entries.length);
  assert.equal(result.items.every((i) => i.visibleInDefaultUi === true), true);
  // With no contracts registered yet, NOTHING may claim verified.
  assert.equal(result.counts.verified, 0);
  const sum = result.counts.verified + result.counts.incomplete + result.counts.definition_only + result.counts.needs_paid_account;
  assert.equal(sum, result.counts.total);
});

test('canPromoteToVerified refuses incomplete contract metadata', () => {
  assert.equal(canPromoteToVerified('', {}).ok, false);
  assert.equal(canPromoteToVerified('gmail', null).reason, 'contract_missing');
  assert.equal(canPromoteToVerified('gmail', { fixture: 'bad', test: 'a.test.js', level: 'L' }).reason, 'fixture_missing');
  assert.equal(canPromoteToVerified('gmail', { fixture: 'a.json', test: 'bad', level: 'L' }).reason, 'test_missing');
  assert.equal(canPromoteToVerified('gmail', { fixture: 'a.json', test: 'a.test.js', level: 'Z' }).reason, 'level_invalid');
  assert.equal(canPromoteToVerified('gmail', { fixture: 'tests/fixtures/gmail.json', test: 'tests/gmail.test.js', level: 'L' }).ok, true);
});
