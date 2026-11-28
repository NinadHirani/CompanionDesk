'use strict';

// Batch 65 lane A: offline fault simulations for the local store's open
// path. The saver is documented fail-closed (atomic swap, error codes
// only, no in-place write); the LOAD side has no such statement. These
// sims pin what open() must do when the saved image is not trustworthy:
// a corrupt / non-SQLite image must never hand back a writable store
// whose first flush would overwrite the real (good) file with
// garbage-derived bytes, and a storage.load() that throws must fail the
// open, never silently start an empty store that a later flush would
// persist over the real one. Schema-neutral on purpose: no course or
// planner rows are involved.

const test = require('node:test');
const assert = require('node:assert');
const LocalDb = require('../src/db');

const CORRUPT = Buffer.from(
  'this is definitely not a sqlite database image, just ASCII text ' +
  'padding long enough to be a plausible truncated store.........',
  'utf8'
);

test('a corrupt saved image fails closed: no writable store comes back', async () => {
  let opened = null;
  try {
    opened = await LocalDb.open({ storage: { load: async () => CORRUPT, save: async () => {} } });
  } catch (e) {
    opened = null;
  }
  if (opened) {
    let threw = false;
    try { await opened.flush(); } catch (e) { threw = true; }
    assert.ok(threw, 'a store opened from a corrupt image must not flush silently');
  }
});

test('a throwing storage.load fails the open; nothing writable is returned', async () => {
  let opened = null;
  try {
    opened = await LocalDb.open({ storage: { load: async () => { throw new Error('disk_unreadable'); }, save: async () => {} } });
  } catch (e) {
    opened = null;
  }
  assert.equal(opened, null, 'a failed load must fail the open, never start an empty store');
});
