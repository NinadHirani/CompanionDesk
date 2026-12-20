'use strict';

// Turns one step's in-memory result into plain text for the person to read.
// Pure. Output is bounded and is always shown as TEXT (never HTML). Tool
// output can carry untrusted content (email, web pages), so nothing here
// interprets it; it is only laid out.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionRunOutput = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_TEXT = 4000;
  const MAX_LINE = 200;
  const MAX_ROWS = 100;

  function clip(s, n) {
    const t = String(s === undefined || s === null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
    return t.length > n ? t.slice(0, n - 1) + '\u2026' : t;
  }
  function isPlain(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function calendarText(data) {
    const rows = data && Array.isArray(data.rows) ? data.rows : [];
    if (rows.length === 0) return 'No upcoming events in that range.';
    const lines = rows.slice(0, MAX_ROWS).map((r) => {
      const row = isPlain(r) ? r : {};
      const when = [row.date, row.allDay ? 'all day' : row.time].filter((x) => typeof x === 'string' && x).join(' ');
      return clip(when + '  ' + (row.title || '(untitled)'), MAX_LINE);
    });
    if (data.truncated === true) lines.push('(more events were left out)');
    return lines.join('\n');
  }

  function genericText(summary, data) {
    if (typeof summary === 'string' && summary && (!data || Object.keys(data).length === 0)) return clip(summary, MAX_LINE);
    let body = '';
    if (data && isPlain(data)) {
      try { body = JSON.stringify(data, null, 2); } catch (e) { body = ''; }
    }
    const head = typeof summary === 'string' && summary ? clip(summary, MAX_LINE) + '\n' : '';
    return head + body;
  }

  // result: { stepId, tool, ok, summary, data }
  function formatStepOutput(result) {
    if (!isPlain(result)) return { text: '', truncated: false };
    let text;
    if (result.ok !== true) {
      text = 'This step did not finish' + (typeof result.summary === 'string' && result.summary ? ': ' + clip(result.summary, MAX_LINE) : '.');
    } else if (result.tool === 'calendar_upcoming') {
      text = calendarText(result.data);
    } else if (result.tool === 'mail_digest' && result.data && typeof result.data.digest === 'string' && result.data.digest) {
      text = clip(result.data.digest, MAX_TEXT).replace(/ {2,}/g, ' ');
    } else {
      text = genericText(result.summary, result.data);
    }
    if (!text) text = 'Done.';
    const truncated = text.length > MAX_TEXT;
    if (truncated) text = text.slice(0, MAX_TEXT - 1) + '\u2026';
    return { text, truncated };
  }

  return { formatStepOutput, MAX_TEXT };
});
