'use strict';

// Lane 68am (29 Nov 2026): the companion's context and device-awareness
// abstractions.
//
// Implements section 3 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure, permission-gated layer:
//   - Context is used ONLY when its permission flag is enabled; a disabled
//     area returns { available: false, reason: 'permission_off' } with the
//     flag named, never silently empty data (no covert monitoring).
//   - Device identity/capability awareness is the permitted default.
//   - App, screen, and activity awareness are optional, each gated on its own
//     flag AND an injected provider; a missing provider for an enabled area
//     fails VISIBLY (provider_missing), never with invented data.
//   - Sensitive applications/windows named in config.awareness.exclusions are
//     filtered out of app/window context, case-insensitively.
//   - Hardware-aware model class recommendation: a pure mapping from machine
//     size to local-first model class; cloud is only ever suggested when the
//     config actually enables it (cloud fallback only when configured).
//
// The providers are injected plain functions (device-access patterns own the
// real capability catalog). Pure here: no fs, no network, no timers, no
// Electron.

function ctxError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function isExcluded(name, exclusions) {
  const n = String(name || '').toLowerCase();
  return exclusions.some((x) => n.indexOf(String(x).toLowerCase()) !== -1);
}

function recommendModelClass(ramGB, cloudConfigured) {
  const ram = Number(ramGB) || 0;
  if (ram > 0 && ram <= 8) return { modelClass: 'local-small', reason: 'small machine: small local model', cloudAllowed: false };
  if (ram <= 16) return { modelClass: 'local-medium', reason: 'mid machine: medium local model', cloudAllowed: false };
  if (cloudConfigured === true) return { modelClass: 'cloud-or-local', reason: 'large machine: local preferred, cloud fallback configured', cloudAllowed: true };
  return { modelClass: 'local-medium', reason: 'large machine but cloud not configured: stay local', cloudAllowed: false };
}

function createCompanionContext(options = {}) {
  const config = options.config;
  const providers = options.providers || {};
  if (!config || !config.awareness) throw ctxError('invalid_context_config', 'invalid_context_config: awareness section required');
  const a = config.awareness;
  const exclusions = Array.isArray(a.exclusions) ? a.exclusions : [];

  function gated(flag, provider, label) {
    if (flag !== true) return { available: false, reason: 'permission_off', permission: label };
    if (typeof provider !== 'function') return { available: false, reason: 'provider_missing', permission: label };
    const data = provider();
    return { available: true, permission: label, data };
  }

  return {
    // Device awareness: permitted by default (config.awareness.device).
    device() {
      return gated(a.device, providers.device, 'awareness.device');
    },

    // Optional awareness areas, each on its own permission flag.
    apps() {
      const r = gated(a.app, providers.apps, 'awareness.app');
      if (!r.available) return r;
      const list = Array.isArray(r.data) ? r.data : [];
      return {
        available: true,
        permission: 'awareness.app',
        data: list.filter((app) => app && !isExcluded(app.name, exclusions)),
        excluded: list.filter((app) => app && isExcluded(app.name, exclusions)).map((app) => app.name),
      };
    },
    windows() {
      const r = gated(a.app, providers.windows, 'awareness.app');
      if (!r.available) return r;
      const list = Array.isArray(r.data) ? r.data : [];
      return {
        available: true,
        permission: 'awareness.app',
        data: list.filter((w) => w && !isExcluded(w.title, exclusions)),
        excluded: list.filter((w) => w && isExcluded(w.title, exclusions)).map((w) => w.title),
      };
    },
    screen() { return gated(a.screen, providers.screen, 'awareness.screen'); },
    activity() { return gated(a.activity, providers.activity, 'awareness.activity'); },
    resources() { return gated(a.resources, providers.resources, 'awareness.resources'); },

    // Hardware-aware recommendation: local-first, cloud only when configured.
    recommendModelClass() {
      const dev = this.device();
      const ram = dev.available && dev.data && dev.data.ramGB;
      return recommendModelClass(ram, a.cloudFallback === true);
    },

    // The exclusion list the companion honors, for the settings UI.
    exclusions: () => exclusions.slice(),
  };
}

module.exports = { createCompanionContext, recommendModelClass };
