'use strict';

// Master Plan G3.3 — Cited Answers & Citation Lint Validator.
// Every factual claim carries a URL, publication date, freshness label, and
// speculation flag. News-type questions require >=2 independent domains.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCitedAnswers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return null; }
  }

  function freshnessLabel(publishedDate, nowMs = Date.now()) {
    const ms = Date.parse(publishedDate);
    if (!Number.isFinite(ms)) return 'undated';
    const ageDays = (nowMs - ms) / 86400000;
    if (ageDays <= 1) return 'today';
    if (ageDays <= 7) return 'this_week';
    if (ageDays <= 30) return 'this_month';
    if (ageDays <= 365) return 'this_year';
    return 'older';
  }

  function lintCitedAnswer({ claims = [], isNews = false, nowMs = Date.now() } = {}) {
    if (!Array.isArray(claims) || claims.length === 0) {
      return { ok: false, reason: 'no_claims', errors: ['Answer contains no claims.'] };
    }
    const errors = [];
    const domains = new Set();
    const annotated = [];

    for (let i = 0; i < claims.length; i++) {
      const c = claims[i];
      if (!c || typeof c.text !== 'string' || !c.text.trim()) {
        errors.push('Claim ' + (i + 1) + ' is empty.');
        continue;
      }
      if (c.speculation === true) {
        annotated.push({ text: c.text, speculation: true, sources: [], freshness: 'speculation' });
        continue;
      }
      const sources = Array.isArray(c.sources) ? c.sources : [];
      if (sources.length === 0) {
        errors.push('Claim ' + (i + 1) + ' has no citation.');
        continue;
      }
      for (const s of sources) {
        const d = domainOf(s && s.url);
        if (!d) errors.push('Claim ' + (i + 1) + ' has an invalid source URL.');
        else domains.add(d);
        if (!s.publishedDate) errors.push('Claim ' + (i + 1) + ' is missing publication date.');
      }
      annotated.push({
        text: c.text,
        speculation: false,
        sources: sources.map((s) => ({
          url: s.url,
          domain: domainOf(s.url),
          publishedDate: s.publishedDate || null,
          freshness: freshnessLabel(s.publishedDate, nowMs),
        })),
      });
    }

    if (isNews && domains.size < 2) {
      errors.push('News answers require at least two independent source domains.');
    }

    return {
      ok: errors.length === 0,
      domainCount: domains.size,
      errors,
      claims: annotated,
    };
  }

  return { domainOf, freshnessLabel, lintCitedAnswer };
});
