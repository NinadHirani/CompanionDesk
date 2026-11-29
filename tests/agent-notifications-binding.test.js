'use strict';

// Lane 67bw: notifications desk binding totality. Every desk method must be
// callable detached from the desk object (destructured, aliased, or passed
// as a callback) with the same fail-closed contract as a direct method call:
// refusals are { ok: false } results, never thrown TypeErrors from an
// internal `this` dependency. hydrate() is the one method that currently
// reaches back through `this`; these tests pin the totality contract.

const test = require('node:test');
const assert = require('node:assert');
const { createNotificationDesk } = require('../src/agent-notifications');

function validRecords() {
  return [
    { id: 'ntf-000001', title: 'T', body: 'B', priority: 'normal', createdAt: 1000, read: false },
    { id: 'ntf-000002', title: 'T2', body: 'B2', priority: 'low', createdAt: 2000, read: true },
  ];
}

test('hydrate works when detached from the desk (destructuring)', () => {
  const desk = createNotificationDesk({ clock: () => 42 });
  const { hydrate } = desk;
  const r = hydrate(validRecords());
  assert.deepStrictEqual(r, { ok: true, restored: 2 });
  assert.strictEqual(desk.count(), 2);
});

test('hydrate passed as a callback also works', () => {
  const desk = createNotificationDesk({ clock: () => 42 });
  const hydrate = desk.hydrate;
  const r = hydrate(validRecords());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(desk.count(), 2);
});

test('detached hydrate still refuses invalid records fail-closed', () => {
  const desk = createNotificationDesk({ clock: () => 42 });
  const { hydrate } = desk;
  const r = hydrate([{ id: 'ntf-000001', title: '', body: 'B', priority: 'normal', createdAt: 1, read: false }]);
  assert.deepStrictEqual(r, { ok: false, reason: 'invalid_record' });
  assert.strictEqual(desk.count(), 0);
});

test('hydrate aliasing does not corrupt the original record array (copies, not references)', () => {
  const desk = createNotificationDesk({ clock: () => 42 });
  const { hydrate } = desk;
  const recs = validRecords();
  const r = hydrate(recs);
  assert.strictEqual(r.ok, true);
  const listed = desk.list();
  assert.notStrictEqual(listed[0], recs[0]);
  recs[0].title = 'mutated';
  assert.strictEqual(desk.list()[0].title, 'T');
});
