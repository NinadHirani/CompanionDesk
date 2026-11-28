'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createAuditLog } = require('../src/audit.js');

test('read() never leaks the internal detail object', () => {
  const log = createAuditLog();
  log.append({ actor: 'agent', action: 'tool.run', detail: { count: 3 } });
  const copy = log.read()[0];
  copy.detail.count = 999;
  // The live log must be untouched: its hash was computed over count=3.
  assert.strictEqual(log.read()[0].detail.count, 3);
  assert.deepStrictEqual(log.verify(), { ok: true });
});

test('exportAll() never leaks the internal detail object', () => {
  const log = createAuditLog();
  log.append({ actor: 'agent', action: 'tool.run', detail: { count: 3 } });
  const exported = log.exportAll();
  exported[0].detail.count = 999;
  // The comment on exportAll promises copies only: an external checker's
  // copy must not be able to corrupt the live chain.
  assert.strictEqual(log.read()[0].detail.count, 3);
  assert.deepStrictEqual(log.verify(), { ok: true });
});

test('snapshot() never leaks the internal detail object', () => {
  const log = createAuditLog();
  log.append({ actor: 'agent', action: 'tool.run', detail: { count: 3 } });
  const snap = log.snapshot();
  snap.entries[0].detail.count = 999;
  assert.strictEqual(log.read()[0].detail.count, 3);
  assert.deepStrictEqual(log.verify(), { ok: true });
});

test('a mutated read() copy must not poison a persisted export verified elsewhere', () => {
  const log = createAuditLog();
  log.append({ actor: 'agent', action: 'tool.run', detail: { count: 3 } });
  log.append({ actor: 'user', action: 'connector.run' });
  const mutated = log.read();
  mutated[0].detail.count = 999;
  // A second, independent log hydrated from a GOOD export must verify, and
  // must not have inherited the mutation.
  const fresh = createAuditLog();
  const r = fresh.hydrate({ base: { seq: 0, hash: require('../src/audit.js').GENESIS }, entries: log.exportAll() });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(fresh.read()[0].detail.count, 3);
  assert.deepStrictEqual(fresh.verify(), { ok: true });
});
