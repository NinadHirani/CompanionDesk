'use strict';

// Red-first tests for the Gate 4 file-access write CONTENT guard: a write
// with missing or non-string content used to escape execute() as a raw
// TypeError from Buffer.byteLength(undefined) instead of a typed refusal
// that names the target. The policy core now refuses content_required at
// decide(), for the executor and the exists-probe re-decide alike, and an
// empty-string write (a legitimate zero-byte file) still performs.

const test = require('node:test');
const assert = require('node:assert');

const mod = require('../src/agent-tool-file-access.js');

function fakeIo() {
  const calls = [];
  const files = new Map([['/data/todo.txt', 'hello']]);
  const io = {
    exists: async (p) => files.has(p),
    readFile: async (p) => { calls.push(['readFile', p]); return files.get(p); },
    listDir: async (p) => { calls.push(['listDir', p]); return []; },
    writeFile: async (p, content) => { calls.push(['writeFile', p]); files.set(p, content); return Buffer.byteLength(content, 'utf8'); },
    deletePath: async (p) => { calls.push(['deletePath', p]); files.delete(p); },
    mkdir: async (p) => { calls.push(['mkdir', p]); },
  };
  return { io, calls, files };
}

test('a write with missing content is a typed content_required refusal, not a thrown TypeError', async () => {
  const h = fakeIo();
  const r = await mod.createFileAccessTool({ clock: () => 1000, io: h.io })
    .execute({ action: 'write', path: '/data/new.txt', confirmed: true });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'content_required');
  assert.equal(r.action, 'write');
  assert.equal(r.target, '/data/new.txt');
  assert.equal(r.performed, false);
  assert.deepEqual(h.calls, []); // no io call may fire for an invalid write
});

test('a write with non-string content is refused the same way', async () => {
  const h = fakeIo();
  const tool = mod.createFileAccessTool({ clock: () => 1000, io: h.io });
  for (const bad of [42, null, { a: 1 }]) {
    const r = await tool.execute({ action: 'write', path: '/data/new.txt', content: bad, confirmed: true });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'content_required');
    assert.equal(r.target, '/data/new.txt');
  }
  assert.deepEqual(h.calls, []);
});

test('the policy-only propose() stays content-agnostic (a known-new write without content is a valid proposal)', () => {
  const p = mod.createFileAccessPolicy({});
  const r = p.propose({ action: 'write', path: 'C:/data/new.txt', existsHint: false });
  assert.equal(r.ok, true);
  assert.equal(r.requiresConfirmation, false);
  // The refusal is the execution slice's job, where the bytes matter.
  assert.equal(mod.createFileAccessPolicy({}).SANDBOX_NOTE.indexOf('sandbox') !== -1, true);
});

test('the exists-probe path propagates content_required for an unperformable write', async () => {
  const h = fakeIo(); // '/data/new.txt' does not exist, so the probe runs first
  const r = await mod.createFileAccessTool({ clock: () => 1000, io: h.io })
    .execute({ action: 'write', path: '/data/new.txt' }); // no confirmed, no content
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'content_required');
  assert.equal(r.target, '/data/new.txt');
  assert.deepEqual(h.calls, []); // only the read-only exists probe ran; no write io
});

test('an empty-string content stays a valid write (a zero-byte file)', async () => {
  const h = fakeIo();
  const r = await mod.createFileAccessTool({ clock: () => 1000, io: h.io })
    .execute({ action: 'write', path: '/data/empty.txt', content: '', confirmed: true });
  assert.equal(r.ok, true);
  assert.equal(r.performed, true);
  assert.equal(r.bytes, 0);
  assert.equal(h.files.get('/data/empty.txt'), '');
});

test('non-write actions ignore content entirely (unchanged behavior)', async () => {
  const h = fakeIo();
  const tool = mod.createFileAccessTool({ clock: () => 1000, io: h.io });
  const r = await tool.execute({ action: 'read', path: '/data/todo.txt', content: 42 });
  assert.equal(r.ok, true);
  assert.equal(r.content, 'hello');
});
