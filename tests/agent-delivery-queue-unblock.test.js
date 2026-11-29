'use strict';
// Gate 2 delivery gate, queue-unblock totality: a malformed record is a
// record-local, PERMANENT fault. Refusing it unread (never reaching the
// sink, never mutating the desk) is right; stopping the whole drain on it
// is not. Drains are oldest-first, so a refused head record would be
// re-refused by every later drain forever: a poison pill that contradicts
// the module's own promise that records after a failure are "picked up by
// a later drain". The bridge must SKIP refused-invalid records (reported
// as refusedInvalid) and keep delivering the records behind them, while
// TRANSIENT failures (sink error, refusal, invalid verdict, failed ack)
// still stop the drain at the first one.
const test = require('node:test');
const assert = require('node:assert');
const { createDeliveryBridge } = require('../src/agent-delivery');

function stubDesk(records) {
  const acked = [];
  return {
    acked,
    pending: () => records,
    markRead: (id) => { acked.push(id); return { ok: true, notification: { id } }; },
  };
}

const BAD = { id: 'ntf-000001', title: 'T', body: 'B', priority: 'normal', createdAt: 'not-a-number' };
const good = (n) => ({ id: 'ntf-000' + String(100 + n), title: 'G' + n, body: 'B' + n, priority: 'normal', createdAt: 1000 + n });

test('queue-unblock: a refused head record does not block the records behind it', () => {
  const d = stubDesk([BAD, good(1)]);
  const seen = [];
  const b = createDeliveryBridge({ notifications: d, sink: (r) => { seen.push(r.id); return { ok: true }; } });
  const out = b.drain();
  assert.equal(out.ok, true);
  assert.equal(out.delivered, 1);
  assert.equal(out.refusedInvalid, 1);
  assert.equal(out.stopped, null);
  assert.deepEqual(seen, [good(1).id]);
  assert.equal(d.acked.length, 1);
  assert.equal(d.acked[0], good(1).id);
});

test('queue-unblock: several poison records are all counted, the rest deliver', () => {
  const d = stubDesk([BAD, good(1), { id: 'X', title: 'T', body: 'B', priority: 'normal', createdAt: 1 }, good(2)]);
  const seen = [];
  const b = createDeliveryBridge({ notifications: d, sink: (r) => { seen.push(r.id); return { ok: true }; } });
  const out = b.drain();
  assert.equal(out.delivered, 2);
  assert.equal(out.refusedInvalid, 2);
  assert.deepEqual(seen, [good(1).id, good(2).id]);
  assert.equal(d.acked.length, 2);
});

test('queue-unblock: a transient sink error still stops the drain at the first failure', () => {
  const d = stubDesk([good(1), good(2), good(3)]);
  const b = createDeliveryBridge({ notifications: d, sink: (r) => { if (r.id === good(2).id) throw new Error('boom'); return { ok: true }; } });
  const out = b.drain();
  assert.equal(out.delivered, 1);
  assert.equal(out.stopped, 'sink_error');
  assert.equal(out.remainingPending, 2);
});

test('queue-unblock: a sink refusal still stops the drain at the first failure', () => {
  const d = stubDesk([good(1), good(2)]);
  const b = createDeliveryBridge({ notifications: d, sink: (r) => (r.id === good(1).id ? { ok: false, reason: 'channel_down' } : { ok: true }) });
  const out = b.drain();
  assert.equal(out.delivered, 0);
  assert.equal(out.stopped, 'channel_down');
  assert.equal(out.remainingPending, 2);
});

test('queue-unblock: a skipped record stays unread and is never handed to the sink', () => {
  const d = stubDesk([BAD, good(1)]);
  const seen = [];
  const b = createDeliveryBridge({ notifications: d, sink: (r) => { seen.push(r.id); return { ok: true }; } });
  const first = b.drain();
  assert.equal(first.delivered, 1);
  assert.deepEqual(seen, [good(1).id]);
  // The stub pass-through re-offers both records on a later drain: the
  // malformed one is refused again and counted, and the sink still never
  // sees it (the good record re-delivering is the documented duplicate
  // tolerance, unchanged).
  const second = b.drain();
  assert.equal(second.refusedInvalid, 1);
  assert.equal(second.stopped, null);
  assert.deepEqual(seen, [good(1).id, good(1).id]);
  assert.equal(seen.includes(BAD.id), false);
});

test('queue-unblock: a desk with only a malformed record refuses it unread, sink never called', () => {
  const d = stubDesk([BAD]);
  let calls = 0;
  const b = createDeliveryBridge({ notifications: d, sink: () => { calls += 1; return { ok: true }; } });
  const out = b.drain();
  assert.equal(out.delivered, 0);
  assert.equal(out.refusedInvalid, 1);
  assert.equal(out.stopped, null);
  assert.equal(calls, 0);
  assert.equal(d.acked.length, 0);
});
