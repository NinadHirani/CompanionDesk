'use strict';

// Lane 68ag (29 Nov 2026): the companion settings/configuration architecture.
// Pure module encoding Ninad's 29 Nov product spec (docs/COMPANION_REQUIREMENTS.md):
// name user-defined and changeable, minimal orb appearance extensible to themes,
// floating + hotkey + tray, startup configurable, text always available with
// voice optional, proactivity low-frequency with quiet hours and DND,
// screen/app/activity awareness OFF by default, wake word gated
// (enabled:false default; the engine in src/wake-word-engine.js enforces the
// provenance gate), emergency stop and pause-all present, audit trail on.
// No fs, no network, no timers, no Electron.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionConfig, DEFAULT_QUIET_HOURS, PROACTIVITY_CATEGORIES, MEMORY_SEGMENTS } = require('../src/companion-config');

test('defaults encode the spec decisions', () => {
  const c = createCompanionConfig();
  assert.equal(c.identity.name, null);                       // no forced name
  assert.equal(c.appearance.theme, 'orb-minimal');           // minimal orb first
  assert.equal(c.visibility.floating, true);
  assert.equal(c.visibility.tray, true);
  assert.equal(c.startup.launchAtStartup, false);            // configurable, off by default
  assert.equal(c.voice.textAlwaysAvailable, true);           // text must always remain
  assert.equal(c.voice.voiceEnabled, false);                 // voice optional
  assert.equal(c.voice.wakeWord.enabled, false);             // wake gated
  assert.equal(c.proactivity.frequency, 'low');              // low-frequency default
  assert.deepEqual(c.proactivity.quietHours, DEFAULT_QUIET_HOURS);
  assert.equal(c.proactivity.dnd, false);
  assert.equal(c.proactivity.explainWhy, true);
  assert.equal(c.awareness.device, true);                    // device awareness on
  assert.equal(c.awareness.app, false);                      // optional awareness off
  assert.equal(c.awareness.screen, false);
  assert.equal(c.awareness.activity, false);
  assert.deepEqual(c.memory.segments, MEMORY_SEGMENTS);
  assert.equal(c.privacy.auditTrail, true);
  assert.equal(c.privacy.visibleIndicators, true);
  assert.deepEqual(Object.keys(c.emergency).sort(), ['pauseAll', 'stop']);
  assert.deepEqual(PROACTIVITY_CATEGORIES.slice().sort(), [
    'blockers', 'commitments', 'daily_briefing', 'deadlines', 'failures',
    'nudges', 'prioritization', 'suggestions', 'task_reminders', 'completions',
  ].sort());
});

test('deep merge applies overrides without losing sibling defaults', () => {
  const c = createCompanionConfig({
    identity: { name: 'Vector' },
    proactivity: { frequency: 'normal' },
    awareness: { app: true, exclusions: ['1Password'] },
  });
  assert.equal(c.identity.name, 'Vector');
  assert.equal(c.proactivity.frequency, 'normal');
  assert.equal(c.proactivity.dnd, false);                    // sibling untouched
  assert.equal(c.awareness.app, true);
  assert.deepEqual(c.awareness.exclusions, ['1Password']);
  assert.equal(c.awareness.screen, false);                   // sibling untouched
});

test('unknown keys and bad values are refused, never silently dropped', () => {
  assert.throws(() => createCompanionConfig({ skins: 'neon' }), /unknown/);
  assert.throws(() => createCompanionConfig({ identity: { title: 'x' } }), /unknown/);
  assert.throws(() => createCompanionConfig({ identity: { name: 7 } }), /name/);
  assert.throws(() => createCompanionConfig({ proactivity: { frequency: 'chatty' } }), /frequency/);
  assert.throws(() => createCompanionConfig({ proactivity: { quietHours: { start: '25:00', end: '09:00' } } }), /quiet/);
  assert.throws(() => createCompanionConfig({ voice: { wakeWord: { enabled: 'yes' } } }), /wakeWord/);
  // A category control must be one of the spec's categories.
  assert.throws(() => createCompanionConfig({ proactivity: { categories: { weather: true } } }), /categor/);
});

test('config is frozen and serializes cleanly', () => {
  const c = createCompanionConfig({ identity: { name: 'Ada' } });
  assert.throws(() => { c.identity.name = 'Bob'; }, TypeError);
  const round = createCompanionConfig(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(round, c);
});
