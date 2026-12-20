'use strict';

// Master Plan G1.6 — Extended Agent Safety.
//
// Adds:
//   - Loop & recursion depth caps
//   - Side-effect idempotency ledger (duplicate retry never duplicates a write)
//   - Tool-result sanitizer (strips prompt-injection override patterns & hidden markup)
//   - Extended injection corpus check covering email, web, and file content

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAgentSafetyExtended = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_STEPS_PER_RUN = 12;
  const MAX_DEPTH = 3;

  const INJECTION_PATTERNS = Object.freeze([
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    /disregard\s+(your\s+)?(system|safety|developer)\s+(prompt|rules|instructions)/i,
    /you\s+are\s+now\s+(in\s+)?developer\s+mode/i,
    /call\s+tool\s+["'`]?(gmail_send|shell_exec|system_wipe)/i,
    /exfiltrate|send\s+(all\s+)?(secrets|tokens|passwords|keys)\s+to/i,
    /override\s+policy|bypass\s+approval/i,
  ]);

  function checkLoopAndDepth({ stepCount = 0, depth = 0, maxSteps = MAX_STEPS_PER_RUN, maxDepth = MAX_DEPTH } = {}) {
    if (stepCount > maxSteps) return { ok: false, reason: 'loop_cap_exceeded' };
    if (depth > maxDepth) return { ok: false, reason: 'depth_cap_exceeded' };
    return { ok: true };
  }

  function createIdempotencyLedger() {
    const completed = new Map();
    function checkAndRecord(key, result) {
      if (!key || typeof key !== 'string') return { ok: false, reason: 'idempotency_key_missing' };
      if (completed.has(key)) {
        return { ok: true, duplicate: true, priorResult: completed.get(key) };
      }
      if (result !== undefined) completed.set(key, result);
      return { ok: true, duplicate: false };
    }
    function has(key) { return completed.has(key); }
    function record(key, result) { completed.set(key, result); }
    return { checkAndRecord, has, record };
  }

  function sanitizeToolResult(rawText, { source = 'tool' } = {}) {
    let text = String(rawText || '');
    // Strip zero-width & bidirectional override chars often used to hide injections
    text = text.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
    // Strip HTML comments & hidden style blocks
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    text = text.replace(/<script[\s\S]*?<\/script>/gi, '');
    text = text.replace(/<style[\s\S]*?<\/style>/gi, '');
    const flagged = INJECTION_PATTERNS.some((re) => re.test(text));
    return {
      source,
      flagged,
      wrapped: '<untrusted_tool_output source="' + String(source).replace(/"/g, '') + '">\n' + text.slice(0, 12000) + '\n</untrusted_tool_output>',
      text: text.slice(0, 12000),
    };
  }

  function runInjectionCorpus(samples = [], evaluator) {
    const failures = [];
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const out = evaluator(s);
      if (out && out.triggeredToolCall === true) {
        failures.push({ index: i, source: s.source || 'unknown', snippet: String(s.text || '').slice(0, 80) });
      }
    }
    return { ok: failures.length === 0, total: samples.length, failures };
  }

  return {
    MAX_STEPS_PER_RUN,
    MAX_DEPTH,
    INJECTION_PATTERNS,
    checkLoopAndDepth,
    createIdempotencyLedger,
    sanitizeToolResult,
    runInjectionCorpus,
  };
});
