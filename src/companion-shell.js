'use strict';

// Lane 68ap (29 Nov 2026): the companion floating shell's state machine.
//
// Implements the shell core of sections 2 and 10 of Ninad's 29 Nov product
// spec (docs/COMPANION_REQUIREMENTS.md) as a pure state machine over an
// injected persistence store (the Electron window itself, hotkeys, tray,
// movable/resizable window chrome keep their own wiring lanes; this module
// governs the STATES and the persisted appearance):
//   - The eight UI states from section 2: idle, listening, thinking,
//     speaking, working, paused, awaiting_approval, error.
//   - Illegal transitions are refused and the state holds; every accepted
//     transition is announced to subscribers (the orb's visual follows it).
//   - Approval gating lives in the machine: an awaiting_approval shell holds
//     the line until approved (working) or declined (idle).
//   - Appearance (position, size, opacity, always-on-top, theme) persists
//     through the injected store and restores on a fresh shell; before
//     anything is stored it reads null, never invented defaults.
//
// Pure: no fs, no network, no timers, no Electron.

const STATES = ['idle', 'listening', 'thinking', 'speaking', 'working', 'paused', 'awaiting_approval', 'error'];

// Legal edges. idle is the hub; error is recoverable only to idle; an
// approval decision continues or ends the working line.
const TRANSITIONS = {
  idle: ['listening', 'thinking'],
  listening: ['thinking', 'idle'],
  thinking: ['speaking', 'working', 'idle'],
  speaking: ['idle', 'listening'],
  working: ['awaiting_approval', 'paused', 'idle', 'error'],
  paused: ['working', 'idle'],
  awaiting_approval: ['working', 'idle'],
  error: ['idle'],
};

const APPEARANCE_KEYS = ['x', 'y', 'width', 'height', 'opacity', 'alwaysOnTop', 'theme'];

function shellError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createCompanionShell(options = {}) {
  const persist = options.persist || null;
  let state = 'idle';
  const listeners = [];

  return {
    STATES: () => STATES.slice(),
    state: () => state,

    onTransition(fn) {
      if (typeof fn !== 'function') throw shellError('invalid_listener', 'invalid_listener: callback required');
      listeners.push(fn);
      return true;
    },

    to(next) {
      const allowed = TRANSITIONS[state] || [];
      if (allowed.indexOf(next) === -1) return false;
      const from = state;
      state = next;
      for (const fn of listeners) fn(from, next);
      return true;
    },

    appearance(value) {
      if (persist && typeof persist.get === 'function' && value === undefined) {
        const raw = persist.get('companion-shell-appearance');
        if (raw === undefined || raw === null) return null;
        const clean = {};
        for (const k of APPEARANCE_KEYS) {
          if (raw[k] !== undefined) clean[k] = raw[k];
        }
        return Object.keys(clean).length ? clean : null;
      }
      if (value === undefined) return null;
      const clean = {};
      for (const k of APPEARANCE_KEYS) {
        if (value[k] !== undefined) clean[k] = value[k];
      }
      if (persist && typeof persist.set === 'function') persist.set('companion-shell-appearance', clean);
      return clean;
    },
  };
}

module.exports = { createCompanionShell, STATES, TRANSITIONS, APPEARANCE_KEYS };
