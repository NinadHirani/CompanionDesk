'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const whisper = require('../src/whisper');
const { buildHealth, collectHealth } = require('../src/health');

function loadFriendlyError() {
  const src = fs.readFileSync('renderer/errors.js', 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(src, ctx);
  return ctx.window.friendlyError;
}

test('whisper accepts allowlisted short voice_model ids from settings', () => {
  const dir = '/models';
  const hasBaseAndSmall = (p) => p === '/opt/homebrew/bin/whisper-cli'
    || p === '/models/ggml-small.en.bin'
    || p === '/models/ggml-base.en.bin';
  const base = whisper.findWhisper({ modelsDir: dir, preferred: 'base.en', exists: hasBaseAndSmall });
  assert.equal(base.available, true);
  assert.equal(base.model, '/models/ggml-base.en.bin');

  const small = whisper.findWhisper({ modelsDir: dir, preferred: 'small.en', exists: hasBaseAndSmall });
  assert.equal(small.model, '/models/ggml-small.en.bin');

  // Unknown ids and paths still fail closed to allowlist order
  const bad = whisper.findWhisper({ modelsDir: dir, preferred: '../evil.en', exists: hasBaseAndSmall });
  assert.equal(bad.model, '/models/ggml-small.en.bin');
});

test('health recommends ggml-small.en.bin and forwards preferredModel', async () => {
  const r = buildHealth({
    ollama: true,
    model: 'llama3.2:latest',
    modelLoaded: true,
    visionModel: 'gemma3:4b',
    hasVision: true,
    voice: { available: false, reason: 'no_model' },
    modelsDir: '/m',
    screenPermission: 'granted',
    micPermission: 'granted',
    hotkey: 'CommandOrControl+Shift+Space',
    hotkeyRegistered: true,
    platform: 'darwin',
  });
  const voice = r.items.find((i) => i.id === 'voice');
  assert.match(voice.fix.text, /ggml-small\.en\.bin/);

  let seenArgs = null;
  await collectHealth({
    ai: { status: async () => ({ ollama: true, model: 'llama3.2:latest', modelLoaded: true }), hasModel: async () => true },
    voice: { status: (args) => { seenArgs = args; return { ok: true, available: true }; } },
    modelsDir: '/m',
    preferredModel: 'base.en',
    visionModel: 'gemma3:4b',
    systemPreferences: { getMediaAccessStatus: () => 'granted' },
    hotkey: 'CommandOrControl+Shift+Space',
    hotkeyRegistered: true,
    platform: 'darwin',
  });
  assert.deepEqual(seenArgs, { modelsDir: '/m', preferredModel: 'base.en' });
});

test('friendlyError maps vision_unavailable router reason codes without bogus ollama pull commands', () => {
  const friendlyError = loadFriendlyError();
  assert.equal(friendlyError('vision_unavailable', 'gemma3:4b'), 'Screen questions need a local vision model. Run: ollama pull gemma3:4b');
  assert.equal(friendlyError('vision_unavailable', 'llava:7b'), 'Screen questions need a local vision model. Run: ollama pull llava:7b');
  assert.equal(friendlyError('vision_unavailable', 'no_vision_model_local'), 'Screen questions need a local vision model. Run: ollama pull gemma3:4b');
  assert.equal(friendlyError('vision_unavailable', 'vision_unavailable'), 'Screen questions need a local vision model. Run: ollama pull gemma3:4b');
  assert.equal(friendlyError('vision_unavailable', ''), 'Screen questions need a local vision model. Run: ollama pull gemma3:4b');
  assert.match(friendlyError('vision_unavailable', 'ollama_down'), /Start Ollama/);
  assert.match(friendlyError('vision_unavailable', 'ollama_unavailable'), /Start Ollama/);
});

test('overlay guards screen picker during voice capture and updates preview honestly on failure', () => {
  const ov = fs.readFileSync('renderer/overlay.js', 'utf8');
  assert.ok(ov.includes('if (recording || processing)'), 'screen button blocks during voice recording/transcription');
  assert.ok(ov.includes('Not sent: ${win.name}.'), 'failed screen ask updates the preview text');
  assert.ok(ov.includes('if (processing) return;'), 'mic button guards active transcription');
  const cancelAt = ov.indexOf('function cancelRecording');
  const cancelChunk = ov.slice(cancelAt, ov.indexOf('function reset', cancelAt));
  assert.ok(cancelChunk.includes("readBtn.textContent = 'Read aloud';"), 'cancelRecording resets the Read aloud button label');
  const runAt = ov.indexOf('async function runAsk');
  const runChunk = ov.slice(runAt, runAt + 250);
  assert.ok(runChunk.includes('hidePicker();'), 'runAsk dismisses any open screen picker');
});

test('character-boot handles error answers and syncs talking state with Read aloud / Stop', () => {
  const cb = fs.readFileSync('renderer/character-boot.js', 'utf8');
  assert.ok(cb.includes("answer.classList.contains('error')"), 'error answers do not trigger speaking state');
  assert.ok(cb.includes("readout.textContent.trim() === 'Stop'"), 'talking follows active Read aloud / Stop state');
  assert.ok(cb.includes("attributeFilter: ['hidden']"), 'hidden Read aloud button clears talking state');
});

test('overlay BrowserWindow background matches Warm Espresso dark theme', () => {
  const ov = fs.readFileSync('src/overlay.js', 'utf8');
  assert.ok(ov.includes("backgroundColor: '#1B1717'"));
});
