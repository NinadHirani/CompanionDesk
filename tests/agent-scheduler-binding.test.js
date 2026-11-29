'use strict';

// Lane 67ca: schedule book binding totality. Every book method must be
// callable detached from the book object (destructured, aliased, or passed
// as a callback) with the same contract as a direct method call: refusals
// are { ok: false } results, never thrown TypeErrors from an internal
// `this` dependency, and copies stay copies. hydrate() (this.validate) and
// exportAll() (this.list) currently reach back through `this`; these tests
// pin the totality contract. Same class as the notifications desk (67bx)
// and reminders book (67by) lanes.

const test = require('node:test');
const assert = require('node:assert');
const { createScheduleBook } = require('../src/agent-scheduler');

function validRecords() {
  return [
    { id: 'sch-000001', title: 'Ship the release notes', scope: 'reminder', dueAt: 5000, notes: null, createdAt: 1000, paused: false, cancelled: false, deferredTo: null, firedAt: null },
    { id: 'sch-000002', title: 'Invoice run', scope: 'deadline', dueAt: 9000, notes: 'n', createdAt: 2000, paused: true, cancelled: false, deferredTo: null, firedAt: null },
  ];
}

test('hydrate works when detached from the book (destructuring)', () => {
  const book = createScheduleBook({ clock: () => 42 });
  const { hydrate } = book;
  const r = hydrate(validRecords());
  assert.deepStrictEqual(r, { ok: true, restored: 2 });
  assert.strictEqual(book.count(), 2);
});

test('hydrate passed as a callback also works', () => {
  const book = createScheduleBook({ clock: () => 42 });
  const hydrate = book.hydrate;
  const r = hydrate(validRecords());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(book.count(), 2);
});

test('detached hydrate still refuses invalid records fail-closed', () => {
  const book = createScheduleBook({ clock: () => 42 });
  const { hydrate } = book;
  const bad = validRecords();
  bad[0].title = '';
  const r = hydrate(bad);
  assert.deepStrictEqual(r, { ok: false, reason: 'invalid_record' });
  assert.strictEqual(book.count(), 0);
});

test('detached hydrate refuses a non-list the same way', () => {
  const book = createScheduleBook({ clock: () => 42 });
  const hydrate = book.hydrate;
  const r = hydrate('not-an-array');
  assert.deepStrictEqual(r, { ok: false, reason: 'not_array' });
});

test('detached hydrate keeps the restored seq state (create continues after max)', () => {
  const book = createScheduleBook({ clock: () => 42 });
  const { hydrate } = book;
  hydrate(validRecords());
  const c = book.create({ title: 'next', scope: 'reminder', dueAt: 99000 });
  assert.strictEqual(c.ok, true);
  assert.strictEqual(c.schedule.id, 'sch-000003');
});

test('exportAll works when detached from the book', () => {
  const book = createScheduleBook({ clock: () => 42 });
  book.create({ title: 'b', scope: 'reminder', dueAt: 8000 });
  book.create({ title: 'a', scope: 'reminder', dueAt: 3000 });
  const exportAll = book.exportAll;
  const out = exportAll();
  assert.deepStrictEqual(out.map((r) => r.title), ['a', 'b']);
  out[0].title = 'mutated';
  assert.strictEqual(book.list()[0].title, 'a');
});

test('validate stays callable detached (contract pin, no this dependency)', () => {
  const book = createScheduleBook({ clock: () => 42 });
  const { validate } = book;
  const v = validate(validRecords());
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.count, 2);
  assert.strictEqual(v.maxSeq, 2);
});
