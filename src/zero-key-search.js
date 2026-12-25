'use strict';

// Zero-Key Multi-Source Web Search Chain (Decision 3).
//
// No API key required for any user. Automatically tries free public sources in
// order and skips any source that fails, rate-limits, or returns a CAPTCHA:
//   1. Wikipedia OpenSearch / Query API (official free JSON API)
//   2. Hacker News Algolia Search API (official free JSON API)
//   3. Public SearXNG JSON instances (privacy-respecting meta-search)
//   4. DuckDuckGo Lite HTML fallback (never bypasses CAPTCHAs — skips if gated)

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./search-transport'));
  else root.CompanionZeroKeySearch = factory(root.CompanionSearchTransport);
})(typeof self !== 'undefined' ? self : this, function (guard) {
  const DEFAULT_SEARXNG_INSTANCES = Object.freeze([
    'https://searx.be',
    'https://search.sapti.me',
  ]);

  function looksLikeChallenge(text) {
    return /captcha|verify you are human|unusual traffic|anomaly\.js|turnstile|cloudflare/i.test(String(text || ''));
  }

  function stripTags(html) {
    return String(html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  }

  function parseDuckDuckGoLite(html, maxResults = 5) {
    if (looksLikeChallenge(html)) return { ok: false, reason: 'challenge_detected', results: [] };
    const results = [];
    const re = /<a[^>]+class=["']result-link["'][^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(String(html || ''))) !== null && results.length < maxResults) {
      const url = m[1];
      const title = stripTags(m[2]);
      if (/^https?:\/\//i.test(url) && title) {
        results.push({ title: title.slice(0, 200), url, snippet: '', source: 'duckduckgo_lite' });
      }
    }
    return { ok: results.length > 0, results };
  }

  async function searchWikipedia(query, fetchImpl, maxResults = 5) {
    const url = 'https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=' +
      Math.min(10, Math.max(1, maxResults)) + '&srsearch=' + encodeURIComponent(query);
    const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });
    if (!res || !res.ok) return { ...guard.httpFailure(res, 'http_error'), results: [] };
    const data = await guard.readResponse(res, 'json');
    const list = ((data.query && Array.isArray(data.query.search) && data.query.search) || []).slice(0, maxResults).filter(Boolean).map((item) => ({
      title: String(item.title || ''),
      url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(String(item.title || '').replace(/ /g, '_')),
      snippet: stripTags(item.snippet).slice(0, 300),
      source: 'wikipedia',
    }));
    return { ok: list.length > 0, results: list };
  }

  async function searchHackerNews(query, fetchImpl, maxResults = 5) {
    const url = 'https://hn.algolia.com/api/v1/search?query=' + encodeURIComponent(query) + '&hitsPerPage=' + Math.min(10, Math.max(1, maxResults));
    const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });
    if (!res || !res.ok) return { ...guard.httpFailure(res, 'http_error'), results: [] };
    const data = await guard.readResponse(res, 'json');
    const list = (Array.isArray(data.hits) ? data.hits : []).slice(0, maxResults)
      .filter((h) => h && (h.url || h.objectID))
      .map((h) => ({
        title: String(h.title || h.story_title || 'Hacker News'),
        url: h.url || ('https://news.ycombinator.com/item?id=' + h.objectID),
        snippet: String(h.author ? 'Posted by ' + h.author : '').slice(0, 200),
        publishedDate: h.created_at || null,
        source: 'hacker_news',
      })).filter((item) => /^https?:\/\//i.test(item.url));
    return { ok: list.length > 0, results: list };
  }

  async function searchSearxng(query, fetchImpl, instances = DEFAULT_SEARXNG_INSTANCES, maxResults = 5, transport, signal) {
    for (const [index, base] of instances.slice(0, 2).entries()) {
      try {
        if (signal && signal.aborted) return { ok: false, reason: 'cancelled', results: [] };
        const result = await transport.run('searxng_public_' + index, async (requestSignal) => {
        const url = base.replace(/\/+$/, '') + '/search?q=' + encodeURIComponent(query) + '&format=json';
        const res = await fetchImpl(url, { method: 'GET', signal: requestSignal, headers: { Accept: 'application/json' } });
        if (!res || !res.ok) return transport.httpFailure(res, 'http_error');
        const data = await guard.readResponse(res, 'json');
        const list = (Array.isArray(data.results) ? data.results : []).slice(0, maxResults).filter(Boolean).map((r) => ({
          title: String(r.title || '').slice(0, 200),
          url: String(r.url || ''),
          snippet: String(r.content || '').slice(0, 300),
          publishedDate: r.publishedDate || null,
          source: 'searxng',
        })).filter((r) => /^https?:\/\//i.test(r.url));
        return { ok: true, results: list };
        }, { signal });
        if (result.ok && result.results.length) return result;
      } catch (_) { /* try next instance */ }
    }
    return { ok: false, reason: 'searxng_unavailable', results: [] };
  }

  async function searchDuckDuckGoLite(query, fetchImpl, maxResults = 5) {
    const url = 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(query);
    const res = await fetchImpl(url, { method: 'GET' });
    if (!res || !res.ok) return { ...guard.httpFailure(res, 'http_error'), results: [] };
    const html = await guard.readResponse(res, 'text');
    return parseDuckDuckGoLite(html, maxResults);
  }

  function createZeroKeySearch({
    fetchImpl = globalThis.fetch,
    searxngInstances = DEFAULT_SEARXNG_INSTANCES,
    offlineDetector = null,
    transport = guard.createSearchTransport(),
  } = {}) {
    async function search(query, { maxResults = 5, signal = null } = {}) {
      maxResults = guard.resultLimit(maxResults);
      const q = String(query || '').trim();
      if (!q) return { ok: false, reason: 'query_empty', results: [] };
      if (q.length > guard.MAX_QUERY_CHARS) return { ok: false, reason: 'query_too_long', results: [] };
      if (offlineDetector && typeof offlineDetector.isOnline === 'function' && !offlineDetector.isOnline()) {
        return { ok: false, reason: 'offline', results: [] };
      }

      const combined = [];
      const sourcesUsed = [];
      const skipped = [];

      const withSignal = (requestSignal) => (url, options) => fetchImpl(url, { ...options, signal: requestSignal });
      const providers = [
        { name: 'searxng', run: () => searchSearxng(q, fetchImpl, searxngInstances, maxResults, transport, signal) },
        { name: 'wikipedia', run: () => transport.run('wikipedia', (requestSignal) => searchWikipedia(q, withSignal(requestSignal), maxResults), { signal }) },
        { name: 'hacker_news', run: () => transport.run('hacker_news', (requestSignal) => searchHackerNews(q, withSignal(requestSignal), maxResults), { signal }) },
        { name: 'duckduckgo_lite', run: () => transport.run('duckduckgo_lite', (requestSignal) => searchDuckDuckGoLite(q, withSignal(requestSignal), maxResults), { signal }) },
      ];

      for (const p of providers) {
        if (signal && signal.aborted) return { ok: false, reason: 'cancelled', results: [] };
        try {
          const r = await p.run();
          if (r && r.ok && r.results.length > 0) {
            sourcesUsed.push(p.name);
            for (const item of r.results) {
              if (!combined.some((x) => x.url === item.url)) combined.push(item);
            }
            if (combined.length >= maxResults * 2) break;
          } else {
            skipped.push({ source: p.name, reason: (r && r.reason) || 'empty' });
          }
        } catch (_) {
          skipped.push({ source: p.name, reason: 'network_error' });
        }
      }

      if (signal && signal.aborted) return { ok: false, reason: 'cancelled', results: [] };
      if (combined.length === 0) {
        return { ok: false, reason: 'no_results_or_offline', sourcesUsed, skipped, results: [] };
      }

      return {
        ok: true,
        provider: 'zero_key_chain',
        keyRequired: false,
        query: q,
        sourcesUsed,
        skipped,
        results: combined.slice(0, maxResults * 2),
      };
    }

    return { search };
  }

  return {
    DEFAULT_SEARXNG_INSTANCES,
    looksLikeChallenge,
    parseDuckDuckGoLite,
    createZeroKeySearch,
  };
});

