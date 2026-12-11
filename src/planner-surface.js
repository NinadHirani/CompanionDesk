'use strict';

// Operator-core G1.1 (master plan), step 3: the user-facing IPC surface for
// the proposal-only planner. One product channel, like schedules:* and
// settings:*. It is NOT part of the Gate 2 agent contract, and it grants
// the renderer no ability to start, approve or advance a run.
//
//   planner:propose { request: string }
//     -> { ok: true, proposal }   a plan the user can READ (executable:false)
//     -> { ok: false, reason }    a typed refusal
//
// What it keeps:
//   - Strict payload: a plain object with exactly one string field, request.
//   - One proposal in flight at a time. A second call gets reason "busy".
//   - Hard time bound so a stuck model cannot hold the surface forever.
//   - The reply is a JSON-safe clone, so no live object or function from
//     main ever crosses the IPC boundary.
//   - Nothing here calls the run driver, the orchestrator, approvals or
//     persistence. A proposal is display data only.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionPlannerSurface = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT_TIMEOUT_MS = 120000;
  const MAX_TIMEOUT_MS = 600000;

  function isPlain(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const p = Object.getPrototypeOf(v);
    return p === Object.prototype || p === null;
  }

  function createPlannerSurface({ planner, timeoutMs = DEFAULT_TIMEOUT_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    const limit = Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT_MS ? timeoutMs : DEFAULT_TIMEOUT_MS;
    let inFlight = false;

    const handlers = {
      'planner:propose': async (payload) => {
        if (!planner || typeof planner.propose !== 'function') return { ok: false, reason: 'planner_unavailable' };
        if (!isPlain(payload)) return { ok: false, reason: 'invalid_payload' };
        const keys = Object.keys(payload);
        if (keys.length !== 1 || keys[0] !== 'request' || typeof payload.request !== 'string') return { ok: false, reason: 'invalid_payload' };
        if (inFlight) return { ok: false, reason: 'busy' };
        inFlight = true;
        let timer = null;
        try {
          const timeout = new Promise((resolve) => { timer = setTimer(() => resolve({ ok: false, reason: 'timeout' }), limit); });
          const result = await Promise.race([planner.propose(payload.request), timeout]);
          if (!result || result.ok !== true) {
            const reason = result && typeof result.reason === 'string' ? result.reason.slice(0, 40) : 'planner_failed';
            return { ok: false, reason };
          }
          return { ok: true, proposal: JSON.parse(JSON.stringify(result.proposal)) };
        } catch (e) {
          return { ok: false, reason: 'planner_failed' };
        } finally {
          if (timer !== null) clearTimer(timer);
          inFlight = false;
        }
      },
    };
    return { handlers };
  }
  return { createPlannerSurface, DEFAULT_TIMEOUT_MS };
});
