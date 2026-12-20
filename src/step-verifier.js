'use strict';

// Master Plan G1.5 — Side-Effect Evidence Verifier & Exportable Audit Trail.
//
// Core rule: a side-effect step CANNOT report success without concrete
// evidence (message id, event id, file path, URL, PR number, etc.) AND a
// passing re-read verification check when a verifier function is supplied.
// A fake tool that claims `{ ok: true }` without evidence is caught and
// marked `unverified_failure`.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionStepVerifier = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const EVIDENCE_KEYS = Object.freeze([
    'messageId',
    'draftId',
    'eventId',
    'filePath',
    'issueNumber',
    'prNumber',
    'commitSha',
    'pageId',
    'url',
  ]);

  const REDACT_KEY_RE = /(token|secret|password|apikey|api_key|authorization|cookie)/i;

  function isNonEmptyString(v) {
    return typeof v === 'string' && v.trim().length > 0;
  }

  function extractEvidence(result) {
    if (!result || typeof result !== 'object') return null;
    const src = result.evidence && typeof result.evidence === 'object' ? result.evidence : result;
    const found = {};
    let count = 0;
    for (const k of EVIDENCE_KEYS) {
      const val = src[k];
      if (isNonEmptyString(val) || (typeof val === 'number' && Number.isFinite(val))) {
        found[k] = val;
        count += 1;
      }
    }
    return count > 0 ? found : null;
  }

  function redactObject(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(redactObject);
    const out = {};
    for (const k of Object.keys(v)) {
      out[k] = REDACT_KEY_RE.test(k) ? '[REDACTED]' : redactObject(v[k]);
    }
    return out;
  }

  // Verify a side-effect tool result. Read-only tools do not require evidence ids.
  async function verifyStepResult({
    tool,
    capability = 'read_only',
    result,
    reread = null,
    expected = null,
  } = {}) {
    if (!result || result.ok !== true) {
      return {
        ok: false,
        verified: false,
        reason: (result && result.reason) || 'step_failed',
        tool,
        evidence: null,
      };
    }

    const isSideEffect = capability !== 'read_only';
    const evidence = extractEvidence(result);
    if (isSideEffect && !evidence) {
      return {
        ok: false,
        verified: false,
        reason: 'missing_evidence',
        tool,
        evidence: null,
      };
    }

    if (isSideEffect && typeof reread === 'function') {
      let check;
      try {
        check = await reread(evidence, expected);
      } catch (_) {
        return {
          ok: false,
          verified: false,
          reason: 'verify_reread_failed',
          tool,
          evidence,
        };
      }
      if (!check || check.ok !== true || check.exists === false) {
        return {
          ok: false,
          verified: false,
          reason: (check && check.reason) || 'evidence_not_found_on_reread',
          tool,
          evidence,
        };
      }
      return {
        ok: true,
        verified: true,
        tool,
        evidence,
        deepLink: typeof check.url === 'string' ? check.url : (evidence.url || null),
      };
    }

    return {
      ok: true,
      verified: !isSideEffect || Boolean(evidence),
      tool,
      evidence,
      deepLink: evidence && typeof evidence.url === 'string' ? evidence.url : null,
    };
  }

  function buildAuditExport(entries, { generatedAt = new Date().toISOString(), runId = null } = {}) {
    const list = Array.isArray(entries) ? entries : [];
    return {
      schemaVersion: 1,
      generatedAt,
      runId,
      count: list.length,
      entries: list.map((e) => redactObject(e)),
    };
  }

  return {
    EVIDENCE_KEYS,
    extractEvidence,
    verifyStepResult,
    buildAuditExport,
    redactObject,
  };
});
