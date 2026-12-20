'use strict';

// Master Plan G6.6 + Decision 3 — Sensitive Memory Storage Policy.
// Default: session-only (never hits disk).
// Opt-in per entry: encrypted-at-rest in OS vault via injected vault cipher.
// Deletion erases primary store AND derived indexes/caches so memory never reappears.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionSensitiveMemoryPolicy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createSensitiveMemoryStore({ encryptFn = null, decryptFn = null } = {}) {
    const sessionEntries = new Map();
    const persistedBoxes = new Map();
    const derivedCache = new Map();

    function save({ id, text, sensitive = true, persistOptIn = false } = {}) {
      if (!id || typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'invalid_entry' };
      const clean = text.trim();
      if (!sensitive) {
        sessionEntries.set(id, { id, text: clean, storage: 'session' });
        derivedCache.set(id, clean.toLowerCase());
        return { ok: true, id, storage: 'session' };
      }
      if (persistOptIn !== true) {
        sessionEntries.set(id, { id, text: clean, storage: 'session_only' });
        derivedCache.set(id, clean.toLowerCase());
        return { ok: true, id, storage: 'session_only' };
      }
      if (typeof encryptFn !== 'function' || typeof decryptFn !== 'function') {
        return { ok: false, reason: 'vault_cipher_unavailable' };
      }
      const box = encryptFn(clean);
      persistedBoxes.set(id, { id, box, storage: 'vault_encrypted' });
      sessionEntries.delete(id);
      derivedCache.set(id, clean.toLowerCase());
      return { ok: true, id, storage: 'vault_encrypted' };
    }

    function read(id) {
      if (sessionEntries.has(id)) return { ok: true, value: sessionEntries.get(id).text, storage: sessionEntries.get(id).storage };
      if (persistedBoxes.has(id)) {
        if (typeof decryptFn !== 'function') return { ok: false, reason: 'vault_locked' };
        return { ok: true, value: decryptFn(persistedBoxes.get(id).box), storage: 'vault_encrypted' };
      }
      return { ok: false, reason: 'not_found' };
    }

    function forget(id) {
      const removed = sessionEntries.delete(id) || persistedBoxes.delete(id);
      derivedCache.delete(id);
      return { ok: true, removed, cacheCleared: !derivedCache.has(id) };
    }

    function hasInDerivedCache(id) { return derivedCache.has(id); }
    function exportPersisted() { return Array.from(persistedBoxes.values()).map((v) => ({ id: v.id, box: v.box })); }

    return { save, read, forget, hasInDerivedCache, exportPersisted };
  }

  return { createSensitiveMemoryStore };
});
