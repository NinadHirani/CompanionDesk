'use strict';
// Lane 67bt red-first guards: the pluggable (web/mobile IndexedDB) saver is
// asynchronous, and its rejections were dropped silently. flush() attached an
// empty catch, and nothing anywhere logged the failure: a durable write could
// vanish with zero signal, while the desktop fsSaver's synchronous failures
// at least produce the bounded 'local store flush failed (<code>)' report
// through the persist() timer. The non-fatal design stays; the failure must
// now be observable through the same bounded report.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const LocalDb = require('../src/db.js');

async function openWith(saveImpl) {
  const calls = [];
  const db = await LocalDb.open({
    storage: {
      async load() { return null; },
      save(bytes) { calls.push(bytes); return saveImpl(bytes); },
    },
  });
  return { db, calls };
}

function captureConsoleErrors() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.join(' '));
  return { lines, restore: () => { console.error = orig; } };
}

test('an async saver rejection is logged through the persist debounce, not dropped', async () => {
  const { db } = await openWith(async () => { throw new Error('idb_quota'); });
  const { lines, restore } = captureConsoleErrors();
  try {
    db.setSetting('k', 'v');   // schedules the debounced flush
    await new Promise((r) => setTimeout(r, PERSIST_DELAY_MS() + 80));
    assert.ok(lines.some((l) => l.startsWith('local store flush failed (') && l.includes('idb_quota')),
      'the bounded persist report names the failure, got: ' + JSON.stringify(lines));
  } finally { restore(); db.close(); }
});

test('a direct flush() logs an async saver rejection and still never throws it unhandled', async () => {
  const { db } = await openWith(async () => { const e = new Error('write_failed'); e.code = 'EACCES'; throw e; });
  const { lines, restore } = captureConsoleErrors();
  try {
    assert.doesNotThrow(() => db.flush(), 'flush stays non-throwing for async savers');
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(lines.some((l) => l.startsWith('local store flush failed (') && l.includes('EACCES')),
      'the bounded report carries the error code, got: ' + JSON.stringify(lines));
  } finally { restore(); db.close(); }
});

test('successes stay silent and the sync report path is unchanged (regression guard)', async () => {
  const { db } = await openWith(async () => undefined);
  const { lines, restore } = captureConsoleErrors();
  try {
    db.setSetting('k2', 'v');
    await new Promise((r) => setTimeout(r, PERSIST_DELAY_MS() + 80));
    db.flush();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(lines.length, 0, 'no log line on successful async saves');
  } finally { restore(); db.close(); }

  // sync saver failure still reports (existing behaviour, same wording)
  const syncDb = await LocalDb.open({ storage: { async load() { return null; }, save() { throw new Error('boom'); } } });
  const cap2 = captureConsoleErrors();
  try {
    syncDb.setSetting('k3', 'v');
    await new Promise((r) => setTimeout(r, PERSIST_DELAY_MS() + 80));
    assert.ok(cap2.lines.some((l) => l.startsWith('local store flush failed (')), 'sync failures still report');
  } finally { cap2.restore(); syncDb.close(); }
});

function PERSIST_DELAY_MS() { return 100; } // mirrors src/db.js's debounce constant
