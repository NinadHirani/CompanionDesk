'use strict';

// Master Plan G5.1 — Biometric Prompter Interface (fail-closed).
// Without a real OS prompter (Touch ID / Windows Hello / BiometricPrompt),
// authorization ALWAYS fails closed. Biometric data never leaves the OS.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionBiometricGate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createBiometricGate({ prompter = null, now = Date.now, graceMs = 0 } = {}) {
    let unlockedUntil = 0;

    async function authorize({ reason = 'Unlock CompanionDesk vault', allowFallback = true } = {}) {
      if (graceMs > 0 && now() < unlockedUntil) {
        return { ok: true, method: 'cached_session' };
      }
      if (!prompter || typeof prompter.prompt !== 'function') {
        return { ok: false, reason: 'biometric_prompter_unavailable' };
      }
      try {
        const res = await prompter.prompt({ reason, allowFallback });
        if (!res || res.ok !== true) {
          return { ok: false, reason: (res && res.reason) || 'biometric_denied' };
        }
        if (graceMs > 0) unlockedUntil = now() + graceMs;
        return { ok: true, method: res.method || 'biometric' };
      } catch (_) {
        return { ok: false, reason: 'biometric_error' };
      }
    }

    function lock() {
      unlockedUntil = 0;
    }

    return { authorize, lock };
  }

  return { createBiometricGate };
});
