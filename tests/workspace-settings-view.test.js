'use strict';

// Lane 68aa (29 Nov 2026): the workspace Settings view wired. Ninad
// reopened the m84-closed modules on 29 Nov ("all gates are open"), so
// the settings view's schema may now mirror src/settings.js's own
// normalized output: one row per DEFAULTS key, { key, value, default,
// kind }, with kind derived from the normalized value's type. The pure
// settingsRows() projection is the provider contract; the shaper stays
// fail closed against anything else.

const test = require('node:test');
const assert = require('node:assert');
const wv = require('../src/workspace-views');
const { DEFAULTS } = require('../src/settings');

const row = (over = {}) => Object.assign({ key: 'tone', value: 'warm', default: 'direct', kind: 'text' }, over);

test('catalog: the settings view is wired', () => {
  assert.equal(wv.catalog().find((v) => v.name === 'settings').wired, true, 'settings wired after the 29 Nov reopening');
  assert.deepEqual(wv.fields('settings'), ['key', 'value', 'default', 'kind']);
});

test('shape: settings rows shape and malformed rows are skipped', () => {
  const s = wv.shape('settings', [row(), row({ key: 'Bad Key' }), row({ kind: 'secret' }), row({ value: 'x'.repeat(201) })]);
  assert.equal(s.ok, true);
  assert.equal(s.shown, 1);
  assert.equal(s.skipped, 3);
  assert.equal(s.lines[0], 'tone: warm (default: direct)');
  const same = wv.shape('settings', [row({ value: 'direct' })]);
  assert.equal(same.lines[0], 'tone: direct', 'a value equal to its default shows no default note');
  const empty = wv.shape('settings', [row({ key: 'user_name', value: '', default: '', kind: 'text' })]);
  assert.equal(empty.ok, true);
  assert.equal(empty.lines[0], 'user_name: ', 'an empty personal name is a real value, not a skip');
});

test('settingsRows: one row per DEFAULTS key, kind from the value type', () => {
  const normalized = Object.assign({}, DEFAULTS, { tone: 'warm', user_name: '', wake_threshold: 0.7, cloud_enabled: true });
  const rows = wv.settingsRows(normalized, DEFAULTS);
  assert.ok(Array.isArray(rows) && rows.length === Object.keys(DEFAULTS).length, 'exactly one row per known setting');
  const byKey = new Map(rows.map((r) => [r.key, r]));
  assert.deepEqual(byKey.get('tone'), { key: 'tone', value: 'warm', default: 'direct', kind: 'text' });
  assert.deepEqual(byKey.get('user_name'), { key: 'user_name', value: '', default: '', kind: 'text' });
  assert.deepEqual(byKey.get('wake_threshold'), { key: 'wake_threshold', value: '0.7', default: '0.5', kind: 'number' });
  assert.deepEqual(byKey.get('cloud_enabled'), { key: 'cloud_enabled', value: 'true', default: 'false', kind: 'boolean' });
  assert.deepEqual(byKey.get('proactive_quiet_start'), { key: 'proactive_quiet_start', value: '22:00', default: '22:00', kind: 'text' });
  for (const r of rows) assert.equal(wv.shape('settings', [r]).shown, 1, r.key + ' round-trips through the schema');
});

test('settingsRows: fail closed on hostile inputs and unknown keys', () => {
  assert.deepEqual(wv.settingsRows(null, DEFAULTS), []);
  assert.deepEqual(wv.settingsRows('x', DEFAULTS), []);
  const exotic = Object.create({ toString() { return 'x'; } });
  exotic.tone = 'warm';
  assert.deepEqual(wv.settingsRows(exotic, DEFAULTS), [], 'an exotic-prototype source is refused wholesale');
  const partial = Object.assign({}, DEFAULTS);
  partial.tone = () => 'warm';
  assert.ok(!wv.settingsRows(partial, DEFAULTS).some((r) => r.key === 'tone'), 'a non-plain value is skipped, never stringified');
  const drifted = Object.assign({}, DEFAULTS, { future_thing: 'yes' });
  assert.ok(!wv.settingsRows(drifted, DEFAULTS).some((r) => r.key === 'future_thing'), 'keys outside DEFAULTS never render');
  assert.deepEqual(wv.settingsRows(DEFAULTS, null), [], 'defaults must be a plain object');
});
