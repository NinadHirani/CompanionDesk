'use strict';

// Lane 68ba (M7 wiring, 30 Nov 2026, under Ninad's 29 Nov authorization
// reopening the M7 software build): the bridge between the capture engine's
// synchronous driver contract (listWindows/captureWindow, src/capture-engine.js)
// and the real Electron screen source, which is asynchronous. One refresh()
// call populates the cache (descriptors plus frames); the engine then reads
// synchronously from it. A failed refresh drops the whole cache, so nothing
// stale stays readable, and a window that errored at capture surfaces its
// error verbatim when the engine tries to use it. The adapter holds no
// Electron requires of its own: the fetcher is injected, so this stays pure
// and the desktop surface stays the only place that touches the real source.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCaptureDriver = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createCaptureDriver({ fetchFrames } = {}) {
    if (typeof fetchFrames !== 'function') throw new TypeError('capture driver requires fetchFrames');
    let cache = [];
    let lastError = null;
    let refreshes = 0;

    async function refresh() {
      try {
        const frames = await fetchFrames();
        if (!Array.isArray(frames)) throw new Error('driver_refresh_bad_shape');
        cache = frames.map((f) => ({
          windowId: f && f.windowId !== undefined ? f.windowId : null,
          title: f && typeof f.title === 'string' ? f.title : '',
          image: f && f.image !== undefined && f.image !== null ? f.image : null,
          error: f && typeof f.error === 'string' ? f.error : null,
        }));
        lastError = null;
        refreshes += 1;
        return { ok: true, windows: cache.length };
      } catch (e) {
        lastError = String((e && e.message) || e);
        cache = [];
        return { ok: false, reason: 'driver_refresh_failed', error: lastError };
      }
    }

    function listWindows() {
      return cache
        .filter((w) => w.windowId !== null && w.windowId !== undefined)
        .map((w) => ({ windowId: w.windowId, title: w.title }));
    }

    function captureWindow(windowId) {
      const w = cache.find((x) => x.windowId === windowId);
      if (!w) throw new Error('window_not_in_cache');
      if (w.error) throw new Error(w.error);
      if (!w.image) throw new Error('capture_unavailable');
      return { windowId: w.windowId, title: w.title, image: w.image };
    }

    function status() {
      return { cachedWindows: cache.length, refreshes, lastError };
    }

    return { refresh, listWindows, captureWindow, status };
  }

  return { createCaptureDriver };
});
