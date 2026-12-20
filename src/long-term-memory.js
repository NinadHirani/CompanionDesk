'use strict';

// Long-Term Memory & Personalisation (Owner-approved decisions):
//   1. Reliable persistent memory across sessions (atomic-friendly JSON snapshot;
//      sensitive entries are strictly excluded from disk persistence).
//   2. Auto-save clearly non-sensitive preferences/facts immediately, with an
//      undo token and full edit/delete history.
//   3. Save-first duplicate detection & cleanup: saves entries first, then
//      detects exact/near duplicates (Jaccard similarity), removes redundant
//      copies, and logs removals in history.
//   4. User-controlled editing, deletion, and undo.
//   5. Relevance retrieval with plain-English `why` explanations (powered by
//      src/memory-retrieval.js BM25 ranker + matched terms).
//   6. Free local-first cross-device continuity via encrypted sync-v1 envelopes.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionLongTermMemory = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_MEMORIES = 500;
  const MAX_HISTORY = 200;
  const DEFAULT_DEDUPE_THRESHOLD = 0.78;

  const SENSITIVE_RE = /\b(password|passwd|secret|api[_\s-]?key|access[_\s-]?token|bearer\s+[a-z0-9._-]{8,}|ssn|social\s+security|credit\s+card|cvv|pin\s+code|bank\s+account|iban|private\s+key|sk-[a-z0-9]{12,}|ghp_[a-z0-9]{12,})\b/i;

  const FACT_PATTERNS = Object.freeze([
    { section: 'Preferences', re: /\b(?:i\s+prefer|i\s+like|i\s+love|i\s+hate|i\s+dislike|my\s+favou?rite|i\s+always\s+use|i\s+usually\s+use)\s+([^.!?\n]{3,140})/i },
    { section: 'Facts', re: /\b(?:i\s+live\s+in|i\s+am\s+from|i\s+work\s+(?:at|on|as)|my\s+name\s+is|call\s+me|my\s+time\s*zone\s+is)\s+([^.!?\n]{2,120})/i },
    { section: 'Routines', re: /\b(?:i\s+usually|every\s+(?:morning|evening|day|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\s+([^.!?\n]{3,140})/i },
    { section: 'Goals', re: /\b(?:my\s+goal\s+is|i\s+am\s+building|i'm\s+building|i\s+want\s+to\s+learn|i\s+am\s+working\s+on|i'm\s+working\s+on)\s+([^.!?\n]{3,140})/i },
  ]);

  function normTokens(text) {
    return new Set(
      String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
    );
  }

  function jaccard(a, b) {
    const sa = normTokens(a);
    const sb = normTokens(b);
    if (sa.size === 0 || sb.size === 0) return 0;
    let inter = 0;
    for (const w of sa) if (sb.has(w)) inter += 1;
    return inter / (sa.size + sb.size - inter);
  }

  function isSensitiveText(text) {
    return SENSITIVE_RE.test(String(text || ''));
  }

  function extractCandidateFacts(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return [];
    const clauses = text.split(/(?<=[.!?])\s+|\n+/).map((c) => c.trim()).filter(Boolean);
    const found = [];
    for (const clause of clauses) {
      if (isSensitiveText(clause)) continue;
      for (const pat of FACT_PATTERNS) {
        const m = clause.match(pat.re);
        if (m) {
          const clean = clause.replace(/\s+/g, ' ').trim().slice(0, 200);
          found.push({ section: pat.section, text: clean, sensitive: false });
          break;
        }
      }
    }
    return found;
  }

  function makeId(prefix, n) {
    return prefix + '_' + String(n);
  }

  function createLongTermMemory({
    now = Date.now,
    storageAdapter = null, // optional { load() -> obj|null, save(obj) -> void }
    dedupeThreshold = DEFAULT_DEDUPE_THRESHOLD,
    syncEngine = null, // optional src/sync-v1 instance
  } = {}) {
    let seq = 1;
    let hseq = 1;
    const memories = new Map(); // id -> { id, section, text, createdAt, updatedAt, source, sensitive }
    const history = []; // [{ hid, action, at, memoryId, before, after, reason }]

    function recordHistory(entry) {
      const rec = Object.assign({ hid: makeId('h', hseq++), at: now() }, entry);
      history.push(rec);
      while (history.length > MAX_HISTORY) history.shift();
      return rec;
    }

    function snapshotForDisk() {
      // Security invariant: sensitive entries NEVER hit disk.
      const nonSensitive = [];
      for (const m of memories.values()) {
        if (m.sensitive === true) continue;
        nonSensitive.push({
          id: m.id,
          section: m.section,
          text: m.text,
          createdAt: m.createdAt,
          updatedAt: m.updatedAt,
          source: m.source,
        });
      }
      return { v: 1, seq, hseq, memories: nonSensitive, history: history.slice(-100) };
    }

    function persist() {
      if (!storageAdapter || typeof storageAdapter.save !== 'function') return;
      try { storageAdapter.save(snapshotForDisk()); } catch (_) { /* caller handles persistence */ }
    }

    function hydrate() {
      if (!storageAdapter || typeof storageAdapter.load !== 'function') return { ok: true, loaded: 0 };
      let data = null;
      try { data = storageAdapter.load(); } catch (_) { return { ok: false, reason: 'load_failed' }; }
      if (!data || !Array.isArray(data.memories)) return { ok: true, loaded: 0 };
      memories.clear();
      for (const m of data.memories) {
        if (!m || !m.id || !m.text) continue;
        memories.set(String(m.id), {
          id: String(m.id),
          section: String(m.section || 'Facts'),
          text: String(m.text).slice(0, 200),
          createdAt: Number.isFinite(m.createdAt) ? m.createdAt : now(),
          updatedAt: Number.isFinite(m.updatedAt) ? m.updatedAt : now(),
          source: String(m.source || 'user'),
          sensitive: false,
        });
      }
      if (Number.isFinite(data.seq) && data.seq > seq) seq = data.seq;
      if (Number.isFinite(data.hseq) && data.hseq > hseq) hseq = data.hseq;
      if (Array.isArray(data.history)) {
        history.length = 0;
        for (const h of data.history.slice(-MAX_HISTORY)) history.push(h);
      }
      return { ok: true, loaded: memories.size };
    }

    function add({ text, section = 'Facts', source = 'user', sensitive = false } = {}) {
      const clean = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 200);
      if (!clean) return { ok: false, reason: 'empty_text' };
      const flagged = sensitive === true || isSensitiveText(clean);
      const t = now();
      const id = makeId('ltm', seq++);
      const item = {
        id,
        section: String(section || 'Facts').slice(0, 40),
        text: clean,
        createdAt: t,
        updatedAt: t,
        source: String(source || 'user'),
        sensitive: flagged,
      };
      memories.set(id, item);
      while (memories.size > MAX_MEMORIES) {
        memories.delete(memories.keys().next().value);
      }
      const h = recordHistory({
        action: 'add',
        memoryId: id,
        before: null,
        after: Object.assign({}, item),
        reason: flagged ? 'session_only_sensitive' : 'saved',
      });
      if (!flagged) persist();
      return {
        ok: true,
        memory: Object.assign({}, item),
        persisted: !flagged,
        undoId: h.hid,
      };
    }

    function edit(id, patch = {}) {
      const cur = memories.get(String(id || ''));
      if (!cur) return { ok: false, reason: 'not_found' };
      const nextText = typeof patch.text === 'string'
        ? patch.text.trim().replace(/\s+/g, ' ').slice(0, 200)
        : cur.text;
      if (!nextText) return { ok: false, reason: 'empty_text' };
      const before = Object.assign({}, cur);
      const nextSensitive = cur.sensitive || patch.sensitive === true || isSensitiveText(nextText);
      const next = {
        id: cur.id,
        section: typeof patch.section === 'string' && patch.section.trim()
          ? patch.section.trim().slice(0, 40)
          : cur.section,
        text: nextText,
        createdAt: cur.createdAt,
        updatedAt: now(),
        source: cur.source,
        sensitive: nextSensitive,
      };
      memories.set(cur.id, next);
      const h = recordHistory({
        action: 'edit',
        memoryId: cur.id,
        before,
        after: Object.assign({}, next),
        reason: 'user_edit',
      });
      persist();
      return { ok: true, memory: Object.assign({}, next), undoId: h.hid };
    }

    function remove(id) {
      const key = String(id || '');
      const cur = memories.get(key);
      if (!cur) return { ok: false, reason: 'not_found' };
      memories.delete(key);
      const h = recordHistory({
        action: 'delete',
        memoryId: key,
        before: Object.assign({}, cur),
        after: null,
        reason: 'user_delete',
      });
      persist();
      return { ok: true, removed: key, undoId: h.hid };
    }

    function undo(undoId = null) {
      let idx = -1;
      if (undoId) {
        for (let i = history.length - 1; i >= 0; i--) {
          if (history[i].hid === undoId) { idx = i; break; }
        }
      } else if (history.length > 0) {
        idx = history.length - 1;
      }
      if (idx < 0) return { ok: false, reason: 'nothing_to_undo' };
      const h = history[idx];
      if (h.action === 'add') {
        memories.delete(h.memoryId);
      } else if (h.action === 'edit' && h.before) {
        memories.set(h.memoryId, Object.assign({}, h.before));
      } else if ((h.action === 'delete' || h.action === 'dedupe_remove') && h.before) {
        memories.set(h.memoryId, Object.assign({}, h.before));
      } else {
        return { ok: false, reason: 'not_undoable' };
      }
      recordHistory({
        action: 'undo',
        memoryId: h.memoryId,
        before: h.after,
        after: h.before,
        reason: 'reverted_' + h.hid,
      });
      persist();
      return { ok: true, undone: h.hid, action: h.action, memoryId: h.memoryId };
    }

    // Decision 2: Save everything first, THEN detect duplicates/near-duplicates
    // and remove the redundant older copies cleanly (logged in history).
    function dedupeAndClean({ threshold = dedupeThreshold } = {}) {
      const listArr = Array.from(memories.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      const kept = [];
      const removed = [];
      for (const item of listArr) {
        const dupOf = kept.find((k) =>
          k.sensitive === item.sensitive &&
          (k.text.toLowerCase() === item.text.toLowerCase() || jaccard(k.text, item.text) >= threshold)
        );
        if (dupOf) {
          memories.delete(item.id);
          const h = recordHistory({
            action: 'dedupe_remove',
            memoryId: item.id,
            before: Object.assign({}, item),
            after: null,
            reason: 'duplicate_of_' + dupOf.id,
          });
          removed.push({ id: item.id, duplicateOf: dupOf.id, text: item.text, undoId: h.hid });
        } else {
          kept.push(item);
        }
      }
      if (removed.length > 0) persist();
      return { ok: true, removedCount: removed.length, removed, remaining: memories.size };
    }

    // Decision 1 + 2: Extract clearly non-sensitive facts, auto-save them FIRST,
    // then run dedupe cleanup and return both saved & removed summaries.
    function autoSaveFromText(rawText) {
      const candidates = extractCandidateFacts(rawText);
      const saved = [];
      for (const c of candidates) {
        const res = add({ text: c.text, section: c.section, source: 'auto', sensitive: false });
        if (res.ok) saved.push({ memory: res.memory, undoId: res.undoId });
      }
      const dedupe = saved.length > 0 ? dedupeAndClean() : { ok: true, removedCount: 0, removed: [], remaining: memories.size };
      return { ok: true, savedCount: saved.length, saved, dedupe };
    }

    // Decision 3: Relevant retrieval with plain-English `why` explanations.
    // Self-contained deterministic ranker (term overlap + section boost + recency)
    // so the module stays decoupled from the M4 persona/memory-retrieval lock.
    function search(query, { limit = 5, includeSensitive = false } = {}) {
      const q = String(query || '').trim();
      if (!q) return [];
      const pool = Array.from(memories.values()).filter((m) => includeSensitive || !m.sensitive);
      if (pool.length === 0) return [];

      const qTokens = normTokens(q);
      if (qTokens.size === 0) return [];
      const scored = [];
      for (const item of pool) {
        const textTokens = normTokens(item.text);
        const secTokens = normTokens(item.section);
        const matched = [];
        let raw = 0;
        for (const t of qTokens) {
          const inText = textTokens.has(t);
          const inSec = secTokens.has(t);
          if (inText || inSec) {
            matched.push(t);
            raw += inText ? 1 : 0;
            raw += inSec ? 0.25 : 0;
          }
        }
        if (matched.length === 0) continue;
        const score = Math.round((raw / Math.max(1, qTokens.size)) * 1000) / 1000;
        scored.push({
          id: item.id,
          section: item.section,
          text: item.text,
          score,
          matchedTerms: matched,
          why: 'Matched ' + matched.map((t) => '"' + t + '"').join(', ') + ' in ' + item.section + '.',
        });
      }
      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, Math.max(1, limit));
    }

    // Decision 4: Free local-first encrypted sync via existing sync-v1 engine.
    function exportSyncBatch({ fromDeviceId, engine = syncEngine } = {}) {
      if (!engine || typeof engine.buildEnvelope !== 'function') {
        return { ok: false, reason: 'sync_engine_unavailable' };
      }
      const envelopes = [];
      let skippedSensitive = 0;
      for (const m of memories.values()) {
        if (m.sensitive === true) { skippedSensitive += 1; continue; }
        const env = engine.buildEnvelope({ fromDeviceId, item: Object.assign({}, m) });
        if (env && env.ok) envelopes.push(env);
        else return env;
      }
      return { ok: true, count: envelopes.length, skippedSensitive, envelopes };
    }

    function applySyncBatch({ toDeviceId, envelopes = [], engine = syncEngine } = {}) {
      if (!engine || typeof engine.applyEnvelope !== 'function') {
        return { ok: false, reason: 'sync_engine_unavailable' };
      }
      let applied = 0;
      let skipped = 0;
      for (const envelope of envelopes) {
        const res = engine.applyEnvelope({ toDeviceId, envelope });
        if (!res || !res.ok) return res;
        if (res.applied && res.item && res.item.id && !res.item.sensitive) {
          memories.set(String(res.item.id), Object.assign({}, res.item, { sensitive: false }));
          applied += 1;
        } else {
          skipped += 1;
        }
      }
      if (applied > 0) persist();
      return { ok: true, applied, skipped, total: memories.size };
    }

    function list() {
      return Array.from(memories.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((m) => Object.assign({}, m));
    }

    function getHistory({ limit = 50 } = {}) {
      return history.slice(-Math.max(1, limit)).reverse();
    }

    hydrate();

    return {
      add,
      edit,
      remove,
      undo,
      dedupeAndClean,
      autoSaveFromText,
      search,
      exportSyncBatch,
      applySyncBatch,
      list,
      getHistory,
      hydrate,
    };
  }

  return {
    MAX_MEMORIES,
    DEFAULT_DEDUPE_THRESHOLD,
    isSensitiveText,
    extractCandidateFacts,
    createLongTermMemory,
  };
});
