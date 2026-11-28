'use strict';

// Batch 66 lane A: clock discipline in the notification desk. The desk's
// own validate() refuses a non-finite createdAt on the hydrate path, and
// the delivery bridge refuses the same record at delivery time, but
// create() happily stored such a record: a clock returning NaN produced a
// record that could never be delivered and poisoned hydrate for the whole
// queue. Fail closed at creation instead, matching the batch-65 token
// clock invariant.

const test = require('node:test');
const assert = require('node:assert');
const { createNotificationDesk } = require('../src/agent-notifications.js');

test('create refuses a non-finite clock return instead of storing an undeliverable record', () => {
  const desk = createNotificationDesk({ clock: () => NaN });
  const r = desk.create({ title: 't', body: 'b' });
  assert.deepEqual(r, { ok: false, reason: 'clock_invalid' });
  assert.equal(desk.count(), 0);
});

test('create refuses a non-number clock return the same way', () => {
  const desk = createNotificationDesk({ clock: () => '1700000000000' });
  const r = desk.create({ title: 't', body: 'b' });
  assert.deepEqual(r, { ok: false, reason: 'clock_invalid' });
  assert.equal(desk.count(), 0);
});

test('a finite clock still creates normally (no over-tightening)', () => {
  const desk = createNotificationDesk({ clock: () => 1_700_000_000_000 });
  const r = desk.create({ title: 't', body: 'b' });
  assert.equal(r.ok, true);
  assert.equal(r.notification.createdAt, 1_700_000_000_000);
});
