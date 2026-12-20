'use strict';

// Master Plan G3.1 — Unified Live Web Search Provider Layer (Brave + SearXNG).
// Returns an honest `offline` state when disconnected — never guesses.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionWebSearch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function normalizeResults(rawList = [], provider) {
    return rawList.slice(0, 10).map((r) => ({
      title: String(r.title || '').slice(0, 200),
      url: String(r.url || ''),
      snippet: String(r.description || r.content || '').slice(0, 400),
      publishedDate: r.age || r.publishedDate || r.published_date || null,
      provider,
    })).filter((r) => /^https?:\/\//i.test(r.url));
  }

  function createSearchService({
    provider = 'brave',
    fetchImpl = globalThis.fetch,
    getBraveKey = null,
    searxngUrl = null,
    offlineDetector = null,
  } = {}) {
    async function search(query, { maxResults = 5 } = {}) {
      const q = String(query || '').trim();
      if (!q) return { ok: false, reason: 'query_empty' };
      if (offlineDetector && typeof offlineDetector.isOnline === 'function' && !offlineDetector.isOnline()) {
        return { ok: false, reason: 'offline', message: 'No network connection available.' };
      }

      if (provider === 'brave') {
        const key = typeof getBraveKey === 'function' ? await getBraveKey() : null;
        if (!key) return { ok: false, reason: 'api_key_missing' };
        const url = 'https://api.search.brave.com/res/v1/web/search?q=' + encodeURIComponent(q) + '&count=' + Math.min(10, Math.max(1, maxResults));
        const res = await fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json', 'X-Subscription-Token': key },
        });
        if (!res.ok) return { ok: false, reason: 'search_http_error', status: res.status };
        const data = await res.json();
        const list = (data.web && data.web.results) || [];
        return { ok: true, provider: 'brave', query: q, results: normalizeResults(list, 'brave') };
      }

      if (provider === 'searxng') {
        if (!searxngUrl) return { ok: false, reason: 'searxng_url_missing' };
        const base = searxngUrl.replace(/\/+$/, '');
        const url = base + '/search?q=' + encodeURIComponent(q) + '&format=json';
        const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });
        if (!res.ok) return { ok: false, reason: 'search_http_error', status: res.status };
        const data = await res.json();
        const list = data.results || [];
        return { ok: true, provider: 'searxng', query: q, results: normalizeResults(list, 'searxng') };
      }

      return { ok: false, reason: 'unknown_provider' };
    }

    return { search };
  }

  return { normalizeResults, createSearchService };
});
