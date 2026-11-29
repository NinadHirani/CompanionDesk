'use strict';

// Lane 67cc: memory-view search parity. The module's own rule for items is
// "malformed rows are skipped and counted, never rendered"; shapeSearch()
// renders search rows with the same human-readable contract but its filter
// only checked text, so a result missing id or section rendered literal
// "undefined [undefined]" garbage in the panel, no skipped count was kept,
// and the header quoted accounting fields it never validated ("task
// budget: undefined keeps undefined", or the consent line lying "no
// sensitive entries" when the service never reported sensitive counts).
// These tests pin the same fail-closed, never-lie contract for search.

const test = require('node:test');
const assert = require('node:assert');
const view = require('../src/memory-view');

function goodRes() {
  return {
    ok: true, task: 'chat', budget: 12, requested: 12,
    candidates: 3, sensitiveTotal: 2, sensitiveIncluded: 0,
    results: [
      { id: 'm1', section: 'Facts', text: 'likes filter coffee', score: 2, matched: [] },
      { id: 'm2', section: 'Facts', text: 'second', score: 1, matched: [] },
      { id: 'm3', section: 'Projects', text: 'third', score: 1, matched: [] },
    ],
  };
}

test('malformed search results are skipped and counted, never rendered', () => {
  const res = goodRes();
  res.results.push({ text: 'no id, no section' }, { id: 'm9', text: 'no section' }, null);
  res.candidates = 6;
  const s = view.shapeSearch(res);
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.lines.length, 3);
  assert.strictEqual(s.skipped, 3);
  assert.ok(!s.lines.some((l) => l.includes('undefined')), 'no undefined ever renders');
});

test('a missing or non-numeric budget refuses instead of quoting undefined', () => {
  const a = goodRes(); delete a.budget;
  const b = goodRes(); b.budget = 'twelve';
  assert.deepStrictEqual(view.shapeSearch(a), { ok: false, error: 'unavailable' });
  assert.deepStrictEqual(view.shapeSearch(b), { ok: false, error: 'unavailable' });
});

test('a missing or non-string task refuses instead of quoting undefined', () => {
  const a = goodRes(); delete a.task;
  const b = goodRes(); b.task = 42;
  assert.deepStrictEqual(view.shapeSearch(a), { ok: false, error: 'unavailable' });
  assert.deepStrictEqual(view.shapeSearch(b), { ok: false, error: 'unavailable' });
});

test('missing sensitive counts refuse instead of claiming "no sensitive entries"', () => {
  const a = goodRes(); delete a.sensitiveTotal; delete a.sensitiveIncluded;
  const b = goodRes(); b.sensitiveTotal = null;
  assert.deepStrictEqual(view.shapeSearch(a), { ok: false, error: 'unavailable' });
  assert.deepStrictEqual(view.shapeSearch(b), { ok: false, error: 'unavailable' });
});

test('a fully-formed response keeps the exact existing contract (pin)', () => {
  const s = view.shapeSearch(goodRes());
  assert.strictEqual(s.ok, true);
  assert.match(s.header, /task budget: chat keeps 12/);
  assert.match(s.header, /shown 3 of 3/);
  assert.match(s.header, /2 sensitive entries hidden \(no consent for this search\)/);
  assert.strictEqual(s.hidden, 0);
  assert.strictEqual(s.skipped, 0);
});
