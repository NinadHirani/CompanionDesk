'use strict';

// Offline fault simulation for the credential vault's atomic publish
// DURABILITY (lane 67be, the 67aq contract applied to src/secure-store.js).
// Before this lane saveKey wrote the temp cipher with writeFileSync and
// renamed WITHOUT an fsync, so a power loss right after the rename could
// leave the key file holding ciphertext bytes the OS never committed:
// status() then reports configured=true for a key readKey can never
// decrypt, and the cloud fallback silently dies. The atomic publish is
// only as durable as the bytes it renames. These sims pin the durability
// contract: the temp cipher is fsynced BEFORE the rename (a failing fsync
// fails closed, the previous key file untouched, a sanitized error only),
// the containing directory is fsynced best-effort after the swap, and the
// published file carries mode 0600 even when a stale temp file pre-exists
// (writeFileSync's mode applies only at creation).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSecureStore } = require('../src/secure-store.js');

const KEY = 'AIza' + 'B'.repeat(35);

const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => Buffer.from(b).toString('utf8').replace(/^enc:/, ''),
};

function vaultPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-vault-'));
  return path.join(dir, 'gemini.key.bin');
}

test('the temp cipher file is fsynced to disk before the atomic rename', () => {
  const file = vaultPath();
  const events = [];
  const origFsync = fs.fsyncSync;
  const origRename = fs.renameSync;
  fs.fsyncSync = (fd) => {
    let isDir = false;
    try { isDir = origFsync === null ? false : fs.fstatSync(fd).isDirectory(); } catch (e) { /* gone already */ }
    events.push(isDir ? 'dir-fsync' : 'file-fsync');
    return origFsync(fd);
  };
  fs.renameSync = (a, b) => { events.push('rename'); return origRename(a, b); };
  try {
    const store = createSecureStore({ safeStorage, filePath: file, platform: 'darwin' });
    assert.equal(store.saveKey(KEY).ok, true);
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  const firstRename = events.indexOf('rename');
  assert.ok(firstRename !== -1, 'the atomic swap happened');
  const lastFileFsync = events.lastIndexOf('file-fsync', firstRename - 1);
  assert.ok(lastFileFsync !== -1, 'the temp cipher must be fsynced before the rename, never renamed uncommitted');
  assert.ok(events.includes('dir-fsync'), 'the containing directory is fsynced after the swap');
});

test('a failing fsync fails closed: the previous key file is byte-for-byte intact, no temp lingers', () => {
  const file = vaultPath();
  const store = createSecureStore({ safeStorage, filePath: file, platform: 'darwin' });
  assert.equal(store.saveKey(KEY).ok, true, 'a good save first establishes a stored key');
  const good = fs.readFileSync(file);
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
  let res = null;
  try { res = store.saveKey(KEY); } finally { fs.fsyncSync = origFsync; }
  assert.deepEqual(res, { ok: false, error: 'key_file_write_failed' }, 'a sanitized refusal, never a raw fs error');
  assert.deepEqual(fs.readFileSync(file), good, 'the previously stored key is untouched');
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.tmp')).length, 0, 'no temp file lingers after the failure');
  assert.equal(store.readKey(), KEY, 'the stored key still decrypts after the failed save');
});

test('the published key file carries mode 0600 even when a stale temp file pre-exists', () => {
  const file = vaultPath();
  fs.writeFileSync(file + '.tmp', Buffer.from('stale'), { mode: 0o666 });
  const store = createSecureStore({ safeStorage, filePath: file, platform: 'darwin' });
  const res = store.saveKey(KEY);
  assert.equal(res.ok, true);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'the key file must never publish with wider permissions');
  assert.equal(store.readKey(), KEY);
});

test('a directory fsync that the platform refuses still leaves the save successful', () => {
  const file = vaultPath();
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = (fd) => {
    let isDir = false;
    try { isDir = fs.fstatSync(fd).isDirectory(); } catch (e) { /* gone already */ }
    if (isDir) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    return origFsync(fd);
  };
  try {
    const store = createSecureStore({ safeStorage, filePath: file, platform: 'darwin' });
    const res = store.saveKey(KEY);
    assert.equal(res.ok, true, 'best-effort means best-effort: a refused directory fsync must not fail the save');
    assert.equal(store.readKey(), KEY);
  } finally { fs.fsyncSync = origFsync; }
});
