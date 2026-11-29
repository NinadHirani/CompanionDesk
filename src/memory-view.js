'use strict';
// M2/M4 memory panel shaper (26 Nov 2026): pure view-model for the
// renderer's memory panel, in the schedules-view pattern: no DOM, no IPC,
// no storage. It shapes plain objects into bounded, human-readable lines
// and action lists. The status language is deliberate:
//   - [sensitive] marks a sensitivity CLASSIFICATION, never consent;
//   - [saved] means the bullet is the user's own file content;
//   - [session-only, not saved] means it lives only for this session and
//     dies with it (the owner's 26 Nov decision: no on-disk sensitive
//     format exists);
//   - a sensitive mark on a saved bullet is itself session-only and is
//     labelled so, because a restart drops the mark by design.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionMemoryView = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_ITEMS = 60;
  const MAX_RESULTS = 20;

  function shapeItems(items) {
    const list = Array.isArray(items)
      ? items.filter((it) => it && typeof it.id === 'string' && typeof it.section === 'string' && typeof it.text === 'string')
      : [];
    const skipped = (Array.isArray(items) ? items.length : 0) - list.length;
    const lines = [];
    const actions = [];
    const shown = list.slice(0, MAX_ITEMS);
    for (const it of shown) {
      const saved = it.persisted !== false;
      const status = saved ? '[saved]' : '[session-only, not saved]';
      const sens = it.sensitive ? ' [sensitive]' : '';
      const markNote = it.sensitive && saved ? ' (mark is session-only; a restart drops it)' : '';
      lines.push(it.id + ' ' + status + sens + ' ' + it.section + ': ' + it.text + markNote);
      actions.push({ id: it.id, kind: it.sensitive ? 'unmark' : 'mark' });
      actions.push({ id: it.id, kind: 'forget' });
      if (!saved) actions.push({ id: it.id, kind: 'persist' });
    }
    return { ok: true, lines, actions, hidden: Math.max(0, list.length - shown.length), skipped };
  }

  function shapeSearch(res) {
    if (!res || res.ok !== true) return { ok: false, error: 'unavailable' };
    // Lane 67cc: the same never-lie contract the items shaper holds. A
    // search result row must be a full row: a result missing its id or
    // section is a malformed row, skipped and counted, never rendered as
    // literal "undefined [undefined]" garbage in the human-readable panel.
    // And the header quotes the service's own accounting, so the fields it
    // quotes are validated first: a response missing its budget, task, or
    // sensitive counts is an unavailable search, never a header that says
    // "keeps undefined" or a consent line claiming "no sensitive entries"
    // when the service simply never reported them.
    const isCount = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    if (typeof res.task !== 'string' || res.task.length === 0) return { ok: false, error: 'unavailable' };
    if (!isCount(res.budget) || !isCount(res.candidates)) return { ok: false, error: 'unavailable' };
    if (!isCount(res.sensitiveTotal) || !isCount(res.sensitiveIncluded)) return { ok: false, error: 'unavailable' };
    const raw = Array.isArray(res.results) ? res.results : [];
    const results = raw.filter((r) => r && typeof r.id === 'string' && typeof r.section === 'string' && typeof r.text === 'string');
    const skipped = raw.length - results.length;
    const shown = results.slice(0, MAX_RESULTS);
    const noun = (n) => (n === 1 ? 'sensitive entry' : 'sensitive entries');
    const consent = res.sensitiveIncluded > 0
      ? res.sensitiveIncluded + ' ' + noun(res.sensitiveIncluded) + ' included with consent'
      : (res.sensitiveTotal > 0
        ? res.sensitiveTotal + ' ' + noun(res.sensitiveTotal) + ' hidden (no consent for this search)'
        : 'no sensitive entries');
    const header = 'task budget: ' + res.task + ' keeps ' + res.budget
      + ' \u00b7 shown ' + shown.length + ' of ' + res.candidates + ' \u00b7 ' + consent;
    const lines = shown.map((r) => {
      const score = typeof r.score === 'number' ? r.score.toFixed(2) : '?';
      const terms = Array.isArray(r.matched) && r.matched.length ? ' \u2014 matched: ' + r.matched.join(', ') : '';
      return r.id + ' [' + r.section + '] ' + r.text + ' (score ' + score + terms + ')';
    });
    return { ok: true, header, lines, hidden: Math.max(0, results.length - shown.length), skipped };
  }

  // Plain-text outcomes for the status region. This panel speaks in its own
  // words: it imports no friendlyError module.
  function shapeOutcome(r) {
    if (!r) return 'memory: no response';
    if (r.ok === true) {
      if (r.persisted === false) return 'memory: kept session-only (not saved)';
      return 'memory: done';
    }
    const detail = typeof r.detail === 'string' && r.detail.length ? ': ' + r.detail : '';
    return 'memory: refused (' + (r.error || 'unknown') + ')' + detail;
  }

  // Lane 68ax (interview Q2): the pause/clear control shaping for the memory
  // dashboard. Input is the pause record the session reports (the
  // memory-pause contract: { ok, paused, reason, since, error? }); output is
  // one human line plus the single next action the button offers. The
  // fail-closed rule from memory-pause holds here too: a malformed or
  // unreadable pause state still reads capture-on (never silently paused),
  // but the line says the state was unreadable instead of hiding it.
  // Reason and since are clipped to the memory-pause bounds, never dropped.
  function shapePauseControl(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state) || typeof state.paused !== 'boolean') {
      return { ok: false, error: 'bad_input', line: null, action: null };
    }
    const clip = (v, n) => (typeof v === 'string' ? (v.length > n ? v.slice(0, n) : v) : null);
    if (state.paused) {
      const since = clip(state.since, 40);
      const reason = clip(state.reason, 200);
      let line = 'memory capture: paused';
      if (since) line += ' since ' + since;
      if (reason) line += ' (' + reason + ')';
      return { ok: true, line, action: 'resume' };
    }
    let line = 'memory capture: on';
    if (state.error) line += ' (pause state unreadable)';
    return { ok: true, line, action: 'pause' };
  }

  // Lane 68ay (interview Q3): deeply personal (sensitive) entries are hidden
  // from the memory dashboard by default, with one Settings control to show
  // them. Pure filter only: nothing here changes where sensitive entries
  // live (session-only sidecar, marked file bullets). A missing or
  // malformed input is refused, never guessed into an empty list, so a
  // broken read can never masquerade as "nothing personal stored".
  function filterSensitive(items, showSensitive) {
    if (!Array.isArray(items)) return { ok: false, error: 'bad_input', items: [], hidden: 0 };
    const show = showSensitive === true;
    const list = items.filter((it) => it && typeof it === 'object');
    if (show) return { ok: true, items: list, hidden: 0 };
    const kept = list.filter((it) => it.sensitive !== true);
    return { ok: true, items: kept, hidden: list.length - kept.length };
  }

  return { shapeItems, shapeSearch, shapeOutcome, shapePauseControl, filterSensitive, MAX_ITEMS, MAX_RESULTS };
});
