'use strict';

// Intelligence & Context Awareness — Full Searchable Cross-Conversation Recall (Decision 2).
//
// Indexes snippets across ALL conversations and tasks/plans in pure JS so the
// assistant maintains continuity between different conversations and tasks.
// Sensitive entries are strictly excluded from automatic cross-conversation recall.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCrossConversationRecall = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STOPWORDS = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'in', 'on', 'at', 'to', 'for', 'of', 'and', 'or', 'but', 'with', 'about',
    'this', 'that', 'these', 'those', 'it', 'i', 'you', 'my', 'me', 'we',
    'do', 'did', 'can', 'could', 'will', 'would', 'should', 'what', 'how',
  ]);

  function tokenize(text) {
    const words = String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
    return Array.from(new Set(words));
  }

  function scoreOverlap(queryTokens, docTokens, recencyBoost) {
    if (queryTokens.length === 0 || docTokens.length === 0) return 0;
    const docSet = new Set(docTokens);
    let hits = 0;
    for (const qt of queryTokens) {
      if (docSet.has(qt)) hits += 1;
    }
    if (hits === 0) return 0;
    const base = hits / Math.sqrt(queryTokens.length * docTokens.length);
    return Math.round((base + recencyBoost) * 1000) / 1000;
  }

  function createRecallIndex({ now = Date.now, maxEntries = 2000 } = {}) {
    const entries = new Map();

    function add({ id, sourceType = 'conversation', sourceId = '', title = '', text = '', at = now(), sensitive = false } = {}) {
      if (!id || typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'invalid_entry' };
      // Sensitive entries never enter automatic cross-conversation recall.
      if (sensitive === true) return { ok: false, reason: 'sensitive_excluded' };
      const cleanText = text.trim().slice(0, 2000);
      const tokens = tokenize(title + ' ' + cleanText);
      entries.set(id, {
        id,
        sourceType,
        sourceId,
        title: String(title || '').slice(0, 120),
        text: cleanText,
        at: Number.isFinite(at) ? at : now(),
        tokens,
      });
      while (entries.size > maxEntries) {
        entries.delete(entries.keys().next().value);
      }
      return { ok: true, id };
    }

    function removeBySource(sourceId) {
      let removed = 0;
      for (const [id, entry] of entries.entries()) {
        if (entry.sourceId === sourceId) {
          entries.delete(id);
          removed += 1;
        }
      }
      return { ok: true, removed };
    }

    function search(query, { limit = 5, excludeSourceId = null, minScore = 0.08 } = {}) {
      const qTokens = tokenize(query);
      if (qTokens.length === 0) return [];
      const t = now();
      const scored = [];
      for (const e of entries.values()) {
        if (excludeSourceId && e.sourceId === excludeSourceId) continue;
        const ageDays = Math.max(0, (t - e.at) / 86400000);
        const recencyBoost = Math.max(0, 0.08 - ageDays * 0.004);
        const score = scoreOverlap(qTokens, e.tokens, recencyBoost);
        if (score >= minScore) {
          scored.push({
            id: e.id,
            sourceType: e.sourceType,
            sourceId: e.sourceId,
            title: e.title,
            snippet: e.text.slice(0, 240),
            at: e.at,
            score,
          });
        }
      }
      scored.sort((a, b) => b.score - a.score || b.at - a.at);
      return scored.slice(0, Math.max(1, limit));
    }

    function size() { return entries.size; }
    function clear() { entries.clear(); return { ok: true, size: 0 }; }

    return { add, removeBySource, search, size, clear };
  }

  return { tokenize, scoreOverlap, createRecallIndex };
});
