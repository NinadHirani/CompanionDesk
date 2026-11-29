'use strict';

// Offline fault simulation for the connector credential vault's atomic
// publish DURABILITY (lane 67bg, the 67aq/67be contract applied to
// src/connector-credential-store.js). Before this lane setCredential wrote
// the temp cipher with writeFileSync and renamed WITHOUT an fsync, so a
// power loss right after the rename could leave a credential file holding
// ciphertext bytes the OS never committed: hasCredential then reports true
// for a credential readCredential can never decrypt, a half-authenticated
// connector. The atomic publish is only as durable as the bytes it
// renames. These sims pin the durability contract: the temp cipher is
// fsynced BEFORE the rename (a failing fsync fails closed, the previous
// credential untouched, the sanitized credential_file_write_failed reason
// only), the containing directory is fsynced best-effort after the swap,
// and the published file carries mode 0600 even when a stale temp file
// pre-exists (writeFileSync's mode applies only at creation).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createConnectorCredentialStore } = require('../src/connector-credential-store.js');

const ID = 'companiondesk-rss';
const SECRET = 'sk-test-0123456789abcdef';

const safeStorage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => Buffer.from(b).toString('utf8').replace(/^enc:/, ''),
};

function vaultDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cd-credvault-'));
}

function makeStore(dir) {
  return createConnectorCredentialStore({ safeStorage, dir, platform: 'linux' });
}

test('the temp cipher file is fsynced to disk before the atomic rename', () => {
  const dir = vaultDir();
  const events = [];
  const origFsync = fs.fsyncSync;
  const origRename = fs.renameSync;
  fs.fsyncSync = (fd) => {
    let isDir = false;
    try { isDir = fs.fstatSync(fd).isDirectory(); } catch (e) { /* gone already */ }
    events.push(isDir ? 'dir-fsync' : 'file-fsync');
    return origFsync(fd);
  };
  fs.renameSync = (a, b) => { events.push('rename'); return origRename(a, b); };
  try {
    assert.equal(makeStore(dir).setCredential(ID, SECRET).ok, true);
  } finally {
    fs.fsyncSync = origFsync;
    fs.renameSync = origRename;
  }
  const firstRename = events.indexOf('rename');
  assert.ok(firstRename !== -1, 'the atomic swap happened');
  assert.ok(events.lastIndexOf('file-fsync', firstRename - 1) !== -1, 'the temp cipher must be fsynced before the rename, never renamed uncommitted');
  assert.ok(events.includes('dir-fsync'), 'the containing directory is fsynced after the swap');
});

test('a failing fsync fails closed: the previous credential is byte-for-byte intact, no temp lingers', () => {
  const dir = vaultDir();
  const store = makeStore(dir);
  assert.equal(store.setCredential(ID, SECRET).ok, true, 'a good save first establishes a stored credential');
  const target = path.join(dir, ID + '.bin');
  const good = fs.readFileSync(target);
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
  let res = null;
  try { res = store.setCredential(ID, SECRET); } finally { fs.fsyncSync = origFsync; }
  assert.deepEqual(res, { ok: false, reason: 'credential_file_write_failed' }, 'a sanitized refusal, never a raw fs error');
  assert.deepEqual(fs.readFileSync(target), good, 'the previously stored credential is untouched');
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')).length, 0, 'no temp file lingers after the failure');
  assert.equal(store.readCredential(ID), SECRET, 'the stored credential still decrypts after the failed save');
});

test('the published credential file carries mode 0600 even when a stale temp file pre-exists', () => {
  const dir = vaultDir();
  fs.writeFileSync(path.join(dir, ID + '.bin.tmp'), Buffer.from('stale'), { mode: 0o666 });
  const store = makeStore(dir);
  const res = store.setCredential(ID, SECRET);
  assert.equal(res.ok, true);
  assert.equal(fs.statSync(path.join(dir, ID + '.bin')).mode & 0o777, 0o600, 'the credential file must never publish with wider permissions');
  assert.equal(store.readCredential(ID), SECRET);
});

test('a directory fsync that the platform refuses still leaves the save successful', () => {
  const dir = vaultDir();
  const origFsync = fs.fsyncSync;
  fs.fsyncSync = (fd) => {
    let isDir = false;
    try { isDir = fs.fstatSync(fd).isDirectory(); } catch (e) { /* gone already */ }
    if (isDir) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    return origFsync(fd);
  };
  try {
    const store = makeStore(dir);
    const res = store.setCredential(ID, SECRET);
    assert.equal(res.ok, true, 'best-effort means best-effort: a refused directory fsync must not fail the save');
    assert.equal(store.readCredential(ID), SECRET);
  } finally { fs.fsyncSync = origFsync; }
});
