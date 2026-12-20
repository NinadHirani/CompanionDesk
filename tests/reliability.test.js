'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeBackoffDelay,
  isRetryableFailure,
  createCircuitBreaker,
  createOfflineDetector,
  executeWithReliability,
  createProviderResilience,
} = require('../src/reliability');

test('computeBackoffDelay bounds equal jitter inside [exp/2, min(cap, exp)]', () => {
  const low = computeBackoffDelay({ attempt: 0, baseDelayMs: 200, maxDelayMs: 1000, random: () => 0 });
  const high = computeBackoffDelay({ attempt: 0, baseDelayMs: 200, maxDelayMs: 1000, random: () => 1 });
  assert.equal(low.ok, true);
  assert.equal(low.delayMs, 100);
  assert.equal(high.delayMs, 200);

  const capped = computeBackoffDelay({ attempt: 10, baseDelayMs: 200, maxDelayMs: 1000, random: () => 0.8 });
  assert.equal(capped.ok, true);
  assert.ok(capped.delayMs >= 500 && capped.delayMs <= 1000);
});

test('computeBackoffDelay honors Retry-After within cap and aborts above cap', () => {
  const ok = computeBackoffDelay({ retryAfterMs: 450, maxDelayMs: 1000 });
  assert.deepEqual(ok, { ok: true, delayMs: 450, honoredRetryAfter: true });

  const tooLong = computeBackoffDelay({ retryAfterMs: 12000, maxDelayMs: 5000 });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.reason, 'retry_after_exceeds_cap');
});

test('isRetryableFailure refuses aborted calls and non-retryable 4xx', () => {
  assert.equal(isRetryableFailure({ aborted: true, status: 503 }), false);
  assert.equal(isRetryableFailure({ code: 'cancelled' }), false);
  assert.equal(isRetryableFailure({ status: 400 }), false);
  assert.equal(isRetryableFailure({ status: 401 }), false);
  assert.equal(isRetryableFailure({ status: 429 }), true);
  assert.equal(isRetryableFailure({ status: 503 }), true);
  assert.equal(isRetryableFailure({ code: 'timeout' }), true);
});

test('circuit breaker opens after threshold, cools down to half_open, closes on success', () => {
  let clock = 1000;
  const breaker = createCircuitBreaker({ name: 'ollama', failureThreshold: 2, cooldownMs: 5000, now: () => clock });

  assert.equal(breaker.allow().allowed, true);
  breaker.recordFailure('timeout');
  assert.equal(breaker.snapshot().state, 'closed');
  breaker.recordFailure('timeout');
  assert.equal(breaker.snapshot().state, 'open');

  const blocked = breaker.allow();
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'circuit_open');
  assert.equal(blocked.retryInMs, 5000);

  clock += 5000;
  const probe = breaker.allow();
  assert.equal(probe.allowed, true);
  assert.equal(probe.state, 'half_open');

  // Second concurrent probe blocked while first is in flight
  assert.equal(breaker.allow().allowed, false);

  breaker.recordSuccess();
  assert.equal(breaker.snapshot().state, 'closed');
  assert.equal(breaker.snapshot().failures, 0);
});

test('circuit breaker re-opens immediately on half_open failure', () => {
  let clock = 0;
  const breaker = createCircuitBreaker({ name: 'gemini', failureThreshold: 1, cooldownMs: 1000, now: () => clock });
  breaker.recordFailure('server_error');
  assert.equal(breaker.snapshot().state, 'open');
  clock += 1000;
  assert.equal(breaker.allow().state, 'half_open');
  breaker.recordFailure('server_error');
  assert.equal(breaker.snapshot().state, 'open');
});

test('offline detector transitions offline -> online and notifies listener', () => {
  const events = [];
  let clock = 100;
  const detector = createOfflineDetector({
    offlineThreshold: 2,
    now: () => clock,
    onChange: (e) => events.push(e),
  });
  assert.equal(detector.isOnline(), true);
  detector.reportNetworkFailure('timeout');
  assert.equal(detector.isOnline(), true);
  detector.reportNetworkFailure('timeout');
  assert.equal(detector.isOnline(), false);
  clock += 500;
  detector.reportNetworkSuccess();
  assert.equal(detector.isOnline(), true);
  assert.equal(events.length, 2);
  assert.equal(events[0].online, false);
  assert.equal(events[1].online, true);

  detector.reportNetworkFailure('ENOTFOUND');
  assert.equal(detector.isOnline(), false);
  detector.setNavigatorOnline(true);
  assert.equal(detector.isOnline(), true);
});

test('executeWithReliability NEVER retries non-idempotent writes', async () => {
  let calls = 0;
  const sleeps = [];
  const res = await executeWithReliability(
    async () => { calls += 1; return { ok: false, status: 503, reason: 'server_error' }; },
    { idempotent: false, maxRetries: 3, sleep: async (ms) => sleeps.push(ms) }
  );
  assert.equal(res.ok, false);
  assert.equal(calls, 1);
  assert.equal(sleeps.length, 0);
  assert.equal(res.retried, false);
});

test('executeWithReliability retries idempotent reads with jittered backoff and recovers', async () => {
  let calls = 0;
  const sleeps = [];
  const res = await executeWithReliability(
    async () => {
      calls += 1;
      if (calls < 3) return { ok: false, status: 503, reason: 'server_error' };
      return { ok: true, data: 'hello' };
    },
    { idempotent: true, maxRetries: 2, baseDelayMs: 100, random: () => 0.5, sleep: async (ms) => sleeps.push(ms) }
  );
  assert.equal(res.ok, true);
  assert.equal(calls, 3);
  assert.equal(res.retried, true);
  assert.deepEqual(sleeps, [75, 150]);
});

test('executeWithReliability fast-fails when offline or breaker open', async () => {
  const r = createProviderResilience({ failureThreshold: 1, cooldownMs: 5000 });
  r.offline.setNavigatorOnline(false);
  let calls = 0;
  const offRes = await executeWithReliability(async () => { calls += 1; return { ok: true }; }, {
    idempotent: true,
    offlineDetector: r.offline,
  });
  assert.equal(offRes.ok, false);
  assert.equal(offRes.reason, 'offline');
  assert.equal(calls, 0);

  r.offline.setNavigatorOnline(true);
  r.breakerFor('ollama').recordFailure('timeout');
  const openRes = await executeWithReliability(async () => { calls += 1; return { ok: true }; }, {
    idempotent: true,
    offlineDetector: r.offline,
    breaker: r.breakerFor('ollama'),
  });
  assert.equal(openRes.ok, false);
  assert.equal(openRes.reason, 'circuit_open');
  assert.equal(calls, 0);
  assert.equal(r.snapshot().breakers.ollama.state, 'open');
});
