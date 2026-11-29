'use strict';
// Lane 67bl red-first guards: a workspace store row is judged on the data it
// owns, so every own key must be a plain enumerable data key BEFORE any value
// is read. Object.assign would otherwise copy enumerable symbol keys into the
// frozen stored row outside the field allowlist, and would re-read an
// accessor property when building the stored copy, so a nondeterministic
// getter could pass validation as a short string and be stored past the cap
// (the same validate-with-one-value/store-with-another class fixed on the
// audit entry allowlist and already refused by ipc-contract).
const { test } = require('node:test');
const assert = require('node:assert');
const { createWorkspaceStore } = require('../src/workspace-stores.js');

function makeStore() {
  return createWorkspaceStore({ name: 't', prefix: 't', fields: ['name', 'status'], enums: { status: ['active', 'archived'] } });
}

test('a row with an enumerable symbol key is refused before the symbol can ride into storage', () => {
  const store = makeStore();
  const sym = Symbol('smuggled');
  const row = { name: 'ok', status: 'active' };
  row[sym] = 'unvalidated payload';
  const r = store.add(row);
  assert.equal(r.ok, false, 'a symbol key is outside the declared field allowlist and must be refused');
  assert.equal(r.reason, 'row_symbol_key');
  assert.equal(store.list().length, 0, 'the unvalidated row must not be stored');
  if (store.list().length) assert.equal(Object.getOwnPropertySymbols(store.list()[0]).length, 0);
});

test('an accessor property is refused BEFORE its value is ever read', () => {
  const store = makeStore();
  let reads = 0;
  const row = { name: 'ok', status: 'active' };
  Object.defineProperty(row, 'name', {
    get() { reads += 1; return reads === 1 ? 'short' : 'x'.repeat(500); },
    enumerable: true, configurable: true,
  });
  const r = store.add(row);
  assert.equal(r.ok, false, 'an accessor is not plain data and must be refused');
  assert.equal(r.reason, 'row_accessor_property:name');
  assert.equal(reads, 0, 'the structural check must precede every value read, including validation reads');
  assert.equal(store.list().length, 0);
});

test('a non-enumerable key is refused instead of silently skipped', () => {
  const store = makeStore();
  const row = { name: 'ok', status: 'active' };
  Object.defineProperty(row, 'hidden', { value: 'v', enumerable: false });
  const r = store.add(row);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'row_non_enumerable:hidden');
});

test('rows that are not plain objects stay refused (regression guard for the existing check)', () => {
  const store = makeStore();
  class Row { }
  const inst = new Row();
  inst.name = 'ok';
  inst.status = 'active';
  assert.equal(store.add(inst).ok, false);
});

test('plain valid rows are still accepted, frozen, listed and searched after the hardening', () => {
  const store = makeStore();
  const r = store.add({ name: 'Alpha', status: 'active' });
  assert.equal(r.ok, true);
  assert.ok(Object.isFrozen(r.row));
  assert.equal(store.get(r.row.id).name, 'Alpha');
  assert.deepEqual(store.search('alpha').map(function (x) { return x.id; }), [r.row.id]);
  const bad = store.add({ name: 'b', status: 'nope' });
  assert.equal(bad.ok, false, 'the enum contract must still hold');
});
