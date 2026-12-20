'use strict';

// Master Plan G7.6 — Cross-Platform Interfaces (macOS & Android stubs).
// Allows core CompanionDesk logic to run identically against Mac and Android stubs.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionPlatformInterfaces = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const REQUIRED_PORTS = Object.freeze([
    'filesystem',
    'storage',
    'notifications',
    'microphone',
    'screen',
    'permissions',
    'modelRuntime',
  ]);

  function validateAdapter(adapter) {
    if (!adapter || typeof adapter !== 'object') return { ok: false, reason: 'adapter_missing' };
    const missing = REQUIRED_PORTS.filter((p) => !adapter[p] || typeof adapter[p] !== 'object');
    if (missing.length > 0) return { ok: false, reason: 'ports_missing', missing };
    return { ok: true, platform: adapter.platform || 'unknown' };
  }

  function createStubAdapter(platform = 'darwin') {
    const store = new Map();
    return {
      platform,
      filesystem: { read: async () => null, write: async () => ({ ok: true }) },
      storage: { get: async (k) => store.get(k) || null, set: async (k, v) => { store.set(k, v); return { ok: true }; } },
      notifications: { show: async (n) => ({ ok: true, id: n && n.id || 'n1' }) },
      microphone: { status: async () => ({ ok: true, available: platform === 'darwin' || platform === 'android' }) },
      screen: { capture: async () => ({ ok: false, reason: 'permission_required' }) },
      permissions: { check: async () => ({ ok: true, accessibility: false, screen: false, mic: false }) },
      modelRuntime: { kind: platform === 'darwin' ? 'ollama_local' : 'remote_or_on_device', ready: async () => true },
    };
  }

  return { REQUIRED_PORTS, validateAdapter, createStubAdapter };
});
