'use strict';

// Batch 66 lane B: restore-time hardening in the connector request
// center. restore() validates requestedAt with an isFinite check but
// validated resolvedAt with a bare typeof check, so a hostile or damaged
// snapshot carrying resolvedAt: NaN restored an invalid consent record.
// resolvedAt follows its own sibling rule: a finite number or null,
// nothing else.

const test = require('node:test');
const assert = require('node:assert');
const { createConnectorRequestCenter } = require('../src/connector-requests.js');

function center() {
  return createConnectorRequestCenter({
    clock: () => 1000,
    exists: (id) => id === 'github',
  });
}

test('restore refuses a non-finite resolvedAt as bad_ts', () => {
  const c = center();
  const r = c.restore({ requests: [{ id: 'cr-1', connectorId: 'github', reason: 'r', requestedAt: 10, status: 'approved', repeats: 0, resolvedAt: NaN }] });
  assert.equal(r.ok, false);
  assert.ok(r.problems.includes('bad_ts'));
});

test('restore refuses an infinite resolvedAt the same way', () => {
  const c = center();
  const r = c.restore({ requests: [{ id: 'cr-2', connectorId: 'github', reason: 'r', requestedAt: 10, status: 'approved', repeats: 0, resolvedAt: Infinity }] });
  assert.equal(r.ok, false);
  assert.ok(r.problems.includes('bad_ts'));
});

test('a finite resolvedAt and a null one still restore (no over-tightening)', () => {
  const c = center();
  const r = c.restore({ requests: [
    { id: 'cr-3', connectorId: 'github', reason: 'r', requestedAt: 10, status: 'approved', repeats: 0, resolvedAt: 500 },
    { id: 'cr-4', connectorId: 'github', reason: 'r', requestedAt: 20, status: 'pending', repeats: 0, resolvedAt: null },
  ] });
  assert.deepEqual(r, { ok: true, problems: [] });
});
