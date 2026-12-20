'use strict';

// Operator-core G1.1 + Decision 9: model adapter for the proposal-only planner.
//
// Rules:
//   - LOCAL FIRST: tries `ai.chat` (Ollama) first with temperature 0.
//   - Opt-in cloud fallback ONLY fires when `allowCloudFallback === true` AND a
//     `cloudModel` (`createMultiProviderModel`) is explicitly injected.
//   - Never leaks provider details or secrets on failure.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAgentPlannerModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createLocalPlannerModel({ ai, getModel, cloudModel = null, allowCloudFallback = false, signal } = {}) {
    if (!ai || typeof ai.chat !== 'function') throw new Error('planner model requires ai.chat');
    return async function plannerModel({ system, prompt } = {}) {
      if (typeof system !== 'string' || typeof prompt !== 'string') throw new Error('planner_model_input_invalid');
      if (signal && signal.aborted) throw new Error('planner_model_cancelled');
      let model = null;
      if (typeof getModel === 'function') {
        model = await getModel();
        if (model !== null && model !== undefined && typeof model !== 'string') throw new Error('planner_model_name_invalid');
      }
      try {
        const text = await ai.chat({ system, prompt, model: model || undefined, temperature: 0, signal });
        if (typeof text === 'string' && text.length > 0) return text;
      } catch (err) {
        if (signal && signal.aborted) throw err;
        if (allowCloudFallback !== true || !cloudModel || typeof cloudModel.generate !== 'function') {
          throw err;
        }
      }
      if (allowCloudFallback === true && cloudModel && typeof cloudModel.generate === 'function') {
        const res = await cloudModel.generate({ system, prompt, temperature: 0, jsonMode: true });
        if (res && res.ok && typeof res.text === 'string') return res.text;
      }
      throw new Error('planner_model_output_invalid');
    };
  }
  return { createLocalPlannerModel };
});
