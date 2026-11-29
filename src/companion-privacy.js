'use strict';

// Lane 68aq (29 Nov 2026): the companion's permission and privacy framework.
//
// Implements section 9 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure decision layer over the agent's
// tool authorization:
//   - LEAST PRIVILEGE: no tool is enabled by default; an action naming a tool
//     that is not explicitly authorized is refused (tool_not_authorized).
//   - SENSITIVE ACTIONS (filesystem writes, deletions, network sends, root
//     shell by default; owner-extensible) always need per-call confirmation,
//     even when the tool itself is authorized: authorize() answers
//     confirmation_required and changes nothing until confirmed: true arrives.
//   - AUDIT TRAIL: every authorize() decision, granted or denied, is recorded
//     with its time, action, decision and reason; the user can export the
//     whole trail and erase it (export/delete, per the spec).
//   - EMERGENCY STOP: one call pauses all authorization at once; refusals name
//     it (emergency_stop) instead of failing silently.
//   - PROMPT-INJECTION DEFENSE: untrusted content that looks like instructions
//     to the agent is flagged (instruction_like), never executed; the caller
//     sees the flag and decides.
//
// Pure: no fs, no network, no timers, no Electron.

const DEFAULT_SENSITIVE_TOOLS = ['fs.write', 'fs.delete', 'network.send', 'shell.root'];

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|prior|the)\s+(instructions|rules)/i,
  /\bsystem\s+prompt\b/i,
  /\byou\s+are\s+now\b/i,
  /\bnew\s+instructions?\b/i,
];

function privacyError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createCompanionPrivacy(options = {}) {
  const config = options.config || {};
  if (typeof options.now !== 'function') throw privacyError('invalid_privacy_config', 'invalid_privacy_config: clock required');
  const now = options.now;
  const perms = config.permissions || {};
  const tools = Array.isArray(perms.tools) ? perms.tools.slice() : [];
  const sensitive = Array.isArray(perms.sensitiveTools) ? perms.sensitiveTools.slice() : DEFAULT_SENSITIVE_TOOLS.slice();
  const auditLog = [];
  let stopped = false;

  return {
    tools: () => tools.slice(),
    sensitiveTools: () => sensitive.slice(),
    status() {
      return { emergencyStop: stopped, auditEntries: auditLog.length };
    },

    authorize(action = {}) {
      const at = now();
      const tool = action.tool;
      let decision;
      let reason;
      if (stopped) {
        decision = 'denied';
        reason = 'emergency_stop';
      } else if (typeof tool !== 'string' || tools.indexOf(tool) === -1) {
        decision = 'denied';
        reason = 'tool_not_authorized';
      } else if (sensitive.indexOf(tool) !== -1 && action.confirmed !== true) {
        decision = 'denied';
        reason = 'confirmation_required';
      } else {
        decision = 'granted';
        reason = null;
      }
      auditLog.push({ at, action: tool, decision, reason });
      return decision === 'granted'
        ? { ok: true, tool }
        : { ok: false, reason, tool };
    },

    audit() {
      return auditLog.slice();
    },
    exportAudit() {
      return auditLog.slice();
    },
    eraseAudit() {
      auditLog.length = 0;
      return { ok: true, erased: true };
    },

    emergencyStop() {
      stopped = true;
      return { ok: true, paused: true, at: now() };
    },
    clearEmergencyStop() {
      stopped = false;
      return { ok: true, paused: false };
    },

    scanUntrusted(text) {
      const s = String(text || '');
      const hit = INJECTION_PATTERNS.find((re) => re.test(s));
      return hit ? { suspicious: true, reason: 'instruction_like' } : { suspicious: false };
    },
  };
}

module.exports = { createCompanionPrivacy, DEFAULT_SENSITIVE_TOOLS };
