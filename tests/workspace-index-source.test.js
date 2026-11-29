'use strict';
const test = require('node:test');
const assert = require('node:assert');

// Red-first, lane 67ag: wire the searchable/index view end to end. The pure
// source turns memory-session items into index rows; the catalog view gains
// its schema and goes wired; the search IPC returns ranked results; the
// panel renders them. Sensitive memory never reaches any of it.

const { buildIndexRows } = require('../src/workspace-index-source');
const wv = require('../src/workspace-views');

const items = () => ([
  { id: 'm1', section: 'Preferences', text: 'prefers short answers' },
  { id: 'm2', section: 'Goals', text: 'finishing the paper revision' },
  { id: 'm3', section: 'Facts', text: 'runs a weekend study group', sensitive: true },
]);

test('red: source projects non-sensitive memory items into index rows', () => {
  const r = buildIndexRows(items(), {});
  assert.equal(r.ok, true, r.reason || 'build failed');
  assert.equal(r.rows.length, 2);
  assert.equal(r.skipped, 1, 'the sensitive bullet must be skipped and counted');
  assert.deepEqual(r.rows[0], { id: 'ix-m1', source: 'memory', title: 'Preferences', text: 'prefers short answers' });
});

test('red: source fails closed on bad input and over-row input', () => {
  assert.equal(buildIndexRows('nope', {}).reason, 'bad_input');
  const many = Array.from({ length: 501 }, (_, i) => ({ id: 'm' + i, section: 's', text: 't' }));
  assert.equal(buildIndexRows(many, {}).reason, 'rows_too_many');
  const malformed = [null, 42, { section: 's', text: 't' }];
  const r = buildIndexRows(malformed, {});
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 0, 'a row without an id is skipped, never guessed');
  assert.equal(r.skipped, 3);
});

test('red: the index view is wired with a real schema', () => {
  const c = wv.catalog().find((v) => v.name === 'index');
  assert.equal(c.wired, true);
  const ok = wv.shape('index', [{ id: 'ix-m1', source: 'memory', title: 'Preferences', text: 'likes plain answers' }]);
  assert.equal(ok.ok, true, ok.reason || 'shape failed');
  assert.equal(ok.lines[0], '#ix-m1 [memory] Preferences: likes plain answers');
  const bad = wv.shape('index', [{ id: 'nope', source: 'memory', title: 'x', text: 'y' }]);
  assert.equal(bad.ok, true);
  assert.equal(bad.skipped, 1, 'a malformed row is skipped and counted, never rendered');
  assert.equal(bad.lines.length, 0);
});

test('red: search results shape into a ranked, bounded, honest view', () => {
  const res = {
    ok: true,
    results: [
      { row: { id: 'ix-m1', source: 'memory', title: 'Preferences', text: 'likes plain answers' }, score: 3 },
      { row: { id: 'ix-m2', source: 'memory', title: 'Goals', text: 'finishing the paper revision' }, score: 1 },
    ],
  };
  const s = wv.shapeIndexResults(res);
  assert.equal(s.ok, true);
  assert.equal(s.lines.length, 2);
  assert.ok(s.lines[0].includes('(score 3)'));
  assert.ok(s.header.includes('ranked index'));
  const long = { ok: true, results: Array.from({ length: 30 }, (_, i) => ({ row: { id: 'ix-x' + i, source: 'memory', title: 't', text: 'x' }, score: 1 })) };
  assert.equal(wv.shapeIndexResults(long).lines.length, 20);
  assert.equal(wv.shapeIndexResults({ ok: false }).ok, false);
});
