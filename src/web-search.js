'use strict';

// Master Plan G3.1 — Unified Live Web Search Provider Layer (Brave + SearXNG).
// Returns an honest `offline` state when disconnected — never guesses.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./search-transport'));
  else root.CompanionWebSearch = factory(root.CompanionSearchTransport);
})(typeof self !== 'undefined' ? self : this, function (guard) {
  function normalizeResults(rawList = [], provider) {
    return (Array.isArray(rawList) ? rawList : []).slice(0, 10).filter((r) => r && typeof r === 'object').map((r) => ({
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
    transport = guard.createSearchTransport(),
  } = {}) {
    async function search(query, { maxResults = 5, signal = null } = {}) {
      maxResults = guard.resultLimit(maxResults);
      const q = String(query || '').trim();
      if (!q) return { ok: false, reason: 'query_empty' };
      if (q.length > guard.MAX_QUERY_CHARS) return { ok: false, reason: 'query_too_long' };
      if (offlineDetector && typeof offlineDetector.isOnline === 'function' && !offlineDetector.isOnline()) {
        return { ok: false, reason: 'offline', message: 'No network connection available.' };
      }

      if (provider === 'brave') {
        let key;
        try { key = typeof getBraveKey === 'function' ? await getBraveKey() : null; }
        catch (_) { return { ok: false, reason: 'api_key_unavailable' }; }
        if (!key) return { ok: false, reason: 'api_key_missing' };
        const url = 'https://api.search.brave.com/res/v1/web/search?q=' + encodeURIComponent(q) + '&count=' + Math.min(10, Math.max(1, maxResults));
        return transport.run('brave', async (requestSignal) => {
        const res = await fetchImpl(url, {
          method: 'GET', signal: requestSignal, redirect: 'error',
          headers: { Accept: 'application/json', 'X-Subscription-Token': key },
        });
        if (!res || !res.ok) return transport.httpFailure(res);
        const data = await guard.readResponse(res, 'json');
        const list = (data.web && data.web.results) || [];
        return { ok: true, provider: 'brave', query: q, results: normalizeResults(list, 'brave').slice(0, maxResults) };
        }, { signal });
      }

      if (provider === 'searxng') {
        if (!searxngUrl) return { ok: false, reason: 'searxng_url_missing' };
        const base = searxngUrl.replace(/\/+$/, '');
        const url = base + '/search?q=' + encodeURIComponent(q) + '&format=json';
        return transport.run('searxng_configured', async (requestSignal) => {
        const res = await fetchImpl(url, { method: 'GET', signal: requestSignal, headers: { Accept: 'application/json' } });
        if (!res || !res.ok) return transport.httpFailure(res);
        const data = await guard.readResponse(res, 'json');
        const list = data.results || [];
        return { ok: true, provider: 'searxng', query: q, results: normalizeResults(list, 'searxng').slice(0, maxResults) };
        }, { signal });
      }

      return { ok: false, reason: 'unknown_provider' };
    }

    return { search };
  }

  return { normalizeResults, createSearchService };
});

