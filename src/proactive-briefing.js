'use strict';

// Master Plan G6.5 — Proactive Briefings & Notification Governance.
// Enforces quiet hours, frequency caps, duplicate suppression, and always
// includes a plain-English `why` explanation ("why am I seeing this?").

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionProactiveBriefing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function isQuietHour(date, quietHours) {
    if (!quietHours || quietHours.enabled !== true) return false;
    const h = date.getHours();
    const s = Number.isInteger(quietHours.startHour) ? quietHours.startHour : 22;
    const e = Number.isInteger(quietHours.endHour) ? quietHours.endHour : 7;
    if (s === e) return false;
    return s < e ? (h >= s && h < e) : (h >= s || h < e);
  }

  function createBriefingManager({
    now = Date.now,
    maxPerDay = 1,
    quietHours = { enabled: true, startHour: 22, endHour: 7 },
    dnd = false,
  } = {}) {
    const seenKeys = new Set();
    const sentHistory = [];

    function dayKey(ts) {
      const d = new Date(ts);
      return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate();
    }

    function composeMorningBriefing({ emails = [], events = [], tasks = [], watchlists = [], dedupeKey = null } = {}) {
      const t = now();
      if (dnd) return { ok: false, reason: 'dnd_active' };
      if (isQuietHour(new Date(t), quietHours)) return { ok: false, reason: 'quiet_hours' };

      const today = dayKey(t);
      const sentToday = sentHistory.filter((h) => h.day === today).length;
      if (sentToday >= maxPerDay) return { ok: false, reason: 'frequency_cap_reached' };

      const key = dedupeKey || ('morning:' + today);
      if (seenKeys.has(key)) return { ok: false, reason: 'duplicate_suppressed' };
      seenKeys.add(key);

      const sections = [];
      if (emails.length > 0) sections.push({ category: 'email', count: emails.length, items: emails.slice(0, 5) });
      if (events.length > 0) sections.push({ category: 'calendar', count: events.length, items: events.slice(0, 5) });
      if (tasks.length > 0) sections.push({ category: 'tasks', count: tasks.length, items: tasks.slice(0, 5) });
      if (watchlists.length > 0) sections.push({ category: 'watchlist', count: watchlists.length, items: watchlists.slice(0, 5) });

      const briefing = {
        id: 'brief_' + today + '_' + (sentHistory.length + 1),
        generatedAt: t,
        sections,
        why: 'Sent once per day outside quiet hours because you enabled the morning briefing for email, calendar, tasks, and watchlists.',
      };
      sentHistory.push({ day: today, id: briefing.id, at: t });
      return { ok: true, briefing };
    }

    function listSent() { return sentHistory.slice(); }
    return { composeMorningBriefing, listSent };
  }

  return { isQuietHour, createBriefingManager };
});
