'use strict';
// Lane 67bq red-first guards: plainDataProblem enforces "plain objects
// (prototype Object.prototype or null)" but never checks an ARRAY's
// prototype. Array.isArray looks at the internal slot, not the prototype,
// so an array whose prototype was replaced (Object.setPrototypeOf) still
// counts as an array here, passes as clean plain data, and canonicalJson
// then calls value.map, which is now attacker-supplied code: digesting
// such a value executes a function chosen by whoever built the argument
// object. A null-prototype array has no .map at all, so canonicalJson
// crashes with a raw TypeError instead of a typed refusal. Both are the
// same validate-with-one-value/execute-hostile-structure class closed on
// audit entries (67bk), workspace rows (67bl) and tool definitions (67bm).
const { test } = require('node:test');
const assert = require('node:assert');
const { plainDataProblem, canonicalJson } = require('../src/digest.js');

test('an array with a replaced prototype is refused as hostile structure, never digested', () => {
  let mapCalls = 0;
  const hostile = [1, 2, 3];
  Object.setPrototypeOf(hostile, {
    map: function (fn) { mapCalls += 1; return Array.prototype.map.call(this, fn); },
  });
  const p = plainDataProblem(hostile);
  assert.equal(p, 'not_plain_array', 'an array with a non-Array.prototype prototype is not plain data');
  assert.equal(mapCalls, 0, 'validation must not execute the hostile map');
  assert.throws(() => canonicalJson(hostile), /canonicalJson: not_plain_array/,
    'canonicalJson refuses with a typed error instead of invoking the hostile map');
  assert.equal(mapCalls, 0, 'canonicalJson never runs the attacker map');
});

test('a null-prototype array is refused with a typed reason instead of crashing canonicalJson', () => {
  const bare = [1, 2, 3];
  Object.setPrototypeOf(bare, null);
  const p = plainDataProblem(bare);
  assert.equal(p, 'not_plain_array');
  assert.throws(() => canonicalJson(bare), /canonicalJson: not_plain_array/,
    'typed refusal, never the raw TypeError from a missing .map');
});

test('nested hostile arrays are found anywhere in the tree, not just at the top', () => {
  const hostile = [{ a: 1 }];
  Object.setPrototypeOf(hostile, { map: Array.prototype.map });
  const p = plainDataProblem({ wrap: { deep: hostile } });
  assert.equal(p, 'not_plain_array');
});

test('ordinary arrays and plain objects digest exactly as before (regression guard)', () => {
  assert.equal(plainDataProblem([1, 'two', { b: true, a: 2 }]), null);
  assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}');
  assert.equal(canonicalJson([3, { x: [null, false] }]), '[3,{"x":[null,false]}]');
  assert.equal(plainDataProblem({ not: [] }), null);
  // the pre-existing refusals stay exact
  assert.equal(plainDataProblem(Object.assign([1], { 2: 3 })), 'sparse_or_extra_array_keys');
  const withGetter = { get bad() { return 1; } };
  assert.equal(plainDataProblem(withGetter), 'accessor_property');
});
