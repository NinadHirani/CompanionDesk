'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLocalPlannerModel } = require('../src/agent-planner-model');
const { createOperatorExecutors } = require('../src/planner-executors');
const { createOperatorSurface } = require('../src/operator-surface');
const { createOAuthClient } = require('../src/oauth-pkce');
const { getCapabilities, promptBiometric, notify } = require('../src/android-bridge');

test('Phase A: planner model tries local first and falls back to cloud ONLY when opted in', async () => {
  let cloudCalls = 0;
  const localOnly = createLocalPlannerModel({
    ai: { chat: async () => { throw new Error('ollama_down'); } },
    cloudModel: { generate: async () => { cloudCalls += 1; return { ok: true, text: '{}' }; } },
    allowCloudFallback: false,
  });
  await assert.rejects(() => localOnly({ system: 's', prompt: 'p' }), /ollama_down/);
  assert.equal(cloudCalls, 0);

  const optedIn = createLocalPlannerModel({
    ai: { chat: async () => { throw new Error('ollama_down'); } },
    cloudModel: { generate: async () => { cloudCalls += 1; return { ok: true, text: '{"summary":"ok","steps":[],"clarify":"q"}' }; } },
    allowCloudFallback: true,
  });
  const out = await optedIn({ system: 's', prompt: 'p' });
  assert.match(out, /"clarify":"q"/);
  assert.equal(cloudCalls, 1);
});

test('Phase A: createOperatorExecutors wires zero-key search and native macOS apps', async () => {
  const execs = createOperatorExecutors({
    zeroKeySearch: { search: async (q) => ({ ok: true, query: q, results: [] }) },
    nativeApps: { execute: async (action, args) => ({ ok: true, action, args }) },
  });
  assert.equal((await execs.web_search()({ query: 'test' })).ok, true);
  assert.equal((await execs.mac_notes_create()({ title: 'Hi' })).action, 'notes_create');
});

test('Phase A: operator-surface Vault v2, Sync v1, Briefing, Timeline & Steer IPCs work end-to-end', async () => {
  const surf = createOperatorSurface({
    helperTransport: { available: () => false, binaryPath: null, request: async () => ({ ok: false }), dispose() {} },
  });

  // Vault setup -> set credential -> lock -> unlock
  assert.equal((await surf.handlers['operator:vaultSetup'](null, { password: 'strong-passphrase' })).ok, true);
  assert.equal((await surf.handlers['operator:vaultSetCred'](null, { id: 'gh', secret: 'tok_123', allowedTools: ['github_list_issues'] })).ok, true);
  assert.equal((await surf.handlers['operator:vaultLock']()).unlocked, false);
  assert.equal((await surf.handlers['operator:vaultUnlock'](null, { password: 'strong-passphrase' })).ok, true);

  // Sync pairing & revocation
  const paired = await surf.handlers['operator:syncPair'](null, { deviceId: 'oneplus-12r', name: 'OnePlus 12R' });
  assert.equal(paired.ok, true);
  assert.match(paired.qrPayload, /oneplus-12r/);
  assert.equal((await surf.handlers['operator:syncRevoke'](null, { deviceId: 'oneplus-12r' })).revoked, true);

  // Briefing
  const brief = await surf.handlers['operator:briefingNow'](null, { emails: ['e1'], events: [], tasks: [], watchlists: [] });
  assert.equal(brief.ok, true);

  // Timeline crash recovery & steer
  surf.timeline.createRun({ runId: 'r9', steps: [{ id: 's1', tool: 'web_search' }] });
  surf.timeline.stepEvent('r9', 's1', 'start');
  surf.timeline.recoverOnRestart();
  const resumed = await surf.handlers['operator:timelineResolve'](null, { runId: 'r9', action: 'resume' });
  assert.equal(resumed.ok, true);

  surf.steerController.register({ runId: 'r9', steps: [{ id: 's1', tool: 'web_search' }] });
  const rev = await surf.handlers['operator:steerRevise'](null, {
    runId: 'r9',
    instruction: 'Only summarize top 2',
    proposedSteps: [{ tool: 'web_search', capability: 'read_only' }],
  });
  assert.equal(rev.ok, true);
  assert.equal(rev.proposal.needsFreshConfirmation, true);

  surf.dispose();
});

test('Phase B: oauth-pkce supports stateless Cloudflare Worker relayUrl', async () => {
  const oauth = createOAuthClient({
    clientConfig: { sharedClientId: 'shared_cid' },
    relayUrl: 'https://relay.example.workers.dev',
    fetchImpl: async (url) => {
      assert.equal(url, 'https://relay.example.workers.dev/oauth/google/exchange');
      return { ok: true, json: async () => ({ access_token: 'tok', refresh_token: 'ref', expires_in: 3600 }) };
    },
  });
  const started = oauth.startAuth({ features: ['gmail_read'], redirectUri: 'http://127.0.0.1:44444/cb' });
  assert.equal(started.ok, true);
  const ex = await oauth.exchangeCode({ code: 'c1', state: started.state });
  assert.equal(ex.ok, true);
});

test('Phase D: android-bridge fails closed without plugin and delegates cleanly when present', async () => {
  assert.equal((await promptBiometric()).reason, 'android_biometric_unavailable');
  assert.equal((await notify()).reason, 'android_notifications_unavailable');

  const fakeCap = {
    Plugins: {
      CompanionNative: {
        getCapabilities: async () => ({ platform: 'android', model: 'CPH2585', biometricReady: true }),
        promptBiometric: async () => ({ ok: true, method: 'android_biometric' }),
        notify: async () => ({ ok: true, id: 1 }),
      },
    },
  };
  assert.equal((await getCapabilities({ capacitor: fakeCap })).model, 'CPH2585');
  assert.equal((await promptBiometric({ capacitor: fakeCap })).ok, true);
  assert.equal((await notify({ title: 'Hi', capacitor: fakeCap })).ok, true);
});
