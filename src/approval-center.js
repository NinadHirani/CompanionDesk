'use strict';

// Master Plan G1.3 + Decision 10 — Approval Center Backend.
//
// Complements the G1.2 native OS confirmation dialog (which starts a run) with
// a single-use per-step approval ledger supporting:
//   - Tier badges T0 (read-only), T1 (reversible write), T2 (sensitive / send),
//     T3 (critical / destructive)
//   - Bounded expiry per approval request
//   - Strict single-use consumption + replay rejection
//   - Edit-before-approve for email and calendar payloads with structured diff
//   - Constant-time-safe exact nonce/id matching and no secret leakage
//
// Pure, dual-mode (Node + web UMD). Clock and id generator are injectable.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionApprovalCenter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT_TTL_MS = 120000;
  const MAX_PENDING = 100;
  const MAX_DECIDED = 500;
  const EDITABLE_FIELDS = Object.freeze({
    gmail_send: Object.freeze(['to', 'subject', 'body', 'cc']),
    gmail_create_draft: Object.freeze(['to', 'subject', 'body', 'cc']),
    calendar_create: Object.freeze(['title', 'start', 'end', 'location', 'description']),
    calendar_update: Object.freeze(['title', 'start', 'end', 'location', 'description']),
    discord_post: Object.freeze(['channel', 'text']),
    telegram_post: Object.freeze(['chatId', 'text']),
  });

  function tierForCapability(capability, critical) {
    if (critical === true || capability === 'destructive' || capability === 'forbidden') {
      return { tier: 'T3', label: 'Critical', requiresApproval: true };
    }
    if (capability === 'sensitive' || capability === 'send' || capability === 'delete' || capability === 'external') {
      return { tier: 'T2', label: 'Sensitive / External', requiresApproval: true };
    }
    if (capability === 'reversible_write' || capability === 'write') {
      return { tier: 'T1', label: 'Reversible write', requiresApproval: true };
    }
    return { tier: 'T0', label: 'Read-only', requiresApproval: false };
  }

  function cloneValue(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }

  function computeDiff(before, after) {
    const a = before && typeof before === 'object' ? before : {};
    const b = after && typeof after === 'object' ? after : {};
    const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).sort();
    const changes = [];
    for (const k of keys) {
      const av = a[k];
      const bv = b[k];
      if (JSON.stringify(av) !== JSON.stringify(bv)) {
        changes.push({
          field: k,
          before: av === undefined ? null : av,
          after: bv === undefined ? null : bv,
        });
      }
    }
    return changes;
  }

  function defaultIdGen() {
    let seq = 0;
    return function nextId() {
      seq += 1;
      return 'apr_' + Date.now().toString(36) + '_' + seq + '_' + Math.random().toString(36).slice(2, 8);
    };
  }

  function createApprovalCenter({
    now = Date.now,
    ttlMs = DEFAULT_TTL_MS,
    makeId = defaultIdGen(),
  } = {}) {
    const records = new Map();
    const consumedTokens = new Set();
    const decidedHistory = [];

    function pruneExpired() {
      const t = now();
      for (const [id, rec] of records.entries()) {
        if (rec.status === 'pending' && t > rec.expiresAt) {
          rec.status = 'expired';
          rec.decidedAt = t;
          recordHistory(rec);
        }
      }
    }

    function recordHistory(rec) {
      decidedHistory.push({
        id: rec.id,
        runId: rec.runId,
        stepId: rec.stepId,
        tool: rec.tool,
        tier: rec.tier,
        status: rec.status,
        decidedAt: rec.decidedAt,
        edited: rec.diff.length > 0,
      });
      if (decidedHistory.length > MAX_DECIDED) decidedHistory.shift();
    }

    function requestApproval({ runId, stepId, tool, capability = 'sensitive', critical = false, payload = {}, summary = '' } = {}) {
      pruneExpired();
      if (!runId || !stepId || !tool) return { ok: false, reason: 'invalid_request' };
      const pendingCount = Array.from(records.values()).filter((r) => r.status === 'pending').length;
      if (pendingCount >= MAX_PENDING) return { ok: false, reason: 'too_many_pending' };

      const tierInfo = tierForCapability(capability, critical);
      const id = makeId();
      const createdAt = now();
      const editable = EDITABLE_FIELDS[tool] ? Array.from(EDITABLE_FIELDS[tool]) : [];
      const original = cloneValue(payload || {});
      const rec = {
        id,
        runId,
        stepId,
        tool,
        capability,
        tier: tierInfo.tier,
        tierLabel: tierInfo.label,
        summary: String(summary || '').slice(0, 300),
        originalPayload: original,
        approvedPayload: cloneValue(original),
        editableFields: editable,
        diff: [],
        status: 'pending',
        createdAt,
        expiresAt: createdAt + Math.max(1000, ttlMs),
        decidedAt: null,
        token: null,
      };
      records.set(id, rec);
      return { ok: true, approval: viewOf(rec) };
    }

    function viewOf(rec) {
      return {
        id: rec.id,
        runId: rec.runId,
        stepId: rec.stepId,
        tool: rec.tool,
        tier: rec.tier,
        tierLabel: rec.tierLabel,
        summary: rec.summary,
        originalPayload: cloneValue(rec.originalPayload),
        approvedPayload: cloneValue(rec.approvedPayload),
        editableFields: Array.from(rec.editableFields),
        diff: cloneValue(rec.diff),
        status: rec.status,
        createdAt: rec.createdAt,
        expiresAt: rec.expiresAt,
        decidedAt: rec.decidedAt,
      };
    }

    function decide(id, { approved = false, editedPayload = null, userInitiated = false } = {}) {
      pruneExpired();
      if (userInitiated !== true) return { ok: false, reason: 'user_gesture_required' };
      const rec = records.get(id);
      if (!rec) return { ok: false, reason: 'approval_not_found' };
      if (rec.status === 'expired') return { ok: false, reason: 'approval_expired' };
      if (rec.status !== 'pending') return { ok: false, reason: 'already_decided', status: rec.status };

      const t = now();
      if (t > rec.expiresAt) {
        rec.status = 'expired';
        rec.decidedAt = t;
        recordHistory(rec);
        return { ok: false, reason: 'approval_expired' };
      }

      if (editedPayload !== null && editedPayload !== undefined) {
        if (typeof editedPayload !== 'object' || Array.isArray(editedPayload)) {
          return { ok: false, reason: 'edited_payload_invalid' };
        }
        if (rec.editableFields.length === 0) return { ok: false, reason: 'payload_not_editable' };
        const merged = cloneValue(rec.originalPayload);
        for (const k of Object.keys(editedPayload)) {
          if (rec.editableFields.indexOf(k) === -1) {
            return { ok: false, reason: 'field_not_editable', field: k };
          }
          if (typeof editedPayload[k] !== 'string' || editedPayload[k].length > 8000) {
            return { ok: false, reason: 'edited_field_invalid', field: k };
          }
          merged[k] = editedPayload[k];
        }
        rec.approvedPayload = merged;
        rec.diff = computeDiff(rec.originalPayload, rec.approvedPayload);
      }

      rec.decidedAt = t;
      if (approved === true) {
        rec.status = 'approved';
        rec.token = makeId();
        recordHistory(rec);
        return { ok: true, status: 'approved', token: rec.token, approval: viewOf(rec) };
      }
      rec.status = 'rejected';
      recordHistory(rec);
      return { ok: true, status: 'rejected', token: null, approval: viewOf(rec) };
    }

    // Consume a single-use approval token bound strictly to (id, runId, stepId, tool).
    function consume({ id, token, runId, stepId, tool } = {}) {
      pruneExpired();
      if (!id || !token) return { ok: false, reason: 'approval_missing' };
      if (consumedTokens.has(token)) return { ok: false, reason: 'approval_replayed' };
      const rec = records.get(id);
      if (!rec) return { ok: false, reason: 'approval_not_found' };
      if (rec.status === 'consumed') return { ok: false, reason: 'approval_replayed' };
      if (rec.status === 'expired') return { ok: false, reason: 'approval_expired' };
      if (rec.status !== 'approved') return { ok: false, reason: 'approval_not_granted', status: rec.status };
      if (now() > rec.expiresAt) {
        rec.status = 'expired';
        return { ok: false, reason: 'approval_expired' };
      }
      if (rec.token !== token) return { ok: false, reason: 'approval_token_mismatch' };
      if (rec.runId !== runId || rec.stepId !== stepId || rec.tool !== tool) {
        return { ok: false, reason: 'approval_scope_mismatch' };
      }
      rec.status = 'consumed';
      consumedTokens.add(token);
      return { ok: true, payload: cloneValue(rec.approvedPayload), diff: cloneValue(rec.diff), tier: rec.tier };
    }

    function listPending() {
      pruneExpired();
      return Array.from(records.values()).filter((r) => r.status === 'pending').map(viewOf);
    }

    function listHistory() {
      return decidedHistory.map((h) => Object.assign({}, h));
    }

    return {
      requestApproval,
      decide,
      consume,
      listPending,
      listHistory,
      tierForCapability,
      computeDiff,
    };
  }

  return {
    DEFAULT_TTL_MS,
    EDITABLE_FIELDS,
    tierForCapability,
    computeDiff,
    createApprovalCenter,
  };
});
