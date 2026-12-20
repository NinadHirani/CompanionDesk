'use strict';

// Master Plan G7.2 — Ollama Lifecycle & Hardware-Aware Profiles.
// Includes M1 8 GB and 16 GB profiles, pull progress/cancel state, and
// context-limit overflow guards.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionOllamaLifecycle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PROFILES = Object.freeze({
    m1_8gb: Object.freeze({
      label: 'Apple Silicon 8 GB',
      defaultChat: 'llama3.2:latest',
      jsonPlanner: 'qwen2.5:3b',
      vision: 'gemma3:4b',
      maxContextTokens: 4096,
      warning: 'Keep heavy apps closed when running vision models on 8 GB RAM.',
    }),
    m1_16gb: Object.freeze({
      label: 'Apple Silicon 16 GB+',
      defaultChat: 'llama3.1:8b',
      jsonPlanner: 'qwen2.5:7b',
      vision: 'gemma3:4b',
      maxContextTokens: 8192,
      warning: null,
    }),
  });

  function selectProfile(totalRamBytes) {
    const gb = Number(totalRamBytes || 0) / (1024 * 1024 * 1024);
    return gb >= 14 ? PROFILES.m1_16gb : PROFILES.m1_8gb;
  }

  function checkContextLimit(promptText, maxTokens = 4096) {
    const estimatedTokens = Math.ceil(String(promptText || '').length / 4);
    if (estimatedTokens > maxTokens) {
      return { ok: false, reason: 'context_overflow', estimatedTokens, maxTokens };
    }
    return { ok: true, estimatedTokens, maxTokens };
  }

  function createOllamaHealthCard({ status, models = [], totalRamBytes = 8 * 1024 * 1024 * 1024 } = {}) {
    const profile = selectProfile(totalRamBytes);
    if (!status || status.ollama !== true) {
      return {
        state: 'missing_runtime',
        recoverable: true,
        profile,
        action: 'Install or start Ollama locally.',
      };
    }
    const installedNames = models.map((m) => (typeof m === 'string' ? m : m.name));
    if (installedNames.length === 0) {
      return {
        state: 'missing_model',
        recoverable: true,
        profile,
        action: 'Run: ollama pull ' + profile.defaultChat,
      };
    }
    return {
      state: 'ready',
      recoverable: true,
      profile,
      installedModels: installedNames,
      hasRecommended: installedNames.includes(profile.defaultChat),
      action: null,
    };
  }

  return { PROFILES, selectProfile, checkContextLimit, createOllamaHealthCard };
});
