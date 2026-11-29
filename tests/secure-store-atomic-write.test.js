'use strict';
// Red-first hardening (28 Nov 2026, batch-61 parallel lane): saveKey must
// publish the encrypted key file atomically. A direct writeFileSync at the
// key path can leave torn partial bytes there when a crash or disk error
// hits mid-write: status() then reports configured=true for a key that can
// never decrypt (readKey fails closed to null and the cloud fallback
// silently dies). The write must go to a temp file beside the target and
// rename over it; a failed write must leave no partial file behind.
const test = require('node:test');
const assert = require('node:assert');
const { createSecureStore } = require('../src/secure-store.js');

const KEY = 'AIza' + 'A'.repeat(35);
const TARGET = '/vault/key.bin';

function fakeFs({ failTmpWrite } = {}) {
  const exists = new Set();
  const content = new Map();
  const calls = [];
  const err = (code) => { const e = new Error(code); e.code = code; return e; };
  return {
    calls, exists, content,
    existsSync: (p) => exists.has(String(p)),
    // Lane 67be: the saver writes through an fd (open/write/fsync/close)
    // so the temp cipher can be fsynced before the atomic rename; the fake
    // models the same calls, with the fd carrying the file path. The
    // failTmpWrite sim fires on writeSync, the call the saver makes.
    openSync: (p, flags, mode) => { calls.push(['open', String(p)]); exists.add(String(p)); return String(p); },
    writeSync: (fd, buf) => {
      calls.push(['write', String(fd)]);
      if (failTmpWrite) throw new Error('disk full');
      content.set(String(fd), Buffer.from(buf));
    },
    fsyncSync: (fd) => { calls.push(['fsync', String(fd)]); },
    closeSync: () => {},
    renameSync: (a, b) => {
      calls.push(['rename', String(a), String(b)]);
      exists.delete(String(a)); exists.add(String(b));
      content.set(String(b), content.get(String(a)));
      content.delete(String(a));
    },
    unlinkSync: (p) => { calls.push(['unlink', String(p)]); exists.delete(String(p)); content.delete(String(p)); },
    readFileSync: (p) => { if (!exists.has(String(p))) throw err('ENOENT'); return content.get(String(p)); },
  };
}

const safeStorage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => String(b).replace(/^enc:/, ''),
};

test('a successful save publishes through a rename, never a direct write at the key path', () => {
  const fs = fakeFs();
  const store = createSecureStore({ safeStorage, fs, filePath: TARGET, platform: 'linux' });
  const res = store.saveKey(KEY);
  assert.equal(res.ok, true, 'the save succeeds');
  assert.ok(fs.calls.some((c) => c[0] === 'rename' && c[2] === TARGET), 'the key file is published through a rename over the target');
  assert.ok(!fs.calls.some((c) => c[0] === 'write' && c[1] === TARGET), 'the target path is never written directly');
  assert.equal(store.readKey(), KEY, 'the stored key reads back as the plaintext it was saved from');
});

test('a failed write leaves no torn key file and never damages an existing one', () => {
  const fs = fakeFs({ failTmpWrite: true });
  const store = createSecureStore({ safeStorage, fs, filePath: TARGET, platform: 'linux' });
  const res = store.saveKey(KEY);
  assert.equal(res.ok, false, 'the write failure is refused, not swallowed');
  assert.equal(res.error, 'key_file_write_failed');
  assert.equal(fs.exists.has(TARGET), false, 'a failed write leaves no partial key file on disk');

  fs.exists.add(TARGET);
  fs.content.set(TARGET, Buffer.from('enc:old-key'));
  const res2 = store.saveKey(KEY);
  assert.equal(res2.ok, false);
  assert.equal(fs.readFileSync(TARGET).toString(), 'enc:old-key', 'the previously stored key is untouched');
});
