'use strict';
// Red-first hardening (28 Nov 2026, batch-61 parallel lane): restore() must
// enforce the same invariants the live API enforces. Today it admits a
// snapshot with more than MAX_TOTAL records (list() always trims to that
// cap) and lets a non-finite or negative repeats counter through, which
// then poisons the repeat refresh on the next request.
const test = require('node:test');
const assert = require('node:assert');
const requests = require('../src/connector-requests.js');

test('restore() keeps at most MAX_TOTAL records, oldest dropped first', () => {
  const center = requests.createConnectorRequestCenter({ clock: () => 0, exists: () => true });
  const snap = { requests: [] };
  for (let i = 1; i <= 60; i++) {
    snap.requests.push({ id: 'cr-' + i, connectorId: 'c' + (i % 3), reason: 'r', requestedAt: i, status: 'dismissed', repeats: 0, resolvedAt: 1 });
  }
  const res = center.restore(snap);
  assert.ok(res.ok, 'a well-formed snapshot restores cleanly');
  const after = center.snapshot();
  assert.ok(after.requests.length <= 50, 'at most 50 records survive restore');
  assert.ok(after.requests.every((r) => Number(r.id.slice(3)) > 10), 'the oldest records are the ones dropped');
});

test('a non-finite or negative repeats never survives restore', () => {
  for (const bad of [NaN, -1, Infinity]) {
    const center = requests.createConnectorRequestCenter({ clock: () => 0, exists: () => true });
    const res = center.restore({ requests: [{ id: 'cr-1', connectorId: 'c', reason: 'r', requestedAt: 1, status: 'dismissed', repeats: bad, resolvedAt: null }] });
    assert.ok(res.ok);
    const rec = center.snapshot().requests.find((r) => r.id === 'cr-1');
    assert.ok(rec && Number.isFinite(rec.repeats) && rec.repeats >= 0, 'repeats ' + String(bad) + ' is normalized to a finite non-negative count');
  }
});
