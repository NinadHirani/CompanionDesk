'use strict';

// Master Plan G4.3 + G4.6 + G4.7 — Operator Safety, Blocklist, Kill Switch & App Allowlist.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionOperatorSafety = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT_SENSITIVE_APPS = Object.freeze([
    '1password',
    'bitwarden',
    'keychain access',
    'keepass',
    'dashlane',
    'lastpass',
    'bank',
    'chase',
    'mercury',
    'stripe',
    'paypal',
    'system settings',
    'system preferences',
  ]);

  const DEFAULT_SCRIPTABLE_ALLOWLIST = Object.freeze([
    'finder',
    'mail',
    'calendar',
    'notes',
    'safari',
    'music',
    'spotify',
  ]);

  function isSensitiveApp(appNameOrBundleId, blocklist = DEFAULT_SENSITIVE_APPS) {
    const s = String(appNameOrBundleId || '').toLowerCase();
    if (!s) return true; // fail closed on unknown app
    return blocklist.some((b) => s.includes(String(b).toLowerCase()));
  }

  function isScriptableAllowed(appName, allowlist = DEFAULT_SCRIPTABLE_ALLOWLIST) {
    const s = String(appName || '').toLowerCase().trim();
    return allowlist.some((a) => s === a.toLowerCase());
  }

  function createOperatorSafetyController({
    now = Date.now,
    sensitiveBlocklist = DEFAULT_SENSITIVE_APPS,
    scriptableAllowlist = DEFAULT_SCRIPTABLE_ALLOWLIST,
    screenshotTtlMs = 5 * 60 * 1000,
  } = {}) {
    let killed = false;
    let activeApp = null;
    const snapshots = [];

    function triggerKillSwitch() {
      killed = true;
      activeApp = null;
      return { ok: true, killed: true, haltedAt: now() };
    }

    function resetKillSwitch({ userInitiated = false } = {}) {
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      killed = false;
      return { ok: true, killed: false };
    }

    function checkAction({ app, action = 'read', closeAppApproved = false } = {}) {
      if (killed) return { ok: false, reason: 'kill_switch_active' };
      if (isSensitiveApp(app, sensitiveBlocklist)) return { ok: false, reason: 'sensitive_app_blocked' };
      if (action === 'script' && !isScriptableAllowed(app, scriptableAllowlist)) {
        return { ok: false, reason: 'app_not_in_allowlist' };
      }
      if (action === 'close_app' && closeAppApproved !== true) {
        return { ok: false, reason: 'close_app_requires_tier2_approval', tier: 'T2' };
      }
      activeApp = app;
      return { ok: true, app, action };
    }

    function recordBeforeAfterShot({ label, dataRef }) {
      const t = now();
      snapshots.push({ label, dataRef, createdAt: t, expiresAt: t + screenshotTtlMs });
      pruneShots();
      return { ok: true, count: snapshots.length };
    }

    function pruneShots() {
      const t = now();
      for (let i = snapshots.length - 1; i >= 0; i--) {
        if (t >= snapshots[i].expiresAt) snapshots.splice(i, 1);
      }
      return snapshots.length;
    }

    function status() {
      pruneShots();
      return { controlling: Boolean(activeApp && !killed), activeApp, killed, storedShots: snapshots.length };
    }

    return {
      triggerKillSwitch,
      resetKillSwitch,
      checkAction,
      recordBeforeAfterShot,
      pruneShots,
      status,
    };
  }

  return {
    DEFAULT_SENSITIVE_APPS,
    DEFAULT_SCRIPTABLE_ALLOWLIST,
    isSensitiveApp,
    isScriptableAllowed,
    createOperatorSafetyController,
  };
});
