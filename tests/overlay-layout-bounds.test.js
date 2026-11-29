'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { overlayBounds } = require('../src/overlay-layout');

// Red-first invariant: the module's own contract is "testable and never
// off-screen" and "if the work area is smaller than the window, the window
// shrinks to fit". The 240/160 floors currently defeat both: on a work area
// narrower than 272 or shorter than 192 the returned bounds sit partly or
// wholly OUTSIDE the work area.

test('red: a narrow work area keeps the overlay inside the work area', () => {
  const b = overlayBounds({ x: 0, y: 0, width: 200, height: 150 });
  assert.ok(b.x >= 0, `x ${b.x} left of the work area`);
  assert.ok(b.x + b.width <= 200, `right edge ${b.x + b.width} past the work area`);
  assert.ok(b.y >= 0, `y ${b.y} above the work area`);
  assert.ok(b.y + b.height <= 150, `bottom edge ${b.y + b.height} past the work area`);
});

test('red: a degenerate zero-width work area never produces negative x', () => {
  const b = overlayBounds({ x: 100, y: 50, width: 0, height: 0 });
  assert.ok(b.x >= 100, `x ${b.x} escaped the work area origin`);
  assert.ok(b.width >= 1, 'width collapsed to nothing');
});

test('guard: a normal desktop work area is byte-for-byte unchanged by the fix', () => {
  const before = overlayBounds({ x: 0, y: 25, width: 1440, height: 875 });
  assert.deepStrictEqual(before, { x: 440, y: 148, width: 560, height: 420 });
});
