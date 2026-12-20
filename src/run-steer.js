'use strict';

// Master Plan G1.9 — Interrupt & Steer.
//
// Lets the user pause, cancel, or revise the remaining steps of a running plan
// from the command bar or voice between steps.
// CRITICAL INVARIANT: a revised plan is ALWAYS emitted as a fresh non-executable
// proposal (`executable: false`, `inheritedApprovals: 0`, `needsFreshConfirmation: true`).
// It NEVER inherits any approval from the previous run.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionRunSteer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createRunSteerController({ now = Date.now } = {}) {
    const active = new Map();

    function register({ runId, proposalId = null, steps = [] } = {}) {
      if (!runId) return { ok: false, reason: 'invalid_run_id' };
      active.set(runId, {
        runId,
        proposalId,
        state: 'running',
        steps: steps.map((s) => Object.assign({}, s)),
        completedStepIds: new Set(),
        revisions: 0,
        updatedAt: now(),
      });
      return { ok: true, runId };
    }

    function markCompleted(runId, stepId) {
      const r = active.get(runId);
      if (!r) return { ok: false, reason: 'run_not_found' };
      r.completedStepIds.add(stepId);
      r.updatedAt = now();
      return { ok: true };
    }

    function pause(runId, { userInitiated = false } = {}) {
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      const r = active.get(runId);
      if (!r) return { ok: false, reason: 'run_not_found' };
      if (r.state === 'cancelled') return { ok: false, reason: 'already_cancelled' };
      r.state = 'paused';
      r.updatedAt = now();
      return { ok: true, state: 'paused', runId };
    }

    function resume(runId, { userInitiated = false } = {}) {
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      const r = active.get(runId);
      if (!r) return { ok: false, reason: 'run_not_found' };
      if (r.state !== 'paused') return { ok: false, reason: 'not_paused' };
      r.state = 'running';
      r.updatedAt = now();
      return { ok: true, state: 'running', runId };
    }

    function cancel(runId, { userInitiated = false } = {}) {
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      const r = active.get(runId);
      if (!r) return { ok: false, reason: 'run_not_found' };
      r.state = 'cancelled';
      r.updatedAt = now();
      return { ok: true, state: 'cancelled', runId, stoppedBeforeNextSideEffect: true };
    }

    // Revise remaining steps from typed/spoken feedback.
    // Returns a brand-new proposal descriptor that strips every prior approval token.
    function reviseRemaining(runId, { instruction = '', proposedSteps = [], userInitiated = false } = {}) {
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      const r = active.get(runId);
      if (!r) return { ok: false, reason: 'run_not_found' };
      if (r.state === 'cancelled') return { ok: false, reason: 'already_cancelled' };
      if (typeof instruction !== 'string' || instruction.trim().length === 0) {
        return { ok: false, reason: 'instruction_empty' };
      }
      if (!Array.isArray(proposedSteps) || proposedSteps.length === 0) {
        return { ok: false, reason: 'no_revised_steps' };
      }
      r.state = 'paused';
      r.revisions += 1;
      r.updatedAt = now();

      const sanitized = proposedSteps.map((s, idx) => {
        const clean = {
          id: 'rev' + r.revisions + '_s' + (idx + 1),
          tool: String(s.tool || ''),
          args: s.args ? JSON.parse(JSON.stringify(s.args)) : {},
          why: String(s.why || '').slice(0, 200),
          capability: s.capability || 'sensitive',
          needsApproval: s.capability !== 'read_only',
          // Strip any prior approval fields explicitly
          approvalToken: null,
          approved: false,
        };
        return clean;
      });

      return {
        ok: true,
        proposal: {
          kind: 'revised_plan',
          parentRunId: runId,
          revision: r.revisions,
          instruction: instruction.trim().slice(0, 500),
          executable: false,
          provenance: 'user_steer_revision',
          inheritedApprovals: 0,
          needsFreshConfirmation: true,
          completedStepIds: Array.from(r.completedStepIds),
          steps: sanitized,
        },
      };
    }

    function status(runId) {
      const r = active.get(runId);
      if (!r) return null;
      return {
        runId: r.runId,
        proposalId: r.proposalId,
        state: r.state,
        revisions: r.revisions,
        completedStepIds: Array.from(r.completedStepIds),
        updatedAt: r.updatedAt,
      };
    }

    return { register, markCompleted, pause, resume, cancel, reviseRemaining, status };
  }

  return { createRunSteerController };
});
