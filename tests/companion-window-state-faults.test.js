'use strict';
// Companion window-state totality: restoreBounds' own contract is "any
// malformed input returns null and the caller keeps the default placement".
// It validated only width/height on each work area, so a work area missing
// x/y (or carrying a non-finite coordinate) passed the guard: its
// intersection became NaN, area compared as 0, and it could win the
// selection, after which fitInto returned a placement with x: NaN. A NaN
// placement is not "keep the default", it is a corrupt restore. Malformed
// work areas must be skipped exactly like malformed width/height entries;
// with no valid display left, restore returns null.
const test = require('node:test');
const assert = require('node:assert');
const { restoreBounds, captureBounds, parseSavedBounds } = require('../src/companion-window-state');

const WA = { x: 0, y: 0, width: 1920, height: 1080 };
const OFFSCREEN = JSON.stringify({ x: 5000, y: 5000, width: 400, height: 300 });

test('faults: a work area missing x/y is skipped like any other malformed entry', () => {
  const out = restoreBounds(OFFSCREEN, [{ width: 1920, height: 1080 }, WA]);
  assert.ok(out, 'the valid display must still take the rect');
  assert.equal(Number.isFinite(out.x), true);
  assert.equal(Number.isFinite(out.y), true);
  assert.equal(out.width, 400);
  assert.equal(out.height, 300);
  assert.deepEqual([out.x, out.y], [1520, 780]);
});

test('faults: a non-finite work-area coordinate is skipped too', () => {
  const out = restoreBounds(OFFSCREEN, [{ x: Number.NaN, y: 0, width: 1920, height: 1080 }]);
  assert.equal(out, null, 'no valid display left: keep the default placement');
});

test('faults: a non-finite work-area coordinate beside a valid display never wins', () => {
  const out = restoreBounds(OFFSCREEN, [{ x: Number.POSITIVE_INFINITY, y: 0, width: 1920, height: 1080 }, WA]);
  assert.ok(out);
  assert.equal(Number.isFinite(out.x), true);
  assert.equal(Number.isFinite(out.y), true);
});

test('faults: well-formed restore behaviour is unchanged', () => {
  const inside = JSON.stringify({ x: 100, y: 100, width: 400, height: 300 });
  assert.deepEqual(restoreBounds(inside, [WA]), { x: 100, y: 100, width: 400, height: 300 });
  assert.equal(restoreBounds(inside, []), null);
  assert.equal(restoreBounds('not json', [WA]), null);
  assert.deepEqual(parseSavedBounds(inside), { x: 100, y: 100, width: 400, height: 300 });
});

test('faults: captureBounds still refuses values it could not restore', () => {
  assert.equal(captureBounds({ x: 10.4, y: 0, width: 239.4, height: 300 }), null);
  assert.deepEqual(captureBounds({ x: 10.4, y: 0.6, width: 240.4, height: 160.4 }), { x: 10, y: 1, width: 240, height: 160 });
});
