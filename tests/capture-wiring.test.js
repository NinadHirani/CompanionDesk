'use strict';

// Lane 68ba (M7 wiring, 30 Nov 2026, under Ninad's 29 Nov authorization
// reopening the M7 software build): the main-process service around the
// capture engine. Rules pinned here, all fail closed:
//   - the master switch gates start and tick; stop stays available so a
//     session can always be ended whatever the setting says;
//   - settings are read fresh on every call, so a mode or consent change
//     takes effect at the next start without a restart;
//   - the engine is rebuilt per start, so the policy always matches the
//     settings as they are right now;
//   - a driver that cannot refresh refuses the start; nothing begins blind.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createCaptureWiring } = require('../src/capture-wiring');

const SESSION_MIN = 5000;
const BG_MIN = 30000;

function makeHarness(settings) {
  const calls = [];
  const driver = {
    refresh: async () => { calls.push('refresh'); return { ok: true, windows: 2 }; },
    listWindows: () => [{ windowId: 'w1', title: 'Docs' }],
    captureWindow: (id) => { calls.push('capture:' + id); return { windowId: id, title: 'Docs', image: 'data:image/png;base64,x' }; },
    status: () => ({ cachedWindows: 1, refreshes: 1, lastError: null }),
  };
  const seen = [];
  let nowMs = 1700000000000;
  let timerCount = 0;
  const wiring = createCaptureWiring({
    getSetting: (k, d) => (k in settings ? settings[k] : d),
    platform: 'darwin',
    driver,
    handleFrame: (frame, title) => { seen.push({ title }); return { ok: true, handled: false, reason: 'local_vision_unconfigured' }; },
    now: () => nowMs,
    setTimer: (fn, ms) => { timerCount += 1; return 't' + timerCount; },
    clearTimer: () => {},
  });
  return { wiring, calls, seen, driver, settings, advance: (ms) => { nowMs += ms; } };
}

test('red: with the master switch off every control is refused and nothing refreshes', async () => {
  const h = makeHarness({ screen_observation_enabled: false, screen_mode: 'session' });
  assert.deepEqual(await h.wiring.start({ source: 'user_action' }), { ok: false, reason: 'screen_observation_disabled' });
  assert.equal(h.calls.includes('refresh'), false);
  assert.deepEqual(h.wiring.tick(), { ok: false, reason: 'screen_observation_disabled' });
  assert.deepEqual(h.wiring.grantOnce(), { ok: false, reason: 'screen_observation_disabled' });
  assert.equal(h.wiring.isActive(), false);
});

test('red: manual mode is refused by the policy even with the master on', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'manual' });
  const r = await h.wiring.start({ source: 'user_action' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'mode_manual');
});

test('red: capture never autostarts, whatever the mode', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'session' });
  const r = await h.wiring.start({ source: 'startup' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'capture_never_autostarts');
});

test('red: a session starts only on an explicit user action, and one grant buys one capture', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'session' });
  const r = await h.wiring.start({ source: 'user_action', intervalMs: SESSION_MIN });
  assert.equal(r.ok, true);
  assert.equal(h.calls.includes('refresh'), true);
  // not due yet: no grant consumed
  assert.deepEqual(h.wiring.tick(), { ok: true, captured: 0 });
  h.advance(SESSION_MIN);
  // due, but session mode needs the explicit per-capture grant
  assert.deepEqual(h.wiring.tick(), { ok: true, captured: 0 });
  assert.deepEqual(h.wiring.grantOnce(), { ok: true, grants: 1 });
  const t = h.wiring.tick();
  assert.equal(t.captured, 1);
  assert.equal(h.seen.length, 1);
  // the grant is spent: the next due tick waits for a new one
  h.advance(SESSION_MIN);
  assert.deepEqual(h.wiring.tick(), { ok: true, captured: 0 });
});

test('red: background mode runs on its consent and config, with no per-tick grants', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'background', screen_background_consent: true });
  const r = await h.wiring.start({ source: 'user_action', intervalMs: BG_MIN, exclusions: ['Slack'] });
  assert.equal(r.ok, true);
  h.advance(BG_MIN);
  const t = h.wiring.tick();
  assert.equal(t.ok, true);
  assert.equal(t.captured, 1);
  assert.equal(h.seen.length, 1);
});

test('red: background without its consent is refused again at the wiring layer', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'background', screen_background_consent: false });
  const r = await h.wiring.start({ source: 'user_action', intervalMs: BG_MIN, exclusions: ['Slack'] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'background_consent_required');
});

test('red: the master switch going off mid-session still allows stop, and tick refuses', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'session' });
  assert.equal((await h.wiring.start({ source: 'user_action', intervalMs: SESSION_MIN })).ok, true);
  h.settings.screen_observation_enabled = false;
  assert.deepEqual(h.wiring.tick(), { ok: false, reason: 'screen_observation_disabled' });
  assert.deepEqual(h.wiring.grantOnce(), { ok: false, reason: 'screen_observation_disabled' });
  assert.equal(h.wiring.stop().ok, true);
  assert.equal(h.wiring.isActive(), false);
});

test('red: a driver that cannot refresh refuses the start; nothing begins blind', async () => {
  const calls = [];
  let nowMs = 1700000000000;
  const wiring = createCaptureWiring({
    getSetting: (k, d) => (k === 'screen_observation_enabled' ? true : k === 'screen_mode' ? 'session' : d),
    platform: 'darwin',
    driver: { refresh: async () => { calls.push('refresh'); return { ok: false, error: 'capture_failed' }; }, listWindows: () => [], captureWindow: () => { throw new Error('x'); } },
    handleFrame: () => ({ ok: true }),
    now: () => nowMs,
  });
  const r = await wiring.start({ source: 'user_action' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'driver_refresh_failed');
  assert.equal(wiring.isActive(), false);
});

test('red: status reports the fresh settings and the live state', async () => {
  const h = makeHarness({ screen_observation_enabled: true, screen_mode: 'session' });
  let s = h.wiring.status();
  assert.equal(s.masterEnabled, true);
  assert.equal(s.mode, 'session');
  assert.equal(s.active, false);
  assert.deepEqual(s.indicator, { visible: false, label: null, persistent: false });
  assert.equal((await h.wiring.start({ source: 'user_action', intervalMs: SESSION_MIN })).ok, true);
  s = h.wiring.status();
  assert.equal(s.active, true);
  assert.ok(s.snapshot);
  assert.deepEqual(s.driver, { cachedWindows: 1, refreshes: 1, lastError: null });
});

test('red: the desktop app wires the service, its driver bridge and the session channels', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /require\('\.\/capture-wiring'\)/);
  assert.match(main, /require\('\.\/capture-driver-adapter'\)/);
  assert.match(main, /local_vision_unconfigured/);
  // screen:status already serves the manual-look surface and stays as it
  // is; the engine's session controls are their own channels.
  for (const ch of ['screen:start', 'screen:stop', 'screen:pause', 'screen:resume', 'screen:grant', 'screen:session']) {
    assert.match(main, new RegExp("ipcMain\\.handle\\('" + ch + "'"), 'main.js must register ' + ch);
  }
});
