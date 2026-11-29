'use strict';

// Red-first totality guards for provider-faults (28 Nov 2026): fault() is the
// sanitizer every caller funnels hostile fault objects through, so it must be
// total: it returns a sanitized fault or null and never throws, whatever
// shape the detail field arrives in. statusDetail() was already hardened
// against crafted { toString } objects (24 Nov 2026); fault() calls
// String(f.detail) directly and still crashes on one.

const { test } = require('node:test');
const assert = require('node:assert');
const PF = require('../src/provider-faults');

test('a crafted throwing-toString detail cannot crash fault(); it degrades to detail null', () => {
  const hostile = { toString() { throw new Error('boom'); } };
  assert.deepEqual(PF.fault({ code: 'http_error', detail: hostile }), { code: 'http_error', detail: null });
  assert.deepEqual(PF.fault({ code: 'unreachable', detail: hostile }), { code: 'unreachable', detail: null });
  // the Settings path rides the same sanitizer, so it is covered too
  assert.equal(PF.describeFault({ code: 'http_error', detail: hostile }), 'Server error');
});

test('non-token detail shapes are dropped fail-closed, not coerced through', () => {
  assert.deepEqual(PF.fault({ code: 'http_error', detail: [503] }), { code: 'http_error', detail: null });
  assert.deepEqual(PF.fault({ code: 'http_error', detail: Number.NaN }), { code: 'http_error', detail: null });
  assert.deepEqual(PF.fault({ code: 'http_error', detail: { value: 503 } }), { code: 'http_error', detail: null });
});

test('no over-tightening: every whitelisted detail carrier still passes', () => {
  assert.deepEqual(PF.fault({ code: 'http_error', detail: 503 }), { code: 'http_error', detail: '503' });
  assert.deepEqual(PF.fault({ code: 'http_error', detail: '404' }), { code: 'http_error', detail: '404' });
  assert.deepEqual(PF.fault({ code: 'unreachable', detail: 'ECONNRESET' }), { code: 'unreachable', detail: 'ECONNRESET' });
  assert.deepEqual(PF.fault({ code: 'unreachable', detail: 'E_FABRICATED' }), { code: 'unreachable', detail: null });
  assert.deepEqual(PF.fault({ code: 'timeout', detail: 'whatever' }), { code: 'timeout', detail: null });
  assert.equal(PF.fault({ code: 'made_up' }), null);
  assert.equal(PF.fault(null), null);
});
