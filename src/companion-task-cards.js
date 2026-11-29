'use strict';

// Lane 68al (29 Nov 2026): the companion's task-engine exposure.
//
// Implements section 11 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure card layer over the internal
// task store (injected as plain records; this module never owns the store):
//   - Every task exposes the spec's card fields: goal, status, progress,
//     current activity, model/agent, relevant files, start time, elapsed
//     time, errors, approval requirements, result.
//   - Tracked statuses match section 2: running, paused, completed, failed,
//     awaiting_approval (plus pending before start and cancelled as terminal).
//   - Actions are DECISIONS, never executions: perform() returns what the
//     orchestrator should do (next status, approval required), touching no
//     state itself. Destructive actions on approval-gated tasks return
//     requiresApproval and change nothing.
//   - Resume after restart is safe only with a checkpoint: no checkpoint, no
//     silent resume.
//
// Pure: no fs, no network, no timers, no Electron.

const STATUSES = ['pending', 'running', 'paused', 'awaiting_approval', 'completed', 'failed', 'cancelled'];

const ACTIONS_BY_STATUS = {
  pending: ['inspect', 'continue', 'resume', 'cancel'],   // resume = safe post-restart pickup (checkpoint-gated)
  running: ['inspect', 'pause', 'stop', 'cancel'],
  paused: ['inspect', 'continue', 'stop', 'cancel'],
  awaiting_approval: ['inspect', 'cancel'],
  completed: ['inspect'],
  failed: ['inspect', 'continue', 'retry', 'cancel'],
  cancelled: ['inspect'],
};

const APPROVAL_REQUIRED_ACTIONS = ['stop', 'cancel', 'retry'];

function taskError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function card(task, nowMs) {
  const elapsedMs = (task.status === 'running' && task.startedAt && typeof nowMs === 'number')
    ? nowMs - Date.parse(task.startedAt)
    : (task.elapsedMs !== undefined ? task.elapsedMs : null);
  return {
    id: task.id,
    goal: task.goal || null,
    status: task.status,
    progress: (typeof task.progress === 'number' && task.progress >= 0 && task.progress <= 100) ? task.progress : 0,
    currentActivity: task.currentActivity || null,
    model: task.model || null,
    agent: task.agent || null,
    files: Array.isArray(task.files) ? task.files.slice() : [],
    startedAt: task.startedAt || null,
    elapsedMs: Number.isFinite(elapsedMs) ? elapsedMs : null,
    errors: Array.isArray(task.errors) ? task.errors.slice() : [],
    requiresApproval: task.requiresApproval === true,
    result: task.result !== undefined ? task.result : null,
    checkpoint: task.checkpoint === true,
  };
}

function nextStatusFor(action, current) {
  switch (action) {
    case 'continue': return 'running';
    case 'pause': return 'paused';
    case 'stop': return 'paused';          // halted but resumable
    case 'cancel': return 'cancelled';
    case 'retry': return 'running';
    case 'resume': return 'running';
    default: return current;
  }
}

function createTaskCards(options = {}) {
  const now = options.now || (() => Date.now());
  const tasks = new Map(); // id -> task record

  function get(id) {
    const t = tasks.get(id);
    if (!t) throw taskError('unknown_task', `unknown_task: ${id}`);
    return t;
  }

  return {
    STATUSES: () => STATUSES.slice(),

    register(task) {
      if (!task || typeof task !== 'object' || typeof task.id !== 'string' || !task.id) {
        throw taskError('invalid_task', 'invalid_task: id required');
      }
      if (STATUSES.indexOf(task.status) === -1) {
        throw taskError('invalid_status', `invalid_status: ${task.status}`);
      }
      tasks.set(task.id, Object.assign({}, task));
      return this.card(task.id);
    },
    update(id, patch) {
      const t = get(id);
      Object.assign(t, Object.assign({}, patch));
      return this.card(id);
    },

    card(id) {
      return card(get(id), now());
    },
    cards() {
      return Array.from(tasks.keys()).map((id) => this.card(id));
    },

    allowedActions(id) {
      const t = get(id);
      return ACTIONS_BY_STATUS[t.status].slice();
    },

    // perform() is a pure decision: it returns what should happen and
    // requiresApproval, and NEVER mutates the task. The orchestrator applies
    // the change after any approval gate clears.
    perform(id, action) {
      const t = get(id);
      const allowed = ACTIONS_BY_STATUS[t.status];
      if (allowed.indexOf(action) === -1) {
        throw taskError('illegal_action', `illegal_action: ${action} not allowed while ${t.status}`);
      }
      if (APPROVAL_REQUIRED_ACTIONS.indexOf(action) !== -1 && t.requiresApproval === true) {
        return { ok: false, action, reason: 'approval_required', requiresApproval: true, nextStatus: null };
      }
      if (action === 'resume' && t.checkpoint !== true) {
        return { ok: false, action, reason: 'no_safe_checkpoint', requiresApproval: false, nextStatus: null };
      }
      return { ok: true, action, requiresApproval: false, nextStatus: nextStatusFor(action, t.status) };
    },
  };
}

module.exports = { createTaskCards, STATUSES, ACTIONS_BY_STATUS, APPROVAL_REQUIRED_ACTIONS };
