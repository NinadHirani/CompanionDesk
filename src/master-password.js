'use strict';

// Master Plan G5.2 — Master Password Verifier, Vault Key Wrapping, & Auto-Lock.
//
// Security design:
//   - Password verifier uses scrypt with per-vault random 16-byte salt.
//   - Vault master key (32 bytes random) is encrypted with AES-256-GCM using a
//     scrypt-derived key from the master password (hashes ONLY verify; reusable
//     secrets are encrypted, never hashed).
//   - Progressive lockout delay after consecutive wrong attempts.
//   - Auto-lock on idle timeout or OS sleep event.

const crypto = require('node:crypto');

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keyLen: 32 };
const MAX_FREE_ATTEMPTS = 3;

function deriveKey(password, salt) {
  return crypto.scryptSync(String(password), salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
}

function encryptAesGcm(key, plaintextBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

function decryptAesGcm(key, box) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.ct, 'base64')), decipher.final()]);
}

function createMasterPasswordVault({ now = Date.now, idleLockMs = 5 * 60 * 1000 } = {}) {
  let metadata = null;
  let unlockedKey = null;
  let lastActivityAt = 0;
  let failedAttempts = 0;
  let lockedUntil = 0;

  function setup(password) {
    if (typeof password !== 'string' || password.length < 8) {
      return { ok: false, reason: 'password_too_short' };
    }
    const salt = crypto.randomBytes(16);
    const derived = deriveKey(password, salt);
    const verifier = crypto.createHash('sha256').update(derived).digest();
    const vaultKey = crypto.randomBytes(32);
    const wrappedKey = encryptAesGcm(derived, vaultKey);
    metadata = {
      version: 1,
      salt: salt.toString('base64'),
      verifier: verifier.toString('base64'),
      wrappedKey,
    };
    unlockedKey = vaultKey;
    lastActivityAt = now();
    failedAttempts = 0;
    lockedUntil = 0;
    return { ok: true, metadata: JSON.parse(JSON.stringify(metadata)) };
  }

  function unlock(password) {
    if (!metadata) return { ok: false, reason: 'vault_not_initialized' };
    const t = now();
    if (t < lockedUntil) {
      return { ok: false, reason: 'locked_out', retryInMs: lockedUntil - t };
    }
    const salt = Buffer.from(metadata.salt, 'base64');
    const derived = deriveKey(password || '', salt);
    const actual = crypto.createHash('sha256').update(derived).digest();
    const expected = Buffer.from(metadata.verifier, 'base64');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
      failedAttempts += 1;
      if (failedAttempts >= MAX_FREE_ATTEMPTS) {
        const delayMs = Math.min(300000, 1000 * Math.pow(2, failedAttempts - MAX_FREE_ATTEMPTS + 1));
        lockedUntil = t + delayMs;
        return { ok: false, reason: 'wrong_password', lockedOut: true, retryInMs: delayMs };
      }
      return { ok: false, reason: 'wrong_password', attemptsRemaining: MAX_FREE_ATTEMPTS - failedAttempts };
    }
    unlockedKey = decryptAesGcm(derived, metadata.wrappedKey);
    failedAttempts = 0;
    lockedUntil = 0;
    lastActivityAt = t;
    return { ok: true, unlocked: true };
  }

  function lock() {
    if (unlockedKey) unlockedKey.fill(0);
    unlockedKey = null;
  }

  function checkAutoLock() {
    if (unlockedKey && now() - lastActivityAt >= idleLockMs) {
      lock();
      return true;
    }
    return false;
  }

  function onSleep() { lock(); }

  function isUnlocked() {
    checkAutoLock();
    return Boolean(unlockedKey);
  }

  function touch() {
    if (unlockedKey) lastActivityAt = now();
  }

  function getVaultKey() {
    if (!isUnlocked()) return null;
    return unlockedKey;
  }

  return {
    setup,
    unlock,
    lock,
    onSleep,
    checkAutoLock,
    isUnlocked,
    touch,
    getVaultKey,
  };
}

module.exports = {
  encryptAesGcm,
  decryptAesGcm,
  createMasterPasswordVault,
};
