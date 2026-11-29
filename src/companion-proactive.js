'use strict';

// Lane 68aj (29 Nov 2026): the companion's proactive notification framework.
//
// Implements section 6 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure decision policy:
//   - Default low-frequency, meaningful notifications; the ten spec
//     categories have individual on/off controls.
//   - Controls in decision order: emergency stop / pause-all first (nothing
//     gets through), then proactivity disabled, DND, quiet hours, category
//     switch, then per-day frequency caps. Every suppression carries its
//     reason so the settings UI can explain itself.
//   - Explain-why is not optional: with explainWhy enabled (the default) a
//     notification without an explanation is suppressed, never delivered
//     mute.
//
// `at` is a local wall-clock ISO string the caller supplies (quiet hours are
// judged on it). Pure: no fs, no network, no timers, no Electron.

const FREQUENCY_DAY_CAPS = Object.freeze({ silent: 0, low: 3, normal: 8, high: 20 });
const FREQUENCY_CATEGORY_CAPS = Object.freeze({ silent: 0, low: 2, normal: 4, high: 8 });

function inQuietHours(hhmm, window) {
  const [h, m] = hhmm.split(':').map(Number);
  const mins = h * 60 + m;
  const [sh, sm] = window.start.split(':').map(Number);
  const start = sh * 60 + sm;
  const [eh, em] = window.end.split(':').map(Number);
  const end = eh * 60 + em;
  if (start === end) return false;
  if (start < end) return mins >= start && mins < end;
  return mins >= start || mins < end; // overnight wrap (22:00 -> 09:00)
}

function createProactivePolicy(options = {}) {
  const config = options.config;
  if (!config || typeof config !== 'object' || !config.proactivity) {
    const err = new Error('invalid_policy_config: proactivity section required');
    err.code = 'invalid_policy_config';
    throw err;
  }
  const p = config.proactivity;
  const frequency = FREQUENCY_DAY_CAPS[p.frequency] !== undefined ? p.frequency : 'low';
  const dayCap = FREQUENCY_DAY_CAPS[frequency];
  const categoryCap = FREQUENCY_CATEGORY_CAPS[frequency];
  const quietHours = p.quietHours || { start: '22:00', end: '09:00' };

  const sent = { byDay: new Map() }; // day -> { total, byCategory: {cat: n} }

  function dayBucket(at) {
    const day = typeof at === 'string' ? at.slice(0, 10) : 'unknown-day';
    if (!sent.byDay.has(day)) sent.byDay.set(day, { total: 0, byCategory: {} });
    return sent.byDay.get(day);
  }

  function suppress(reason, detail) {
    return { deliver: false, reason, explainWhy: detail || null };
  }

  return {
    frequency: () => frequency,

    decide(event = {}) {
      const category = event.category;
      if (!category) return suppress('invalid_event', 'category is required');

      if (config.emergency && (config.emergency.stop || config.emergency.pauseAll)) {
        return suppress('emergency_stop', 'the companion is paused by its emergency controls');
      }
      if (p.enabled === false) return suppress('disabled', 'proactive notifications are turned off');
      if (p.dnd === true) return suppress('dnd', 'do-not-disturb is on');
      if (category && p.categories && p.categories[category] === false) {
        return suppress('category_off', `${category} notifications are turned off`);
      }

      const at = event.at;
      if (typeof at !== 'string') return suppress('invalid_event', 'at (local ISO) is required');
      const hhmm = at.slice(11, 16);
      if (hhmm && inQuietHours(hhmm, quietHours)) {
        return suppress('quiet_hours', `quiet hours run ${quietHours.start}-${quietHours.end}`);
      }

      if (p.explainWhy !== false && !event.explanation) {
        return suppress('no_explanation', 'explain-why is required and none was supplied');
      }

      const bucket = dayBucket(at);
      if (bucket.total >= dayCap) {
        return suppress('rate_limited', `daily cap of ${dayCap} reached for frequency ${frequency}`);
      }
      const used = bucket.byCategory[category] || 0;
      if (used >= categoryCap) {
        return suppress('rate_limited', `${category} hit its cap of ${categoryCap}/day at frequency ${frequency}`);
      }

      bucket.total += 1;
      bucket.byCategory[category] = used + 1;
      return {
        deliver: true,
        reason: 'delivered',
        category,
        explainWhy: event.explanation || null,
      };
    },

    // Test/introspection helper: counts for a day.
    usageFor(at) {
      const b = sent.byDay.get(typeof at === 'string' ? at.slice(0, 10) : 'unknown-day');
      return b ? { total: b.total, byCategory: Object.assign({}, b.byCategory) } : { total: 0, byCategory: {} };
    },
  };
}

module.exports = { createProactivePolicy, FREQUENCY_DAY_CAPS, FREQUENCY_CATEGORY_CAPS };
