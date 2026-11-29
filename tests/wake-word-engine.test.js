'use strict';

// Lane 68ae (29 Nov 2026, wake lane reopened by Ninad in chat): the M6
// wake-word engine's pure core. Per the 24 Nov standing ruling, wake word is
// REQUIRED by the owner but stays DISABLED until a compliant model exists
// (openWakeWord code is Apache-2.0; the pretrained models are not shippable;
// the compliant path is our own model trained on fully synthetic speech over
// the Apache-2.0 shared feature extractor, provenance documented). The engine
// is pure: no fs, no network, no timers, no Electron. It refuses to run
// unless (a) the owner has explicitly enabled wake, and (b) the loaded model
// carries verified provenance. The wake phrase is a configuration value the
// owner names; the engine never picks or asks for one.

const test = require('node:test');
const assert = require('node:assert');
const { createWakeWordEngine } = require('../src/wake-word-engine');

function verifiedModel(overrides = {}) {
  return Object.assign({
    id: 'self-trained-v1',
    phrase: 'hey companion',            // owner-set; the engine treats it as data
    threshold: 0.5,
    provenance: {
      training_audio: 'fully-synthetic (documented per-clip licenses)',
      feature_extractor: 'openWakeWord shared feature extractor (Apache-2.0)',
      verification: 'docs/WAKE_TRAINING_VERIFICATION_MEMO.md',
    },
  }, overrides);
}

function frame(values, sampleRate = 16000) {
  return { values, sampleRate };
}

test('start refuses everything the policy refuses', () => {
  // Default: no wake setting -> engine never constructs.
  assert.throws(() => createWakeWordEngine({}), /wake_disabled/);
  // Owner enabled but no model configured.
  assert.throws(() => createWakeWordEngine({ enabled: true }), /model_missing/);
  // Model present but provenance unverified.
  assert.throws(
    () => createWakeWordEngine({ enabled: true, model: verifiedModel({ provenance: null }) }),
    /provenance_unverified/
  );
  assert.throws(
    () => createWakeWordEngine({ enabled: true, model: verifiedModel({ provenance: { verification: 'unverified' } }) }),
    /provenance_unverified/
  );
});

test('a verified, enabled model feeds audio and reports detections', () => {
  const detections = [];
  const engine = createWakeWordEngine({
    enabled: true,
    model: verifiedModel(),
    onDetection: (d) => detections.push(d),
  });
  assert.equal(engine.isEnabled(), true);
  // Feed a scored frame stream: the model stub scores above threshold on the
  // fifth frame; the engine surfaces exactly one detection (cooldown holds).
  const scores = [0.1, 0.2, 0.3, 0.4, 0.9, 0.8, 0.2, 0.1];
  scores.forEach((score, i) => {
    engine.feedScoredFrame(frame([]), score, i);
  });
  assert.equal(detections.length, 1);
  assert.equal(detections[0].phrase, 'hey companion');
  assert.equal(detections[0].frameIndex, 4);
});

test('below-threshold audio never detects and cooldown is honored', () => {
  const detections = [];
  const engine = createWakeWordEngine({
    enabled: true,
    model: verifiedModel(),
    onDetection: (d) => detections.push(d),
  });
  [0.1, 0.2, 0.49].forEach((score, i) => engine.feedScoredFrame(frame([]), score, i));
  assert.equal(detections.length, 0);
  // Two detections separated by less than the cooldown collapse to one.
  const scores = [0.9, 0.9];
  scores.forEach((score, i) => engine.feedScoredFrame(frame([]), score, i + 10));
  assert.equal(detections.length, 1);
});
