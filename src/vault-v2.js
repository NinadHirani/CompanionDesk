'use strict';

// Master Plan G5.3 — Vault v2 (per-credential scopes, encrypted export, wipe).
//
// Invariants:
//   - A credential can ONLY be used by a declared `allowedTool` or `allowedOrigin`.
//   - `revealToModel()` ALWAYS refuses: secrets never enter model context.
//   - Encrypted export uses AES-256-GCM with an explicit export key.
//   - `wipe(id)` and `wipeAll()` erase records cleanly.

const crypto = require('node:crypto');
const { encryptAesGcm, decryptAesGcm } = require('./master-password');

function createVaultV2({ getKey = null } = {}) {
  const entries = new Map();

  function requireKey() {
    const k = typeof getKey === 'function' ? getKey() : null;
    return k && Buffer.isBuffer(k) && k.length === 32 ? k : null;
  }

  function setCredential({ id, secret, allowedTools = [], allowedOrigins = [], label = '' } = {}) {
    const key = requireKey();
    if (!key) return { ok: false, reason: 'vault_locked' };
    if (!id || typeof secret !== 'string' || secret.length === 0) return { ok: false, reason: 'invalid_credential' };
    const box = encryptAesGcm(key, Buffer.from(secret, 'utf8'));
    entries.set(id, {
      id,
      label: String(label || id).slice(0, 80),
      allowedTools: Array.from(new Set(allowedTools)),
      allowedOrigins: Array.from(new Set(allowedOrigins)),
      box,
    });
    return { ok: true, id };
  }

  function useForTool(id, toolName) {
    const key = requireKey();
    if (!key) return { ok: false, reason: 'vault_locked' };
    const rec = entries.get(id);
    if (!rec) return { ok: false, reason: 'credential_not_found' };
    if (rec.allowedTools.indexOf(toolName) === -1) return { ok: false, reason: 'credential_scope_denied' };
    const secret = decryptAesGcm(key, rec.box).toString('utf8');
    return { ok: true, secret };
  }

  function useForOrigin(id, origin) {
    const key = requireKey();
    if (!key) return { ok: false, reason: 'vault_locked' };
    const rec = entries.get(id);
    if (!rec) return { ok: false, reason: 'credential_not_found' };
    if (rec.allowedOrigins.indexOf(origin) === -1) return { ok: false, reason: 'credential_scope_denied' };
    const secret = decryptAesGcm(key, rec.box).toString('utf8');
    return { ok: true, secret };
  }

  function revealToModel() {
    return { ok: false, reason: 'reveal_to_model_forbidden' };
  }

  function listMetadata() {
    return Array.from(entries.values()).map((r) => ({
      id: r.id,
      label: r.label,
      allowedTools: Array.from(r.allowedTools),
      allowedOrigins: Array.from(r.allowedOrigins),
    }));
  }

  function exportEncrypted(exportPassword) {
    const key = requireKey();
    if (!key) return { ok: false, reason: 'vault_locked' };
    if (typeof exportPassword !== 'string' || exportPassword.length < 8) return { ok: false, reason: 'password_too_short' };
    const salt = crypto.randomBytes(16);
    const exportKey = crypto.scryptSync(exportPassword, salt, 32);
    const payload = JSON.stringify(Array.from(entries.values()));
    return {
      ok: true,
      version: 2,
      salt: salt.toString('base64'),
      bundle: encryptAesGcm(exportKey, Buffer.from(payload, 'utf8')),
    };
  }

  function wipe(id) {
    return { ok: entries.delete(id) };
  }

  function wipeAll() {
    entries.clear();
    return { ok: true, count: 0 };
  }

  return {
    setCredential,
    useForTool,
    useForOrigin,
    revealToModel,
    listMetadata,
    exportEncrypted,
    wipe,
    wipeAll,
  };
}

module.exports = { createVaultV2 };
