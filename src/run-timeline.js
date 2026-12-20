'use strict';

// Master Plan G1.4 — Execution Timeline & Crash Recovery State Machine.
//
// Tracks every run step through explicit states:
//   planning -> waiting_for_approval -> executing -> completed | failed | cancelled | interrupted
// Supports:
//   - Cancelling cleanly at step boundaries (before the next side effect)
//   - Marking in-flight runs as `interrupted` after a restart/crash
//   - Explicit user `resume` or `abort` decision on interrupted runs
//   - "Why is this stuck" plain-English diagnosis
//
// Pure, dual-mode (Node + web UMD).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionRunTimeline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const RUN_STATES = Object.freeze(['planning', 'waiting_for_approval', 'executing', 'paused', 'completed', 'failed', 'cancelled', 'interrupted']);
  const TERMINAL_STATES = Object.freeze({ completed: true, failed: true, cancelled: true });
  const DEFAULT_STUCK_THRESHOLD_MS = 30000;

  function createRunTimeline({ now = Date.now, stuckThresholdMs = DEFAULT_STUCK_THRESHOLD_MS } = {}) {
    const runs = new Map();

    function createRun({ runId, summary = '', steps = [] } = {}) {
      if (!runId || typeof runId !== 'string') return { ok: false, reason: 'invalid_run_id' };
      if (runs.has(runId)) return { ok: false, reason: 'run_exists' };
      const t = now();
      const normalized = steps.map((s, idx) => ({
        id: s.id || 's' + (idx + 1),
        tool: String(s.tool || ''),
        why: String(s.why || ''),
        needsApproval: s.needsApproval === true,
        state: 'pending',
        startedAt: null,
        finishedAt: null,
        error: null,
        evidence: null,
        attempts: 0,
      }));
      const run = {
        runId,
        summary: String(summary || ''),
        state: 'planning',
        cancelRequested: false,
        createdAt: t,
        updatedAt: t,
        steps: normalized,
        events: [{ at: t, type: 'run_created', state: 'planning', stepId: null }],
      };
      runs.set(runId, run);
      return { ok: true, run: snapshot(runId) };
    }

    function transitionRun(run, nextState, type, stepId, detail) {
      const t = now();
      run.state = nextState;
      run.updatedAt = t;
      run.events.push({ at: t, type, state: nextState, stepId: stepId || null, detail: detail || null });
    }

    function stepEvent(runId, stepId, event, extra = {}) {
      const run = runs.get(runId);
      if (!run) return { ok: false, reason: 'run_not_found' };
      if (TERMINAL_STATES[run.state]) return { ok: false, reason: 'run_terminal', state: run.state };
      const step = run.steps.find((s) => s.id === stepId);
      if (!step) return { ok: false, reason: 'step_not_found' };
      const t = now();

      if (event === 'await_approval') {
        step.state = 'waiting_for_approval';
        transitionRun(run, 'waiting_for_approval', 'step_await_approval', stepId);
      } else if (event === 'start') {
        if (run.cancelRequested) {
          step.state = 'cancelled';
          transitionRun(run, 'cancelled', 'run_cancelled_at_boundary', stepId);
          return { ok: false, reason: 'cancelled_at_boundary', run: snapshot(runId) };
        }
        step.state = 'executing';
        step.startedAt = t;
        step.attempts += 1;
        transitionRun(run, 'executing', 'step_started', stepId);
      } else if (event === 'complete') {
        step.state = 'completed';
        step.finishedAt = t;
        step.evidence = extra.evidence || null;
        step.error = null;
        const allDone = run.steps.every((s) => s.state === 'completed');
        transitionRun(run, allDone ? 'completed' : 'executing', 'step_completed', stepId, extra.summary || null);
      } else if (event === 'fail') {
        step.state = 'failed';
        step.finishedAt = t;
        step.error = String(extra.reason || 'failed');
        transitionRun(run, 'failed', 'step_failed', stepId, step.error);
      } else {
        return { ok: false, reason: 'unknown_event' };
      }
      return { ok: true, run: snapshot(runId) };
    }

    function requestCancel(runId) {
      const run = runs.get(runId);
      if (!run) return { ok: false, reason: 'run_not_found' };
      if (TERMINAL_STATES[run.state]) return { ok: false, reason: 'run_terminal' };
      run.cancelRequested = true;
      const anyExecuting = run.steps.some((s) => s.state === 'executing');
      if (!anyExecuting) {
        for (const s of run.steps) {
          if (s.state === 'pending' || s.state === 'waiting_for_approval') s.state = 'cancelled';
        }
        transitionRun(run, 'cancelled', 'run_cancelled', null);
      } else {
        run.updatedAt = now();
        run.events.push({ at: run.updatedAt, type: 'cancel_requested', state: run.state, stepId: null });
      }
      return { ok: true, run: snapshot(runId) };
    }

    // Called on app restart: any non-terminal active run becomes `interrupted`.
    function recoverOnRestart() {
      const interruptedIds = [];
      for (const run of runs.values()) {
        if (!TERMINAL_STATES[run.state] && run.state !== 'interrupted') {
          for (const s of run.steps) {
            if (s.state === 'executing') s.state = 'interrupted';
          }
          transitionRun(run, 'interrupted', 'run_interrupted_on_restart', null);
          interruptedIds.push(run.runId);
        }
      }
      return interruptedIds;
    }

    function resolveInterrupted(runId, action) {
      const run = runs.get(runId);
      if (!run) return { ok: false, reason: 'run_not_found' };
      if (run.state !== 'interrupted') return { ok: false, reason: 'run_not_interrupted' };
      if (action === 'abort') {
        for (const s of run.steps) {
          if (s.state === 'pending' || s.state === 'waiting_for_approval' || s.state === 'interrupted') {
            s.state = 'cancelled';
          }
        }
        transitionRun(run, 'cancelled', 'interrupted_aborted', null);
        return { ok: true, run: snapshot(runId) };
      }
      if (action === 'resume') {
        for (const s of run.steps) {
          if (s.state === 'interrupted') s.state = 'pending';
        }
        transitionRun(run, 'planning', 'interrupted_resumed', null);
        return { ok: true, run: snapshot(runId) };
      }
      return { ok: false, reason: 'invalid_action' };
    }

    function whyStuck(runId) {
      const run = runs.get(runId);
      if (!run) return { ok: false, reason: 'run_not_found' };
      const elapsedMs = Math.max(0, now() - run.updatedAt);
      if (TERMINAL_STATES[run.state]) {
        return { ok: true, stuck: false, state: run.state, message: 'Run is already finished (' + run.state + ').' };
      }
      if (run.state === 'waiting_for_approval') {
        return { ok: true, stuck: true, state: run.state, elapsedMs, message: 'Waiting for your approval before continuing.' };
      }
      if (run.state === 'interrupted') {
        return { ok: true, stuck: true, state: run.state, elapsedMs, message: 'The app stopped mid-run. Choose Resume or Abort.' };
      }
      if (run.state === 'paused') {
        return { ok: true, stuck: true, state: run.state, elapsedMs, message: 'Run is paused. Resume, revise, or cancel from the bar.' };
      }
      if (elapsedMs >= stuckThresholdMs) {
        return { ok: true, stuck: true, state: run.state, elapsedMs, message: 'No step progress for ' + Math.round(elapsedMs / 1000) + 's. You can cancel or retry.' };
      }
      return { ok: true, stuck: false, state: run.state, elapsedMs, message: 'Running normally.' };
    }

    function serialize() {
      return JSON.stringify(Array.from(runs.values()));
    }

    function hydrate(json) {
      runs.clear();
      if (!json) return { ok: true, count: 0 };
      const list = JSON.parse(json);
      if (!Array.isArray(list)) return { ok: false, reason: 'invalid_snapshot' };
      for (const r of list) {
        if (r && typeof r.runId === 'string') runs.set(r.runId, r);
      }
      return { ok: true, count: runs.size };
    }

    function snapshot(runId) {
      const r = runs.get(runId);
      return r ? JSON.parse(JSON.stringify(r)) : null;
    }

    function list() {
      return Array.from(runs.values()).map((r) => JSON.parse(JSON.stringify(r)));
    }

    return {
      createRun,
      stepEvent,
      requestCancel,
      recoverOnRestart,
      resolveInterrupted,
      whyStuck,
      serialize,
      hydrate,
      snapshot,
      list,
    };
  }

  return {
    RUN_STATES,
    TERMINAL_STATES,
    createRunTimeline,
  };
});
