'use strict';

// Lane 68ay (interview Q3): deeply personal (sensitive) entries are hidden
// from the memory dashboard by default, with one Settings control to show
// them. Pure view-model filter only; the wiring in renderer/about.js and
// src/settings.js consume it. The sensitive entries themselves stay where
// they live (session-only sidecar, marked file bullets) and nothing here
// changes storage.

const test = require('node:test');
const assert = require('node:assert');
const { filterSensitive } = require('../src/memory-view');

const ITEMS = [
  { id: 'm1', section: 'Profile', text: 'studies at VVP', sensitive: false, persisted: true },
  { id: 'm2', section: 'Profile', text: 'a deeply personal note', sensitive: true, persisted: false },
  { id: 'm3', section: 'Goals', text: 'wants a PhD abroad', persisted: true },
];

test('sensitive entries are hidden by default and counted, never dropped silently', () => {
  const r = filterSensitive(ITEMS, false);
  assert.equal(r.ok, true);
  assert.deepEqual(r.items.map((i) => i.id), ['m1', 'm3']);
  assert.equal(r.hidden, 1);
});

test('the toggle shows everything and the hidden count drops to zero', () => {
  const r = filterSensitive(ITEMS, true);
  assert.equal(r.ok, true);
  assert.deepEqual(r.items.map((i) => i.id), ['m1', 'm2', 'm3']);
  assert.equal(r.hidden, 0);
});

test('missing flag is the default: hidden, never exposed', () => {
  const r = filterSensitive(ITEMS);
  assert.deepEqual(r.items.map((i) => i.id), ['m1', 'm3']);
  assert.equal(r.hidden, 1);
});

test('entries without a sensitive field pass through untouched', () => {
  const r = filterSensitive(ITEMS, false);
  const m3 = r.items.find((i) => i.id === 'm3');
  assert.equal(m3.text, 'wants a PhD abroad');
});

test('malformed input is refused, never guessed into an empty list', () => {
  assert.equal(filterSensitive(null, false).ok, false);
  assert.equal(filterSensitive('items', true).ok, false);
  assert.equal(filterSensitive({ id: 'x' }, false).ok, false);
});

test('an empty list is a fine result', () => {
  const r = filterSensitive([], false);
  assert.equal(r.ok, true);
  assert.deepEqual(r.items, []);
  assert.equal(r.hidden, 0);
});
