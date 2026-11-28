'use strict';

// Batch 64 lane A: grant-expiry hardening in the policy engine. Two
// invariants the door never stated but should hold: a grant whose expiry
// is already at or before "now" is dead on arrival and is refused at grant
// time (the ttlMs path refuses ttlMs <= 0 for the same reason), and a
// hydrated row whose expiry predates its grantedAt is an invalid row that
// is skipped, like every other invalid row, never silently restored.

const test = require('node:test');
const assert = require('node:assert');
const { createRegistry, validateDefinition } = require('../src/tool-registry.js');
const { createPolicyEngine } = require('../src/policy-engine.js');

const NOW = 1_700_000_000_000;

function world() {
  const registry = createRegistry();
  const def = { name: 'tool.a', description: 'a harmless reversible tool', capability: 'reversible_write', schema: { properties: { n: { type: 'string', required: true, maxLength: 8 } } } };
  assert.deepEqual(validateDefinition(def), []);
  registry.define(def);
  const engine = createPolicyEngine({ registry, clock: () => NOW });
  return { registry, engine };
}

test('grantTool refuses an expiresAt at or before now (dead-on-arrival grant)', () => {
  const { engine } = world();
  const past = engine.grantTool({ tool: 'tool.a', expiresAt: NOW - 1000 });
  assert.deepEqual(past, { ok: false, reason: 'grant_expiry_invalid' });
  const exact = engine.grantTool({ tool: 'tool.a', expiresAt: NOW });
  assert.deepEqual(exact, { ok: false, reason: 'grant_expiry_invalid' });
});

test('hydrateGrants skips a row whose expiry predates its grant', () => {
  const { engine } = world();
  const r = engine.hydrateGrants([{ tool: 'tool.a', capability: 'reversible_write', grantedAt: NOW, expiresAt: NOW - 1000, revoked: false }]);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.restored, 0);
  assert.strictEqual(r.skipped, 1);
});

test('a live ttl grant still authorizes (no over-tightening)', () => {
  const { engine } = world();
  const g = engine.grantTool({ tool: 'tool.a', ttlMs: 1000 });
  assert.strictEqual(g.ok, true);
  const a = engine.authorize({ tool: 'tool.a', args: { n: 'x' } });
  assert.strictEqual(a.allowed, true);
});
