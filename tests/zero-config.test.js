'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { evaluateSetupRequirements, handleDecline, handleInstallComplete } = require('../src/first-run-gate');
const { createZeroKeySearch, parseDuckDuckGoLite } = require('../src/zero-key-search');
const { escapeAppleScriptString, buildScript, createMacNativeApps } = require('../src/macos-native-apps');
const { installNativeMessagingManifests } = require('../src/native-messaging-installer');

test('first-run-gate skips already installed items and warns before closing on decline', () => {
  const ready = evaluateSetupRequirements({
    platform: 'darwin',
    totalRamBytes: 8 * 1024 * 1024 * 1024,
    ollamaRunning: true,
    installedModels: ['llama3.2:latest'],
    permissions: { accessibility: true, screenRecording: true },
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.pending.length, 0);
  assert.equal(handleInstallComplete({ downloadedSomething: false }).shouldRestart, false);

  const missing = evaluateSetupRequirements({
    platform: 'darwin',
    totalRamBytes: 8 * 1024 * 1024 * 1024,
    ollamaRunning: false,
    ollamaInstalled: true,
    installedModels: [],
    permissions: { accessibility: false, screenRecording: false },
  });
  assert.equal(missing.ready, false);
  assert.equal(missing.recommendedModel, 'llama3.2:latest');
  assert.equal(missing.needsDownload, true);
  assert.equal(missing.needsPermission, true);
  assert.equal(missing.items[0].runtimeState, 'installed_stopped');
  assert.equal(missing.items[0].actionKind, 'start_ollama');
  assert.equal(missing.counts.done, 0);
  assert.equal(missing.counts.total, 4);

  // Embedding-only model must NOT satisfy chat requirement
  const embedOnly = evaluateSetupRequirements({
    platform: 'win32',
    ollamaRunning: true,
    ollamaInstalled: true,
    installedModels: ['nomic-embed-text:latest'],
  });
  assert.equal(embedOnly.ready, false);
  assert.equal(embedOnly.counts.total, 2); // No macOS permissions on Windows!

  // Any compatible installed chat model satisfies requirement
  const altModel = evaluateSetupRequirements({
    platform: 'linux',
    ollamaRunning: true,
    ollamaInstalled: true,
    installedModels: ['gemma3:4b'],
  });
  assert.equal(altModel.ready, true);
  assert.equal(altModel.detectedModel, 'gemma3:4b');

  // Android / Web never require desktop OS permissions and accept cloud fallback
  const androidCloud = evaluateSetupRequirements({
    platform: 'android',
    ollamaRunning: false,
    cloudConfigured: true,
  });
  assert.equal(androidCloud.ready, true);
  assert.equal(androidCloud.counts.total, 1);

  const webUnconfigured = evaluateSetupRequirements({
    platform: 'web',
    ollamaRunning: false,
    cloudConfigured: false,
  });
  assert.equal(webUnconfigured.ready, false);
  assert.equal(webUnconfigured.platformLabel, 'Web');

  const warn = handleDecline({ itemId: 'local_model', confirmedClose: false });
  assert.equal(warn.action, 'warn');
  assert.equal(warn.shouldCloseApp, false);

  const quit = handleDecline({ itemId: 'local_model', confirmedClose: true });
  assert.equal(quit.action, 'close_app');
  assert.equal(quit.shouldCloseApp, true);

  assert.equal(handleInstallComplete({ downloadedSomething: true }).shouldRestart, true);
});

test('zero-key-search chains SearXNG -> Wikipedia -> HN -> DDG Lite and skips CAPTCHAs', async () => {
  const challenged = parseDuckDuckGoLite('<html>Verify you are human captcha</html>');
  assert.equal(challenged.ok, false);
  assert.equal(challenged.reason, 'challenge_detected');

  const svc = createZeroKeySearch({
    fetchImpl: async (url) => {
      if (url.includes('searx') || url.includes('sapti')) return { ok: false, status: 503 };
      if (url.includes('wikipedia.org')) {
        return { ok: true, json: async () => ({ query: { search: [{ title: 'Ollama', snippet: 'Local LLM runner' }] } }) };
      }
      if (url.includes('hn.algolia.com')) {
        return { ok: true, json: async () => ({ hits: [{ title: 'Show HN: Local AI', url: 'https://example.org/hn', author: 'dev' }] }) };
      }
      return { ok: false, status: 429 };
    },
  });

  const res = await svc.search('local ai', { maxResults: 3 });
  assert.equal(res.ok, true);
  assert.equal(res.keyRequired, false);
  assert.deepEqual(res.sourcesUsed, ['wikipedia', 'hacker_news']);
  assert.equal(res.results.length, 2);
});

test('macos-native-apps escapes strings safely and enforces allowlist', async () => {
  assert.equal(escapeAppleScriptString('hi "there"\\n'), 'hi \\"there\\"\\\\n');
  assert.equal(buildScript('rm_rf_everything'), null);
  const noteScript = buildScript('notes_create', { title: 'Test "Quote"', body: 'Line1\nLine2' });
  assert.match(noteScript, /tell application "Notes"/);
  assert.equal(noteScript.includes('\n'), false);

  const nonMac = createMacNativeApps({ platform: 'linux' });
  assert.equal((await nonMac.execute('mail_unread_count')).reason, 'macos_required');
});

test('native-messaging-installer writes Chrome and Edge host manifests cleanly', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-nmh-'));
  try {
    const res = installNativeMessagingManifests({
      hostBinaryPath: '/Applications/CompanionDesk.app/Contents/Resources/app.asar.unpacked/helpers/macos/companion-helper',
      homeDir: home,
      platform: 'darwin',
    });
    assert.equal(res.ok, true);
    assert.equal(res.written.length, 2);
    for (const file of res.written) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(parsed.name, 'com.companiondesk.bridge');
      assert.equal(parsed.type, 'stdio');
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
