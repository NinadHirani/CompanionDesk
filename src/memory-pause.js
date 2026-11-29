'use strict';

// Lane 67ak (interview Q2): the pure pause-state contract for the memory
// dashboard. The pause is a CAPTURE control, not memory content and never
// a sensitive-storage format: one small record answers whether automatic
// memory capture is paused, why, and since when. Absence of state is the
// pre-lane default (capture on, no error); a malformed record fails
// closed to capture-on with an explicit error, so a corrupt file can
// never silently pin the pause and never silently hides it either (the
// wiring surfaces the error). Pure data only: no fs, no IPC, no DOM.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.memoryPause = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_REASON = 200;
  const MAX_SINCE = 40;

  // Normalize one optional string field; `undefined` signals malformed
  // (a non-string that is not null/absent), which the callers turn into
  // their own fail-closed result.
  function normStr(value, max) {
    if (value == null) return null;
    if (typeof value !== 'string') return undefined;
    const t = value.trim();
    if (!t) return null;
    return t.length > max ? t.slice(0, max) : t;
  }

  function shape(paused, reason, since) {
    return { ok: true, paused, reason, since };
  }

  // Build the canonical record from a spec. A resume (paused:false)
  // clears reason and by construction has nothing to remember; a pause
  // keeps a bounded reason and an optional since stamp.
  function makeMemoryPauseState(spec) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec) || typeof spec.paused !== 'boolean') {
      return { ok: false, error: 'bad_input' };
    }
    if (spec.paused === false) return { ok: true, state: shape(false, null, null) };
    const reason = normStr(spec.reason, MAX_REASON);
    const since = normStr(spec.since, MAX_SINCE);
    if (reason === undefined || since === undefined) return { ok: false, error: 'bad_input' };
    return { ok: true, state: shape(true, reason, since) };
  }

  // Parse a persisted record. null/absent is the default state, not an
  // error. Anything malformed fails closed to capture-on with an
  // explicit error the wiring surfaces; it never counts as paused and
  // never crashes.
  function parseMemoryPauseState(value) {
    if (value == null) return shape(false, null, null);
    if (typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, paused: false, reason: null, since: null, error: 'malformed_state' };
    }
    if (typeof value.paused !== 'boolean') {
      return { ok: false, paused: false, reason: null, since: null, error: 'malformed_state' };
    }
    if (value.paused === false) return shape(false, null, null);
    const reason = normStr(value.reason, MAX_REASON);
    const since = normStr(value.since, MAX_SINCE);
    if (reason === undefined || since === undefined) {
      return { ok: false, paused: false, reason: null, since: null, error: 'malformed_state' };
    }
    return shape(true, reason, since);
  }

  return { makeMemoryPauseState, parseMemoryPauseState };
});
