'use strict';

// Offline fault simulation for the memory file's persist DURABILITY (lane
// 67bi). The "About me" markdown file is the user's memory source of truth,
// written through a temp-then-rename atomic swap. Before this lane the temp
// was written with writeFileSync and renamed WITHOUT an fsync, the exact
// defect class lanes 67aq/67be/67bg fixed in the store, secure-store and
// connector vault: a power loss right after the rename could leave the "new"
// file with pages the OS never committed, silently replacing good memory
// with a truncated one. These sims pin the durability contract: the temp is
// fsynced BEFORE the rename (a failing fsync fails closed, the previous file
// byte-for-byte intact, no temp left behind, the error propagates), and the
// containing directory is fsynced best-effort after the swap so the swap
// itself survives. Format-neutral on purpose: no bullet, section or
// sensitive-format behavior is touched.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const memory = require('../src/memory');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-memory-durability-'));
  return path.join(dir, 'about-me.md');
}

test('the memory temp file is fsynced to disk before the atomic rename', () => {
  const file = tmpFile();
  memory.addMemory(file, 'Facts', 'durability seed');
  const events = [];
  const origFsync = fs.fsyncSync;
  const origRename = fs.renameSync;
  fs.fsyncSync = (fd) => { events.push('fsync'); return origFsync(fd); };
  fs.renameSync = (a, b) => { events.push('rename'); return origRename(a, b); };
  try {
    memory.addMemory(file, 'Facts', 'durability probe');
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  const firstRename = events.indexOf('rename');
  assert.ok(firstRename !== -1, 'the swap happened');
  assert.ok(events.lastIndexOf('fsync', firstRename - 1) !== -1, 'an fsync must land before the first rename');
  assert.ok(fs.existsSync(file), 'the memory file exists after the write');
});

test('a failing fsync fails closed: the previous file is byte-for-byte intact and no temp lingers', () => {
  const file = tmpFile();
  memory.addMemory(file, 'Facts', 'seed bullet');
  const good = fs.readFileSync(file);
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
  let threw = null;
  try {
    memory.addMemory(file, 'Facts', 'probe bullet');
  } catch (e) { threw = e; }
  finally { fs.fsyncSync = origFsync; }
  assert.ok(threw, 'a failed fsync must fail the write, never rename uncommitted bytes');
  assert.deepEqual(fs.readFileSync(file), good, 'the previous file is byte-for-byte intact');
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.tmp')).length, 0, 'no temp file lingers after the failure');
});

test('the containing directory is fsynced best-effort after the swap', () => {
  const file = tmpFile();
  memory.addMemory(file, 'Facts', 'seed bullet');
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
    memory.addMemory(file, 'Facts', 'probe bullet');
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  const lastRename = seen.map((s) => s.rename).lastIndexOf(true);
  assert.ok(seen.some((s, i) => s.isDir && i > lastRename), 'a directory fsync must follow the swap so the rename itself is durable');
});

test('a refused directory fsync still leaves the write successful', () => {
  const file = tmpFile();
  memory.addMemory(file, 'Facts', 'seed bullet');
  const seen = [];
  const origFsync = fs.fsyncSync;
  const origFstat = fs.fstatSync;
  let swapped = false;
  const origRename = fs.renameSync;
  fs.fsyncSync = (fd) => {
    let isDir = false;
    try { isDir = origFstat(fd).isDirectory(); } catch (e) { /* gone already */ }
    seen.push({ isDir });
    if (isDir && swapped) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    return origFsync(fd);
  };
  fs.renameSync = (a, b) => { swapped = true; return origRename(a, b); };
  let res = null;
  try {
    res = memory.addMemory(file, 'Facts', 'probe bullet');
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  assert.deepEqual(res, { ok: true, text: 'probe bullet' }, 'a refused directory fsync must not fail the write');
  assert.ok(fs.readFileSync(file, 'utf8').includes('- probe bullet'), 'the new bullet landed');
});
