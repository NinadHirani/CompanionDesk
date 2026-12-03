'use strict';

const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const LocalDb = require('../src/db');
const S = require('../src/skills');
const { normalizeSettings } = require('../src/settings');
const { STATES } = require('../src/companion-state');

const dbStub = () => {
  const store = new Map();
  return {
    getSetting: (k, dflt) => (store.has(k) ? store.get(k) : dflt),
    setSetting: (k, v) => store.set(k, v),
  };
};

const validDef = () => ({
  name: 'Pip',
  body: 'blob',
  palette: { primary: '#2DD4BF', accent: '#0F766E' },
  size: 'medium',
  animation: 'bouncy',
  personality: 'Cheerful and quick.',
  showActivity: true,
});

test('a valid definition normalizes and freezes', () => {
  const def = C.validateCharacter(validDef());
  assert.equal(def.name, 'Pip');
  assert.equal(def.palette.primary, '#2dd4bf', 'hex normalizes to lowercase');
  assert.ok(Object.isFrozen(def));
  assert.ok(Object.isFrozen(def.palette));
});

test('bad definitions are refused with every problem listed', () => {
  const cases = [
    [Object.assign(validDef(), { name: '   ' }), /name/],
    [Object.assign(validDef(), { body: 'dragon' }), /body/],
    [Object.assign(validDef(), { size: 'huge' }), /size/],
    [Object.assign(validDef(), { animation: 'warp' }), /animation/],
    [Object.assign(validDef(), { showActivity: 'yes' }), /showActivity/],
    [Object.assign(validDef(), { personality: 'x'.repeat(161) }), /personality/],
    [Object.assign(validDef(), { palette: { primary: 'teal', accent: '#000000' } }), /palette\.primary/],
    [Object.assign(validDef(), { extras: 1 }), /extras: unknown character key/],
  ];
  for (const [raw, re] of cases) {
    try {
      C.validateCharacter(raw);
      assert.fail('expected invalid_character');
    } catch (e) {
      assert.equal(e.code, 'invalid_character');
      assert.match(e.errors.join('; '), re);
    }
  }
  try {
    C.validateCharacter('nope');
    assert.fail('expected invalid_character');
  } catch (e) {
    assert.equal(e.code, 'invalid_character');
  }
});

test('the local state list stays in sync with companion-state.js', () => {
  assert.deepEqual([...C.COMPANION_STATES], [...STATES]);
});

test('every preset validates and every companion state has an animation', () => {
  for (const key of Object.keys(C.PRESETS)) {
    assert.deepEqual(C.validateCharacter(C.PRESETS[key]), C.PRESETS[key]);
  }
  assert.deepEqual(Object.keys(C.STATE_ANIMATIONS).sort(), [...STATES].sort());
});

test('save and load round-trip through the db settings', async () => {
    const db = await LocalDb.open();
  assert.equal(C.loadCharacter(db), null, 'nothing stored before the first save');
  const def = C.saveCharacter(db, validDef());
  assert.equal(def.name, 'Pip');
  assert.deepEqual(C.loadCharacter(db), def);
  const stub = dbStub();
  C.saveCharacter(stub, C.PRESETS.bolt);
  assert.equal(C.loadCharacter(stub).name, 'Bolt');
  assert.equal(C.loadCharacter(null), null);
  assert.equal(C.loadCharacter({}), null, 'a db without getSetting reads as no character');
});

test('a corrupted or stale stored definition fails closed to null', () => {
  const stub = dbStub();
  stub.setSetting(C.STORAGE_KEY, '{not json');
  assert.equal(C.loadCharacter(stub), null);
  stub.setSetting(C.STORAGE_KEY, JSON.stringify({ name: '', body: 'blob' }));
  assert.equal(C.loadCharacter(stub), null);
  stub.setSetting(C.STORAGE_KEY, JSON.stringify(Object.assign(validDef(), { showActivity: 'maybe' })));
  assert.equal(C.loadCharacter(stub), null);
});

test('saveCharacter refuses a bad definition without touching the store', () => {
  const stub = dbStub();
  try {
    C.saveCharacter(stub, Object.assign(validDef(), { body: 'dragon' }));
    assert.fail('expected invalid_character');
  } catch (e) {
    assert.equal(e.code, 'invalid_character');
  }
  assert.equal(stub.getSetting(C.STORAGE_KEY, ''), '', 'nothing was stored');
});

test('the skill object follows the declarative contract', () => {
  const skill = C.characterSkill(validDef());
  assert.equal(skill.id, 'character');
  assert.equal(skill.name, 'Character: Pip');
  assert.ok(Array.isArray(skill.systemPrompt) && skill.systemPrompt.every((l) => typeof l === 'string'));
  assert.ok(skill.systemPrompt.some((l) => l.includes('Pip')));
  assert.ok(skill.systemPrompt.some((l) => l.includes('Cheerful and quick.')));
  assert.equal(typeof skill.enabled, 'function');
  assert.equal(skill.enabled(), true);
  const ctx = skill.context();
  assert.ok(Array.isArray(ctx) && ctx.every((l) => typeof l === 'string'));
  assert.equal(typeof skill.description, 'string');
  assert.ok(Object.isFrozen(skill));
});

test('the character is its own skill: active only when one is saved', async () => {
  const db = await LocalDb.open();
  const settings = normalizeSettings({});
  assert.deepEqual(S.activeSkills(db, settings), [], 'fresh install: no skills');
  C.saveCharacter(db, C.PRESETS.nova);
  const skills = S.activeSkills(db, settings);
  assert.ok(skills.includes('character'), 'saved character activates the skill');
  assert.ok(S.characterActive(db));
  const off = normalizeSettings({ student_module: 'off' });
  assert.ok(S.activeSkills(db, off).includes('character'), 'the student off-switch does not touch the character');
});
