'use strict';

// Lane 68aw (29 Nov 2026): the companion's chat integration, the text pipeline.
//
// Composes the pure foundation cores for one turn of conversation:
//   - personality: classify the exchange's context, derive tone directives for
//     the model layer (model-independent: directives, never provider text).
//   - memory: recalled entries thread into the turn; each carries verified
//     true/false so an ASSUMED entry can never be presented to the model
//     layer as a confirmed fact (assumption prevention).
//   - privacy: this module NEVER executes actions. proposeAction() routes
//     through the privacy framework's authorize(); a sensitive tool without
//     per-call confirmation returns requiresApproval, and the caller (the
//     approval surface) is the only thing that can clear it.
//   - text always available: the whole path is text-only by construction;
//     voice (STT/TTS) is an optional front-end owned by its own lane and
//     this module never references it.
//
// Pure: no fs, no network, no timers, no Electron.

const { createCompanionPersonality } = require('./companion-personality');

function chatError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createCompanionChat(options = {}) {
  const personality = options.personality || createCompanionPersonality();
  const privacy = options.privacy || null;
  const recall = options.recall || null;

  if (!privacy) throw chatError('invalid_chat_config', 'invalid_chat_config: privacy framework required');
  if (recall && typeof recall !== 'function') {
    throw chatError('invalid_chat_config', 'invalid_chat_config: recall must be a function');
  }

  // Text is the primary and always-available channel (spec section 4).
  function handle(input = {}) {
    const text = typeof input.text === 'string' ? input.text : '';
    const contextClass = personality.classifyContext(input.context || {});
    const tone = personality.toneFor(contextClass);
    const history = Array.isArray(input.history) ? input.history : [];
    const greeting = personality.greetingGate(history);

    const memoryUsed = (recall ? recall(text) : []).map((e) => Object.assign({}, e, {
      // verified is the presentation flag: confirmed entries pass as facts,
      // assumed entries are marked so the model layer never treats them as one.
      verified: e.status === 'confirmed',
    }));

    return {
      textOnly: true,
      contextClass,
      tone,
      greeting,
      memoryUsed,
      reply: { tone, text: null },   // directives out; the model layer writes text
    };
  }

  function proposeAction(action = {}) {
    const result = privacy.authorize(action);
    if (result.ok) {
      return { ok: true, tool: result.tool, requiresApproval: false };
    }
    return {
      ok: false,
      reason: result.reason,
      tool: result.tool,
      requiresApproval: result.reason === 'confirmation_required',
    };
  }

  return { handle, proposeAction, personality, privacy };
}

module.exports = { createCompanionChat };
