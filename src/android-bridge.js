'use strict';

// Master Plan G7.4 — Android Native Bridge (BiometricPrompt, Notifications, Device Caps).
// Calls Capacitor `CompanionNative` plugin when running on Android; fails closed otherwise.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAndroidBridge = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function getPlugin(cap) {
    const c = cap || (typeof root !== 'undefined' && root.Capacitor) || null;
    if (!c || !c.Plugins || !c.Plugins.CompanionNative) return null;
    return c.Plugins.CompanionNative;
  }

  async function getCapabilities({ capacitor = null } = {}) {
    const plugin = getPlugin(capacitor);
    if (!plugin || typeof plugin.getCapabilities !== 'function') {
      return { ok: false, reason: 'android_plugin_unavailable' };
    }
    const res = await plugin.getCapabilities();
    return Object.assign({ ok: true }, res || {});
  }

  async function promptBiometric({ title = 'Unlock CompanionDesk', reason = 'Confirm your identity', capacitor = null } = {}) {
    const plugin = getPlugin(capacitor);
    if (!plugin || typeof plugin.promptBiometric !== 'function') {
      return { ok: false, reason: 'android_biometric_unavailable' };
    }
    return plugin.promptBiometric({ title, reason });
  }

  async function notify({ title = 'CompanionDesk', body = '', capacitor = null } = {}) {
    const plugin = getPlugin(capacitor);
    if (!plugin || typeof plugin.notify !== 'function') {
      return { ok: false, reason: 'android_notifications_unavailable' };
    }
    return plugin.notify({ title, body });
  }

  return { getCapabilities, promptBiometric, notify };
});
