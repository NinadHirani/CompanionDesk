'use strict';

// Master Plan G7.1 — Shared Reliability Layer (gaps only).
//
// `src/ai.js` already owns per-call timeouts, stall detection, cancellation,
// and typed provider faults. This module adds ONLY the missing shared
// primitives so connectors, search, and provider calls reuse one tested core:
//   - Bounded exponential backoff with jitter (deterministic RNG injectable)
//   - Per-provider circuit breaker (closed -> open -> half_open -> closed)
//   - Offline detector (tracks consecutive transport/offline failures + probe)
//   - Idempotent-read retry helper (writes / side effects are NEVER retried)
//
// Pure, dual-mode (Node + web UMD), zero network, zero timers required when
// caller injects `sleep` and `now`.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionReliability = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT_BASE_DELAY_MS = 150;
  const DEFAULT_MAX_DELAY_MS = 5000;
  const DEFAULT_MAX_RETRIES = 2;
  const DEFAULT_BREAKER_THRESHOLD = 3;
  const DEFAULT_BREAKER_COOLDOWN_MS = 30000;
  const DEFAULT_HALF_OPEN_PROBES = 1;
  const RETRYABLE_HTTP_STATUS = Object.freeze({ 429: true, 502: true, 503: true, 504: true });
  const RETRYABLE_CODES = Object.freeze({
    offline: true,
    timeout: true,
    unreachable: true,
    network_error: true,
    rate_limited: true,
    server_error: true,
    ECONNRESET: true,
    ETIMEDOUT: true,
    EAI_AGAIN: true,
  });

  function isFinitePositive(n, fallback) {
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : fallback;
  }

  function isNonNegativeInt(n, fallback) {
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  }

  // Full-jitter exponential backoff bounded in [0, cap].
  // `retryAfterMs` (if provided and within maxDelayMs) overrides jitter so
  // servers asking to wait are honored; values above maxDelayMs signal abort.
  function computeBackoffDelay({
    attempt = 0,
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    jitter = true,
    random = Math.random,
    retryAfterMs = null,
  } = {}) {
    const base = isFinitePositive(baseDelayMs, DEFAULT_BASE_DELAY_MS);
    const max = isFinitePositive(maxDelayMs, DEFAULT_MAX_DELAY_MS);
    if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs >= 0) {
      if (retryAfterMs > max) return { ok: false, reason: 'retry_after_exceeds_cap', delayMs: null };
      return { ok: true, delayMs: Math.round(retryAfterMs), honoredRetryAfter: true };
    }
    const exp = Math.min(max, base * Math.pow(2, Math.max(0, attempt)));
    if (!jitter) return { ok: true, delayMs: Math.round(exp), honoredRetryAfter: false };
    const r = typeof random === 'function' ? random() : Math.random();
    const clamped = Math.max(0, Math.min(1, Number.isFinite(r) ? r : 0.5));
    // Equal jitter: [exp/2, exp] avoids zero-delay retry storms while guaranteeing spread.
    const delay = Math.round(exp * 0.5 + clamped * exp * 0.5);
    return { ok: true, delayMs: Math.min(max, delay), honoredRetryAfter: false };
  }

  function isRetryableFailure(info) {
    if (!info || typeof info !== 'object') return false;
    if (info.aborted === true || info.code === 'aborted' || info.code === 'cancelled') return false;
    if (typeof info.status === 'number' && RETRYABLE_HTTP_STATUS[info.status]) return true;
    if (typeof info.code === 'string' && RETRYABLE_CODES[info.code]) return true;
    return false;
  }

  // Per-provider circuit breaker: closed -> open -> half_open -> closed.
  function createCircuitBreaker({
    name = 'provider',
    failureThreshold = DEFAULT_BREAKER_THRESHOLD,
    cooldownMs = DEFAULT_BREAKER_COOLDOWN_MS,
    halfOpenMaxProbes = DEFAULT_HALF_OPEN_PROBES,
    now = Date.now,
  } = {}) {
    const threshold = Math.max(1, isNonNegativeInt(failureThreshold, DEFAULT_BREAKER_THRESHOLD));
    const cooldown = isFinitePositive(cooldownMs, DEFAULT_BREAKER_COOLDOWN_MS);
    const maxProbes = Math.max(1, isNonNegativeInt(halfOpenMaxProbes, DEFAULT_HALF_OPEN_PROBES));

    let state = 'closed';
    let failures = 0;
    let openedAt = null;
    let halfOpenProbes = 0;
    let lastErrorCode = null;
    let lastTransitionAt = now();

    function transition(next) {
      if (state !== next) {
        state = next;
        lastTransitionAt = now();
      }
    }

    function allow() {
      const t = now();
      if (state === 'closed') return { allowed: true, state };
      if (state === 'open') {
        if (openedAt !== null && t - openedAt >= cooldown) {
          transition('half_open');
          halfOpenProbes = 1;
          return { allowed: true, state };
        }
        const retryInMs = openedAt === null ? cooldown : Math.max(0, cooldown - (t - openedAt));
        return { allowed: false, state, reason: 'circuit_open', retryInMs };
      }
      // half_open
      if (halfOpenProbes < maxProbes) {
        halfOpenProbes += 1;
        return { allowed: true, state };
      }
      return { allowed: false, state, reason: 'circuit_half_open_busy', retryInMs: 0 };
    }

    function recordSuccess() {
      failures = 0;
      openedAt = null;
      halfOpenProbes = 0;
      lastErrorCode = null;
      transition('closed');
    }

    function recordFailure(code) {
      lastErrorCode = typeof code === 'string' ? code : 'error';
      if (state === 'half_open') {
        openedAt = now();
        halfOpenProbes = 0;
        transition('open');
        return;
      }
      failures += 1;
      if (failures >= threshold) {
        openedAt = now();
        transition('open');
      }
    }

    function reset() {
      failures = 0;
      openedAt = null;
      halfOpenProbes = 0;
      lastErrorCode = null;
      transition('closed');
    }

    function snapshot() {
      return {
        name,
        state,
        failures,
        threshold,
        cooldownMs: cooldown,
        openedAt,
        lastErrorCode,
        lastTransitionAt,
      };
    }

    return { allow, recordSuccess, recordFailure, reset, snapshot };
  }

  // Offline detector: tracks connectivity transitions without assuming browser APIs.
  function createOfflineDetector({
    offlineThreshold = 2,
    now = Date.now,
    onChange = null,
  } = {}) {
    const threshold = Math.max(1, isNonNegativeInt(offlineThreshold, 2));
    let online = true;
    let consecutiveFailures = 0;
    let lastChangeAt = now();
    let lastOnlineAt = now();
    let lastOfflineAt = null;

    function emit(nextOnline) {
      if (online === nextOnline) return;
      online = nextOnline;
      lastChangeAt = now();
      if (online) lastOnlineAt = lastChangeAt;
      else lastOfflineAt = lastChangeAt;
      if (typeof onChange === 'function') {
        try { onChange({ online, at: lastChangeAt }); } catch (_) { /* listener errors never break detector */ }
      }
    }

    function reportNetworkSuccess() {
      consecutiveFailures = 0;
      emit(true);
    }

    function reportNetworkFailure(reason) {
      if (reason === 'ENOTFOUND' || reason === 'ENETUNREACH' || reason === 'offline') {
        consecutiveFailures = threshold;
        emit(false);
        return;
      }
      consecutiveFailures += 1;
      if (consecutiveFailures >= threshold) emit(false);
    }

    function setNavigatorOnline(isOnline) {
      if (isOnline === false) {
        consecutiveFailures = threshold;
        emit(false);
      } else if (isOnline === true) {
        consecutiveFailures = 0;
        emit(true);
      }
    }

    function isOnline() { return online; }

    function status() {
      return {
        online,
        state: online ? 'online' : 'offline',
        consecutiveFailures,
        lastChangeAt,
        lastOnlineAt,
        lastOfflineAt,
      };
    }

    return { reportNetworkSuccess, reportNetworkFailure, setNavigatorOnline, isOnline, status };
  }

  function defaultSleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Execute an async call with circuit breaker + jittered retry.
  // HARD RULE: writes/side effects (`idempotent !== true`) are NEVER retried.
  async function executeWithReliability(fn, {
    idempotent = false,
    maxRetries = DEFAULT_MAX_RETRIES,
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    jitter = true,
    random = Math.random,
    sleep = defaultSleep,
    breaker = null,
    offlineDetector = null,
    classifyError = null,
    signal = null,
  } = {}) {
    if (typeof fn !== 'function') throw new TypeError('executeWithReliability requires a function');

    if (offlineDetector && typeof offlineDetector.isOnline === 'function' && !offlineDetector.isOnline()) {
      return { ok: false, reason: 'offline', attempts: 0, retried: false };
    }

    if (breaker) {
      const gate = breaker.allow();
      if (!gate.allowed) {
        return {
          ok: false,
          reason: gate.reason,
          retryInMs: gate.retryInMs,
          attempts: 0,
          retried: false,
        };
      }
    }

    const allowedRetries = idempotent === true ? Math.min(5, isNonNegativeInt(maxRetries, DEFAULT_MAX_RETRIES)) : 0;
    let lastFailure = null;

    for (let attempt = 0; attempt <= allowedRetries; attempt++) {
      if (signal && signal.aborted) {
        return { ok: false, reason: 'cancelled', attempts: attempt, retried: attempt > 0 };
      }
      try {
        const value = await fn({ attempt });
        if (value && typeof value === 'object' && value.ok === false) {
          const info = {
            code: value.code || value.reason,
            status: value.status,
            retryAfterMs: value.retryAfterMs,
            aborted: value.aborted === true,
          };
          lastFailure = value;
          const retryable = isRetryableFailure(info);
          if (breaker && (retryable || info.code === 'http_error' || info.status >= 500)) {
            breaker.recordFailure(info.code || String(info.status || 'error'));
          }
          if (offlineDetector && (info.code === 'offline' || info.code === 'ENOTFOUND' || info.code === 'ENETUNREACH' || info.code === 'unreachable')) {
            offlineDetector.reportNetworkFailure(info.code);
          }
          if (!retryable || attempt >= allowedRetries) {
            return {
              ok: false,
              reason: value.reason || info.code || 'failed',
              result: value,
              attempts: attempt + 1,
              retried: attempt > 0,
            };
          }
          const backoff = computeBackoffDelay({
            attempt,
            baseDelayMs,
            maxDelayMs,
            jitter,
            random,
            retryAfterMs: info.retryAfterMs,
          });
          if (!backoff.ok) {
            return {
              ok: false,
              reason: backoff.reason,
              result: value,
              attempts: attempt + 1,
              retried: attempt > 0,
            };
          }
          await sleep(backoff.delayMs);
          continue;
        }
        if (breaker) breaker.recordSuccess();
        if (offlineDetector) offlineDetector.reportNetworkSuccess();
        return { ok: true, value, attempts: attempt + 1, retried: attempt > 0 };
      } catch (err) {
        const classified = typeof classifyError === 'function'
          ? classifyError(err)
          : {
              code: (err && (err.code || err.name)) || 'error',
              status: err && err.status,
              retryAfterMs: err && err.retryAfterMs,
              aborted: Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')),
            };
        lastFailure = classified;
        const retryable = isRetryableFailure(classified);
        if (breaker && !classified.aborted) breaker.recordFailure(classified.code);
        if (offlineDetector && (classified.code === 'ENOTFOUND' || classified.code === 'ENETUNREACH' || classified.code === 'offline' || classified.code === 'unreachable')) {
          offlineDetector.reportNetworkFailure(classified.code);
        }
        if (!retryable || attempt >= allowedRetries) {
          return {
            ok: false,
            reason: classified.aborted ? 'cancelled' : (classified.code || 'failed'),
            error: classified,
            attempts: attempt + 1,
            retried: attempt > 0,
          };
        }
        const backoff = computeBackoffDelay({
          attempt,
          baseDelayMs,
          maxDelayMs,
          jitter,
          random,
          retryAfterMs: classified.retryAfterMs,
        });
        if (!backoff.ok) {
          return {
            ok: false,
            reason: backoff.reason,
            error: classified,
            attempts: attempt + 1,
            retried: attempt > 0,
          };
        }
        await sleep(backoff.delayMs);
      }
    }

    return { ok: false, reason: 'failed', error: lastFailure, attempts: allowedRetries + 1, retried: allowedRetries > 0 };
  }

  function createProviderResilience({
    providers = ['ollama', 'gemini', 'openai_compat', 'anthropic'],
    failureThreshold = DEFAULT_BREAKER_THRESHOLD,
    cooldownMs = DEFAULT_BREAKER_COOLDOWN_MS,
    now = Date.now,
    onOfflineChange = null,
  } = {}) {
    const offline = createOfflineDetector({ now, onChange: onOfflineChange });
    const breakers = new Map();
    for (const p of providers) {
      breakers.set(p, createCircuitBreaker({ name: p, failureThreshold, cooldownMs, now }));
    }
    function breakerFor(name) {
      if (!breakers.has(name)) {
        breakers.set(name, createCircuitBreaker({ name, failureThreshold, cooldownMs, now }));
      }
      return breakers.get(name);
    }
    function snapshot() {
      const map = {};
      for (const [k, b] of breakers.entries()) map[k] = b.snapshot();
      return { offline: offline.status(), breakers: map };
    }
    return { offline, breakerFor, snapshot };
  }

  return {
    DEFAULT_BASE_DELAY_MS,
    DEFAULT_MAX_DELAY_MS,
    DEFAULT_MAX_RETRIES,
    DEFAULT_BREAKER_THRESHOLD,
    DEFAULT_BREAKER_COOLDOWN_MS,
    computeBackoffDelay,
    isRetryableFailure,
    createCircuitBreaker,
    createOfflineDetector,
    executeWithReliability,
    createProviderResilience,
  };
});
