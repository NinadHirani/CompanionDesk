'use strict';

// Lane 68as (29 Nov 2026): the companion's multi-model intelligence routing.
//
// Implements section 5 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure router over an injected model
// registry (the real model-selection health probes keep their own lane):
//   - LOCAL FIRST: the smallest sufficient healthy local model wins; cloud is
//     only ever considered when models.cloudFallback is configured, and a
//     local-only failure refuses honestly (no_local_available) rather than
//     silently reaching for the cloud.
//   - CONTEXT-WINDOW AWARENESS: a request whose estimated tokens do not fit a
//     model's window skips it (recorded transparently in considered[]).
//   - HEALTH MONITORING + FALLBACK: unhealthy models are skipped with the
//     reason recorded, so every decision shows its full chain.
//   - COST-CONSCIOUS: free tiers before paid; a paid model is refused when
//     the estimated request cost exceeds models.maxCostPerRequestUsd
//     (cost_cap_exceeded), never spent silently.
//   - MANUAL OVERRIDE: an owner-set override is respected as long as the
//     model is healthy and fits; an unhealthy override is reported honestly
//     (override_unhealthy), never silently substituted.
//
// Pure: no fs, no network, no timers, no Electron.

function routerError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createModelRouter(options = {}) {
  const config = options.config || {};
  const registry = Array.isArray(options.registry) ? options.registry : [];
  const m = config.models || {};

  function fits(model, tokens) {
    return !Number.isFinite(model.contextWindow) || tokens <= model.contextWindow;
  }

  return {
    registry: () => registry.slice(),

    route(request = {}) {
      const tokens = Number(request.estimatedTokens) || 0;
      const considered = [];

      if (m.manualOverride) {
        const model = registry.find((r) => r.id === m.manualOverride);
        if (!model) return { ok: false, reason: 'override_unknown', considered };
        if (model.healthy && model.healthy() === false) return { ok: false, reason: 'override_unhealthy', considered };
        if (!fits(model, tokens)) return { ok: false, reason: 'override_context_overflow', considered };
        return { ok: true, model: model.id, reason: 'manual_override', considered };
      }

      const locals = registry
        .filter((r) => r.modelClass !== 'cloud')
        .sort((a, b) => (a.contextWindow || Infinity) - (b.contextWindow || Infinity));
      let contextSkipped = false;
      for (const model of locals) {
        if (model.healthy && model.healthy() === false) {
          considered.push({ id: model.id, skippedBecause: 'unhealthy' });
        } else if (!fits(model, tokens)) {
          considered.push({ id: model.id, skippedBecause: 'context_window' });
          contextSkipped = true;
        } else {
          return { ok: true, model: model.id, reason: contextSkipped ? 'context_window' : 'local_first', considered };
        }
      }

      if (m.cloudFallback !== true) {
        return { ok: false, reason: 'no_local_available', considered };
      }
      const clouds = registry
        .filter((r) => r.modelClass === 'cloud')
        .sort((a, b) => (b.free === true) - (a.free === true) || (a.costPer1k || 0) - (b.costPer1k || 0));
      for (const model of clouds) {
        if (model.healthy && model.healthy() === false) {
          considered.push({ id: model.id, skippedBecause: 'unhealthy' });
          continue;
        }
        if (!fits(model, tokens)) {
          considered.push({ id: model.id, skippedBecause: 'context_window' });
          continue;
        }
        const cost = ((model.costPer1k || 0) * tokens) / 1000;
        if (cost > (m.maxCostPerRequestUsd || 0)) {
          considered.push({ id: model.id, skippedBecause: 'cost_cap_exceeded' });
          continue;
        }
        return { ok: true, model: model.id, reason: model.free === true ? 'cloud_free_tier' : 'cloud_paid', considered };
      }
      const costBlocked = considered.some((c) => c.skippedBecause === 'cost_cap_exceeded');
      return { ok: false, reason: costBlocked ? 'cost_cap_exceeded' : 'no_model_available', considered };
    },
  };
}

module.exports = { createModelRouter };
