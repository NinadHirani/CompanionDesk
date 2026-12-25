'use strict';

// Local resource guard for existing, user-requested web reads. No cache of
// search text/results, no telemetry, no retries or new outbound destinations.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./reliability'));
  else root.CompanionSearchTransport = factory(root.CompanionReliability);
})(typeof self !== 'undefined' ? self : this, function (reliability) {
  const MAX_QUERY_CHARS = 1000;
  const MAX_BODY_BYTES = 1024 * 1024;
  async function readResponse(response, kind) {
    // Actual fetch responses expose a streaming body. Bound both download
    // and decode allocations; fake adapters may supply json/text methods.
    if (!response.body || typeof response.body.getReader !== 'function') {
      return kind === 'json' ? response.json() : response.text();
    }
    const length = response.headers && response.headers.get('content-length');
    if (length && Number(length) > MAX_BODY_BYTES) {
      if (typeof response.body.cancel === 'function') await response.body.cancel().catch(() => {});
      throw new Error('response_too_large');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error('response_too_large');
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    return kind === 'json' ? JSON.parse(text) : text;
  }
  function resultLimit(value) {
    return Number.isInteger(value) ? Math.min(10, Math.max(1, value)) : 5;
  }
  function retryAfter(response, now) {
    const raw = response.headers && typeof response.headers.get === 'function' && response.headers.get('retry-after');
    if (typeof raw !== 'string' || !raw.trim()) return 0;
    const seconds = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw) - now();
    return Number.isFinite(delay) && delay > 0 ? Math.min(delay, Number.MAX_SAFE_INTEGER - now()) : 0;
  }
  function httpFailure(response, reason = 'search_http_error', now = Date.now) {
    if (!response || typeof response.status !== 'number') return { ok: false, reason: 'network_error' };
    return { ok: false, reason, status: response.status, retryAfterMs: retryAfter(response, now) };
  }
  function createSearchTransport({ timeoutMs = 5000, maxConcurrent = 2, now = Date.now, breakerFor = null } = {}) {
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 15000) : 5000;
    const capacity = Number.isInteger(maxConcurrent) && maxConcurrent > 0 ? Math.min(maxConcurrent, 4) : 2;
    const breakers = new Map();
    const cooldowns = new Map();
    let active = 0;
    function breaker(name) {
      if (breakerFor) return breakerFor(name);
      if (!breakers.has(name) && reliability) breakers.set(name, reliability.createCircuitBreaker({ name, now }));
      return breakers.get(name);
    }
    async function run(name, operation, { signal } = {}) {
      if (signal && signal.aborted) return { ok: false, reason: 'cancelled' };
      if (active >= capacity) return { ok: false, reason: 'search_busy' };
      const until = cooldowns.get(name) || 0;
      if (until > now()) return { ok: false, reason: 'rate_limited', retryInMs: until - now() };
      const b = breaker(name);
      const gate = b ? b.allow() : { allowed: true };
      if (!gate.allowed) return { ok: false, reason: gate.reason, retryInMs: gate.retryInMs };
      const controller = new AbortController();
      let timeoutId;
      let abort;
      let deadlineReason = null;
      active++;
      // Hold the slot until the actual operation settles, even if a
      // non-cooperative adapter ignores AbortSignal. A timed-out adapter
      // cannot create an unbounded number of pending network promises.
      const work = Promise.resolve().then(() => controller.signal.aborted ? { ok: false, reason: 'cancelled' } : operation(controller.signal)).finally(() => { active--; });
      const bound = new Promise((resolve) => {
        const finish = (reason) => {
          deadlineReason = reason;
          controller.abort();
          resolve({ ok: false, reason });
        };
        timeoutId = setTimeout(() => finish('timeout'), timeout);
        abort = () => finish('cancelled');
        if (signal) {
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
        }
      });
      let outcome;
      try {
        outcome = await Promise.race([work, bound]);
      } catch (err) {
        outcome = { ok: false, reason: deadlineReason || (err && err.message === 'response_too_large' ? 'response_too_large' : 'network_error') };
      } finally {
        clearTimeout(timeoutId);
        if (signal) signal.removeEventListener('abort', abort);
      }
      if (deadlineReason) outcome = { ok: false, reason: deadlineReason };
      if (!outcome || typeof outcome.ok !== 'boolean') outcome = { ok: false, reason: 'invalid_response' };
      if (outcome.status === 429 || outcome.status === 503) {
        if (Number.isFinite(outcome.retryAfterMs) && outcome.retryAfterMs > 0) {
          cooldowns.set(name, now() + outcome.retryAfterMs);
        }
      }
      if (b) {
        // HTTP refusals and empty results are reachable responses, not
        // connectivity failures. Cancellation is neutral, including a
        // half-open probe (re-open to avoid stranding its one probe slot).
        if (outcome.reason === 'cancelled') {
          if (gate.state === 'half_open') b.recordFailure('cancelled');
        } else if (outcome.reason === 'timeout' || outcome.reason === 'network_error' ||
                   (outcome.reason === 'invalid_response' || outcome.reason === 'response_too_large') || outcome.status === 429 || outcome.status >= 500) {
          b.recordFailure(outcome.reason);
        } else b.recordSuccess();
      }
      return outcome;
    }
    return { run, httpFailure: (response, reason) => httpFailure(response, reason, now) };
  }
  return { createSearchTransport, httpFailure, readResponse, resultLimit, MAX_QUERY_CHARS, MAX_BODY_BYTES };
});
