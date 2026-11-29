'use strict';

// Lane 68ao (29 Nov 2026): the companion's screen-awareness architecture.
//
// Implements section 8 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure policy layer over an injected
// capture engine (the real M7 capture engine keeps its own lane; this module
// governs WHEN and WHAT it may ever see):
//   - Disabled by default; the state machine starts at 'disabled' and capture
//     is refused (screen_disabled).
//   - Every capture marks indicatorRequired: the renderer MUST show the
//     visible indicator; the policy reports indicatorVisible in its status.
//   - Pause is immediate and blocks capture ('paused'); resume restores;
//     stop is terminal until the owner re-enables.
//   - Exclusions guard sensitive applications: a capture naming an excluded
//     app is refused (excluded) and never recorded.
//   - NO CONTINUOUS SCREENSHOT STORAGE: the policy stores capture metadata
//     only (never image bytes) and expires entries older than the retention
//     window on demand, against the injected clock.
//
// Pure: no fs, no network, no timers, no Electron.

function screenError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createScreenPolicy(options = {}) {
  const config = options.config || {};
  const engine = options.captureEngine || null;
  if (typeof options.now !== 'function') throw screenError('invalid_policy_config', 'invalid_policy_config: clock required');
  const now = options.now;

  const c = config.screen || config;
  const exclusions = Array.isArray(c.exclusions) ? c.exclusions : [];
  const retentionSeconds = Number.isFinite(c.retentionSeconds) ? c.retentionSeconds : 600;

  let state = c.enabled === true ? 'idle' : 'disabled';
  const entries = [];

  function isExcluded(appName) {
    const n = String(appName || '').toLowerCase();
    return exclusions.some((x) => n.indexOf(String(x).toLowerCase()) !== -1);
  }

  return {
    status() {
      return {
        state,
        indicatorVisible: state === 'working',
        entries: entries.slice(),
        retentionSeconds,
      };
    },
    capture(request = {}) {
      if (state === 'disabled') return { ok: false, reason: 'screen_disabled' };
      if (state === 'paused') return { ok: false, reason: 'paused' };
      if (state === 'stopped') return { ok: false, reason: 'stopped' };
      if (isExcluded(request.app)) throw screenError('excluded', `excluded: "${request.app}" is on the screen-awareness exclusion list`);
      if (!engine || typeof engine.capture !== 'function') throw screenError('engine_missing', 'engine_missing: no capture engine is wired');
      const result = engine.capture(request);
      if (state === 'paused' || state === 'stopped') return { ok: false, reason: state === 'paused' ? 'paused' : 'stopped' };
      state = 'working';
      const at = now();
      entries.push({ at, target: request.target || 'unknown', indicatorRequired: true });
      return { ok: true, at, indicatorRequired: true, engineResult: result };
    },
    pause() {
      if (state === 'disabled' || state === 'stopped') throw screenError('not_running', `not_running: screen awareness is ${state}`);
      state = 'paused';
      return true;
    },
    resume() {
      if (state !== 'paused') throw screenError('not_paused', 'not_paused: nothing to resume');
      state = 'idle';
      return true;
    },
    stop() {
      state = 'stopped';
      return true;
    },
    sweepRetention() {
      const cutoff = now() - retentionSeconds * 1000;
      let purged = 0;
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        if (entries[i].at < cutoff) {
          entries.splice(i, 1);
          purged += 1;
        }
      }
      return purged;
    },
  };
}

module.exports = { createScreenPolicy };
