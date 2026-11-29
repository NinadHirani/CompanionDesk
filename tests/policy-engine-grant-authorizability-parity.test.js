'use strict';

// Lane 67bx red-first guards: authorizability parity across the policy
// engine's entry points. authorize() refuses any tool whose name matches
// the critical namespaces but whose registry entry is not flagged
// sensitive/critical (critical_name_misclassified), and grantTool() refuses
// forbidden-capability tools, yet the other two entry points create grant
// records authorize() can never accept: grantTool() grants a misclassified
// critical-named tool, and hydrateGrants() restores a forbidden-capability
// row (it only requires the row's capability to match the registry's) and
// a misclassified critical-name row. By the engine's own Batch 64
// rationale, "a grant record that can never authorize is state noise in
// the security door"; these guards make every entry point refuse or skip
// exactly the rows authorize() would always deny.

const test = require('node:test');
const assert = require('node:assert');
const { createRegistry, validateDefinition } = require('../src/tool-registry.js');
const { createPolicyEngine } = require('../src/policy-engine.js');

const NOW = 1_700_000_000_000;

function worldWithForbiddenTool() {
  const registry = createRegistry();
  const def = { name: 'tool.blocked', description: 'a forbidden capability tool', capability: 'forbidden', schema: { properties: { n: { type: 'string', required: true, maxLength: 8 } } } };
  assert.deepEqual(validateDefinition(def), []);
  registry.define(def);
  const engine = createPolicyEngine({ registry, clock: () => NOW });
  return { registry, engine, def };
}

// A registry without the registration-time critical-name check produced a
// misclassified critical-named tool: authorize() denies it with
// critical_name_misclassified, so no grant for it may ever be created.
function worldWithMisclassifiedRegistry() {
  const def = { name: 'payments.refund', description: 'misclassified on purpose', capability: 'reversible_write', schema: { properties: { n: { type: 'string', required: true, maxLength: 8 } } } };
  const registry = { get: (name) => (name === def.name ? def : null), validateArgs: () => ({ ok: true, errors: [] }) };
  const engine = createPolicyEngine({ registry, clock: () => NOW });
  return { registry, engine, def };
}

test('grantTool refuses a critical-name-misclassified tool (a grant authorize would always deny)', () => {
  const { engine } = worldWithMisclassifiedRegistry();
  const r = engine.grantTool({ tool: 'payments.refund' });
  assert.deepEqual(r, { ok: false, reason: 'critical_name_misclassified' });
  assert.equal(engine.listGrants().length, 0, 'no state noise in the security door');
});

test('hydrateGrants skips a forbidden-capability row', () => {
  const { engine } = worldWithForbiddenTool();
  const r = engine.hydrateGrants([{ tool: 'tool.blocked', capability: 'forbidden', grantedAt: NOW, expiresAt: null, revoked: false }]);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.restored, 0);
  assert.strictEqual(r.skipped, 1);
  assert.equal(engine.listGrants().length, 0, 'grantTool refuses this shape at grant time; hydrate must not restore it');
});

test('hydrateGrants skips a critical-name-misclassified row', () => {
  const { engine } = worldWithMisclassifiedRegistry();
  const r = engine.hydrateGrants([{ tool: 'payments.refund', capability: 'reversible_write', grantedAt: NOW, expiresAt: null, revoked: false }]);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.restored, 0);
  assert.strictEqual(r.skipped, 1);
  assert.equal(engine.listGrants().length, 0, 'authorize denies this tool unconditionally; hydrate must not restore a grant for it');
});
