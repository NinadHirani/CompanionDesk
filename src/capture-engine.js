'use strict';

// Lane 68ac (29 Nov 2026, owner reauthorized the M7 software build): the
// capture engine's pure orchestration core. This is the driver the M7
// stack has been waiting for: it runs a screen-observation session
// (src/screen-observation.js) through the mode policy
// (src/screen-mode.js), so nothing here can bypass the rules either layer
// pins. It captures only through an injected driver (the real Electron
// window source is the device-validation lane's job, behind this same
// contract) and hands each frame to one handler, dropping its reference
// the moment the handler returns: no pixels, buffers or image references
// are ever stored here. Consent model, fail closed:
//   - an observation starts only through policy.startObservation, whose
//     only accepted source is an explicit user action;
//   - session mode additionally spends one grantOnce() per capture, so a
//     visible session still asks before each look;
//   - background mode needs the policy's separate standing consent plus a
//     valid backgroundConfig (30 s floor, at least one exclusion) before
//     it starts, and its ticks need no per-tick grant;
//   - every lifecycle change, capture and capture failure writes a bounded
//     audit entry (default 1000, oldest dropped); totals stay exact.
// LOCAL_ONLY holds: an answer resolves through the local vision route the
// handler supplies, and nothing in this module can flip that.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCaptureEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { createObservationSession, LOCAL_ONLY } = require('./screen-observation');

  const DEFAULT_AUDIT_CAP = 1000;

  function createCaptureEngine({ policy, now, driver, handleFrame, auditCap } = {}) {
    if (!policy || typeof policy.startObservation !== 'function') throw new TypeError('capture engine requires the screen-mode policy');
    if (!driver || typeof driver.listWindows !== 'function' || typeof driver.captureWindow !== 'function') {
      throw new TypeError('capture engine requires a driver with listWindows and captureWindow');
    }
    if (typeof handleFrame !== 'function') throw new TypeError('capture engine requires a frame handler');

    const t = typeof now === 'function' ? now : () => Date.now();
    const cap = Number.isInteger(auditCap) && auditCap > 0 ? auditCap : DEFAULT_AUDIT_CAP;
    const audit = [];
    let session = null;
    let modeAtStart = null;
    let grants = 0;
    const totals = { captured: 0, failed: 0, ticksProcessed: 0, ticksSkipped: 0, capturesRefused: 0, framesRetained: 0 };

    function note(kind, detail) {
      audit.push(Object.assign({ at: t(), kind }, detail || {}));
      if (audit.length > cap) audit.splice(0, audit.length - cap);
    }

    function snapshot() {
      return Object.freeze({
        active: !!session && session.isActive(),
        phase: session ? session.state().phase : 'idle',
        mode: modeAtStart,
        indicator: indicator(),
        totals: Object.freeze(Object.assign({}, totals)),
        audit: audit.slice(),
      });
    }

    function indicator() {
      if (!session || !session.isActive()) {
        return Object.freeze({ visible: false, label: null, persistent: false });
      }
      return policy.indicator();
    }

    // The only way in. Source must be an explicit user action (the policy
    // refuses anything else); background additionally validates its config
    // before a session exists.
    function start({ source, intervalMs, exclusions } = {}) {
      if (session && session.isActive()) return { ok: false, reason: 'already_active' };
      const gate = policy.startObservation(source);
      if (!gate.ok) return gate;
      if (policy.state().mode === 'background') {
        const cfg = policy.backgroundConfig({ intervalMs, exclusions });
        if (!cfg.ok) {
          policy.stop(); // roll the policy back: a refused start activates nothing
          return cfg;
        }
      }
      const s = createObservationSession({ now: t, intervalMs, exclusions });
      // The factory returns either {ok:false, reason} or the session itself,
      // so only an explicit ok:false is a refusal.
      if (s && s.ok === false) {
        policy.stop(); // same rollback for a refused session shape
        return s;
      }
      const startR = s.start();
      if (!startR.ok) {
        policy.stop();
        return startR;
      }
      session = s;
      modeAtStart = policy.state().mode;
      grants = 0;
      note('session_started', { mode: modeAtStart });
      return { ok: true, state: s.state() };
    }

    function stop() {
      if (!session || !session.isActive()) return { ok: false, reason: 'not_active' };
      const r = session.stop();
      if (r.ok) { policy.stop(); note('session_stopped', { mode: modeAtStart }); }
      return r;
    }

    function pause() {
      if (!session || session.state().phase !== 'capturing') return { ok: false, reason: 'not_capturing' };
      const r = session.pause();
      if (r.ok) { policy.pause(); note('session_paused', {}); }
      return r;
    }

    function resume() {
      if (!session || session.state().phase !== 'paused') return { ok: false, reason: 'not_paused' };
      const r = session.resume();
      if (r.ok) { policy.resume(); note('session_resumed', {}); }
      return r;
    }

    // Session mode only: one explicit grant buys exactly one capture.
    function grantOnce() {
      grants += 1;
      return { ok: true, grants };
    }

    // Reports only; the caller decides when to call it. Returns
    // { ok, captured, failed? } - captured is how many frames were handed
    // to the handler this tick (0 or 1).
    function tick() {
      if (!session || !session.isActive()) return { ok: false, reason: 'not_active' };
      if (!session.dueTick()) return { ok: true, captured: 0 };
      if (modeAtStart === 'session' && grants < 1) {
        totals.ticksSkipped += 1;
        return { ok: true, captured: 0 };
      }
      if (modeAtStart === 'session') grants -= 1;
      totals.ticksProcessed += 1;
      const windows = driver.listWindows();
      let chosen = null;
      for (const w of windows) {
        const title = w && typeof w.title === 'string' ? w.title : '';
        const admit = session.admits(title);
        if (admit.ok) { chosen = { title, windowId: w.windowId }; break; }
        totals.capturesRefused += 1;
      }
      if (!chosen) return { ok: true, captured: 0 };
      let frame = null;
      try {
        frame = driver.captureWindow(chosen.windowId);
        const answer = handleFrame(frame, chosen.title);
        frame = null; // dropped the moment the handler returns; nothing retained
        totals.captured += 1;
        note('capture', { windowTitle: chosen.title });
        return { ok: true, captured: 1, answer };
      } catch (err) {
        totals.failed += 1;
        note('capture_failed', { windowTitle: chosen.title, error: String((err && err.message) || err) });
        return { ok: true, captured: 0, failed: 1 };
      }
    }

    return Object.freeze({
      start, stop, pause, resume, tick, grantOnce,
      indicator, snapshot,
      isActive: () => !!session && session.isActive(),
      LOCAL_ONLY,
    });
  }

  return { createCaptureEngine, DEFAULT_AUDIT_CAP };
});
