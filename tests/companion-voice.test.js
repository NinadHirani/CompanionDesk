'use strict';

// Lane 68an (29 Nov 2026): voice architecture integration, spec section 7.

const test = require('node:test');
const assert = require('node:assert');
const { createVoiceSession } = require('../src/companion-voice');
const { createCompanionConfig } = require('../src/companion-config');
const { createWakeWordEngine } = require('../src/wake-word-engine');

function cfg(voiceOverrides) {
  return createCompanionConfig({ voice: voiceOverrides || {} });
}

const stt = { transcribe: (a) => `heard:${a}` };
const tts = { speak: (t) => `said:${t}`, stop: () => { ttsStopped += 1; } };
let ttsStopped = 0;

function verifiedModel() {
  return {
    id: 'self-trained-v1', phrase: 'hey companion', threshold: 0.5,
    provenance: {
      training_audio: 'fully-synthetic (documented per-clip licenses)',
      feature_extractor: 'openWakeWord shared feature extractor (Apache-2.0)',
      verification: 'docs/WAKE_TRAINING_VERIFICATION_MEMO.md',
    },
  };
}

test('text is always available; voice off refuses cleanly without closing text', () => {
  const s = createVoiceSession({ config: cfg() });
  assert.equal(s.mode(), 'text');
  assert.throws(() => s.transcribe('a', { explicit: true }), /voice_disabled/);
  assert.throws(() => s.speak('hi'), /voice_disabled/);
  assert.throws(() => s.beginPTT(), /voice_disabled/);
});

test('voice on: transcribe and speak through injected engines; speech interrupts', () => {
  const s = createVoiceSession({ config: cfg({ voiceEnabled: true, stt: true, tts: true }), stt, tts });
  assert.equal(s.mode(), 'voice');
  assert.equal(s.transcribe('clip', { explicit: true }), 'heard:clip');
  assert.equal(s.speak('hello'), 'said:hello');
  assert.equal(s.isListening(), false);       // indicator back off after the request
  assert.equal(s.stopSpeaking(), true);
  assert.equal(ttsStopped, 1);
});

test('no covert recording: push-to-talk enforced, explicit requests still work', () => {
  const p = createVoiceSession({ config: cfg({ voiceEnabled: true, pushToTalk: true, stt: true }), stt });
  assert.throws(() => p.transcribe('clip'), /ptt_required/);
  p.beginPTT();
  assert.equal(p.isListening(), true);        // visible listening indicator
  assert.equal(p.transcribe('clip'), 'heard:clip');
  p.endPTT();
  assert.equal(p.isListening(), false);
  const open = createVoiceSession({ config: cfg({ voiceEnabled: true, stt: true }), stt });
  assert.throws(() => open.transcribe('clip'), /not_listening/);   // no silent capture
  assert.equal(open.transcribe('clip', { explicit: true }), 'heard:clip');
});

test('wake stays behind both gates; a wired engine routes detections', () => {
  const off = createVoiceSession({ config: cfg({ voiceEnabled: true }) });
  assert.throws(() => off.wakeBridge(() => {}), /wake_disabled/);   // config gate
  const onNoEngine = createVoiceSession({ config: cfg({ voiceEnabled: true, wakeWord: { enabled: true } }) });
  assert.throws(() => onNoEngine.wakeBridge(() => {}), /wake_engine_missing/);
  const engine = createWakeWordEngine({ enabled: true, model: verifiedModel() });
  const hits = [];
  const live = createVoiceSession({ config: cfg({ voiceEnabled: true, wakeWord: { enabled: true } }), wakeEngine: engine });
  const bridge = live.wakeBridge((phrase) => hits.push(phrase));
  assert.equal(bridge.feedScoredFrame({}, 0.2, 1), false);
  assert.equal(bridge.feedScoredFrame({}, 0.9, 2), true);
  assert.deepEqual(hits, ['hey companion']);
});
