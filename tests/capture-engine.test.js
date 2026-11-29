'use strict';

// Lane 68ac (29 Nov 2026, gates reopened by Ninad): the M7 capture engine's
// pure orchestration core. The engine is the missing driver of the M7 stack:
// it drives a screen-observation session (src/screen-observation.js) through
// the mode policy (src/screen-mode.js), capturing only through an injected
// driver (never Electron here), with per-capture consent for session mode,
// a bounded audit ring, and zero retention: a frame lives only in the
// handler's hand and is dropped the moment the handler returns. The real
// desktop driver and device permission flows stay out of this lane; they
// wire in behind the same driver contract (listWindows -> [{title, windowId}],
// captureWindow(windowId) -> frame) at the device-validation lane.

const test = require('node:test');
const assert = require('node:assert');
const { createCaptureEngine } = require('../src/capture-engine');
const { createScreenModePolicy } = require('../src/screen-mode');

function makeDriver(overrides = {}) {
  const frames = [];
  const calls = { listed: 0, captured: [] };
  const driver = {
    listWindows: () => { calls.listed += 1; return overrides.windows || [
      { title: 'CompanionDesk', windowId: 'own' },
      { title: '1Password', windowId: 'sensitive' },
      { title: 'TensorFlow tutorial.pdf - Preview', windowId: 'doc' },
    ]; },
    captureWindow: (windowId) => { calls.captured.push(windowId); const f = { windowId, id: frames.length + 1 }; frames.push(f); return f; },
  };
  return { driver, frames, calls };
}

function makeEngine(opts = {}) {
  const policy = opts.policy || createScreenModePolicy({ clock: opts.now, platform: 'darwin', mode: opts.mode || 'session', backgroundConsent: opts.backgroundConsent === true });
  const { driver, frames, calls } = makeDriver(opts);
  const handled = [];
  const engine = createCaptureEngine({
    policy,
    now: opts.now,
    driver,
    handleFrame: (frame, title) => { handled.push({ frame, title }); return 'answer'; },
  });
  return { engine, policy, frames, calls, handled };
}

test('start refuses everything the policy refuses', () => {
  let t = 1000;
  const now = () => t;
  // non-user_action source: capture never autostarts
  const a = makeEngine({ now });
  assert.equal(a.engine.start({ source: 'startup', intervalMs: 30000 }).reason, 'capture_never_autostarts');
  // manual mode: one look per ask, never a session
  const b = makeEngine({ now, mode: 'manual' });
  assert.equal(b.engine.start({ source: 'user_action', intervalMs: 30000 }).reason, 'mode_manual');
  // background on a phone
  const c = makeEngine({ policy: createScreenModePolicy({ clock: now, platform: 'android', mode: 'background', backgroundConsent: true }) });
  assert.equal(c.engine.start({ source: 'user_action' }).reason, 'background_desktop_only');
  // background without the separate consent
  const d = makeEngine({ now, mode: 'background', backgroundConsent: false });
  assert.equal(d.engine.start({ source: 'user_action' }).reason, 'background_consent_required');
  // bad interval and empty exclusions in background mode, and a refused
  // start leaves the policy inactive (a failed start activates nothing)
  const e = makeEngine({ now, mode: 'background', backgroundConsent: true });
  assert.equal(e.engine.start({ source: 'user_action', intervalMs: 1000, exclusions: ['slack'] }).reason, 'bad_interval');
  assert.equal(e.policy.isActive(), false, 'no policy residue after a refused start');
  assert.equal(e.engine.start({ source: 'user_action', intervalMs: 30000, exclusions: [] }).reason, 'exclusions_required');
  assert.equal(e.policy.isActive(), false);
});

test('a session starts only once, visibly, and both layers stay in sync', () => {
  let t = 1000;
  const now = () => t;
  const { engine, policy } = makeEngine({ now });
  const s = engine.start({ source: 'user_action', intervalMs: 30000 });
  assert.equal(s.ok, true);
  assert.equal(engine.isActive(), true);
  assert.equal(policy.isActive(), true, 'the policy knows an observation is active');
  assert.deepEqual(engine.indicator(), { visible: true, label: 'Screen is being observed', persistent: false });
  assert.equal(engine.start({ source: 'user_action', intervalMs: 30000 }).reason, 'already_active');
  t += 2000;
  assert.equal(engine.pause().ok, true);
  assert.deepEqual(engine.indicator(), { visible: true, label: 'Screen observation paused', persistent: false });
  assert.equal(engine.resume().ok, true);
  t += 1000;
  const st = engine.stop();
  assert.equal(st.ok, true);
  assert.equal(engine.isActive(), false);
  assert.equal(policy.isActive(), false, 'stopping also stops the policy layer');
  assert.equal(engine.indicator().visible, false);
  assert.equal(engine.tick().reason, 'not_active');
});

