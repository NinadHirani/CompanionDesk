'use strict';

// Timeout wrapper for async run steps (operator core). The run driver stays
// free of timers by design, so main hands it this function. It races the
// step's promise against a deadline and always resolves, never rejects:
//   { value }   the step finished in time
//   { threw }   the step rejected, or the deadline passed
// A result that arrives after the deadline is dropped here and refused by
// the orchestrator's settle() (not_in_flight) as a second line of defense.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAsyncStepGuard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT_TIMEOUT_MS = 60000;
  const MAX_TIMEOUT_MS = 300000;

  function createAwaitStep({ timeoutMs, setTimer, clearTimer } = {}) {
    const set = typeof setTimer === 'function' ? setTimer : setTimeout;
    const clear = typeof clearTimer === 'function' ? clearTimer : clearTimeout;
    const limit = Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT_MS ? timeoutMs : DEFAULT_TIMEOUT_MS;
    return function awaitStep(pending) {
      return new Promise((resolve) => {
        let done = false;
        const timer = set(() => {
          if (done) return;
          done = true;
          resolve({ threw: new Error('step_timeout') });
        }, limit);
        Promise.resolve(pending).then(
          (value) => { if (done) return; done = true; clear(timer); resolve({ value }); },
          (err) => { if (done) return; done = true; clear(timer); resolve({ threw: err || new Error('step_rejected') }); }
        );
      });
    };
  }
  return { createAwaitStep, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS };
});
