'use strict';

// Lane 67by: reminders book binding totality. Every book method must be
// callable detached from the book object (destructured, aliased, or passed
// as a callback) with the same fail-closed contract as a direct method
// call: refusals are { ok: false } results, never thrown TypeErrors from
// an internal `this` dependency. hydrate() is the one method that currently
// reaches back through `this`; these tests pin the totality contract.

const test = require('node:test');
const assert = require('node:assert');
const { createReminderBook } = require('../src/agent-reminders');

function validRecords() {
  return [
    { id: 'rem-000001', title: 'T', dueAt: 5000, notes: null, createdAt: 1000, cancelled: false },
    { id: 'rem-000002', title: 'T2', dueAt: 6000, notes: 'n', createdAt: 2000, cancelled: true },
  ];
}

test('hydrate works when detached from the book (destructuring)', () => {
  const book = createReminderBook({ clock: () => 42 });
  const { hydrate } = book;
  const r = hydrate(validRecords());
  assert.deepStrictEqual(r, { ok: true, restored: 2 });
  assert.strictEqual(book.count(), 2);
});

test('hydrate passed as a callback also works', () => {
  const book = createReminderBook({ clock: () => 42 });
  const hydrate = book.hydrate;
  const r = hydrate(validRecords());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(book.count(), 2);
});

test('detached hydrate still refuses invalid records fail-closed', () => {
  const book = createReminderBook({ clock: () => 42 });
  const { hydrate } = book;
  const r = hydrate([{ id: 'rem-000001', title: '', dueAt: 5000, notes: null, createdAt: 1000, cancelled: false }]);
  assert.deepStrictEqual(r, { ok: false, reason: 'invalid_record' });
  assert.strictEqual(book.count(), 0);
});

test('detached hydrate keeps the restored seq state (create continues after max)', () => {
  const book = createReminderBook({ clock: () => 42 });
  const { hydrate } = book;
  hydrate(validRecords());
  const c = book.create({ title: 'next', dueAt: 99000 });
  assert.strictEqual(c.ok, true);
  assert.strictEqual(c.reminder.id, 'rem-000003');
});