test('session mode: a capture happens only on a granted due tick, and the grant is spent', () => {
  let t = 0;
  const now = () => t;
  const { engine, handled, calls } = makeEngine({ now });
  engine.start({ source: 'user_action', intervalMs: 30000 });
  // Not yet due: nothing happens.
  t += 1000;
  const early = engine.tick();
  assert.equal(early.ok, true);
  assert.equal(early.captured, 0);
  assert.equal(calls.listed, 0, 'no windows are even listed before the interval passes');
  // Due but ungranted: the tick is skipped, nothing is captured.
  t += 30000;
  const ungranted = engine.tick();
  assert.equal(ungranted.ok, true);
  assert.equal(ungranted.captured, 0);
  assert.equal(calls.listed, 0, 'an ungranted tick does not list windows');
  // Due and granted: one capture of the first admitted window.
  engine.grantOnce();
  const due = engine.tick();
  assert.equal(due.ok, true);
  assert.equal(due.captured, 1);
  assert.deepEqual(calls.captured, ['doc'], 'own and sensitive windows are refused by title, the doc is admitted');
  assert.equal(handled.length, 1);
  assert.equal(handled[0].title, 'TensorFlow tutorial.pdf - Preview');
  // The grant was spent: the next due tick captures nothing.
  t += 30000;
  const spent = engine.tick();
  assert.equal(spent.captured, 0);
  assert.equal(calls.captured.length, 1);
  // Two grants cannot stack into two captures on one tick; one survives.
  engine.grantOnce(); engine.grantOnce();
  t += 30000;
  const one = engine.tick();
  assert.equal(one.captured, 1);
  t += 30000;
  assert.equal(engine.tick().captured, 1, 'the surviving grant is spent on the next due tick');
  t += 30000;
  assert.equal(engine.tick().captured, 0, 'and then nothing is left');
});

test('no retention: the engine holds no frame after the handler returns', () => {
  let t = 0;
  const now = () => t;
  const { engine, frames } = makeEngine({ now });
  engine.start({ source: 'user_action', intervalMs: 30000 });
  engine.grantOnce();
  t += 30000;
  engine.tick();
  assert.equal(frames.length, 1);
  const snap = engine.snapshot();
  assert.equal(JSON.stringify(snap).indexOf('windowId'), -1, 'no window reference in any state the engine exposes');
  assert.equal(snap.totals.framesRetained, 0, 'the engine reports zero retained frames, always');
  assert.equal(engine.snapshot().totals.framesRetained, 0);
});

test('driver failure is audited and never kills the session', () => {
  let t = 0;
  const now = () => t;
  const policy = createScreenModePolicy({ clock: now, platform: 'darwin', mode: 'session' });
  const failing = { listWindows: () => [{ title: 'Notes', windowId: 'n' }], captureWindow: () => { throw new Error('grab failed'); } };
  const engine = createCaptureEngine({ policy, now, driver: failing, handleFrame: () => 'x' });
  engine.start({ source: 'user_action', intervalMs: 30000 });
  engine.grantOnce();
  t += 30000;
  const r = engine.tick();
  assert.equal(r.ok, true);
  assert.equal(r.captured, 0);
  assert.equal(r.failed, 1, 'the failure is reported, not swallowed');
  const audited = engine.snapshot().audit.some((e) => e.kind === 'capture_failed');
  assert.equal(audited, true, 'the failure is in the audit ring');
  assert.equal(engine.isActive(), true, 'the session lives on');
});

test('background mode: consented start with a valid config ticks without per-tick grants', () => {
  let t = 0;
  const now = () => t;
  const { engine, handled, calls } = makeEngine({ now, mode: 'background', backgroundConsent: true });
  const s = engine.start({ source: 'user_action', intervalMs: 30000, exclusions: ['slack'] });
  assert.equal(s.ok, true);
  assert.deepEqual(engine.indicator(), { visible: true, label: 'Screen assist is on', persistent: true });
  t += 30000;
  const tick = engine.tick(); // no grantOnce: background's consent is the standing one
  assert.equal(tick.ok, true);
  assert.equal(tick.captured, 1);
  assert.equal(handled.length, 1);
  assert.equal(calls.captured[0], 'doc');
  assert.equal(engine.snapshot().audit.some((e) => e.kind === 'capture'), true);
});

test('the audit ring is bounded and lifecycle is audited', () => {
  let t = 0;
  const now = () => t;
  const { engine } = makeEngine({ now });
  engine.start({ source: 'user_action', intervalMs: 30000 });
  assert.equal(engine.snapshot().audit.some((e) => e.kind === 'session_started'), true);
  // Hammer the ring while the session is live: it stays at the cap.
  for (let i = 0; i < 1200; i++) { engine.grantOnce(); t += 30000; engine.tick(); }
  const snap = engine.snapshot();
  assert.equal(snap.audit.length, 1000);
  assert.equal(snap.audit[0].kind, 'capture', 'the lifecycle entries were dropped, not the newest');
  assert.equal(snap.totals.captured, 1200);
  engine.stop();
  assert.equal(engine.snapshot().audit.some((e) => e.kind === 'session_stopped'), true, 'the newest lifecycle entry survives');
});

test('a missing driver or handler is refused at construction', () => {
  const policy = createScreenModePolicy({ platform: 'darwin', mode: 'session' });
  const good = { listWindows: () => [], captureWindow: () => ({}) };
  assert.throws(() => createCaptureEngine({ policy, driver: null, handleFrame: () => {} }), /driver/i);
  assert.throws(() => createCaptureEngine({ policy, driver: {}, handleFrame: () => {} }), /driver/i);
  assert.throws(() => createCaptureEngine({ policy, driver: good, handleFrame: 'nope' }), /handler/i);
});
