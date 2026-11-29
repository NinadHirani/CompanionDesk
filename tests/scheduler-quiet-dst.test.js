'use strict';

// Offline fault simulation for the proactive scheduler's QUIET-HOURS
// DEFERRAL across a DST transition (lane 67bf). nextQuietEnd() advanced the
// window's end by adding 24 hours of REAL time to today's midnight-anchored
// end. On a DST-transition night that is one wall-clock hour wrong:
//
//   spring forward (1 hour lost): the deferral target lands an hour LATE,
//     so a user's reminder delivers at 09:00 instead of 08:00.
//   fall back (1 hour gained): the deferral target lands an hour EARLY,
//     still INSIDE the quiet window, so the next tick re-defers and the
//     audit trail records a phantom deferral.
//
// The contract is wall-clock: "the next moment the quiet window ends" is a
// LOCAL TIME, so the arithmetic must advance the calendar date, not the
// instant. Sims run in a DST-observing zone (America/New_York) with the
// transition pinned by explicit UTC-offset asserts, so the sim cannot pass
// vacuously in a fixed-offset environment.

process.env.TZ = 'America/New_York';

const test = require('node:test');
const assert = require('node:assert');
const { createScheduleBook, nextQuietEnd, parseQuietHours } = require('../src/agent-scheduler.js');

const QH = parseQuietHours({ enabled: true, start: '22:00', end: '08:00' });

// The sim is only meaningful where DST actually shifts: 2027-03-14 02:00
// springs to 03:00 (EST offset 300 -> EDT offset 240); 2027-11-07 02:00
// falls back (EDT 240 -> EST 300).
test('the sim zone really observes the 2027 US transitions', () => {
  assert.equal(new Date(2027, 2, 13, 12, 0).getTimezoneOffset(), 300, 'Mar 13 midday is EST');
  assert.equal(new Date(2027, 2, 14, 12, 0).getTimezoneOffset(), 240, 'Mar 14 midday is EDT after spring forward');
  assert.equal(new Date(2027, 10, 6, 12, 0).getTimezoneOffset(), 240, 'Nov 6 midday is EDT');
  assert.equal(new Date(2027, 10, 7, 12, 0).getTimezoneOffset(), 300, 'Nov 7 midday is EST after fall back');
});

test('spring forward: the deferral target is the wall-clock window end, not 24h later', () => {
  const at = new Date(2027, 2, 13, 23, 30, 0, 0).getTime(); // Sat, inside the wrapped quiet window
  assert.equal(nextQuietEnd(at, QH), new Date(2027, 2, 14, 8, 0, 0, 0).getTime(),
    'the quiet window ends Sunday 08:00 local, even though only 23 real hours separate the two midnights');
});

test('fall back: the deferral target never lands inside the quiet window', () => {
  const at = new Date(2027, 10, 6, 23, 30, 0, 0).getTime(); // Sat, inside the wrapped quiet window
  const end = nextQuietEnd(at, QH);
  assert.equal(end, new Date(2027, 10, 7, 8, 0, 0, 0).getTime(),
    'the quiet window ends Sunday 08:00 local, even though 25 real hours separate the two midnights');
  assert.equal(end > at, true);
});

test('no transition nearby: the deferral target is unchanged', () => {
  const at = new Date(2027, 0, 15, 23, 30, 0, 0).getTime(); // Fri Jan, plain EST night
  assert.equal(nextQuietEnd(at, QH), new Date(2027, 0, 16, 8, 0, 0, 0).getTime());
});

test('a due schedule deferred across the spring-forward night resurfaces at the window end', () => {
  const book = createScheduleBook({ clock: () => new Date(2027, 2, 13, 20, 0, 0, 0).getTime() });
  const created = book.create({ title: 'submit form', scope: 'deadline', dueAt: new Date(2027, 2, 13, 21, 0, 0, 0).getTime() });
  assert.equal(created.ok, true);
  const t1 = book.tick(new Date(2027, 2, 13, 23, 30, 0, 0).getTime(), { quietHours: { enabled: true, start: '22:00', end: '08:00' } });
  assert.equal(t1.quiet, true);
  assert.equal(t1.deferred.length, 1, 'the due schedule defers under quiet hours');
  assert.equal(t1.deferred[0].deferredTo, new Date(2027, 2, 14, 8, 0, 0, 0).getTime(),
    'deferred exactly to the Sunday 08:00 window end, wall clock');
  const t2 = book.tick(new Date(2027, 2, 14, 8, 30, 0, 0).getTime(), { quietHours: { enabled: true, start: '22:00', end: '08:00' } });
  assert.equal(t2.due.length, 1, 'the schedule fires on the first tick after the window ends');
  assert.equal(t2.due[0].id, created.schedule.id);
});
