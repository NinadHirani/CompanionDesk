'use strict';

// Lane 68ak (29 Nov 2026): the companion's memory architecture.
//
// Implements section 4 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure module over the spec's seven
// segments (profile, episodic, project, task, knowledge, device, decision):
//   - Source tracking and confidence tracking on every entry.
//   - Assumptions are never stored as confirmed facts: a record claiming
//     'confirmed' without a source and a confidence of at least 0.8 is stored
//     flagged as 'assumed' instead. Search results carry status, so callers
//     can never mistake an assumption for a confirmed fact.
//   - Deduplication and updates: the same segment+key updates the existing
//     entry (revisions counted, original creation time kept).
//   - Inspection, editing and deletion; editing appends a revision and keeps
//     the source trail.
//   - Retention and expiration: entries older than the retention window are
//     purged on demand.
//   - Project isolation: project-scoped entries stay inside their project.
//   - User-controlled pause: while paused, nothing is recorded.
//
// Pure: no fs, no network, no timers, no Electron.

const MEMORY_SEGMENTS = ['profile', 'episodic', 'project', 'task', 'knowledge', 'device', 'decision'];
const CONFIRMED_MIN_CONFIDENCE = 0.8;

function memError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function tokens(s) {
  return String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function createCompanionMemory(options = {}) {
  const now = options.now || (() => new Date().toISOString());
  const retentionDays = (Number.isInteger(options.retentionDays) && options.retentionDays > 0)
    ? options.retentionDays
    : null;

  let paused = false;
  let nextId = 1;
  const entries = [];       // newest last

  return {
    segments: () => MEMORY_SEGMENTS.slice(),
    isPaused: () => paused,
    setPaused(v) { paused = v === true; },

    record(input = {}) {
      if (paused) throw memError('memory_paused', 'memory_paused: the user has paused memory');
      const { segment, key, content } = input;
      if (MEMORY_SEGMENTS.indexOf(segment) === -1) throw memError('invalid_segment', `invalid_segment: ${segment}`);
      if (typeof key !== 'string' || !key.trim()) throw memError('invalid_entry', 'invalid_entry: key required');
      if (typeof content !== 'string' || !content.trim()) throw memError('invalid_entry', 'invalid_entry: content required');
      const source = input.source || null;
      let confidence = (typeof input.confidence === 'number' && input.confidence >= 0 && input.confidence <= 1)
        ? input.confidence : 0.5;
      let status = input.status === 'confirmed' ? 'confirmed' : 'assumed';
      // Assumption prevention: confirmed needs a source and real confidence.
      if (status === 'confirmed' && (!source || confidence < CONFIRMED_MIN_CONFIDENCE)) {
        status = 'assumed';
        confidence = Math.min(confidence, CONFIRMED_MIN_CONFIDENCE - 0.01 < 0 ? confidence : confidence);
      }
      const projectId = (typeof input.projectId === 'string' && input.projectId) ? input.projectId : null;

      const existing = entries.find((e) => e.segment === segment && e.key === key && e.projectId === projectId);
      if (existing) {
        existing.content = content;
        existing.source = source;
        existing.confidence = confidence;
        existing.status = status;
        existing.updatedAt = now();
        existing.revisions += 1;
        return existing;
      }
      const entry = {
        id: `m${nextId++}`,
        segment, key, content, source, confidence, status, projectId,
        createdAt: now(),
        updatedAt: now(),
        revisions: 0,
      };
      entries.push(entry);
      return entry;
    },

    search(query, opts = {}) {
      const q = tokens(query || '');
      let pool = entries.slice();
      if (opts.segment) pool = pool.filter((e) => e.segment === opts.segment);
      if (opts.project !== undefined) {
        // Project isolation: a project filter only sees that project (null
        // projectId entries are shared context).
        pool = pool.filter((e) => e.projectId === opts.project || e.projectId === null);
      }
      if (!q.length) return [];
      const scored = [];
      for (const e of pool) {
        const hay = tokens(`${e.key} ${e.content}`);
        let score = 0;
        for (const t of q) if (hay.indexOf(t) !== -1) score += 1;
        if (score > 0) scored.push({ entry: e, score });
      }
      scored.sort((a, b) => b.score - a.score);
      return scored.map(({ entry: e, score }) => ({
        id: e.id,
        segment: e.segment,
        key: e.key,
        content: e.content,
        status: e.status,          // never hide assumed from the caller
        confidence: e.confidence,
        source: e.source,
        projectId: e.projectId,
        score,
      }));
    },

    inspect(segment) {
      let pool = entries;
      if (segment) {
        if (MEMORY_SEGMENTS.indexOf(segment) === -1) throw memError('invalid_segment', `invalid_segment: ${segment}`);
        pool = pool.filter((e) => e.segment === segment);
      }
      return pool.map((e) => ({
        id: e.id, segment: e.segment, key: e.key, status: e.status,
        confidence: e.confidence, source: e.source, projectId: e.projectId,
        createdAt: e.createdAt, updatedAt: e.updatedAt, revisions: e.revisions,
      }));
    },

    edit(id, content, editor) {
      const e = entries.find((x) => x.id === id);
      if (!e) throw memError('unknown_entry', `unknown_entry: ${id}`);
      if (typeof content !== 'string' || !content.trim()) throw memError('invalid_entry', 'invalid_entry: content required');
      e.revisions += 1;
      e.editTrail = (e.editTrail || []).concat([{ at: now(), by: editor || 'owner', priorContent: e.content }]);
      e.content = content;
      e.updatedAt = now();
      return e;
    },

    delete(id) {
      const i = entries.findIndex((x) => x.id === id);
      if (i === -1) throw memError('unknown_entry', `unknown_entry: ${id}`);
      const [gone] = entries.splice(i, 1);
      return gone.id;
    },

    // Retention: purge entries older than the window (when one is set).
    expire() {
      if (!retentionDays) return [];
      const cutoffMs = Date.parse(now()) - retentionDays * 86400000;
      const expired = entries.filter((e) => Date.parse(e.updatedAt) < cutoffMs);
      for (const e of expired) this.delete(e.id);
      return expired.map((e) => e.id);
    },
  };
}

module.exports = { createCompanionMemory, MEMORY_SEGMENTS, CONFIRMED_MIN_CONFIDENCE };
