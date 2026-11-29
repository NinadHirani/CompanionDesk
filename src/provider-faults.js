'use strict';

// Typed, sanitized provider fault diagnostics (M1 slice 6). Every probe and
// provider-call failure maps to a small fixed vocabulary, so the ask path,
// the vision path and the Settings status view can name WHY a provider is
// unusable without ever carrying raw server bodies, URLs, prompts, images,
// key material or file paths. detail is only ever a whitelisted token: an
// HTTP status number or an errno-style network code. Dual-mode: require() in
// Electron/Node, plain <script> in the web/mobile build
// (window.CompanionProviderFaults).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionProviderFaults = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FAULT_CODES = Object.freeze([
    'unreachable', 'timeout', 'cancelled', 'http_error', 'malformed',
    'model_missing', 'capability_unknown', 'capability_unsuitable',
    'stream_interrupted',
  ]);

  // Human strings for the Settings view. Every code must have one; the test
  // suite pins that coverage so a new code cannot ship silently unmapped.
  const faultDisplay = Object.freeze({
    unreachable: 'Not reachable',
    timeout: 'Timed out',
    cancelled: 'Cancelled',
    http_error: 'Server error',
    malformed: 'Unexpected response format',
    model_missing: 'Model not installed',
    capability_unknown: 'Capability unknown',
    capability_unsuitable: 'Not capable of this task',
    stream_interrupted: 'Response interrupted',
  });

  const ERRNO_RE = /^E[A-Z0-9_]+$/;
  const HTTP_REASON_RE = /^(?:ollama|gemini)_http_(\d{3})$/;

  // Strict errno allowlist (review hardening, 24 Nov 2026): the errno-shaped
  // grammar alone still let any E-prefixed token through as "detail", so an
  // unknown or fabricated code could ride into the Settings line. Only the
  // real libuv/Node system-error names are ever carried now; anything else
  // still classifies as unreachable but drops its detail. The grammar stays
  // as the second layer inside fault().
  // ENOTFOUND and EAI_AGAIN (26 Nov 2026): the getaddrinfo/DNS failure codes Node
  // itself reports on err.code for an unresolvable host. They are real
  // Node system-error names the allowlist was missing; without them a
  // hostname-based unreachable host showed no detail while the same
  // failure by IP showed (ECONNREFUSED).
  const KNOWN_ERRNOS = Object.freeze(new Set([
    'E2BIG', 'EACCES', 'EADDRINUSE', 'EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EAGAIN', 'EAI_AGAIN',
    'EALREADY', 'EBADE', 'EBADF', 'EBAFD', 'EBADFMSG', 'EBADR', 'EBADRQC',
    'EBADSLT', 'EBUSY', 'ECANCELED', 'ECHILD', 'ECONNABORTED', 'ECONNREFUSED',
    'ECONNRESET', 'EDEADLK', 'EDEADLOCK', 'EDESTADDRREQ', 'EDOM', 'EDQUOT',
    'EEXIST', 'EFAULT', 'EFBIG', 'EHOSTUNREACH', 'EIDRM', 'EILSEQ',
    'EINPROGRESS', 'EINTR', 'EINVAL', 'EIO', 'EISCONN', 'EISDIR', 'ELOOP',
    'EMFILE', 'EMLINK', 'EMSGSIZE', 'EMULTIHOP', 'ENAMETOOLONG', 'ENETDOWN',
    'ENETRESET', 'ENETUNREACH', 'ENFILE', 'ENOBUFS', 'ENODEV', 'ENOENT',
    'ENOEXEC', 'ENOLCK', 'ENOLINK', 'ENOMEM', 'ENOMSG', 'ENOPROTOOPT',
    'ENOSPC', 'ENOSR', 'ENOSTR', 'ENOSYS', 'ENOTBLK', 'ENOTCONN', 'ENOTDIR',
    'ENOTEMPTY', 'ENOTFOUND', 'ENOTRECOVERABLE', 'ENOTSOCK', 'ENOTSUP', 'ENOTTY', 'ENXIO',
    'EOPNOTSUPP', 'EOVERFLOW', 'EOWNERDEAD', 'EPERM', 'EPIPE', 'EPROTO',
    'EPROTONOSUPPORT', 'EPROTOTYPE', 'ERANGE', 'EREMCHG', 'EREMOTE', 'EROFS',
    'ERPCMISMATCH', 'ESHUTDOWN', 'ESOCKTNOSUPPORT', 'ESPIPE', 'ESRCH',
    'ESTALE', 'ESTRPIPE', 'ETIME', 'ETIMEDOUT', 'ETOOMANYREFS', 'ETXTBSY',
    'EUCLEAN', 'EUNATCH', 'EUSERS', 'EWOULDBLOCK', 'EXDEV', 'EXFULL',
  ]));

  // Strict HTTP-status detail (review hardening, 24 Nov 2026): only a real
  // 100-599 integer or a literal 3-digit numeric string becomes detail.
  // String() on an unknown object (a crafted { toString }, a NaN, an
  // overlong string) can no longer smuggle text into classifyFailure's own
  // output; the caller no longer has to wrap it in fault() to be safe.
  function statusDetail(status) {
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) return String(status);
    if (typeof status === 'string' && /^\d{3}$/.test(status)) return status;
    return null;
  }

  // Sanitize one caught failure into { code, detail }. The caller aborting
  // (user cancellation) outranks everything, including a timeout that fired
  // at the same moment. err.message is never copied: only our own strict
  // `*_http_<status>` reason strings are pattern-matched, and network codes
  // only via the errno field. Nothing else survives.
  function classifyFailure({ err, callerAborted = false, status = null } = {}) {
    if (callerAborted) return { code: 'cancelled', detail: null };
    if (status != null) return { code: 'http_error', detail: statusDetail(status) };
    const e = err || {};
    if (e.name === 'TimeoutError') return { code: 'timeout', detail: null };
    // Typed reasons our own provider layer stamps on an error classify
    // as themselves (lane 67co): only a frozen FAULT_CODES member is
    // trusted and detail is forced null, so no unknown code or payload
    // can ride in through err.code.
    if (typeof e.code === 'string' && FAULT_CODES.indexOf(e.code) !== -1) {
      return { code: e.code, detail: null };
    }
    if (typeof e.code === 'string' && ERRNO_RE.test(e.code) && KNOWN_ERRNOS.has(e.code)) {
      return { code: 'unreachable', detail: e.code };
    }
    if (typeof e.message === 'string') {
      const m = HTTP_REASON_RE.exec(e.message);
      if (m) return { code: 'http_error', detail: m[1] };
    }
    return { code: 'unreachable', detail: null };
  }

  // Whitelisted detail carriers: a 3-digit HTTP status for http_error and
  // an errno-style network code for unreachable. Any other code, or any
  // detail that fails its code's exact pattern, drops the detail entirely,
  // so an upstream caller can never smuggle a raw body, URL, path or
  // secret through a fault object (review fix, 23 Nov 2026).
  const DETAIL_PATTERNS = Object.freeze({
    http_error: /^\d{3}$/,
    unreachable: /^E[A-Z0-9_]+$/,
  });

  // Second layer for unreachable details: the strict allowlist again, so a
  // direct fault({ code: 'unreachable', detail: 'E_FABRICATED' }) from any
  // future caller cannot revive a token classifyFailure itself refuses.
  function detailAllowed(code, d) {
    if (code === 'unreachable') return KNOWN_ERRNOS.has(d);
    return true;
  }

  // Shape guard: only known codes ever leave this module, and detail is a
  // whitelisted token, never a message. Returns null for anything
  // unrecognized.
  function fault(f) {
    if (!f || FAULT_CODES.indexOf(f.code) === -1) return null;
    const pattern = DETAIL_PATTERNS[f.code];
    let detail = null;
    if (pattern && f.detail != null) {
      // Totality (28 Nov 2026): only a plain string or a finite number is
      // ever coerced. A crafted object with a throwing toString (or any
      // other exotic shape) must degrade to detail null like every other
      // unrecognized input, never crash the sanitizer.
      let d = null;
      if (typeof f.detail === 'string') d = f.detail;
      else if (typeof f.detail === 'number' && Number.isFinite(f.detail)) d = String(f.detail);
      // An errno-shaped token that runs for hundreds of characters is not a
      // network code; the length bound keeps every surviving detail short
      // enough for the Settings line.
      if (d != null && f.code === 'http_error') {
        // Range hardening (29 Nov 2026): classifyFailure can only ever
        // produce a real HTTP status (100-599), so the direct fault()
        // path must not be the loophole that lets an impossible one
        // ('999', '099', a fabricated number) ride into the Settings
        // line. The shape test already passed; this adds the same
        // numeric bound the classifier enforces.
        const n = Number(d);
        if (!Number.isInteger(n) || n < 100 || n > 599) d = null;
      }
      if (d != null && d.length <= 32 && pattern.test(d) && detailAllowed(f.code, d)) detail = d;
    }
    return { code: f.code, detail };
  }

  // Settings-view text for one fault, or null when there is none to show.
  function describeFault(f) {
    const g = fault(f);
    if (!g || !faultDisplay[g.code]) return null;
    return g.detail ? `${faultDisplay[g.code]} (${g.detail})` : faultDisplay[g.code];
  }

  return { FAULT_CODES, faultDisplay, classifyFailure, fault, describeFault };
});
