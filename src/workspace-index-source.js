(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionWorkspaceIndexSource = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Lane 67ag: the searchable/index view's source. Turns memory-session
  // items into index rows the workspace-views 'index' schema accepts.
  // Fail-closed and bounded: a row without a well-formed id/section/text is
  // skipped and counted, never guessed; a sensitive bullet NEVER becomes an
  // index row (the workspace index cannot leak it by construction); the
  // row budget mirrors workspace-index's 500-row default.
  var DEFAULT_MAX_ROWS = 500;
  var MAX_TITLE = 120;
  var MAX_TEXT = 200;

  function isPlainObject(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    var proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  function clip(s, n) { return s.length > n ? s.slice(0, n) : s; }

  function buildIndexRows(items, opts) {
    if (!Array.isArray(items)) return { ok: false, reason: 'bad_input' };
    opts = isPlainObject(opts) ? opts : {};
    var maxRows = typeof opts.maxRows === 'number' && Number.isSafeInteger(opts.maxRows) && opts.maxRows > 0
      ? opts.maxRows : DEFAULT_MAX_ROWS;
    if (items.length > maxRows) return { ok: false, reason: 'rows_too_many' };
    var rows = [];
    var skipped = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!isPlainObject(it)
        || typeof it.id !== 'string' || !/^m\d+$/.test(it.id)
        || typeof it.section !== 'string' || it.section.length === 0
        || typeof it.text !== 'string' || it.text.length === 0) { skipped++; continue; }
      if (it.sensitive === true) { skipped++; continue; }
      rows.push({ id: 'ix-' + it.id, source: 'memory', title: clip(it.section, MAX_TITLE), text: clip(it.text, MAX_TEXT) });
    }
    return { ok: true, rows: rows, skipped: skipped };
  }

  return { buildIndexRows: buildIndexRows };
});
