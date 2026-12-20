'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAxHelperSupervisor } = require('../src/ax-helper-client');
const { createOperatorSafetyController } = require('../src/operator-safety');
const { createBrowserBridge } = require('../src/browser-bridge');
const { locateControlWithFallback } = require('../src/vision-fallback');
const { createLiveWatchController } = require('../src/live-watch');
const { redactText, scanForLeaks } = require('../src/model-context-shield');

test('G4.1 + G4.2 ax-helper-client validates commands, halts on revoked permission, restarts on crash', async () => {
  let revoked = false;
  let restarted = 0;
  let shouldCrash = false;
  const sup = createAxHelperSupervisor({
    onRevoked: () => { revoked = true; },
    transport: {
      request: async (req) => {
        if (shouldCrash) throw new Error('boom');
        return { id: req.id, ok: true, cmd: req.cmd };
      },
      restart: async () => { restarted += 1; },
    },
  });

  assert.equal((await sup.send('evil_cmd')).reason, 'command_not_allowed');
  assert.equal((await sup.send('read_tree', { bundleId: 'com.apple.finder' })).reason, 'accessibility_permission_denied');

  sup.setPermissions({ accessibility: true });
  assert.equal((await sup.send('read_tree', { bundleId: 'com.apple.finder' })).ok, true);

  shouldCrash = true;
  assert.equal((await sup.send('ping')).reason, 'helper_crashed_restarted');
  assert.equal(restarted, 1);

  sup.setPermissions({ accessibility: false });
  assert.equal(revoked, true);
});

test('G4.6 + G4.3 + G4.7 operator-safety blocks sensitive apps, honors kill switch, expires screenshots', () => {
  let clock = 1000;
  const op = createOperatorSafetyController({ now: () => clock, screenshotTtlMs: 5000 });
  assert.equal(op.checkAction({ app: '1Password 8', action: 'read' }).reason, 'sensitive_app_blocked');
  assert.equal(op.checkAction({ app: 'Chase Bank', action: 'read' }).reason, 'sensitive_app_blocked');
  assert.equal(op.checkAction({ app: 'RandomApp', action: 'script' }).reason, 'app_not_in_allowlist');
  assert.equal(op.checkAction({ app: 'Notes', action: 'script' }).ok, true);
  assert.equal(op.checkAction({ app: 'Safari', action: 'close_app' }).reason, 'close_app_requires_tier2_approval');

  op.recordBeforeAfterShot({ label: 'before', dataRef: 'mem://1' });
  clock += 6000;
  assert.equal(op.status().storedShots, 0);

  op.triggerKillSwitch();
  assert.equal(op.checkAction({ app: 'Notes', action: 'script' }).reason, 'kill_switch_active');
});

test('G4.4 + G5.4 browser-bridge pauses on CAPTCHA/MFA and autofills without exposing password', async () => {
  const bridge = createBrowserBridge({
    vault: { useForOrigin: (id, origin) => (origin === 'https://app.example.com' ? { ok: true, secret: 'pw_secret_99' } : { ok: false, reason: 'credential_scope_denied' }) },
    extensionSend: async (msg) => {
      if (msg.action === 'read_page') return { ok: true, text: 'Please solve this CAPTCHA to continue' };
      if (msg.action === 'fill_secret') return { ok: true };
      return { ok: true };
    },
  });
  const paused = await bridge.execute('read_page');
  assert.equal(paused.paused, true);
  assert.equal(paused.kind, 'captcha');

  const fill = await bridge.execute('fill', { credentialId: 'c1', origin: 'https://app.example.com', selector: '#pw' });
  assert.equal(fill.ok, true);
  assert.equal(fill.secretExposedToModel, false);
  assert.equal(JSON.stringify(fill).includes('pw_secret_99'), false);
});

test('G4.5 vision-fallback only fires after AX and DOM fail and requires confirmation', async () => {
  let visionCalls = 0;
  const axHit = await locateControlWithFallback({
    target: 'Save',
    tryAccessibility: async () => ({ ok: true, node: 'btn' }),
    tryDom: async () => ({ ok: false }),
    tryVision: async () => { visionCalls += 1; return { ok: true, coords: { x: 1, y: 2 } }; },
  });
  assert.equal(axHit.method, 'accessibility');
  assert.equal(visionCalls, 0);

  const visHit = await locateControlWithFallback({
    target: 'Save',
    tryAccessibility: async () => ({ ok: false }),
    tryDom: async () => ({ ok: false }),
    tryVision: async () => { visionCalls += 1; return { ok: true, coords: { x: 100, y: 200 } }; },
  });
  assert.equal(visHit.method, 'vision_coordinates');
  assert.equal(visHit.requiresConfirmation, true);
  assert.equal(visionCalls, 1);
});

test('G4.8 live-watch blanks sensitive windows, defaults to local vision, supports opt-in cloud', async () => {
  let localCalls = 0;
  let cloudCalls = 0;
  const watch = createLiveWatchController({
    cloudVisionOptIn: false,
    keepFramesOptIn: false,
    localVision: async () => { localCalls += 1; return 'local obs'; },
    cloudVision: async () => { cloudCalls += 1; return 'cloud obs'; },
  });
  assert.equal(watch.start({ userInitiated: false }).reason, 'user_gesture_required');
  watch.start({ userInitiated: true });

  const blanked = await watch.processFrame({ appName: '1Password', windowTitle: 'Vault', frameData: 'raw' });
  assert.equal(blanked.blanked, true);
  assert.equal(blanked.sentToModel, false);
  assert.equal(localCalls, 0);

  const ok = await watch.processFrame({ appName: 'Notes', windowTitle: 'Draft', frameData: 'raw' });
  assert.equal(ok.provider, 'local');
  assert.equal(ok.frameRetained, false);
  assert.equal(localCalls, 1);
  assert.equal(cloudCalls, 0);

  watch.pause();
  assert.equal((await watch.processFrame({ appName: 'Notes', windowTitle: 'Draft', frameData: 'raw' })).reason, 'watch_paused');
});

test('G5.5 model-context-shield catches planted secrets across output channels', () => {
  const planted = 'ghp_1234567890abcdefghijklmnop';
  const r = redactText('Header: Bearer abcdef12345 and ' + planted);
  assert.equal(r.redacted, true);
  assert.equal(r.text.includes(planted), false);

  const scan = scanForLeaks({ prompt: 'clean text', logs: 'leaked ' + planted }, [planted]);
  assert.equal(scan.ok, false);
  assert.equal(scan.leaks[0].channel, 'logs');
});
