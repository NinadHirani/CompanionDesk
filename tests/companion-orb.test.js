'use strict';

// Lane 68av (29 Nov 2026): companion orb wiring (Electron-side composition
// over injected adapters), spec sections 2 + 10 wiring.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionOrb } = require('../src/companion-orb');
const { createCompanionShell } = require('../src/companion-shell');
const { createCompanionPrivacy } = require('../src/companion-privacy');
const { createCompanionConfig } = require('../src/companion-config');

function fakes() {
  const shortcuts = [];
  const handlers = [];
  const states = [];
  const tray = { items: [], rebuilds: 0 };
  return {
    shortcuts,
    states,
    adapters: {
      shortcuts: {
        register: (accel, fn) => { shortcuts.push(accel); handlers.push(fn); return true; },
        unregisterAll: () => { shortcuts.length = 0; handlers.length = 0; return true; },
      },
      window: {
        setState: (state) => states.push(state),
      },
      tray: {
        setMenu: (items) => { tray.items = items; tray.rebuilds += 1; },
      },
    },
    tray,
  };
}

function rig(persist) {
  const shell = createCompanionShell({ persist });
  const privacy = createCompanionPrivacy({ config: {}, now: () => Date.parse('2026-11-29T23:12:00+05:30') });
  return { shell, privacy };
}

test('start registers the validated hotkey and drives the orb window from shell states', () => {
  const f = fakes();
  const { shell } = rig();
  const cfg = createCompanionConfig({ visibility: { hotkeySummon: 'CommandOrControl+Shift+Space' } });
  const orb = createCompanionOrb({ config: cfg, shell, adapters: f.adapters });
  const r = orb.start();
  assert.equal(r.ok, true);
  assert.deepEqual(f.shortcuts, ['CommandOrControl+Shift+Space']);
  shell.to('listening');
  assert.deepEqual(f.states, ['listening']);
  shell.to('thinking');
  assert.deepEqual(f.states, ['listening', 'thinking']);
});

test('an invalid hotkey refuses before anything is registered', () => {
  const f = fakes();
  const { shell } = rig();
  const cfg = createCompanionConfig({ visibility: { hotkeySummon: 'Shift+Space' } });   // shift alone hijacks typing
  const orb = createCompanionOrb({ config: cfg, shell, adapters: f.adapters });
  const r = orb.start();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'needs_modifier');           // the hotkey validator's own reason
  assert.equal(f.shortcuts.length, 0);
});

test('tray menu reflects state and its handlers drive the shell and privacy', () => {
  const f = fakes();
  const { shell, privacy } = rig();
  const cfg = createCompanionConfig({ visibility: { hotkeySummon: 'CommandOrControl+Shift+Space' } });
  const orb = createCompanionOrb({ config: cfg, shell, adapters: f.adapters, privacy });
  orb.start();
  shell.to('thinking'); shell.to('working');          // reach an active state through legal edges
  orb.rebuildTray();
  let labels = f.tray.items.map((i) => i.label);
  assert.ok(labels.includes('Pause companion'), 'active state offers Pause');
  assert.ok(labels.includes('Emergency stop'));
  f.tray.items.find((i) => i.label === 'Pause companion').click();
  assert.equal(shell.state(), 'paused');
  orb.rebuildTray();
  assert.ok(f.tray.items.map((i) => i.label).includes('Resume companion'), 'paused state offers Resume');
  f.tray.items.find((i) => i.label === 'Resume companion').click();
  assert.equal(shell.state(), 'working');
  f.tray.items.find((i) => i.label === 'Emergency stop').click();
  assert.equal(privacy.status().emergencyStop, true);
  assert.equal(shell.state(), 'idle');
});

test('stop unregisters the global shortcuts', () => {
  const f = fakes();
  const { shell } = rig();
  const cfg = createCompanionConfig({ visibility: { hotkeySummon: 'CommandOrControl+Shift+Space' } });
  const orb = createCompanionOrb({ config: cfg, shell, adapters: f.adapters });
  orb.start();
  orb.stop();
  assert.deepEqual(f.shortcuts, []);
});
