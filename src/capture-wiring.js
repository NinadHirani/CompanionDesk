'use strict';

// Lane 68ba (M7 wiring, 30 Nov 2026, under Ninad's 29 Nov authorization
// reopening the M7 software build): the main-process service around the
// capture engine. It owns the master gate, fresh settings reads, the driver
// bridge and the tick loop, and nothing else. Rules pinned here, all fail
// closed:
//   - the master switch (screen_observation_enabled) gates START and TICK:
//     with it off, nothing new begins and no tick fires; STOP stays
//     available so a session can always be ended, whatever the setting;
//   - settings are read fresh on every call, so a mode change or the
//     consent toggle takes effect at the next start without a restart;
//   - the engine is rebuilt per start, so the mode policy always matches
//     the settings as they are right now;
//   - the tick loop is an injected 1 s timer; the engine's session decides
//     when a tick is due, so the cadence floors stay with the policy;
//   - a driver that cannot refresh refuses the start: nothing begins blind.
// Consent never changes here: start is only ever the policy's explicit
// user_action source, session mode still spends one grant per capture, and
// background mode still needs its own consent plus a valid config.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCaptureWiring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { featureEnabled, FEATURE_FLAGS } = require('./settings');
  const { createScreenModePolicy } = require('./screen-mode');
  const { createCaptureEngine } = require('./capture-engine');

  const TICK_MS = 1000;

  function createCaptureWiring({ getSetting, platform, driver, handleFrame, now, setTimer, clearTimer } = {}) {
    if (typeof getSetting !== 'function') throw new TypeError('capture wiring requires getSetting');
    if (typeof platform !== 'string' || !platform) throw new TypeError('capture wiring requires platform');
    if (!driver || typeof driver.refresh !== 'function') throw new TypeError('capture wiring requires a driver with refresh');
    if (typeof handleFrame !== 'function') throw new TypeError('capture wiring requires handleFrame');
    const t = typeof now === 'function' ? now : () => Date.now();
    const setT = typeof setTimer === 'function' ? setTimer : (fn, ms) => setInterval(fn, ms);
    const clearT = typeof clearTimer === 'function' ? clearTimer : (id) => clearInterval(id);

    let engine = null;
    let timer = null;

    function masterEnabled() {
      const key = FEATURE_FLAGS.screenObservation;
      return featureEnabled({ [key]: getSetting(key, false) }, 'screenObservation');
    }

    function buildEngine() {
      const mode = getSetting('screen_mode', 'manual');
      const consent = getSetting('screen_background_consent', false) === true;
      const policy = createScreenModePolicy({ clock: t, platform, mode, backgroundConsent: consent });
      return createCaptureEngine({ policy, now: t, driver, handleFrame });
    }

    function stopLoop() {
      if (timer !== null) { clearT(timer); timer = null; }
    }

    async function start(request) {
      const req = request && typeof request === 'object' ? request : {};
      if (!masterEnabled()) return { ok: false, reason: 'screen_observation_disabled' };
      if (engine && engine.isActive()) return { ok: false, reason: 'already_active' };
      engine = buildEngine();
      const refreshed = await driver.refresh();
      if (!refreshed.ok) return { ok: false, reason: 'driver_refresh_failed', error: refreshed.error };
      const r = engine.start({ source: req.source, intervalMs: req.intervalMs, exclusions: req.exclusions });
      if (!r.ok) { stopLoop(); return r; }
      stopLoop();
      timer = setT(tickLoop, TICK_MS);
      return r;
    }

    function tickLoop() {
      if (!engine || !engine.isActive()) { stopLoop(); return; }
      tick();
    }

    function tick() {
      if (!masterEnabled()) return { ok: false, reason: 'screen_observation_disabled' };
      if (!engine) return { ok: false, reason: 'not_active' };
      return engine.tick();
    }

    function stop() {
      stopLoop();
      if (!engine) return { ok: false, reason: 'not_active' };
      return engine.stop();
    }

    function pause() {
      if (!engine) return { ok: false, reason: 'not_capturing' };
      return engine.pause();
    }

    function resume() {
      if (!engine) return { ok: false, reason: 'not_paused' };
      return engine.resume();
    }

    function grantOnce() {
      if (!masterEnabled()) return { ok: false, reason: 'screen_observation_disabled' };
      if (!engine) return { ok: false, reason: 'not_active' };
      return engine.grantOnce();
    }

    function status() {
      return {
        masterEnabled: masterEnabled(),
        mode: getSetting('screen_mode', 'manual'),
        active: !!(engine && engine.isActive()),
        indicator: engine ? engine.indicator() : { visible: false, label: null, persistent: false },
        snapshot: engine ? engine.snapshot() : null,
        driver: typeof driver.status === 'function' ? driver.status() : null,
      };
    }

    return {
      start, stop, pause, resume, tick, grantOnce, status,
      isActive: () => !!(engine && engine.isActive()),
    };
  }

  return { createCaptureWiring, TICK_MS };
});
