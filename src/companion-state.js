'use strict';

// Lane 68ai (29 Nov 2026): the companion's persistent state core.
//
// Implements sections 2 and 10 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure module:
//   - The spec's eight UI states with an explicit legal-transition table:
//     idle, listening, thinking, speaking, working, paused, awaiting_approval,
//     error. Illegal transitions throw; nothing drifts.
//   - Persistent state across sessions: snapshot()/restore() carry the state,
//     bounded history, and the working context as plain data; the store is
//     injected (crash recovery is the caller reloading the snapshot).
//   - "What was I doing?" recap: the working context survives pauses and
//     restarts, so resume-where-I-left-off reads it back.
//   - Awaiting approval survives a restore and stays held: a restored
//     approval gate is never silently cleared.
//
// Pure: no fs, no network, no timers, no Electron.

const STATES = Object.freeze([
  'idle', 'listening', 'thinking', 'speaking', 'working', 'paused',
  'awaiting_approval', 'error',
]);

// Directed legal transitions. Anything not listed is refused.
const TRANSITIONS = Object.freeze({
  idle: ['listening', 'thinking', 'working', 'paused'],
  listening: ['thinking', 'idle', 'error'],
  thinking: ['speaking', 'idle', 'working', 'awaiting_approval', 'error'],
  speaking: ['idle', 'listening', 'error'],
  working: ['idle', 'paused', 'awaiting_approval', 'thinking', 'error'],
  paused: ['idle', 'working', 'error'],
  awaiting_approval: ['working', 'paused', 'idle', 'error'],
  error: ['idle', 'paused', 'thinking'],
});

const DEFAULT_HISTORY_LIMIT = 200;

function stateError(msg) {
  const err = new Error(msg);
  err.code = 'illegal_transition';
  return err;
}

function createCompanionState(options = {}) {
  const now = options.now || (() => new Date().toISOString());
  const limit = (typeof options.limit === 'number' && options.limit >= 1) ? options.limit : DEFAULT_HISTORY_LIMIT;

  let current = 'idle';
  let workingContext = null;      // { title, detail } set while working
  let history = [];               // [{ from, to, at, note }], newest last, bounded

  function record(from, to, note) {
    history.push({ from, to, at: now(), note: note || null });
    if (history.length > limit) history = history.slice(history.length - limit);
  }

  return {
    get: () => current,
    isAwaitingApproval: () => current === 'awaiting_approval',
    states: () => STATES.slice(),
    can: (to) => TRANSITIONS[current].indexOf(to) !== -1,

    transition(to, note) {
      if (STATES.indexOf(to) === -1) throw stateError(`illegal_transition: unknown state ${to}`);
      if (TRANSITIONS[current].indexOf(to) === -1) {
        throw stateError(`illegal_transition: ${current} -> ${to} is not a legal transition`);
      }
      const from = current;
      current = to;
      record(from, to, note);
      return current;
    },

    // Working context: what the companion is on right now. Set during
    // working; survives pause and restart so resume reads it back.
    setWorkingContext(ctx) {
      if (!ctx || typeof ctx !== 'object' || typeof ctx.title !== 'string' || !ctx.title.trim()) {
        const err = new Error('invalid_working_context: title is required');
        err.code = 'invalid_working_context';
        throw err;
      }
      workingContext = { title: ctx.title, detail: ctx.detail || null, setAt: now() };
      return workingContext;
    },
    clearWorkingContext() { workingContext = null; },

    // "What was I doing?" recap: last working context plus where things stand.
    recap() {
      if (!workingContext) {
        return { hasContext: false, state: current, message: 'no interrupted work on record' };
      }
      return {
        hasContext: true,
        state: current,
        workingContext: Object.assign({}, workingContext),
        message: `you were working on: ${workingContext.title}`,
      };
    },

    history: () => history.slice(),

    // Crash recovery: plain-data snapshot in, validated restore out. A
    // snapshot restored with the companion mid-approval stays held.
    snapshot() {
      return {
        version: 1,
        state: current,
        workingContext: workingContext ? Object.assign({}, workingContext) : null,
        history: history.slice(),
      };
    },
    restore(snap) {
      if (!snap || typeof snap !== 'object' || snap.version !== 1
        || STATES.indexOf(snap.state) === -1
        || !Array.isArray(snap.history)) {
        const err = new Error('invalid_snapshot: refusing to restore');
        err.code = 'invalid_snapshot';
        throw err;
      }
      current = snap.state;
      workingContext = snap.workingContext && typeof snap.workingContext.title === 'string'
        ? Object.assign({}, snap.workingContext)
        : null;
      history = snap.history
        .filter((h) => h && typeof h.from === 'string' && typeof h.to === 'string')
        .slice(Math.max(0, snap.history.length - limit));
      return current;
    },
  };
}

module.exports = { createCompanionState, STATES, TRANSITIONS };
