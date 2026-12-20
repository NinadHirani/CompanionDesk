'use strict';

// Master Plan G5.5 — Model-Context Shield & Log Redaction Scanner.
// Ensures planted secrets, API keys, OAuth tokens, and passwords never leak
// into model prompts, logs, IPC payloads, or exports.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionModelContextShield = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SECRET_PATTERNS = Object.freeze([
    /ghp_[A-Za-z0-9]{20,}/g,
    /github_pat_[A-Za-z0-9_]{20,}/g,
    /sk-[A-Za-z0-9\-_]{20,}/g,
    /AIza[0-9A-Za-z\-_]{20,}/g,
    /ya29\.[0-9A-Za-z\-_]+/g,
    /xox[baprs]-[0-9A-Za-z-]{10,}/g,
    /(access_token|refresh_token|client_secret|api_?key|password)=([^&\s"']+)/gi,
    /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi,
  ]);

  function redactText(input, knownSecrets = []) {
    let out = String(input === undefined || input === null ? '' : input);
    let redactions = 0;
    for (const s of knownSecrets) {
      if (typeof s === 'string' && s.length >= 6 && out.includes(s)) {
        out = out.split(s).join('[REDACTED]');
        redactions += 1;
      }
    }
    for (const re of SECRET_PATTERNS) {
      re.lastIndex = 0;
      if (re.test(out)) {
        redactions += 1;
        re.lastIndex = 0;
        out = out.replace(re, (m, g1) => {
          if (typeof g1 === 'string' && /^(access_token|refresh_token|client_secret|api_?key|password)$/i.test(g1)) {
            return g1 + '=[REDACTED]';
          }
          if (typeof g1 === 'string' && /^Bearer\s+/i.test(g1)) return 'Bearer [REDACTED]';
          return '[REDACTED]';
        });
      }
    }
    return { text: out, redacted: redactions > 0, count: redactions };
  }

  function scanForLeaks(channels = {}, knownSecrets = []) {
    const leaks = [];
    for (const name of Object.keys(channels)) {
      const serialized = typeof channels[name] === 'string' ? channels[name] : JSON.stringify(channels[name] || '');
      const check = redactText(serialized, knownSecrets);
      if (check.redacted) leaks.push({ channel: name, count: check.count });
    }
    return { ok: leaks.length === 0, leaks };
  }

  return { SECRET_PATTERNS, redactText, scanForLeaks };
});
