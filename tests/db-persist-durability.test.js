'use strict';

// Offline fault simulation for the local store's persist DURABILITY. The
// atomic swap is only as durable as the bytes it renames: before this lane
// the temp image was written with writeFileSync and renamed WITHOUT an
// fsync, so a power loss right after the rename could leave the "new" store
// image with pages the OS never committed, silently replacing a good store
// with a truncated one. These sims pin the durability contract: the temp
// image is fsynced BEFORE the rename (a failing fsync fails closed, the
// previous image untouched, a sanitized error only), and the containing
// directory is fsynced best-effort after the swap so the swap itself
// survives. Schema-neutral on purpose.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const LocalDb = require('../src/db');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-durability-'));
  return path.join(dir, 'store.db');
}

test('the temp image is fsynced to disk before the atomic rename', async () => {
  const file = tmpStore();
  const events = [];
  const origFsync = fs.fsyncSync;
  const origRename = fs.renameSync;
  fs.fsyncSync = (fd) => { events.push('fsync'); return origFsync(fd); };
  fs.renameSync = (a, b) => { events.push('rename'); return origRename(a, b); };
  try {
    const db = await LocalDb.open({ file });
    db.setSetting('durability_probe', '1');
    await db.flush();
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  assert.ok(events.includes('fsync'), 'the saver never fsynced: the atomic swap renamed bytes the OS had not committed');
  const firstRename = events.indexOf('rename');
  assert.ok(firstRename !== -1, 'the swap happened');
  assert.ok(events.lastIndexOf('fsync', firstRename - 1) !== -1, 'an fsync must land before the first rename');
  assert.ok(fs.existsSync(file), 'the store image exists after the flush');
});

test('a failing fsync fails closed: the previous image is byte-for-byte intact and the error is sanitized', async () => {
  const file = tmpStore();
  const db = await LocalDb.open({ file });
  db.setSetting('seed', '1');
  await db.flush(); // establish a good image
  const good = fs.readFileSync(file);
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
  let threw = null;
  try {
    db.setSetting('durability_probe', '1');
    await db.flush();
  } catch (e) { threw = e; }
  finally { fs.fsyncSync = origFsync; }
  assert.ok(threw, 'a failed fsync must fail the persist, never rename uncommitted bytes');
  assert.match(String(threw.message), /persist_failed_write/, 'a sanitized persistence error, not a raw fs failure');
  assert.deepEqual(fs.readFileSync(file), good, 'the previous image is byte-for-byte intact');
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.tmp')).length, 0, 'no temp file lingers after the failure');
});

test('the containing directory is fsynced best-effort after the swap', async () => {
  const file = tmpStore();
  const seen = [];
  const origFsync = fs.fsyncSync;
  const origFstat = fs.fstatSync;
  const origRename = fs.renameSync;
  fs.fsyncSync = (fd) => {
    let isDir = false;
    try { isDir = origFstat(fd).isDirectory(); } catch (e) { /* gone already */ }
    seen.push({ isDir });
    return origFsync(fd);
  };
  fs.renameSync = (a, b) => { seen.push({ rename: true }); return origRename(a, b); };
  try {
    const db = await LocalDb.open({ file });
    db.setSetting('durability_probe', '1');
    await db.flush();
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  const lastRename = seen.map((s) => s.rename).lastIndexOf(true);
  assert.ok(seen.some((s, i) => s.isDir && i > lastRename), 'a directory fsync must follow the swap so the rename itself is durable');
});
