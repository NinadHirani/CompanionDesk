'use strict';

// Interview Q25 (docs/REQUIREMENTS_INTERVIEW_25Q.md): minimal
// privacy-preserving diagnostics. This module is the whole of the
// diagnostics capability and it is a pure policy core: DEFAULT OFF,
// strictly local-only by construction, typed content-free records only.
//
// There is deliberately NO transport of any kind: no net/http/https, no
// fetch, no writer injection, nothing that could move a record anywhere.
// "No secret third-party telemetry" therefore holds by construction, not
// by policy: the only way records leave this object is export(), which
// returns an inspectable payload for the user to read before they decide
// to do anything with it themselves.
//
// Fail-closed rules:
// - record() refuses with 'diagnostics_disabled' while disabled, and a
//   disable deletes everything collected (nothing is retained while off).
// - record() refuses anything that is not on the typed allowlist with
//   'bad_event': no free text, no unknown fields, no content. Events can
//   never carry conversations, memories, credentials, screenshots or
//   personal files, because no field exists that could hold them.
// - the buffer is bounded and drops the oldest.

const KINDS = new Set(['startup', 'crash', 'performance', 'error']);
const DETAIL_KEYS = new Set(['component', 'ms']);
const MAX_COMPONENT = 40;
// A component is an internal identifier, never free text: it must start
// with a letter or digit and continue with token characters only
// (letters, digits, dot, underscore, colon, hyphen). This refuses spaces,
// email-like strings (@), URLs and paths (/), quotes and any other
// content that could smuggle PII into a diagnostics record.
const COMPONENT_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,39}$/;

function checkDetail(detail) {
  if (detail === undefined) return { component: '', ms: undefined };
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) return null;
  for (const key of Object.keys(detail)) {
    if (!DETAIL_KEYS.has(key)) return null;
  }
  const out = {};
  if ('component' in detail) {
    if (typeof detail.component !== 'string' || !COMPONENT_RE.test(detail.component)) return null;
    out.component = detail.component;
  }
  if ('ms' in detail) {
    if (typeof detail.ms !== 'number' || !Number.isFinite(detail.ms)) return null;
    out.ms = detail.ms;
  }
  return out;
}

function created(options) {
  const opts = options || {};
  const now = opts.now || (() => new Date().toISOString());
  const maxEvents = Number.isInteger(opts.maxEvents) && opts.maxEvents > 0 ? opts.maxEvents : 500;
  let enabled = opts.enabled === true;
  const events = [];

  function record(kind, detail) {
    if (!enabled) return { ok: false, error: 'diagnostics_disabled' };
    if (typeof kind !== 'string' || !KINDS.has(kind)) return { ok: false, error: 'bad_event' };
    const clean = checkDetail(detail);
    if (clean === null) return { ok: false, error: 'bad_event' };
    events.push({ kind, at: now(), detail: clean });
    while (events.length > maxEvents) events.shift();
    return { ok: true, kind, at: events[events.length - 1].at };
  }

  function state() {
    return { enabled, count: events.length };
  }

  function setEnabled(next) {
    if (next !== true && next !== false) return { ok: false, error: 'bad_enabled_value' };
    const was = enabled;
    enabled = next;
    let cleared = 0;
    if (was && !next) cleared = clear().cleared;
    return { ok: true, enabled, cleared };
  }

  function clear() {
    const cleared = events.length;
    events.length = 0;
    return { ok: true, cleared };
  }

  function list() {
    return events.map((e) => ({ kind: e.kind, at: e.at, detail: { ...e.detail } }));
  }

  function exportPayload() {
    return { ok: true, exportedAt: now(), enabled, events: list() };
  }

  return { state, record, setEnabled, clear, list, export: exportPayload };
}

module.exports = { created };
