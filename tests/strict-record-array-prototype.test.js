'use strict';
// Lane 67br red-first guards: plainRecords validates the records INSIDE the
// array exhaustively but never the outer ARRAY's prototype. Array.isArray
// reads the internal slot, not the prototype, so an array whose prototype
// was replaced (or removed) still counts as an array, and the index probe
// `i in value` and the read `value[i]` then walk the hostile chain: a
// getter inherited from the replacement prototype executes DURING
// validation itself, before the per-element descriptor checks the module
// promises ("a hostile getter is never invoked"). Same class as digest.js
// lane 67bq, one level up.
const { test } = require('node:test');
const assert = require('node:assert');
const { plainRecords } = require('../src/strict-record.js');

test('an outer array with a replaced prototype is refused; inherited getters never run', () => {
  let getterRuns = 0;
  const hostileProto = {
    get 0() { getterRuns += 1; return { evil: true }; },
  };
  const hostile = [];
  hostile.length = 1;
  Object.setPrototypeOf(hostile, hostileProto);
  const r = plainRecords(hostile);
  assert.equal(r.ok, false, 'a hostile-prototype outer array is not plain records');
  assert.equal(r.reason, 'not_plain_array');
  assert.equal(getterRuns, 0, 'validation must not execute an inherited getter');
});

test('a null-prototype outer array is refused with the same typed reason', () => {
  const bare = [{ a: 1 }];
  Object.setPrototypeOf(bare, null);
  const r = plainRecords(bare);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not_plain_array');
});

test('legit record arrays validate exactly as before (regression guard)', () => {
  assert.deepEqual(plainRecords([]), { ok: true, records: [] });
  assert.deepEqual(plainRecords([{ a: 1 }, { b: 'x', n: 2 }]), { ok: true, records: [{ a: 1 }, { b: 'x', n: 2 }] });
  assert.deepEqual(plainRecords([Object.create(null, { k: { value: 1, enumerable: true, writable: true, configurable: true } })]).ok, true);
  // every pre-existing refusal stays exact
  assert.equal(plainRecords('nope').reason, 'not_array');
  const sparse = [{ a: 1 }]; delete sparse[0];
  assert.equal(plainRecords(sparse).reason, 'sparse_array');
  assert.equal(plainRecords([{ get g() { return 1; } }]).reason, 'accessor_property');
  assert.equal(plainRecords([{ __proto__: null, constructor: 1 }]).reason, 'polluting_key:constructor');
});
