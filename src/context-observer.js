'use strict';

// Intelligence & Context Awareness — Continuous Cross-App & Device Observer (Decision 1).
//
// Polls active app / window / active browser tab / device environment every
// few seconds into a bounded in-memory rolling timeline.
// Security invariants:
//   - Always filters out sensitive apps/windows (banking, password managers,
//     System Settings) using `operator-safety.js` BEFORE recording.
//   - Instant pause/stop control; never writes raw timeline to disk.
//   - Zero screenshots captured automatically.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionContextObserver = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { isSensitiveApp } = (typeof module === 'object' && module.exports)
    ? require('./operator-safety')
    : root.CompanionOperatorSafety;

  const DEFAULT_INTERVAL_MS = 5000;
  const MAX_TIMELINE = 100;

  function timeOfDayBucket(date) {
    const h = date.getHours();
    if (h >= 5 && h < 12) return 'morning';
    if (h >= 12 && h < 17) return 'afternoon';
    if (h >= 17 && h < 21) return 'evening';
    return 'night';
  }

  function createContextObserver({
    intervalMs = DEFAULT_INTERVAL_MS,
    sampleActiveApp = null,
    sampleActiveTab = null,
    sampleDevice = null,
    now = Date.now,
    onUpdate = null,
  } = {}) {
    let timer = null;
    let running = false;
    let paused = false;
    let lastSample = null;
    let lastKey = null;
    let excludedCount = 0;
    const timeline = [];

    async function sampleOnce() {
      if (paused) return { ok: false, reason: 'observer_paused' };
      const t = now();
      const date = new Date(t);

      let device = null;
      if (typeof sampleDevice === 'function') {
        try { device = await sampleDevice(); } catch (_) { device = null; }
      }
      const env = Object.assign({
        timeOfDay: timeOfDayBucket(date),
        hour: date.getHours(),
      }, device || {});

      let appInfo = null;
      if (typeof sampleActiveApp === 'function') {
        try { appInfo = await sampleActiveApp(); } catch (_) { appInfo = null; }
      }

      let tabInfo = null;
      if (typeof sampleActiveTab === 'function') {
        try { tabInfo = await sampleActiveTab(); } catch (_) { tabInfo = null; }
      }

      // Filter sensitive apps/windows strictly before storing anything.
      const appName = appInfo && (appInfo.name || appInfo.bundleId) ? String(appInfo.name || appInfo.bundleId) : '';
      const winTitle = appInfo && appInfo.windowTitle ? String(appInfo.windowTitle) : '';
      const tabTitle = tabInfo && tabInfo.title ? String(tabInfo.title) : '';

      const appBlocked = appName ? isSensitiveApp(appName) : false;
      const winBlocked = winTitle ? isSensitiveApp(winTitle) : false;
      const tabBlocked = tabTitle ? isSensitiveApp(tabTitle) : false;

      if (appBlocked || winBlocked || tabBlocked) {
        excludedCount += 1;
        lastSample = {
          at: t,
          sensitiveFiltered: true,
          activeApp: null,
          activeTab: null,
          env,
        };
        return { ok: true, filtered: true, snapshot: getSnapshot() };
      }

      const activeApp = appInfo ? {
        name: appName,
        bundleId: appInfo.bundleId || null,
        windowTitle: winTitle || null,
      } : null;

      const activeTab = tabInfo && (tabInfo.title || tabInfo.url) ? {
        title: tabTitle || null,
        url: tabInfo.url || null,
      } : null;

      const sample = {
        at: t,
        sensitiveFiltered: false,
        activeApp,
        activeTab,
        env,
      };
      lastSample = sample;

      const key = (activeApp ? activeApp.name : '') + '|' + (activeTab ? activeTab.url || activeTab.title : '');
      if (key !== '|' && key !== lastKey) {
        lastKey = key;
        timeline.push({
          at: t,
          app: activeApp ? activeApp.name : null,
          tabTitle: activeTab ? activeTab.title : null,
          timeOfDay: env.timeOfDay,
        });
        if (timeline.length > MAX_TIMELINE) timeline.shift();
      }

      if (typeof onUpdate === 'function') {
        try { onUpdate(getSnapshot()); } catch (_) { /* listener never breaks observer */ }
      }
      return { ok: true, filtered: false, snapshot: getSnapshot() };
    }

    function start() {
      if (running) return { ok: true, alreadyRunning: true };
      running = true;
      paused = false;
      sampleOnce();
      timer = setInterval(() => {
        if (!paused) sampleOnce();
      }, Math.max(1000, intervalMs));
      if (timer && typeof timer.unref === 'function') timer.unref();
      return { ok: true, running: true };
    }

    function pause() {
      paused = true;
      return { ok: true, running, paused: true };
    }

    function resume() {
      paused = false;
      return { ok: true, running, paused: false };
    }

    function stop() {
      if (timer) { clearInterval(timer); timer = null; }
      running = false;
      paused = false;
      return { ok: true, running: false };
    }

    function clearTimeline() {
      timeline.length = 0;
      lastKey = null;
      return { ok: true, cleared: true };
    }

    function getSnapshot() {
      return {
        running,
        paused,
        intervalMs,
        excludedCount,
        current: lastSample ? JSON.parse(JSON.stringify(lastSample)) : null,
        recentApps: timeline.slice(-10).reverse(),
        timelineSize: timeline.length,
      };
    }

    return {
      start,
      pause,
      resume,
      stop,
      sampleOnce,
      clearTimeline,
      getSnapshot,
    };
  }

  return {
    DEFAULT_INTERVAL_MS,
    MAX_TIMELINE,
    timeOfDayBucket,
    createContextObserver,
  };
});
