'use strict';

// Red-first guards for the audit entry allowlist's structural side (29 Nov
// 2026). sanitize() judged entries and their detail on Object.keys() and
// direct value reads, so an accessor property could pass validation with one
// value and store another (the exact class ipc-contract.js refuses: "a
// spread copy invokes enumerable getters and carries enumerable symbol keys,
// so validation must reject every one of them before any value is read or
// copied"), and enumerable symbol keys rode into the frozen stored entry and
// its exports outside the declared field allowlist. The fix refuses
// accessor, symbol and non-enumerable keys, and non-plain prototypes, on
// both the entry and its detail BEFORE any value is read, mirroring the
// ipc-contract precedent.

const test = require('node:test');
const assert = require('node:assert');
const { createAuditLog } = require('../src/audit.js');

test('an accessor detail value is refused before the getter is ever read, never stored', () => {
  const log = createAuditLog();
  let reads = 0;
  const detail = {};
  Object.defineProperty(detail, 'count', {
    enumerable: true,
    get() { reads += 1; return reads === 1 ? 'short' : 'x'.repeat(500); },
  });
  const r = log.append({ actor: 'agent', action: 'tool.run', detail });
  assert.equal(r.ok, false, 'the append is refused');
  assert.ok(r.errors.some((e) => e.startsWith('detail_accessor_property:')),
    'the refusal names the accessor key: ' + JSON.stringify(r.errors));
  assert.equal(reads, 0, 'the getter is never invoked: the descriptor check precedes every value read');
  assert.equal(log.length, 0, 'nothing was stored');
});

test('a nondeterministic accessor on the entry itself cannot swap the validated value', () => {
  const log = createAuditLog();
  let reads = 0;
  const entry = {};
  Object.defineProperty(entry, 'actor', {
    enumerable: true,
    get() { reads += 1; return reads === 1 ? 'agent' : 'user'; },
  });
  entry.action = 'tool.run';
  const r = log.append(entry);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.startsWith('accessor_property:')), JSON.stringify(r.errors));
  assert.equal(reads, 0, 'the getter is never invoked');
  assert.equal(log.length, 0, 'nothing was stored');
});

test('symbol keys on the entry and inside detail are refused, never stored', () => {
  const log = createAuditLog();
  const entry = { actor: 'user', action: 'tool.run' };
  entry[Symbol('smuggled')] = 'data';
  let r = log.append(entry);
  assert.equal(r.ok, false);
  assert.ok(r.errors.includes('symbol_key'), JSON.stringify(r.errors));

  const detail = { count: 1 };
  detail[Symbol('smuggled')] = 'data';
  r = log.append({ actor: 'user', action: 'tool.run', detail });
  assert.equal(r.ok, false);
  assert.ok(r.errors.includes('detail_symbol_key'), JSON.stringify(r.errors));
  assert.equal(log.length, 0, 'neither refusal stored an entry');
});

test('a non-enumerable own key is refused, not silently skipped', () => {
  const log = createAuditLog();
  const entry = { actor: 'user', action: 'tool.run' };
  Object.defineProperty(entry, 'hidden', { enumerable: false, value: 'x' });
  const r = log.append(entry);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.startsWith('non_enumerable:')), JSON.stringify(r.errors));
  assert.equal(log.length, 0);
});

test('a non-plain entry prototype is refused', () => {
  const log = createAuditLog();
  class Entry { }
  const e = new Entry();
  e.actor = 'user';
  e.action = 'tool.run';
  const r = log.append(e);
  assert.equal(r.ok, false);
  assert.ok(r.errors.includes('entry_not_object'), JSON.stringify(r.errors));
  assert.equal(log.length, 0);
});

test('plain entries keep appending and the chain keeps verifying', () => {
  const log = createAuditLog();
  const r = log.append({
    actor: 'agent', action: 'tool.run', decision: 'allowed', reason: 'policy_ok', detail: { count: 3 },
  });
  assert.equal(r.ok, true);
  assert.equal(log.length, 1);
  assert.deepStrictEqual(log.verify(), { ok: true });
});
