'use strict';
// Lane 67ck red-first guards: rule 3 of the registry says bounded sizes, but
// an 'object'-typed argument field bounded only its own key count. plainData
// checks guarantee shape, never size, so a nested string of any length (or a
// nested array of any length) inside an object field passed validation and
// would reach the tool implementation. Every string at any depth under an
// object field must be bounded at LIMITS.maxString, every array at
// LIMITS.maxArray, every object at LIMITS.maxObjectKeys - the same bounds
// their dedicated types enforce at the top level - and the error must name
// the field and the specific bound that fired.
const { test } = require('node:test');
const assert = require('node:assert');
const { createRegistry, LIMITS } = require('../src/tool-registry.js');

function baseDef() {
  return {
    name: 'notes.compose',
    description: 'compose a note from structured payload',
    capability: 'read_only',
    schema: { properties: { payload: { type: 'object', maxKeys: 8 } } },
  };
}

test('a nested string longer than maxString inside an object field is refused', () => {
  const reg = createRegistry();
  assert.equal(reg.define(baseDef()).ok, true);
  const r = reg.validateArgs('notes.compose', { payload: { body: 'x'.repeat(LIMITS.maxString + 1) } });
  assert.equal(r.ok, false, 'an unbounded nested string violates the bounded-sizes rule');
  assert.deepEqual(r.errors, ['object_value_too_large:payload:string_too_long']);
});

test('a deeply nested long string inside an object field is refused too', () => {
  const reg = createRegistry();
  assert.equal(reg.define(baseDef()).ok, true);
  const r = reg.validateArgs('notes.compose', { payload: { outer: { inner: ['y'.repeat(LIMITS.maxString + 1)] } } });
  assert.equal(r.ok, false, 'the bound must reach every depth, not just the first level');
  assert.deepEqual(r.errors, ['object_value_too_large:payload:string_too_long']);
});

test('a nested array longer than maxArray inside an object field is refused', () => {
  const reg = createRegistry();
  assert.equal(reg.define(baseDef()).ok, true);
  const items = [];
  for (let i = 0; i <= LIMITS.maxArray; i += 1) items.push('a');
  const r = reg.validateArgs('notes.compose', { payload: { tags: items } });
  assert.equal(r.ok, false, 'an unbounded nested array violates the bounded-sizes rule');
  assert.deepEqual(r.errors, ['object_value_too_large:payload:array_too_long']);
});

test('a nested object with more than maxObjectKeys keys inside an object field is refused', () => {
  const reg = createRegistry();
  assert.equal(reg.define(baseDef()).ok, true);
  const nested = {};
  for (let i = 0; i <= LIMITS.maxObjectKeys; i += 1) nested['k' + i] = true;
  const r = reg.validateArgs('notes.compose', { payload: { meta: nested } });
  assert.equal(r.ok, false, 'an unbounded nested object violates the bounded-sizes rule');
  assert.deepEqual(r.errors, ['object_value_too_large:payload:too_many_keys']);
});

test('values exactly at every bound still validate', () => {
  const reg = createRegistry();
  assert.equal(reg.define(baseDef()).ok, true);
  const nested = {};
  for (let i = 0; i < LIMITS.maxObjectKeys; i += 1) nested['k' + i] = 'z'.repeat(LIMITS.maxString);
  const tags = [];
  for (let i = 0; i < LIMITS.maxArray; i += 1) tags.push('t');
  const r = reg.validateArgs('notes.compose', { payload: { body: 'x'.repeat(LIMITS.maxString), tags, meta: nested } });
  assert.deepEqual(r, { ok: true, errors: [] }, 'at-limit values are exactly what the bounds allow');
});

test('a small well-formed object still validates untouched', () => {
  const reg = createRegistry();
  assert.equal(reg.define(baseDef()).ok, true);
  const r = reg.validateArgs('notes.compose', { payload: { title: 'hello', n: 3, flag: true, nil: null } });
  assert.deepEqual(r, { ok: true, errors: [] }, 'the fix must add bounds, not refuse ordinary payloads');
});
