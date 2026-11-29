'use strict';

// Lane 68ae (29 Nov 2026): the M6 wake-word engine's pure core.
//
// Standing ruling (24 Nov, reaffirmed 29 Nov): wake word is REQUIRED by the
// owner but stays DISABLED until a compliant model exists. openWakeWord's
// pretrained models are CC BY-NC-SA 4.0 (not shippable); the compliant path
// is our own model trained on fully synthetic speech over openWakeWord's
// Apache-2.0 shared feature extractor, with per-clip provenance documented in
// docs/WAKE_TRAINING_VERIFICATION_MEMO.md. Porcupine was rejected (proprietary).
//
// This module is the pure engine: no fs, no network, no timers, no Electron.
// It refuses to run unless (a) the owner has explicitly enabled wake, and
// (b) the configured model carries verified provenance. The wake phrase is a
// configuration value the owner names; the engine treats it as data and never
// picks, suggests, or asks for one.

const DEFAULT_COOLDOWN_FRAMES = 40; // ~1.25 s of suppression at 16 kHz / 512-sample hop

function wakeError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

// Provenance must show the approved compliant route before the engine runs:
// fully synthetic training audio with documented per-clip licenses, the
// Apache-2.0 shared feature extractor, and a verification memo under docs/.
function assertProvenanceVerified(model) {
  const p = model && model.provenance;
  if (!p || typeof p !== 'object') {
    throw wakeError('provenance_unverified',
      'provenance_unverified: the wake model carries no provenance record');
  }
  if (typeof p.verification !== 'string' || p.verification.indexOf('docs/') !== 0) {
    throw wakeError('provenance_unverified',
      'provenance_unverified: the wake model has no verification memo under docs/');
  }
  if (typeof p.training_audio !== 'string' || p.training_audio.indexOf('synthetic') === -1) {
    throw wakeError('provenance_unverified',
      'provenance_unverified: training audio is not documented as fully synthetic');
  }
  if (typeof p.feature_extractor !== 'string' || p.feature_extractor.indexOf('Apache-2.0') === -1) {
    throw wakeError('provenance_unverified',
      'provenance_unverified: the feature extractor is not documented as Apache-2.0');
  }
}

function createWakeWordEngine(options = {}) {
  // Default is OFF: nothing enables wake except the owner's explicit setting.
  if (options.enabled !== true) {
    throw wakeError('wake_disabled',
      'wake_disabled: wake word stays off until the owner explicitly enables it');
  }
  const model = options.model;
  if (!model || typeof model !== 'object') {
    throw wakeError('model_missing',
      'model_missing: no compliant wake model is configured');
  }
  assertProvenanceVerified(model);

  const threshold = (typeof model.threshold === 'number' && model.threshold > 0 && model.threshold < 1)
    ? model.threshold
    : 0.5;
  const cooldownFrames = (typeof options.cooldownFrames === 'number' && options.cooldownFrames >= 1)
    ? options.cooldownFrames
    : DEFAULT_COOLDOWN_FRAMES;
  const onDetection = (typeof options.onDetection === 'function') ? options.onDetection : null;

  let lastDetectionIndex = null;

  return {
    isEnabled: () => true,
    getPhrase: () => model.phrase,
    getModelId: () => model.id,
    getThreshold: () => threshold,

    // feedScoredFrame consumes one scored frame (the scorer owns the audio;
    // this engine only decides). frameIndex is the stream position. Returns
    // true when the frame fired a detection. Detections inside the cooldown
    // window collapse silently.
    feedScoredFrame(frame, score, frameIndex) {
      if (typeof score !== 'number' || Number.isNaN(score)) return false;
      if (typeof frameIndex !== 'number' || Number.isNaN(frameIndex)) return false;
      if (score < threshold) return false;
      if (lastDetectionIndex !== null
        && frameIndex >= lastDetectionIndex
        && frameIndex - lastDetectionIndex < cooldownFrames) {
        return false;
      }
      lastDetectionIndex = frameIndex;
      const detection = {
        phrase: model.phrase,
        modelId: model.id,
        frameIndex,
        score,
      };
      if (onDetection) onDetection(detection);
      return true;
    },
  };
}

module.exports = { createWakeWordEngine, DEFAULT_COOLDOWN_FRAMES };
