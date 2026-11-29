'use strict';
// lane67u (memory store id reuse): createStore numbered new bullets from
// items.length + 1, and a forget shrinks that length. Forget a bullet that
// is NOT the last one and the next addMemory reuses an id an existing
// bullet still holds: two records share one id, so forget/mark/list lookups
// resolve to the wrong record and a parse round-trip double-counts. The
// contract under test: ids stay unique across forget+add, the next id is
// monotonic above the highest id ever issued, and markSensitive targets
// the record the caller actually named. The sensitive storage gate is
// untouched: marked bullets still never export (toMarkdown excludes them).

const { test } = require('node:test');
const assert = require('node:assert');
const { createStore, parseMarkdown } = require('../src/memory-store');

test('an add after forgetting a middle bullet reuses a held id (unique-id contract)', () => {
  const store = createStore([
    { id: 'm1', section: 'Facts', text: 'bullet one' },
    { id: 'm2', section: 'Facts', text: 'bullet two' },
    { id: 'm3', section: 'Facts', text: 'bullet three' },
  ]);
  assert.ok(store.forgetMemory('m2').ok, 'the middle bullet is forgotten');
  const res = store.addMemory('Facts', 'bullet four');
  assert.ok(res.ok, 'the add is accepted');
  const ids = store.list().map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, 'ids stay unique after forget+add');
  assert.equal(res.id, 'm4', 'the new id skips past every id already issued');
});

test('the same reuse reaches the product shape through parseMarkdown', () => {
  const items = parseMarkdown('- a\n## Facts\n- b\n- c\n');
  assert.equal(items.length, 3, 'the parser sees the pre-heading bullet too');
  const store = createStore(items);
  assert.ok(store.forgetMemory('m2').ok, 'the second parsed bullet is forgotten');
  const res = store.addMemory('Facts', 'd');
  assert.ok(res.ok, 'the add is accepted');
  const ids = store.list().map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, 'parsed ids stay unique after forget+add');
});

test('a store seeded with a high id numbers new bullets above it', () => {
  const store = createStore([{ id: 'm5', section: 'Facts', text: 'five' }]);
  const res = store.addMemory('Facts', 'six');
  assert.ok(res.ok, 'the add is accepted');
  assert.equal(res.id, 'm6', 'the next id is above the highest seeded id, not items.length');
});

test('markSensitive after a forget+add marks the record the id names', () => {
  const store = createStore([
    { id: 'm1', section: 'Facts', text: 'one' },
    { id: 'm2', section: 'Facts', text: 'two' },
    { id: 'm3', section: 'Facts', text: 'three' },
  ]);
  store.forgetMemory('m2');
  const res = store.addMemory('Facts', 'four');
  assert.ok(res.ok, 'the add is accepted');
  assert.ok(store.markSensitive(res.id).ok, 'the new id is markable');
  const flagged = store.list().filter((b) => b.sensitive).map((b) => b.text);
  assert.deepEqual(flagged, ['four'], 'only the newly added record carries the mark');
  const md = store.toMarkdown();
  assert.equal(md.includes('three'), true, 'the pre-existing bullet still exports');
  assert.equal(md.includes('four'), false, 'the marked new bullet stays session-only');
});
