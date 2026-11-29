'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildWorkspaceIndex } = require('../src/workspace-index');

// Red-first: Gate 8 A's sixth store category is "searchable/index views"
// (decision sheet 8; the baseline audit marks it IMPLICIT -> now owned).
// The five row stores search by bounded substring; this is the explicit
// RANKED index view: tokenized, scored, capped, fail-closed, and it never
// indexes a row marked sensitive (memory-backed sources stay out of any
// exported index by construction).

const rows = () => ([
  { id: 'a1', title: 'Quarterly report draft', body: 'budget figures and timeline' },
  { id: 'a2', title: 'Spending notes', body: 'budget review from last quarter' },
  { id: 'a3', title: 'Birthday plans', body: 'unrelated content' },
]);

test('red: matching rows rank ahead of weaker ones, deterministically', () => {
  const built = buildWorkspaceIndex(rows(), {});
  assert.equal(built.ok, true, built.reason || 'build failed');
  const r = built.index.search('budget figures', {});
  assert.equal(r.ok, true);
  assert.ok(r.results.length >= 2);
  assert.equal(r.results[0].row.id, 'a1', 'a1 matches both tokens, must rank first');
  assert.ok(r.results[0].score > r.results[1].score);
  const again = built.index.search('budget figures', {});
  assert.deepEqual(again.results.map((x) => x.row.id), r.results.map((x) => x.row.id));
});

test('red: a sensitive row never enters the index', () => {
  const built = buildWorkspaceIndex([{ id: 's1', title: 'private note', sensitive: true }, ...rows()], {});
  assert.equal(built.ok, true);
  const r = built.index.search('private', {});
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 0);
  assert.equal(built.index.size().indexed, 3);
});

test('red: malformed input fails closed with named reasons', () => {
  assert.equal(buildWorkspaceIndex('nope', {}).reason, 'bad_input');
  const built = buildWorkspaceIndex(rows(), {});
  assert.equal(built.index.search(42, {}).reason, 'query_invalid');
  assert.equal(built.index.search('x'.repeat(101), {}).reason, 'query_too_long');
});

test('guard: caps hold (query 100, results 25, maxRows)', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: 'm' + i, title: 'same title ' + i }));
  const built = buildWorkspaceIndex(many, {});
  assert.equal(built.ok, true);
  const r = built.index.search('same', {});
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 25);
  assert.equal(buildWorkspaceIndex(Array.from({ length: 501 }, (_, i) => ({ id: 'x' + i, title: 't' })), {}).reason, 'rows_too_many');
  const empty = built.index.search('', {});
  assert.deepEqual(empty.results, []);
});
