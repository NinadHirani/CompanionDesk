'use strict';
// Lane 67bm red-first guards: a tool definition is judged once and stored as
// the thing that was judged. validateDefinition reads def.capability (and
// every schema spec) directly, while define() stores freshly read fields and
// a JSON round-trip of def.schema, so an accessor property is read TWICE: a
// nondeterministic getter could pass validation as 'sensitive' and be stored
// as 'read_only' on a critical-name tool (defeating the critical-name
// guard), or pass maxLength 5 and be stored as 100000. A throwing getter
// additionally makes define() crash with a raw TypeError from
// JSON.stringify instead of a typed refusal. The structural check must run
// BEFORE any value is read (same class fixed on the audit entry allowlist,
// the workspace store rows and already refused for tool ARGS).
const { test } = require('node:test');
const assert = require('node:assert');
const { createRegistry, isCriticalName } = require('../src/tool-registry.js');

function baseDef(name) {
  return {
    name: name || 'notes.create',
    description: 'create a note',
    capability: 'reversible_write',
    schema: { properties: { title: { type: 'string', maxLength: 100 } } },
  };
}

test('a nondeterministic capability getter cannot validate as sensitive and store as read_only', () => {
  const reg = createRegistry();
  const def = baseDef('payments.refund');
  assert.equal(isCriticalName('payments.refund'), true, 'the fixture must be a critical name for this test to mean anything');
  let reads = 0;
  Object.defineProperty(def, 'capability', {
    get() { reads += 1; return reads <= 1 ? 'sensitive' : 'read_only'; },
    enumerable: true, configurable: true,
  });
  const r = reg.define(def);
  assert.equal(r.ok, false, 'an accessor is not plain data and must be refused before any value is read');
  assert.deepEqual(r.errors, ['definition_not_plain_data:accessor_property']);
  assert.equal(reads, 0, 'the structural check must precede every value read');
  assert.equal(reg.has('payments.refund'), false, 'nothing may be stored from an unvalidated definition');
});

test('a throwing getter in the schema is refused with a typed error, never a raw TypeError', () => {
  const reg = createRegistry();
  const def = baseDef('notes.create');
  Object.defineProperty(def.schema.properties.title, 'maxLength', {
    get() { throw new TypeError('boom'); },
    enumerable: true, configurable: true,
  });
  let threw = null;
  try { reg.define(def); } catch (e) { threw = e; }
  assert.equal(threw, null, 'define() must never crash on hostile definition structure');
  const r = reg.define(def);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, ['definition_not_plain_data:accessor_property']);
});

test('a nondeterministic maxLength getter cannot pass validation and store past the cap', () => {
  const reg = createRegistry();
  const def = baseDef('notes.create');
  let reads = 0;
  Object.defineProperty(def.schema.properties.title, 'maxLength', {
    get() { reads += 1; return reads <= 1 ? 5 : 100000; },
    enumerable: true, configurable: true,
  });
  const r = reg.define(def);
  assert.equal(r.ok, false, 'the accessor must be refused, not JSON-round-tripped into storage');
  assert.deepEqual(r.errors, ['definition_not_plain_data:accessor_property']);
  assert.equal(reads, 0);
});

test('a symbol key on the schema is refused instead of being silently dropped by the storage round-trip', () => {
  const reg = createRegistry();
  const def = baseDef('notes.create');
  const sym = Symbol('smuggled');
  def.schema[sym] = { hostile: true };
  const r = reg.define(def);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, ['definition_not_plain_data:symbol_key']);
});

test('plain definitions still define, freeze, and validate args exactly as before', () => {
  const reg = createRegistry();
  const ok = reg.define(baseDef('notes.create'));
  assert.deepEqual(ok, { ok: true });
  const stored = reg.get('notes.create');
  assert.equal(stored.capability, 'reversible_write');
  assert.ok(Object.isFrozen(stored));
  assert.deepEqual(reg.validateArgs('notes.create', { title: 'hello' }), { ok: true, errors: [] });
  assert.equal(reg.validateArgs('notes.create', { title: 'x'.repeat(101) }).errors[0], 'string_too_long:title');
  assert.equal(reg.define(baseDef('notes.create')).errors[0], 'duplicate_name');
  const critical = reg.define({ name: 'payments.refund', description: 'refund', capability: 'read_only', schema: { properties: { id: { type: 'string' } } } });
  assert.ok(critical.errors.some((e) => e === 'critical_name_requires_sensitive_or_critical'), 'the critical-name guard must still hold for plain definitions');
});
