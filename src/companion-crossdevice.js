'use strict';

// Lane 68ar (29 Nov 2026): the companion's cross-device architecture.
//
// Implements section 13 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure pairing/continuity layer:
//   - PAIRING NEEDS CONFIRMATION: a device joins as pending_pair and syncs
//     nothing until the primary device confirms it (not_paired otherwise).
//   - OFFLINE-FIRST, ENCRYPTED: sync is an explicit handoff (the payload
//     returns as a blob the user/pipeline carries); nothing is sent anywhere
//     by this module, and nothing leaves unencrypted: without an encryptor,
//     sync refuses (encryption_unavailable) rather than shipping plaintext.
//   - SHARED CONTINUITY: the continuity object (tasks, memory refs, session)
//     round-trips through sync/receive so another paired device can pick up
//     where the session left off.
//   - REVOCATION IS IMMEDIATE: unpair removes the device at once; revoked
//     devices can neither send (revoked) nor receive (no_paired_device).
//
// Pure: no fs, no network, no timers, no Electron.

function crossError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createCrossDevice(options = {}) {
  const encryptor = options.encryptor || null;
  const devices = new Map(); // id -> { info, status }

  return {
    status() {
      return {
        devices: Array.from(devices.entries()).map(([id, d]) => ({ id, info: d.info, status: d.status })),
        encryptionAvailable: encryptor !== null,
      };
    },

    pair(deviceId, info = {}) {
      if (typeof deviceId !== 'string' || !deviceId) throw crossError('invalid_device', 'invalid_device: device id required');
      devices.set(deviceId, { info, status: 'pending_pair' });
      return { id: deviceId, status: 'pending_pair' };
    },
    confirmPair(deviceId) {
      const d = devices.get(deviceId);
      if (!d) throw crossError('unknown_device', `unknown_device: ${deviceId}`);
      d.status = 'paired';
      return { id: deviceId, status: d.status };
    },
    unpair(deviceId) {
      devices.delete(deviceId);
      return { id: deviceId, revoked: true };
    },

    sync(deviceId, continuity) {
      const d = devices.get(deviceId);
      if (!d || d.status !== 'paired') {
        return { ok: false, reason: d && d.status === 'pending_pair' ? 'not_paired' : 'revoked' };
      }
      if (!encryptor || typeof encryptor.encrypt !== 'function') {
        return { ok: false, reason: 'encryption_unavailable' };
      }
      return { ok: true, blob: encryptor.encrypt(JSON.stringify(continuity)) };
    },

    receive(blob) {
      const paired = Array.from(devices.values()).some((d) => d.status === 'paired');
      if (!paired) return { ok: false, reason: 'no_paired_device' };
      if (!encryptor || typeof encryptor.decrypt !== 'function') {
        return { ok: false, reason: 'encryption_unavailable' };
      }
      let parsed;
      try {
        parsed = JSON.parse(encryptor.decrypt(blob));
      } catch (err) {
        return { ok: false, reason: 'undecryptable' };
      }
      return parsed;
    },
  };
}

module.exports = { createCrossDevice };
