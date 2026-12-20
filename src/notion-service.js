'use strict';

// Master Plan G2.5 — Notion Service (search, read, update with approval, task extraction).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionNotionService = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const NOTION_API_BASE = 'https://api.notion.com/v1';

  // Extract explicit action items / checkboxes from plain notes (never invents tasks).
  function extractTasksFromNotes(text) {
    const lines = String(text || '').split(/\r?\n/);
    const tasks = [];
    for (const raw of lines) {
      const line = raw.trim();
      const checkbox = /^[-*]\s*\[\s\]\s+(.+)$/.exec(line);
      const todo = /^(?:TODO|ACTION):\s*(.+)$/i.exec(line);
      const match = checkbox || todo;
      if (match && match[1].trim().length > 0) {
        tasks.push({ title: match[1].trim().slice(0, 200), done: false });
      }
    }
    return tasks;
  }

  function createNotionService({
    fetchImpl = globalThis.fetch,
    getToken = null,
    approvalCenter = null,
    apiBase = NOTION_API_BASE,
  } = {}) {
    async function authHeaders() {
      const token = typeof getToken === 'function' ? await getToken() : null;
      if (!token) return null;
      return {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Notion-Version': '2022-06-28',
      };
    }

    async function searchPages(query) {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: String(query || ''), filter: { property: 'object', value: 'page' } }),
      });
      if (!res.ok) return { ok: false, reason: 'notion_http_error', status: res.status };
      const data = await res.json();
      return {
        ok: true,
        pages: (data.results || []).map((p) => ({
          id: p.id,
          url: p.url,
          title: ((p.properties && p.properties.title && p.properties.title.title && p.properties.title.title[0] && p.properties.title.title[0].plain_text) || p.id),
        })),
      };
    }

    async function readPage(pageId) {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/pages/' + encodeURIComponent(pageId), { method: 'GET', headers });
      if (!res.ok) return { ok: false, reason: 'notion_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, page: data };
    }

    async function updatePage({ approvalId, approvalToken, runId, stepId, pageId, properties } = {}) {
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'notion_update_page' });
      if (!gate.ok) return { ok: false, reason: gate.reason };
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/pages/' + encodeURIComponent(pageId), {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ properties }),
      });
      if (!res.ok) return { ok: false, reason: 'notion_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, evidence: { pageId: data.id || pageId, url: data.url || null } };
    }

    return { searchPages, readPage, updatePage };
  }

  return { NOTION_API_BASE, extractTasksFromNotes, createNotionService };
});
