'use strict';

// Master Plan G7.5 — Local-First End-to-End Encrypted Sync v1.
// Features:
//   - AES-256-GCM encrypted sync envelopes
//   - QR pairing payload builder (carries device id + public fingerprint, never secret raw vault)
//   - Device revocation: revoked devices are refused access to new sync envelopes
//   - Deterministic Last-Write-Wins (LWW) conflict resolution
//   - Sensitive entries are NEVER synced

const crypto = require('node:crypto');
const { encryptAesGcm, decryptAesGcm } = require('./master-password');

function createSyncEngine({ sharedKey = crypto.randomBytes(32) } = {}) {
  const devices = new Map();
  const records = new Map();

  function pairDevice({ deviceId, name = 'Device' } = {}) {
    if (!deviceId) return { ok: false, reason: 'invalid_device_id' };
    const fingerprint = crypto.createHash('sha256').update(sharedKey).update(deviceId).digest('hex').slice(0, 16);
    devices.set(deviceId, { deviceId, name, revoked: false, fingerprint });
    return {
      ok: true,
      qrPayload: JSON.stringify({ v: 1, deviceId, fingerprint, relay: 'optional_local_first' }),
    };
  }

  function revokeDevice(deviceId) {
    const d = devices.get(deviceId);
    if (!d) return { ok: false, reason: 'device_not_found' };
    d.revoked = true;
    return { ok: true, deviceId, revoked: true };
  }

  function buildEnvelope({ fromDeviceId, item } = {}) {
    const d = devices.get(fromDeviceId);
    if (!d || d.revoked) return { ok: false, reason: 'device_revoked_or_unknown' };
    if (item && item.sensitive === true) return { ok: false, reason: 'sensitive_data_excluded_from_sync' };
    const payload = Buffer.from(JSON.stringify(item), 'utf8');
    return { ok: true, fromDeviceId, box: encryptAesGcm(sharedKey, payload) };
  }

  function applyEnvelope({ toDeviceId, envelope } = {}) {
    const d = devices.get(toDeviceId);
    if (!d || d.revoked) return { ok: false, reason: 'device_revoked_or_unknown' };
    const raw = decryptAesGcm(sharedKey, envelope.box).toString('utf8');
    const incoming = JSON.parse(raw);
    const existing = records.get(incoming.id);
    if (!existing || incoming.updatedAt >= existing.updatedAt) {
      records.set(incoming.id, incoming);
      return { ok: true, applied: true, item: incoming };
    }
    return { ok: true, applied: false, item: existing };
  }

  function listRecords() { return Array.from(records.values()); }
  return { pairDevice, revokeDevice, buildEnvelope, applyEnvelope, listRecords };
}

module.exports = { createSyncEngine };
