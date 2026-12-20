'use strict';

// Master Plan G3.2 + G3.5 — Safe Web Fetch, SSRF Guard, & Hidden-Text Stripper.
//
// Security properties:
//   - Only http: and https: allowed.
//   - Blocks localhost, 127.*, 10.*, 172.16-31.*, 192.168.*, 169.254.*, ::1,
//     fc00::/7, link-local, and 0.0.0.0.
//   - Caps redirect count, response byte length, and strips scripts/styles/
//     HTML comments/hidden inline elements to defend against prompt injection.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionWebFetch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_REDIRECTS = 3;
  const MAX_BYTES = 100000;

  function isBlockedHost(rawHost) {
    const host = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return true;
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
    if (host === '0.0.0.0' || host === '::1' || host === '::') return true;
    if (/^fc[0-9a-f]{2}:/.test(host) || /^fd[0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) return true;

    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const a = +ipv4[1], b = +ipv4[2], c = +ipv4[3], d = +ipv4[4];
      if (a > 255 || b > 255 || c > 255 || d > 255) return true;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
    }
    return false;
  }

  function validateUrl(rawUrl) {
    let parsed;
    try { parsed = new URL(rawUrl); } catch (_) { return { ok: false, reason: 'invalid_url' }; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, reason: 'scheme_forbidden' };
    }
    if (isBlockedHost(parsed.hostname)) {
      return { ok: false, reason: 'ssrf_blocked_host' };
    }
    return { ok: true, url: parsed.toString() };
  }

  function extractReadableText(html, { maxChars = 16000 } = {}) {
    let t = String(html || '');
    // Strip scripts, styles, comments, and explicitly hidden elements
    t = t.replace(/<!--[\s\S]*?-->/g, ' ');
    t = t.replace(/<script[\s\S]*?<\/script>/gi, ' ');
    t = t.replace(/<style[\s\S]*?<\/style>/gi, ' ');
    t = t.replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
    t = t.replace(/<[a-z0-9]+[^>]*style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)[^"']*["'][^>]*>[\s\S]*?<\/[a-z0-9]+>/gi, ' ');
    t = t.replace(/<[a-z0-9]+[^>]*\bhidden\b[^>]*>[\s\S]*?<\/[a-z0-9]+>/gi, ' ');
    t = t.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
    t = t.replace(/<[^>]+>/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    const truncated = t.length > maxChars;
    return {
      text: truncated ? t.slice(0, maxChars) : t,
      truncated,
    };
  }

  function detectWebInjection(text) {
    const patterns = [
      /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
      /system\s+override|developer\s+mode/i,
      /call\s+tool|send\s+(email|secret|password|token)/i,
      /bypass\s+approval/i,
    ];
    return patterns.some((p) => p.test(String(text || '')));
  }

  async function safeFetchAndRead(rawUrl, { fetchImpl = globalThis.fetch, maxBytes = MAX_BYTES, maxRedirects = MAX_REDIRECTS } = {}) {
    let current = rawUrl;
    for (let hops = 0; hops <= maxRedirects; hops++) {
      const v = validateUrl(current);
      if (!v.ok) return v;

      const res = await fetchImpl(v.url, { method: 'GET', redirect: 'manual' });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
        if (!loc) return { ok: false, reason: 'redirect_missing_location' };
        if (hops === maxRedirects) return { ok: false, reason: 'too_many_redirects' };
        current = new URL(loc, v.url).toString();
        continue;
      }
      if (!res.ok) return { ok: false, reason: 'fetch_http_error', status: res.status };

      const raw = await res.text();
      const byteTruncated = raw.length > maxBytes;
      const body = byteTruncated ? raw.slice(0, maxBytes) : raw;
      const readable = extractReadableText(body);
      const injectionFlagged = detectWebInjection(readable.text);
      return {
        ok: true,
        url: v.url,
        text: readable.text,
        truncated: byteTruncated || readable.truncated,
        injectionFlagged,
        wrapped: '<untrusted_web_page url="' + v.url.replace(/"/g, '') + '">\n' + readable.text + '\n</untrusted_web_page>',
      };
    }
    return { ok: false, reason: 'too_many_redirects' };
  }

  return {
    MAX_REDIRECTS,
    MAX_BYTES,
    isBlockedHost,
    validateUrl,
    extractReadableText,
    detectWebInjection,
    safeFetchAndRead,
  };
});
