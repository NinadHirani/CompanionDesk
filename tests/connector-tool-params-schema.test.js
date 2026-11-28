'use strict';

// Batch 64 lane B: the connector_status run path is dead for any action
// that needs params. The registry refuses unknown argument fields, the
// tool schema declares no params property, and params only exist inside
// execute - so a run call carrying params (repo_read needing a repo, for
// example) is refused as invalid_args before execute's own params checks
// can ever run. The fix declares params in the schema with a new bounded
// object field type; execute keeps its own bounds (defense in depth).

const test = require('node:test');
const assert = require('node:assert');
const { createRegistry, validateDefinition } = require('../src/tool-registry.js');
const { createPolicyEngine } = require('../src/policy-engine.js');
const { CONNECTORS_TOOL_DEFINITION } = require('../src/agent-tool-connectors.js');

const NOW = 1_700_000_000_000;

test('a connector run with params passes argument validation and authorizes', () => {
  const registry = createRegistry();
  assert.deepEqual(validateDefinition(CONNECTORS_TOOL_DEFINITION), [], 'the definition must validate with the params field declared');
  registry.define(CONNECTORS_TOOL_DEFINITION);
  const engine = createPolicyEngine({ registry, clock: () => NOW });
  const g = engine.grantTool({ tool: 'connector_status', ttlMs: 60_000 });
  assert.strictEqual(g.ok, true);
  const a = engine.authorize({ tool: 'connector_status', args: { action: 'run', connector_id: 'github', action_id: 'repo_read', params: { repo: 'NinadHirani/CompanionDesk' } } });
  assert.strictEqual(a.allowed, true);
});

test('an oversized params object is still refused at validation', () => {
  const registry = createRegistry();
  registry.define(CONNECTORS_TOOL_DEFINITION);
  const engine = createPolicyEngine({ registry, clock: () => NOW });
  engine.grantTool({ tool: 'connector_status', ttlMs: 60_000 });
  const big = {};
  for (let i = 0; i < 21; i++) big['k' + i] = 'x';
  const a = engine.authorize({ tool: 'connector_status', args: { action: 'run', connector_id: 'github', action_id: 'repo_read', params: big } });
  assert.strictEqual(a.allowed, false);
  assert.strictEqual(a.reason, 'invalid_args');
});
