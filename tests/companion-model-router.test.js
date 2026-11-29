'use strict';

// Lane 68as (29 Nov 2026): multi-model intelligence routing, spec section 5.

const test = require('node:test');
const assert = require('node:assert');
const { createModelRouter } = require('../src/companion-model-router');

function registry(over) {
  return [
    { id: 'local-small-a', modelClass: 'local-small', free: true, costPer1k: 0, contextWindow: 4000, healthy: () => true },
    { id: 'local-medium-a', modelClass: 'local-medium', free: true, costPer1k: 0, contextWindow: 32000, healthy: () => true },
    { id: 'cloud-free-a', modelClass: 'cloud', free: true, costPer1k: 0, contextWindow: 200000, healthy: () => true },
    { id: 'cloud-paid-a', modelClass: 'cloud', free: false, costPer1k: 0.01, contextWindow: 200000, healthy: () => true },
  ].concat(over || []);
}

test('local first: the smallest sufficient healthy local model wins', () => {
  const r = createModelRouter({ config: {}, registry: registry() });
  const d = r.route({ estimatedTokens: 1200 });
  assert.equal(d.ok, true);
  assert.equal(d.model, 'local-small-a');
  assert.equal(d.reason, 'local_first');
  assert.equal(d.considered.length, 0);        // nothing skipped: first fit won
});

test('context-window awareness: oversized requests move up, small stay local', () => {
  const r = createModelRouter({ config: {}, registry: registry() });
  assert.equal(r.route({ estimatedTokens: 5000 }).model, 'local-medium-a');
  assert.equal(r.route({ estimatedTokens: 5000 }).reason, 'context_window');
});

test('health fallback: unhealthy primaries are skipped and the chain is transparent', () => {
  const reg = registry([
    { id: 'local-small-dead', modelClass: 'local-small', free: true, costPer1k: 0, contextWindow: 2000, healthy: () => false },
  ]);
  const r = createModelRouter({ config: {}, registry: reg });
  const d = r.route({ estimatedTokens: 1000 });
  assert.equal(d.model, 'local-small-a');
  const dead = d.considered.find((c) => c.id === 'local-small-dead');
  assert.equal(dead.skippedBecause, 'unhealthy');
});

test('no cloud without configuration: an all-unhealthy local set refuses rather than clouds', () => {
  const reg = [
    { id: 'local-small-a', modelClass: 'local-small', free: true, costPer1k: 0, contextWindow: 4000, healthy: () => false },
    { id: 'local-medium-a', modelClass: 'local-medium', free: true, costPer1k: 0, contextWindow: 32000, healthy: () => false },
    { id: 'cloud-free-a', modelClass: 'cloud', free: true, costPer1k: 0, contextWindow: 200000, healthy: () => true },
  ];
  const r = createModelRouter({ config: {}, registry: reg });
  const d = r.route({ estimatedTokens: 1000 });
  assert.equal(d.ok, false);
  assert.equal(d.reason, 'no_local_available');   // honest refusal, no covert cloud
  const withCloud = createModelRouter({ config: { models: { cloudFallback: true } }, registry: reg });
  assert.equal(withCloud.route({ estimatedTokens: 1000 }).model, 'cloud-free-a');
});

test('cost-conscious: free tier beats paid; paid only within the configured cap', () => {
  const cfg = { models: { cloudFallback: true, maxCostPerRequestUsd: 0.05 } };
  const r = createModelRouter({ config: cfg, registry: registry() });
  // Force cloud by making locals unhealthy.
  const reg = registry().map((m) => (m.modelClass === 'cloud' ? m : Object.assign({}, m, { healthy: () => false })));
  const r2 = createModelRouter({ config: cfg, registry: reg });
  assert.equal(r2.route({ estimatedTokens: 1000 }).model, 'cloud-free-a');   // free before paid
  const paidOnly = [
    { id: 'cloud-paid-a', modelClass: 'cloud', free: false, costPer1k: 0.01, contextWindow: 200000, healthy: () => true },
  ];
  const costly = createModelRouter({
    config: { models: { cloudFallback: true, maxCostPerRequestUsd: 0.005 } },
    registry: paidOnly,
  });
  const d = costly.route({ estimatedTokens: 1000 });   // 0.01/1k exceeds the 0.005 cap
  assert.equal(d.ok, false);
  assert.equal(d.reason, 'cost_cap_exceeded');
});

test('manual override is respected and honestly reports an unhealthy override', () => {
  const r = createModelRouter({ config: { models: { manualOverride: 'local-medium-a' } }, registry: registry() });
  assert.equal(r.route({ estimatedTokens: 500 }).model, 'local-medium-a');
  assert.equal(r.route({ estimatedTokens: 500 }).reason, 'manual_override');
  const bad = createModelRouter({
    config: { models: { manualOverride: 'local-small-a' } },
    registry: registry().map((m) => (m.modelClass === 'cloud' ? m : Object.assign({}, m, { healthy: () => false }))),
  });
  const d = bad.route({ estimatedTokens: 500 });
  assert.equal(d.ok, false);
  assert.equal(d.reason, 'override_unhealthy');
});
