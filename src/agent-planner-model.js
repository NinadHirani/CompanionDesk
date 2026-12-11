'use strict';

// Operator-core G1.1 (master plan), step 2: the model adapter for the
// proposal-only planner.
//
// It turns the app's local Ollama chat call into the `model` function that
// createPlanner() expects: async ({ system, prompt }) => string.
//
// Rules this adapter keeps:
//   - LOCAL ONLY. It calls ai.chat (Ollama). It never calls the cloud path,
//     so planning a request never sends the request off the machine.
//   - Low temperature, no streaming callback, no images, no history.
//     A plan is a one-shot structured answer, not a conversation.
//   - It returns text and nothing else. Provider details and error text
//     never leave this function: any failure throws a fixed code, and the
//     planner maps every throw to a typed refusal.
//   - Cancellation passes through the caller's AbortSignal.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAgentPlannerModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createLocalPlannerModel({ ai, getModel, signal } = {}) {
    if (!ai || typeof ai.chat !== 'function') throw new Error('planner model requires ai.chat');
    return async function plannerModel({ system, prompt } = {}) {
      if (typeof system !== 'string' || typeof prompt !== 'string') throw new Error('planner_model_input_invalid');
      if (signal && signal.aborted) throw new Error('planner_model_cancelled');
      let model = null;
      if (typeof getModel === 'function') {
        model = await getModel();
        if (model !== null && model !== undefined && typeof model !== 'string') throw new Error('planner_model_name_invalid');
      }
      const text = await ai.chat({ system, prompt, model: model || undefined, temperature: 0, signal });
      if (typeof text !== 'string') throw new Error('planner_model_output_invalid');
      return text;
    };
  }
  return { createLocalPlannerModel };
});
