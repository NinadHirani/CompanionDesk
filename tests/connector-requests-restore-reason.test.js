'use strict';
// Red-first hardening (lane 67cf): restore() must enforce the same reason
// invariants the live API enforces. request() refuses a reason containing
// control characters (reason_invalid), but restore() only checked its
// length, so a hostile or damaged snapshot could restore a request whose
// reason carries control characters. The module's own stated invariant is
// that a restored center is "always a shape the live API could have
// produced"; no live request() call can produce such a reason.
const test = require('node:test');
const assert = require('node:assert');
const requests = require('../src/connector-requests.js');

const HOSTILE = ['bad\nreason', 'a\tb', 'x\u0000y', 'del\u007fz'];

test('parity first: the live API refuses every control character in a reason', () => {
  for (const bad of HOSTILE) {
    const center = requests.createConnectorRequestCenter({ clock: () => 0, exists: () => true });
    const res = center.request('c', { reason: bad });
    assert.equal(res.ok, false, 'request() must refuse ' + JSON.stringify(bad));
    assert.equal(res.reason, 'reason_invalid');
  }
});

test('restore() refuses a reason carrying control characters', () => {
  for (const bad of HOSTILE) {
    const center = requests.createConnectorRequestCenter({ clock: () => 0, exists: () => true });
    const res = center.restore({ requests: [{ id: 'cr-1', connectorId: 'c', reason: bad, requestedAt: 1, status: 'pending', repeats: 0, resolvedAt: null }] });
    assert.equal(res.ok, false, 'restore must refuse ' + JSON.stringify(bad));
    assert.ok(res.problems.includes('bad_reason'));
    assert.equal(center.snapshot().requests.length, 0, 'the refused record is not restored');
  }
});

test('restore() still accepts a clean reason of the same lengths', () => {
  const center = requests.createConnectorRequestCenter({ clock: () => 0, exists: () => true });
  const res = center.restore({ requests: [
    { id: 'cr-1', connectorId: 'c', reason: 'a', requestedAt: 1, status: 'pending', repeats: 0, resolvedAt: null },
    { id: 'cr-2', connectorId: 'c', reason: 'r'.repeat(280), requestedAt: 2, status: 'dismissed', repeats: 0, resolvedAt: 3 },
  ] });
  assert.equal(res.ok, true);
  assert.equal(center.snapshot().requests.length, 2);
});
