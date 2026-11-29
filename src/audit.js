'use strict';

// Gate 2 slice 1: append-only audit log. Pure.
//
// Records what the agent-foundation layer decided: who asked, for which
// tool, what was decided and why. It never records prompts, secrets,
// credentials or raw tool outputs: the event schema is an ALLOWLIST of
// short, typed fields, and any disallowed key, secret-shaped key, or
// oversized or structured value is refused, never truncated or stored.
// Entries are hash-chained (SHA-256 over the entry plus the previous
// entry's hash), so edits, insertions or deletions are detectable with
// verify(). There is deliberately no update or delete API: the only write
// is append.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAudit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const digestModule = (typeof require === 'function') ? require('./digest') : root.CompanionDigest;
  const { canonicalJson, sha256Hex } = digestModule;

  const ACTORS = ['user', 'agent', 'system'];
  const DECISIONS = ['allowed', 'denied'];
  const ACTION_RE = /^[a-z][a-z0-9_.]{0,47}$/;
  const TOOL_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,3}$/;
  const ID_RE = /^[a-f0-9]{8,128}$/;
  const REASON_RE = /^[a-z][a-z0-9_]{0,47}$/;
  const AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
  const GENESIS = '0'.repeat(64);

  // Key fragments that must never appear in an audit event, in any form:
  // prompt text, secrets, credentials, raw arguments or tool output.
  const FORBIDDEN_KEY_PARTS = ['prompt', 'secret', 'password', 'token', 'key', 'credential', 'apikey', 'args', 'output', 'content', 'message', 'text', 'result', 'payload', 'body', 'blob', 'history', 'transcript'];
  const ENTRY_FIELDS = ['at', 'actor', 'action', 'tool', 'decision', 'reason', 'grantId', 'approvalId', 'detail'];
  const MAX_DETAIL_KEYS = 8;
  const MAX_DETAIL_STRING = 200;

  function keyIsForbidden(k) {
    const lower = k.toLowerCase();
    return FORBIDDEN_KEY_PARTS.some((p) => lower.includes(p));
  }

  // Structural allowlist (29 Nov 2026, lane 67bk): only plain-object
  // prototypes are accepted, and accessor, symbol and non-enumerable keys
  // are refused BEFORE any value is read, mirroring the ipc-contract
  // precedent: a spread copy invokes enumerable getters and carries
  // enumerable symbol keys, so validation must reject every one of them
  // before any value is read or copied, or a value could pass validation
  // with one read and be stored with another.
  function isPlainObject(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  function structuralKeyErrors(obj, prefix) {
    const errors = [];
    for (const key of Reflect.ownKeys(obj)) {
      if (typeof key === 'symbol') { errors.push(prefix + 'symbol_key'); continue; }
      const d = Object.getOwnPropertyDescriptor(obj, key);
      if (!d) continue; // unreachable key: the field loop cannot read it either
      if (d.get !== undefined || d.set !== undefined) errors.push(prefix + 'accessor_property:' + String(key));
      else if (d.enumerable === false) errors.push(prefix + 'non_enumerable:' + String(key));
    }
    return errors;
  }

  function sanitize(entry) {
    if (!isPlainObject(entry)) return ['entry_not_object'];
    const structural = structuralKeyErrors(entry, '');
    const errors = structural.slice();
    for (const k of Object.keys(entry)) {
      if (!ENTRY_FIELDS.includes(k)) errors.push('unknown_field:' + k);
    }
    // Fail closed BEFORE any value read: a getter must never be invoked by
    // validation, or it could pass with one value and be stored with another.
    if (structural.length) return errors;
    if (typeof entry.actor !== 'string' || !ACTORS.includes(entry.actor)) errors.push('bad_actor');
    if (typeof entry.action !== 'string' || !ACTION_RE.test(entry.action)) errors.push('bad_action');
    if (entry.at !== undefined && (typeof entry.at !== 'string' || !AT_RE.test(entry.at))) errors.push('bad_at');
    if (entry.tool !== undefined && (typeof entry.tool !== 'string' || !TOOL_RE.test(entry.tool))) errors.push('bad_tool');
    if (entry.decision !== undefined && (typeof entry.decision !== 'string' || !DECISIONS.includes(entry.decision))) errors.push('bad_decision');
    if (entry.reason !== undefined && (typeof entry.reason !== 'string' || !REASON_RE.test(entry.reason))) errors.push('bad_reason');
    for (const idf of ['grantId', 'approvalId']) {
      if (entry[idf] !== undefined && (typeof entry[idf] !== 'string' || !ID_RE.test(entry[idf]))) errors.push('bad_' + idf);
    }
    if (entry.detail !== undefined) {
      const d = entry.detail;
      if (!isPlainObject(d)) {
        errors.push('bad_detail');
      } else {
        const dStructural = structuralKeyErrors(d, 'detail_');
        errors.push(...dStructural);
        if (dStructural.length) return errors; // fail closed before any detail value read
        const keys = Object.keys(d);
        if (keys.length > MAX_DETAIL_KEYS) errors.push('detail_too_many_keys');
        for (const k of keys) {
          if (!/^[a-z][a-z0-9_]{0,31}$/.test(k)) { errors.push('bad_detail_key:' + k); continue; }
          if (keyIsForbidden(k)) { errors.push('forbidden_detail_key:' + k); continue; }
          const v = d[k];
          const tv = typeof v;
          if (tv === 'string') { if (v.length > MAX_DETAIL_STRING) errors.push('detail_value_too_long:' + k); }
          else if (tv === 'number') { if (!Number.isFinite(v)) errors.push('bad_detail_value:' + k); }
          else if (tv === 'boolean') { /* fine */ }
          else errors.push('bad_detail_value:' + k);
        }
      }
    }
    return errors;
  }

  // The exact canonical string an entry hashes over. Both append and verify
  // go through this one function, so they can never disagree.
  function toCanonicalEntry(e) {
    const clean = { at: e.at, actor: e.actor, action: e.action };
    for (const f of ['tool', 'decision', 'reason', 'grantId', 'approvalId', 'detail']) {
      if (e[f] !== undefined) clean[f] = e[f];
    }
    return canonicalJson(clean);
  }

  // A true copy of a stored entry: the detail object is copied too, so a
  // caller mutating a read/export/snapshot result cannot reach the live
  // entry and break its recorded hash.
  function copyEntry(e) {
    const c = { ...e };
    if (c.detail) c.detail = { ...c.detail };
    return c;
  }

  function chainHash(seq, prevHash, canonicalEntry) {
    return sha256Hex('companiondesk.audit.v1|' + seq + '|' + prevHash + '|' + canonicalEntry);
  }

  function createAuditLog({ clock } = {}) {
    const nowIso = clock ? () => new Date(clock()).toISOString() : () => new Date().toISOString();
    const entries = [];
    let seq = 0;
    let prevHash = GENESIS;
    // Chain base: where local verification starts. Pruning with a verified
    // archive advances it so the anchored tail stays verifiable after old
    // entries leave the local store.
    let base = { seq: 0, hash: GENESIS };

    const log = {
      snapshot() {
        return { base: { ...base }, entries: entries.map(copyEntry), lastHash: prevHash };
      },
      // Adopt a persisted, already-verified state. Fails closed: any invalid
      // entry or broken chain leaves the log untouched.
      hydrate({ base: newBase, entries: records } = {}) {
        if (!newBase || !Number.isInteger(newBase.seq) || newBase.seq < 0 ||
            typeof newBase.hash !== 'string' || !/^[a-f0-9]{64}$/.test(newBase.hash)) {
          return { ok: false, reason: 'invalid_base' };
        }
        const list = Array.isArray(records) ? records : [];
        for (const e of list) {
          // sanitize the body only: seq and hash are structural fields the
          // sanitizer does not know, and toCanonicalEntry ignores them too.
          const body = {};
          for (const f of ['at', 'actor', 'action', 'tool', 'decision', 'reason', 'grantId', 'approvalId', 'detail']) {
            if (e[f] !== undefined) body[f] = e[f];
          }
          const errs = sanitize(body);
          if (errs.length) return { ok: false, reason: 'invalid_entry', errors: errs };
        }
        const check = log.verify(list, newBase);
        if (!check.ok) return { ok: false, reason: check.reason || 'chain_broken', brokenAt: check.brokenAt };
        base = { seq: newBase.seq, hash: newBase.hash };
        entries.length = 0;
        for (const e of list) entries.push(Object.freeze({ ...e, detail: e.detail ? Object.freeze({ ...e.detail }) : undefined }));
        seq = list.length ? list[list.length - 1].seq : base.seq;
        prevHash = list.length ? list[list.length - 1].hash : base.hash;
        return { ok: true, count: entries.length, base: { ...base } };
      },
      // Drop verified-and-archived entries at the head of the local store and
      // move the verification base forward. baseHash must be the real chain
      // hash of the entry at beforeSeq (or of the base itself).
      pruneBase(beforeSeq, baseHash) {
        if (!Number.isInteger(beforeSeq) || beforeSeq < base.seq || beforeSeq > seq) {
          return { ok: false, reason: 'prune_bounds' };
        }
        if (typeof baseHash !== 'string' || !/^[a-f0-9]{64}$/.test(baseHash)) {
          return { ok: false, reason: 'invalid_base' };
        }
        if (beforeSeq === base.seq) {
          if (baseHash !== base.hash) return { ok: false, reason: 'prune_anchor_mismatch' };
        } else {
          const anchorEntry = entries[beforeSeq - base.seq - 1];
          if (!anchorEntry || anchorEntry.seq !== beforeSeq || anchorEntry.hash !== baseHash) {
            return { ok: false, reason: 'prune_anchor_mismatch' };
          }
        }
        entries.splice(0, beforeSeq - base.seq);
        base = { seq: beforeSeq, hash: baseHash };
        return { ok: true, base: { ...base } };
      },
      append(entry) {
        const errors = sanitize(entry);
        if (errors.length) return { ok: false, errors };
        const clean = {
          at: entry.at !== undefined ? entry.at : nowIso(),
          actor: entry.actor,
          action: entry.action,
        };
        for (const f of ['tool', 'decision', 'reason', 'grantId', 'approvalId', 'detail']) {
          if (entry[f] !== undefined) clean[f] = entry[f];
        }
        if (clean.detail) clean.detail = Object.freeze({ ...clean.detail });
        seq += 1;
        const canonicalEntry = toCanonicalEntry(clean);
        const hash = chainHash(seq, prevHash, canonicalEntry);
        entries.push(Object.freeze({ ...clean, seq, hash }));
        prevHash = hash;
        return { ok: true, seq, hash };
      },

      // Undo the most recent append. Used only by the persistence layer
      // when a persist leg failed: the entry never became durable, the
      // transition it recorded never committed (log-before-commit), and the
      // log must hold acknowledged entries only. A converged-but-unwritten
      // record of something that never happened would be a false audit
      // record. Refuses unless the last entry is exactly expectedSeq.
      rollbackLast(expectedSeq) {
        const lastEntry = entries[entries.length - 1];
        if (!lastEntry || lastEntry.seq !== expectedSeq) return { ok: false, reason: 'rollback_mismatch' };
        entries.pop();
        seq = entries.length ? entries[entries.length - 1].seq : base.seq;
        prevHash = entries.length ? entries[entries.length - 1].hash : base.hash;
        return { ok: true, seq: expectedSeq };
      },

      read({ fromSeq = 1, limit } = {}) {
        const out = [];
        for (const e of entries) {
          if (e.seq >= fromSeq) {
            out.push(copyEntry(e));
            if (limit !== undefined && out.length >= limit) break;
          }
        }
        return out;
      },

      // Full copy for persistence or an external checker. Copies only: the
      // caller cannot reach the stored entries from here.
      exportAll() {
        return entries.map(copyEntry);
      },

      get lastHash() { return prevHash; },
      get length() { return entries.length; },

      // Recomputes the chain. With no argument it checks the live log; with
      // an exported record array it checks that copy, which is what makes
      // tampering with a persisted export detectable.
      verify(records, fromBase) {
        const list = records || entries;
        const origin = fromBase || base;
        let p = origin.hash;
        let expectSeq = origin.seq + 1;
        for (const e of list) {
          if (typeof e.seq !== 'number' || !Number.isInteger(e.seq) || typeof e.hash !== 'string') {
            return { ok: false, brokenAt: e.seq || 0, reason: 'malformed_entry' };
          }
          // Contiguous from 1: a dropped (and even rehashed) entry leaves a
          // gap the chain alone could not see once the attacker recomputes
          // the following hashes.
          if (e.seq !== expectSeq) return { ok: false, brokenAt: e.seq, reason: 'sequence_gap' };
          const expect = chainHash(e.seq, p, toCanonicalEntry(e));
          if (expect !== e.hash) return { ok: false, brokenAt: e.seq };
          p = e.hash;
          expectSeq += 1;
        }
        return { ok: true };
      },
    };
    return log;
  }

  return { createAuditLog, sanitize, GENESIS, toCanonicalEntry, chainHash };
});
