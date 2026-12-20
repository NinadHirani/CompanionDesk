'use strict';

// Master Plan G4.4 + G5.4 — Browser Extension Native Messaging Bridge & Login Strategy.
//
// Decision 4: controls installed Chrome/Edge via the CompanionDesk extension.
// Login strategy (G5.4): OAuth first; passwords ONLY via vault autofill inside
// extension (never placed in prompts); stops cleanly at CAPTCHA and MFA.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionBrowserBridge = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ALLOWED_ACTIONS = Object.freeze(['open_url', 'read_page', 'click', 'fill', 'screenshot']);

  function detectChallenge(pageInfo = {}) {
    const text = String(pageInfo.text || '');
    if (/captcha|verify you are human|i am not a robot|turnstile|recaptcha|hcaptcha/i.test(text)) {
      return { detected: true, kind: 'captcha' };
    }
    if (/two-factor|2fa|verification code|one-time password|enter the code|authenticator app|mfa/i.test(text)) {
      return { detected: true, kind: 'mfa' };
    }
    return { detected: false, kind: null };
  }

  function createBrowserBridge({ extensionSend = null, vault = null } = {}) {
    async function execute(action, payload = {}) {
      if (ALLOWED_ACTIONS.indexOf(action) === -1) return { ok: false, reason: 'browser_action_not_allowed' };
      if (!extensionSend || typeof extensionSend !== 'function') {
        return { ok: false, reason: 'extension_disconnected' };
      }

      if (action === 'open_url') {
        try {
          const u = new URL(payload.url);
          if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'scheme_forbidden' };
        } catch (_) {
          return { ok: false, reason: 'invalid_url' };
        }
      }

      // G5.4: never send a raw password field through model-visible payloads.
      if (action === 'fill' && payload.credentialId) {
        if (!vault || typeof vault.useForOrigin !== 'function') return { ok: false, reason: 'vault_unavailable' };
        const res = vault.useForOrigin(payload.credentialId, payload.origin);
        if (!res.ok) return { ok: false, reason: res.reason };
        const extRes = await extensionSend({ action: 'fill_secret', selector: payload.selector, value: res.secret, redaction: true });
        return { ok: Boolean(extRes && extRes.ok), autofilled: true, secretExposedToModel: false };
      }

      const res = await extensionSend(Object.assign({ action }, payload));
      if (!res) return { ok: false, reason: 'empty_response' };

      const challenge = detectChallenge(res);
      if (challenge.detected) {
        return { ok: false, paused: true, reason: challenge.kind + '_required', kind: challenge.kind };
      }
      return res;
    }

    return { execute };
  }

  return { ALLOWED_ACTIONS, detectChallenge, createBrowserBridge };
});
