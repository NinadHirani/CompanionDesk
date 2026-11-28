'use strict';

// Red-first prototype-chain guards for hotkey (28 Nov 2026): the modifier and
// named-key tables are plain objects, so lookup tokens that name inherited
// properties ('constructor', '__proto__') resolve to truthy inherited values.
// 'Constructor+Space' then normalizes to a bare 'Space' and '__proto__+A' to
// a bare 'A' — modifier-less global shortcuts, exactly what this module
// exists to refuse — and 'Ctrl+constructor' accepts garbage as the key.
// Lookup must be own-properties only.

const { test } = require('node:test');
const assert = require('node:assert');
const { normalize } = require('../src/hotkey');

test('inherited-property names can never act as modifiers or keys', () => {
  for (const bad of ['Constructor+Space', 'constructor+space', '__proto__+A', 'Ctrl+constructor', 'Ctrl+__proto__', 'hasOwnProperty+Space', 'toString+A']) {
    assert.equal(normalize(bad).ok, false, bad);
  }
});

test('the reserved-shortcut checks still fire through any casing', () => {
  assert.equal(normalize('Constructor+C').ok, false, 'constructor must not bypass the reserved list');
});

test('no over-tightening: real modifiers and keys are unchanged', () => {
  assert.deepEqual(normalize('CommandOrControl+Shift+Space'), { ok: true, value: 'CommandOrControl+Shift+Space' });
  assert.deepEqual(normalize('option+j'), { ok: true, value: 'Alt+J' });
  assert.deepEqual(normalize('ctrl + alt + f12'), { ok: true, value: 'Control+Alt+F12' });
  assert.equal(normalize('CommandOrControl+C').error, 'reserved_hotkey');
  assert.equal(normalize('Alt+F4').error, 'reserved_hotkey');
  assert.equal(normalize('Shift+A').error, 'needs_modifier');
  assert.equal(normalize('Ctrl+K').ok, true);
});
