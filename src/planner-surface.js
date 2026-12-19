'use strict';

// Operator-core G1.1 (master plan), step 3: the user-facing IPC surface for
// the proposal-only planner. One product channel, like schedules:* and
// settings:*. It is NOT part of the Gate 2 agent contract. The renderer
// can ask for a plan and REQUEST a run by id; it can never approve or
// advance one (the confirmation is a native main-side dialog).
//
//   planner:propose { request: string }
//     -> { ok: true, proposal, proposalId? }  a plan the user can READ
//        (executable:false). proposalId is present when main kept the plan
//        so the user may later ask to run it.
//     -> { ok: false, reason }                a typed refusal
//   planner:requestRun { proposalId: string }
//     -> { ok: true, runId, steps } | { ok: false, reason }
//        An ID-only REQUEST. The renderer cannot carry steps, tools or
//        arguments. Main re-validates the stored plan and asks the user in
//        a native dialog the renderer cannot click (decision D1-LIFT,
//        11 Dec 2026). Nothing runs without that click.
//   planner:status { runId: string }
//     -> { ok: true, status } | { ok: false, reason }
//        Read-only. What the run is doing and what it produced, as bounded
//        display text. Step arguments and approval details never travel.
//
// What it keeps:
//   - Strict payload: a plain object with exactly one string field, request.
//   - One proposal in flight at a time. A second call gets reason "busy".
//   - Hard time bound so a stuck model cannot hold the surface forever.
//   - The reply is a JSON-safe clone, so no live object or function from
//     main ever crosses the IPC boundary.
//   - Nothing here calls the run driver, the orchestrator, approvals or
//     persistence directly. It only forwards an id to the injected
//     requestRun, which is the proposal run entry.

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

  function createPlannerSurface({ planner, remember, requestRun, getStatus, timeoutMs = DEFAULT_TIMEOUT_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    const limit = Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT_MS ? timeoutMs : DEFAULT_TIMEOUT_MS;
    let inFlight = false;
    let runInFlight = false;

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
          const proposal = JSON.parse(JSON.stringify(result.proposal));
          const reply = { ok: true, proposal };
          if (typeof remember === 'function' && proposal && proposal.kind === 'plan') {
            let kept = null;
            try { kept = remember(proposal); } catch (e) { kept = null; }
            if (kept && kept.ok === true && typeof kept.proposalId === 'string') reply.proposalId = kept.proposalId;
          }
          return reply;
        } catch (e) {
          return { ok: false, reason: 'planner_failed' };
        } finally {
          if (timer !== null) clearTimer(timer);
          inFlight = false;
        }
      },
      'planner:requestRun': async (payload) => {
        if (typeof requestRun !== 'function') return { ok: false, reason: 'run_unavailable' };
        if (!isPlain(payload)) return { ok: false, reason: 'invalid_payload' };
        const keys = Object.keys(payload);
        if (keys.length !== 1 || keys[0] !== 'proposalId' || typeof payload.proposalId !== 'string') return { ok: false, reason: 'invalid_payload' };
        if (runInFlight) return { ok: false, reason: 'busy' };
        runInFlight = true;
        try {
          const r = await requestRun({ proposalId: payload.proposalId });
          if (!r || r.ok !== true) return { ok: false, reason: r && typeof r.reason === 'string' ? r.reason.slice(0, 40) : 'run_failed' };
          return { ok: true, runId: typeof r.runId === 'string' ? r.runId : null, steps: Number.isInteger(r.steps) ? r.steps : 0 };
        } catch (e) {
          return { ok: false, reason: 'run_failed' };
        } finally {
          runInFlight = false;
        }
      },
    };
    handlers['planner:status'] = async (payload) => {
      if (typeof getStatus !== 'function') return { ok: false, reason: 'status_unavailable' };
      if (!isPlain(payload)) return { ok: false, reason: 'invalid_payload' };
      const keys = Object.keys(payload);
      if (keys.length !== 1 || keys[0] !== 'runId' || typeof payload.runId !== 'string' || payload.runId.length > 128) return { ok: false, reason: 'invalid_payload' };
      try {
        const st = await getStatus(payload.runId);
        if (!st || st.ok !== true || !st.status) return { ok: false, reason: st && typeof st.reason === 'string' ? st.reason.slice(0, 40) : 'status_failed' };
        return { ok: true, status: JSON.parse(JSON.stringify(st.status)) };
      } catch (e) {
        return { ok: false, reason: 'status_failed' };
      }
    };
    return { handlers };
  }
  return { createPlannerSurface, DEFAULT_TIMEOUT_MS };
});
