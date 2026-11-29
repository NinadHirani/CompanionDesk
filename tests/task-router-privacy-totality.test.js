'use strict';
// Lane 67bo red-first guards: the router's contract is "it never guesses,
// never infers". privacyMode is one of exactly 'standard' | 'local_only';
// any other value is not a privacy mode at all, and the current code treats
// it as 'standard', i.e. cloud-ALLOWING. A corrupted settings value
// (undefined coercion, a typo, a foreign string) would silently arm the
// cloud route, the exact opposite of fail-closed. An unrecognized
// privacyMode must refuse with a typed reason before any route is taken.
const { test } = require('node:test');
const assert = require('node:assert');
const { routeTask } = require('../src/task-router.js');

const CLOUD_OPEN = {
  cloudEnabled: true, cloudConsent: true, cloudKeyAvailable: true,
  providerHealth: { ollama: false, gemini: true }, installedModels: [],
};

test('an unrecognized privacyMode string refuses instead of arming the cloud route', () => {
  const d = routeTask({ task: 'chat', privacyMode: 'bogus', ...CLOUD_OPEN });
  assert.equal(d.ok, false, 'a foreign privacyMode is not a privacy mode: refuse, never treat as standard');
  assert.equal(d.reason, 'privacy_mode_invalid');
  assert.equal(d.cloudUsed, false, 'no cloud route may be taken under an invalid privacy mode');
});

test('an absent privacyMode keeps the documented standard default (regression guard)', () => {
  // The destructuring default is part of the module's contract: an ABSENT
  // privacyMode means 'standard'. Only a PRESENT-but-unrecognized value is
  // corruption and must refuse.
  const d = routeTask({ task: 'chat', privacyMode: undefined, ...CLOUD_OPEN, capabilities: { 'gemini-2.0-flash': ['chat'] } });
  assert.equal(d.ok, true, 'the documented standard default is unchanged for an absent privacyMode');
  assert.equal(d.provider, 'gemini');
});

test('a corrupted privacyMode blocks the cloud route even when ollama is healthy and local would serve', () => {
  const d = routeTask({
    task: 'chat', privacyMode: 'local-only', // near-miss spelling
    cloudEnabled: true, cloudConsent: true, cloudKeyAvailable: true,
    providerHealth: { ollama: true, gemini: true },
    installedModels: ['llama3.2:latest'],
  });
  assert.equal(d.ok, false, 'even a local-capable route must not silently proceed under an invalid privacy mode');
  assert.equal(d.reason, 'privacy_mode_invalid');
});

test('the two real privacy modes still behave exactly as before', () => {
  const localOnly = routeTask({ task: 'chat', privacyMode: 'local_only', ...CLOUD_OPEN });
  assert.equal(localOnly.ok, false);
  assert.equal(localOnly.reason, 'privacy_local_only', 'the dedicated local_only refusal reason is unchanged');
  const cloud = routeTask({ task: 'chat', privacyMode: 'standard', ...CLOUD_OPEN, capabilities: { 'gemini-2.0-flash': ['chat'] } });
  assert.equal(cloud.ok, true, 'standard mode with every gate open still routes to cloud');
  assert.equal(cloud.provider, 'gemini');
});
