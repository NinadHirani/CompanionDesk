'use strict';

// Master Plan G3.4 — Watchlists & Digests.
// Runs user topics on a schedule with quiet hours and recover-once semantics.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionWatchlists = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function isQuietHour(date, quietHours) {
    if (!quietHours || quietHours.enabled !== true) return false;
    const h = date.getHours();
    const s = Number.isInteger(quietHours.startHour) ? quietHours.startHour : 22;
    const e = Number.isInteger(quietHours.endHour) ? quietHours.endHour : 7;
    if (s === e) return false;
    return s < e ? (h >= s && h < e) : (h >= s || h < e);
  }

  function createWatchlistManager({ now = Date.now, quietHours = { enabled: true, startHour: 22, endHour: 7 } } = {}) {
    const topics = new Map();
    const firedSlots = new Set();

    function addTopic({ id, query, intervalMs = 86400000 } = {}) {
      if (!id || !query) return { ok: false, reason: 'invalid_topic' };
      const t = now();
      topics.set(id, { id, query: String(query).trim(), intervalMs: Math.max(60000, intervalMs), nextRunAt: t + Math.max(60000, intervalMs), enabled: true });
      return { ok: true, id };
    }

    async function runDue(searchFn) {
      const t = now();
      if (isQuietHour(new Date(t), quietHours)) return [];
      const digests = [];
      for (const topic of topics.values()) {
        if (!topic.enabled || t < topic.nextRunAt) continue;
        const slot = topic.id + '@' + topic.nextRunAt;
        if (firedSlots.has(slot)) continue;
        firedSlots.add(slot);
        let next = topic.nextRunAt + topic.intervalMs;
        while (next <= t) next += topic.intervalMs;
        topic.nextRunAt = next;

        const results = typeof searchFn === 'function' ? await searchFn(topic.query) : [];
        digests.push({
          topicId: topic.id,
          query: topic.query,
          at: t,
          results,
          why: 'You added "' + topic.query + '" to your watchlist.',
        });
      }
      return digests;
    }

    function list() { return Array.from(topics.values()).map((t) => Object.assign({}, t)); }
    return { addTopic, runDue, list };
  }

  return { createWatchlistManager };
});
