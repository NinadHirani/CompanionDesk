(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCredentialAuthorizations = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Lane 67ah (interview Q4): WHEN a stored connector credential may be
  // read. The secret itself never passes through here; this layer keeps one
  // small sidecar record per connector id (session grant, or a trusted
  // period that expires automatically) and answers readAuthorized(). The
  // backward-compatible default is authorized when NO record exists, so
  // every credential saved before this lane keeps working; once a record
  // exists, expiry and re-lock govern, and a malformed record fails closed.
  // The OS-backed secret storage (connector-credential-store.js) is
  // untouched.
  var MIN_PERIOD_MS = 60000;             // 1 minute: shorter grants are misconfigurations
  var MAX_PERIOD_MS = 30 * 24 * 3600000; // 30 days: the longest trusted period
  var ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

  function isPlainObject(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    var proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  function createCredentialAuthorizations(opts) {
    opts = isPlainObject(opts) ? opts : {};
    var fs = opts.fs;
    var dir = typeof opts.dir === 'string' && opts.dir.length > 0 ? opts.dir : null;
    var clock = typeof opts.clock === 'function' ? opts.clock : function () { return Date.now(); };
    var log = typeof opts.log === 'function' ? opts.log : function () {};
    if (!fs || !dir) throw new Error('credential-authorization: fs and dir are required');

    function pathFor(id) { return dir + '/auth-' + id + '.json'; }

    function readRecord(id) {
      try {
        if (!fs.existsSync(pathFor(id))) return null;
        var rec = JSON.parse(fs.readFileSync(pathFor(id), 'utf8'));
        if (!isPlainObject(rec) || rec.id !== id) return { bad: true };
        if (rec.kind === 'locked') return { id: id, kind: 'locked', expiresAt: null };
        if (rec.kind === 'session') return { id: id, kind: 'session', expiresAt: null };
        if (rec.kind === 'period' && typeof rec.expiresAt === 'number' && Number.isSafeInteger(rec.expiresAt) && rec.expiresAt > 0) {
          return { id: id, kind: 'period', expiresAt: rec.expiresAt };
        }
        return { bad: true };
      } catch (e) { return { bad: true }; }
    }

    function setAuthorization(id, spec) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'bad_request' };
      if (!isPlainObject(spec)) return { ok: false, reason: 'bad_request' };
      var now = clock();
      var rec;
      if (spec.kind === 'session') {
        rec = { id: id, kind: 'session', createdAt: now, expiresAt: null };
      } else if (spec.kind === 'period') {
        if (typeof spec.durationMs !== 'number' || !Number.isSafeInteger(spec.durationMs)
          || spec.durationMs < MIN_PERIOD_MS || spec.durationMs > MAX_PERIOD_MS) {
          return { ok: false, reason: 'bad_duration' };
        }
        rec = { id: id, kind: 'period', createdAt: now, expiresAt: now + spec.durationMs };
      } else {
        return { ok: false, reason: 'bad_request' };
      }
      try { fs.writeFileSync(pathFor(id), JSON.stringify(rec)); }
      catch (e) { log('credential authorization write failed for ' + id); return { ok: false, reason: 'authorization_write_failed' }; }
      return { ok: true, kind: rec.kind, expiresAt: rec.expiresAt };
    }

    function readAuthorized(id) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return { authorized: false, reason: 'bad_request' };
      var rec = readRecord(id);
      if (rec === null) return { authorized: true, reason: 'no_authorization_record' };
      if (rec.bad) { log('credential authorization record malformed for ' + id + '; failing closed'); return { authorized: false, reason: 'authorization_invalid' }; }
      if (rec.kind === 'locked') return { authorized: false, reason: 'relocked' };
      if (rec.kind === 'session') return { authorized: true, reason: null };
      if (clock() >= rec.expiresAt) return { authorized: false, reason: 'authorization_expired' };
      return { authorized: true, reason: null };
    }

    function relock(id) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'bad_request' };
      try {
        if (!fs.existsSync(pathFor(id))) return { ok: false, reason: 'not_authorized' };
        // Re-lock is immediate and stays locked: a tombstone record, not a
        // deletion, so the authorized-by-default absence of a record can
        // never be mistaken for a grant the user explicitly revoked.
        fs.writeFileSync(pathFor(id), JSON.stringify({ id: id, kind: 'locked', lockedAt: clock() }));
      } catch (e) { return { ok: false, reason: 'authorization_remove_failed' }; }
      return { ok: true };
    }

    function clearAuthorization(id) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'bad_request' };
      try { if (fs.existsSync(pathFor(id))) fs.unlinkSync(pathFor(id)); }
      catch (e) { return { ok: false, reason: 'authorization_remove_failed' }; }
      return { ok: true };
    }

    return {
      setAuthorization: setAuthorization,
      readAuthorized: readAuthorized,
      relock: relock,
      clearAuthorization: clearAuthorization,
      limits: { minPeriodMs: MIN_PERIOD_MS, maxPeriodMs: MAX_PERIOD_MS },
    };
  }

  return { createCredentialAuthorizations: createCredentialAuthorizations };
});
