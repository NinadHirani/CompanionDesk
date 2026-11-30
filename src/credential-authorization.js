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
    var prompter = typeof opts.biometricPrompter === 'function' ? opts.biometricPrompter : null;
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

    // Shared validation so the biometric path pre-checks BEFORE prompting:
    // a malformed request never reaches the user's finger.
    function validateSpec(spec) {
      if (!isPlainObject(spec)) return 'bad_request';
      if (spec.kind === 'session') return null;
      if (spec.kind === 'period') {
        if (typeof spec.durationMs !== 'number' || !Number.isSafeInteger(spec.durationMs)
          || spec.durationMs < MIN_PERIOD_MS || spec.durationMs > MAX_PERIOD_MS) {
          return 'bad_duration';
        }
        return null;
      }
      return 'bad_request';
    }

    function setAuthorization(id, spec) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'bad_request' };
      if (!isPlainObject(spec)) return { ok: false, reason: 'bad_request' };
      var now = clock();
      var rec;
      if (spec.kind === 'session') {
        rec = { id: id, kind: 'session', createdAt: now, expiresAt: null };
      } else if (spec.kind === 'period') {
        if (validateSpec(spec)) return { ok: false, reason: 'bad_duration' };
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

    // Lane 68az: the biometric step of Q4 ("biometric authentication where
    // supported"). An explicit grant that additionally asks the platform's
    // biometric prompt where one exists, and fails CLOSED everywhere else:
    // no prompter configured means biometric_unavailable (never a silent
    // skip to an unguarded grant), a refused prompt means biometric_refused,
    // a crashed prompter means biometric_failed. In every refusal nothing
    // is written, so the vault's readAuthorized answer is untouched.
    function setAuthorizationWithBiometric(id, spec) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return Promise.resolve({ ok: false, reason: 'bad_request' });
      var specError = validateSpec(spec);
      if (specError) return Promise.resolve({ ok: false, reason: specError });
      if (!prompter) return Promise.resolve({ ok: false, reason: 'biometric_unavailable' });
      var verdict;
      try { verdict = prompter({ id: id, kind: spec.kind }); }
      catch (e) { return Promise.resolve({ ok: false, reason: 'biometric_failed' }); }
      return Promise.resolve(verdict).then(function (v) {
        if (v !== true) return { ok: false, reason: 'biometric_refused' };
        return setAuthorization(id, spec);
      }, function () { return { ok: false, reason: 'biometric_failed' }; });
    }

    return {
      setAuthorization: setAuthorization,
      setAuthorizationWithBiometric: setAuthorizationWithBiometric,
      readAuthorized: readAuthorized,
      relock: relock,
      clearAuthorization: clearAuthorization,
      limits: { minPeriodMs: MIN_PERIOD_MS, maxPeriodMs: MAX_PERIOD_MS },
    };
  }

  // Lane 68az: a context shield for anything headed toward model context
  // (a chat reply, a memory summary, a debug dump). It redacts the shapes
  // credentials actually take — credential-bearing URL parameters and
  // bearer tokens — counts what it removed, and never echoes the secret:
  // the parameter name survives, the value does not. Strings pass through;
  // objects and arrays are walked; non-strings are returned untouched.
  var SECRET_PARAM_RE = /((?:api_?key|access_token|client_secret|sig|signature|token|key)=)[^&\s"'<>]+/gi;
  var SECRET_BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g;

  function shieldText(text) {
    var findings = 0;
    // A replacer FUNCTION's return value is inserted verbatim (no $1
    // expansion), so the group is passed explicitly.
    var redacted = text.replace(SECRET_PARAM_RE, function (_m, p1) { findings += 1; return p1 + '[redacted]'; });
    var final = redacted.replace(SECRET_BEARER_RE, function (_m, p1) { findings += 1; return p1 + '[redacted]'; });
    return { ok: true, redacted: final, findings: findings };
  }

  function shieldForSecrets() {
    return function shield(value) {
      if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') {
        return { ok: true, redacted: value, findings: 0 };
      }
      if (typeof value === 'string') return shieldText(value);
      if (Array.isArray(value)) {
        var findings = 0;
        var out = value.map(function (v) { var r = shield(v); findings += r.findings; return r.redacted; });
        return { ok: true, redacted: out, findings: findings };
      }
      if (typeof value === 'object') {
        var f2 = 0;
        var o2 = {};
        for (var k in value) {
          if (!Object.prototype.hasOwnProperty.call(value, k)) continue;
          var r2 = shield(value[k]);
          f2 += r2.findings;
          o2[k] = r2.redacted;
        }
        return { ok: true, redacted: o2, findings: f2 };
      }
      return { ok: true, redacted: String(value), findings: 0 };
    };
  }

  return { createCredentialAuthorizations: createCredentialAuthorizations, shieldForSecrets: shieldForSecrets };
});
