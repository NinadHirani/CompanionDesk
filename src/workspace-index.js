(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionWorkspaceIndex = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Gate 8's sixth store category: searchable/index views (decision sheet 8,
  // item "searchable/index views"; owned per the 29 Nov requirements
  // baseline). The five row stores match by bounded substring; this is the
  // explicit RANKED view over plain rows: tokenized, scored, capped,
  // fail-closed. Pure in-memory, no persistence, nothing auto-exposed: a
  // caller builds an index over rows it already holds and hands the index to
  // a view it wires explicitly, exactly like every other Gate 8 store.
  //
  // Safety contract: a row carrying its OWN sensitive === true never enters
  // the index at all (memory-backed sources keep sensitive bullets out of
  // any exported view by construction). Rows are never mutated; results
  // carry the frozen row plus a deterministic score.

  var MAX_QUERY = 100;
  var MAX_RESULTS = 25;
  var DEFAULT_MAX_ROWS = 500;

  function isPlainObject(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    var proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  function tokenize(text) {
    return String(text).toLowerCase().split(/[^a-z0-9]+/).filter(function (t) { return t.length >= 2; });
  }

  function buildWorkspaceIndex(rows, opts) {
    if (!Array.isArray(rows)) return { ok: false, reason: 'bad_input' };
    opts = isPlainObject(opts) ? opts : {};
    var maxRows = typeof opts.maxRows === 'number' && Number.isSafeInteger(opts.maxRows) && opts.maxRows > 0
      ? opts.maxRows : DEFAULT_MAX_ROWS;
    if (rows.length > maxRows) return { ok: false, reason: 'rows_too_many' };

    var entries = []; // { row, counts: Map(token -> occurrences), order }
    var indexed = 0;
    var skipped = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!isPlainObject(row)) { skipped++; continue; }
      if (row.sensitive === true) { skipped++; continue; }
      var counts = Object.create(null);
      var keys = Object.keys(row);
      for (var k = 0; k < keys.length; k++) {
        var v = row[keys[k]];
        if (typeof v !== 'string') continue;
        var toks = tokenize(v);
        for (var t = 0; t < toks.length; t++) counts[toks[t]] = (counts[toks[t]] || 0) + 1;
      }
      entries.push({ row: row, counts: counts, order: entries.length });
      indexed++;
    }

    function search(query, qopts) {
      if (typeof query !== 'string') return { ok: false, reason: 'query_invalid' };
      if (query.length > MAX_QUERY) return { ok: false, reason: 'query_too_long' };
      qopts = isPlainObject(qopts) ? qopts : {};
      var limit = typeof qopts.limit === 'number' && Number.isSafeInteger(qopts.limit) && qopts.limit >= 0
        ? Math.min(qopts.limit, MAX_RESULTS) : MAX_RESULTS;
      var tokens = tokenize(query);
      if (tokens.length === 0) return { ok: true, results: [] };
      var want = Object.create(null);
      for (var w = 0; w < tokens.length; w++) want[tokens[w]] = true;
      var scored = [];
      for (var e = 0; e < entries.length; e++) {
        var en = entries[e];
        var score = 0;
        for (var tk in want) if (en.counts[tk]) score += en.counts[tk];
        if (score > 0) scored.push({ row: en.row, score: score, order: en.order });
      }
      scored.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
      return { ok: true, results: scored.slice(0, limit).map(function (s) { return { row: s.row, score: s.score }; }) };
    }

    function size() { return { indexed: indexed, skipped: skipped }; }

    return { ok: true, index: { search: search, size: size } };
  }

  return { buildWorkspaceIndex: buildWorkspaceIndex, tokenize: tokenize, MAX_QUERY: MAX_QUERY, MAX_RESULTS: MAX_RESULTS, DEFAULT_MAX_ROWS: DEFAULT_MAX_ROWS };
});
