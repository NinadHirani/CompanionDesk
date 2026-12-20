'use strict';

// Master Plan D-S2 (Decision 7) — Opt-in Scheduled Agent Runs (read-only only).
//
// Decision 7 allows scheduled agent runs NOW behind explicit user opt-in and
// approval limits, STRICTLY restricted to `read_only` steps. Any schedule
// containing a write, send, delete, external, sensitive, or forbidden step is
// refused at creation AND again before firing (defense in depth).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionScheduledAgentRuns = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_SCHEDULES = 50;
  const MIN_INTERVAL_MS = 60 * 1000;

  function isQuietHour(date, quietHours) {
    if (!quietHours || quietHours.enabled !== true) return false;
    const h = date.getHours();
    const start = Number.isInteger(quietHours.startHour) ? quietHours.startHour : 22;
    const end = Number.isInteger(quietHours.endHour) ? quietHours.endHour : 7;
    if (start === end) return false;
    return start < end ? (h >= start && h < end) : (h >= start || h < end);
  }

  function validateReadOnlySteps(steps, registry) {
    if (!Array.isArray(steps) || steps.length === 0) return { ok: false, reason: 'steps_empty' };
    if (steps.length > 6) return { ok: false, reason: 'too_many_steps' };
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (!s || typeof s.tool !== 'string') return { ok: false, reason: 'step_invalid', step: i + 1 };
      if (registry && typeof registry.get === 'function') {
        const def = registry.get(s.tool);
        if (!def) return { ok: false, reason: 'unknown_tool', step: i + 1 };
        if (def.capability !== 'read_only') {
          return { ok: false, reason: 'side_effect_forbidden_in_schedule', step: i + 1, tool: s.tool, capability: def.capability };
        }
      } else if (s.capability !== 'read_only') {
        return { ok: false, reason: 'side_effect_forbidden_in_schedule', step: i + 1, tool: s.tool };
      }
    }
    return { ok: true };
  }

  function createScheduledAgentRunner({ registry = null, now = Date.now } = {}) {
    const schedules = new Map();
    const executedKeys = new Set();

    function createSchedule({
      id,
      name = '',
      steps = [],
      intervalMs = 3600000,
      userOptIn = false,
      quietHours = { enabled: false, startHour: 22, endHour: 7 },
    } = {}) {
      if (userOptIn !== true) return { ok: false, reason: 'explicit_opt_in_required' };
      if (!id || typeof id !== 'string') return { ok: false, reason: 'invalid_id' };
      if (schedules.size >= MAX_SCHEDULES && !schedules.has(id)) return { ok: false, reason: 'too_many_schedules' };
      if (!Number.isFinite(intervalMs) || intervalMs < MIN_INTERVAL_MS) return { ok: false, reason: 'interval_too_short' };
      const check = validateReadOnlySteps(steps, registry);
      if (!check.ok) return check;

      const t = now();
      const rec = {
        id,
        name: String(name || id).slice(0, 80),
        steps: steps.map((s) => ({ tool: s.tool, args: s.args ? JSON.parse(JSON.stringify(s.args)) : {}, capability: 'read_only' })),
        intervalMs,
        quietHours: Object.assign({ enabled: false, startHour: 22, endHour: 7 }, quietHours),
        enabled: true,
        nextRunAt: t + intervalMs,
        lastRunAt: null,
        runsCompleted: 0,
      };
      schedules.set(id, rec);
      return { ok: true, schedule: Object.assign({}, rec) };
    }

    function pause(id) {
      const r = schedules.get(id);
      if (!r) return { ok: false, reason: 'not_found' };
      r.enabled = false;
      return { ok: true };
    }

    function remove(id) {
      return { ok: schedules.delete(id) };
    }

    // Evaluates due schedules. Missed intervals collapse to ONE catch-up run (never duplicates).
    async function tick(executeReadOnly) {
      const t = now();
      const date = new Date(t);
      const fired = [];
      for (const rec of schedules.values()) {
        if (!rec.enabled) continue;
        if (t < rec.nextRunAt) continue;
        if (isQuietHour(date, rec.quietHours)) continue;

        // Re-check read-only invariant before executing
        const check = validateReadOnlySteps(rec.steps, registry);
        if (!check.ok) {
          rec.enabled = false;
          fired.push({ id: rec.id, ok: false, reason: check.reason });
          continue;
        }

        const slotKey = rec.id + '@' + rec.nextRunAt;
        if (executedKeys.has(slotKey)) continue;
        executedKeys.add(slotKey);

        // Advance nextRunAt strictly past `now` so multiple missed runs fire only once.
        let next = rec.nextRunAt + rec.intervalMs;
        while (next <= t) next += rec.intervalMs;
        rec.nextRunAt = next;
        rec.lastRunAt = t;

        if (typeof executeReadOnly === 'function') {
          try {
            const res = await executeReadOnly({ scheduleId: rec.id, steps: rec.steps });
            rec.runsCompleted += 1;
            fired.push({ id: rec.id, ok: true, result: res });
          } catch (_) {
            fired.push({ id: rec.id, ok: false, reason: 'execution_failed' });
          }
        } else {
          rec.runsCompleted += 1;
          fired.push({ id: rec.id, ok: true, steps: rec.steps.length });
        }
      }
      return fired;
    }

    function list() {
      return Array.from(schedules.values()).map((r) => JSON.parse(JSON.stringify(r)));
    }

    return { createSchedule, pause, remove, tick, list };
  }

  return {
    MIN_INTERVAL_MS,
    isQuietHour,
    validateReadOnlySteps,
    createScheduledAgentRunner,
  };
});
