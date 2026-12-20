'use strict';

// Master Plan G4.8 + Decision 12 — Skydive-style Live Watch Mode.
//
// Policy (Decision 12):
//   - Opt-in only (off by default).
//   - Local vision model by default; explicit opt-in toggle to use user's own
//     cloud vision API key.
//   - Blocklisted sensitive windows are BLANKED before a frame leaves the helper.
//   - Pausing halts frame emission immediately (<1s).
//   - Frames are deleted after analysis unless user explicitly opts in to keep them.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionLiveWatch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { isSensitiveApp } = (typeof module === 'object' && module.exports)
    ? require('./operator-safety')
    : root.CompanionOperatorSafety;

  function createLiveWatchController({
    cloudVisionOptIn = false,
    keepFramesOptIn = false,
    sensitiveBlocklist = undefined,
    localVision = null,
    cloudVision = null,
    now = Date.now,
  } = {}) {
    let active = false;
    let paused = false;
    let lastPausedAt = null;
    let retainedFrames = [];

    function start({ userInitiated = false } = {}) {
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      active = true;
      paused = false;
      return { ok: true, active: true, indicatorVisible: true };
    }

    function pause() {
      paused = true;
      lastPausedAt = now();
      return { ok: true, active, paused: true, pausedAt: lastPausedAt };
    }

    function stop() {
      active = false;
      paused = false;
      retainedFrames = [];
      return { ok: true, active: false, framesCleared: true };
    }

    async function processFrame({ windowTitle = '', appName = '', frameData = null } = {}) {
      if (!active || paused) return { ok: false, reason: paused ? 'watch_paused' : 'watch_inactive' };
      const sensitive = isSensitiveApp(appName, sensitiveBlocklist) || isSensitiveApp(windowTitle, sensitiveBlocklist);
      if (sensitive) {
        // Blank frame BEFORE it ever leaves the helper / reaches any model.
        return { ok: true, blanked: true, sentToModel: false, reason: 'sensitive_window_blanked' };
      }

      const useCloud = cloudVisionOptIn === true && typeof cloudVision === 'function';
      const provider = useCloud ? 'cloud_opt_in' : 'local';
      const modelFn = useCloud ? cloudVision : localVision;
      if (typeof modelFn !== 'function') return { ok: false, reason: 'vision_model_unavailable' };

      const observation = await modelFn({ frameData, windowTitle });
      if (keepFramesOptIn === true) {
        retainedFrames.push({ at: now(), windowTitle, size: frameData ? String(frameData).length : 0 });
      }
      return {
        ok: true,
        blanked: false,
        provider,
        sentToModel: true,
        frameRetained: keepFramesOptIn === true,
        observation,
      };
    }

    return {
      start,
      pause,
      stop,
      processFrame,
      status: () => ({
        active,
        paused,
        cloudVisionOptIn: cloudVisionOptIn === true,
        keepFramesOptIn: keepFramesOptIn === true,
        retainedCount: retainedFrames.length,
        lastPausedAt,
      }),
    };
  }

  return { createLiveWatchController };
});
