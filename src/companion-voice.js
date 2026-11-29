'use strict';

// Lane 68an (29 Nov 2026): the companion's voice architecture integration.
//
// Implements section 7 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure contract layer over injected
// engines (the real STT/TTS engines in whisper/recorder/speech-output keep
// their own lanes; this module composes their contracts):
//   - TEXT IS ALWAYS AVAILABLE: the session always has a text channel; voice
//     is additive and off by default. Refusals name it (voice_disabled) and
//     never take the text path away.
//   - NO COVERT RECORDING: audio capture happens only on an explicit request
//     or while push-to-talk is actively held; push-to-talk configured but not
//     held refuses (ptt_required). isListening() is the visible listening
//     indicator the UI renders.
//   - Speech can be interrupted: stopSpeaking() cancels playback mid-utterance
//     through the engine's stop hook.
//   - Seamless voice/text switching: transcribe and speak are both callable
//     whenever voice is enabled; the text channel never closes.
//   - Wake word stays behind two gates: the config flag AND a constructed
//     engine from src/wake-word-engine.js (which itself refuses without a
//     verified compliant model). No engine, no wake.
//
// Pure: no fs, no network, no timers, no Electron.

function voiceError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createVoiceSession(options = {}) {
  const config = options.config;
  if (!config || !config.voice) throw voiceError('invalid_voice_config', 'invalid_voice_config: voice section required');
  const v = config.voice;
  const stt = options.stt || null;
  const tts = options.tts || null;

  let pttActive = false;
  let listening = false;
  let speaking = false;

  return {
    mode: () => (v.voiceEnabled ? 'voice' : 'text'),
    isListening: () => listening,
    isSpeaking: () => speaking,

    // Push-to-talk: the only always-on listening path, and only when enabled.
    beginPTT() {
      if (!v.voiceEnabled) throw voiceError('voice_disabled', 'voice_disabled: voice is off; the text channel stays available');
      if (!v.pushToTalk) throw voiceError('ptt_not_configured', 'ptt_not_configured: push-to-talk is not enabled');
      pttActive = true;
      listening = true;
      return true;
    },
    endPTT() {
      pttActive = false;
      if (!speaking) listening = false;
      return listening;
    },

    // Explicit-request transcription. opts.explicit marks a user-initiated
    // capture (the mic button). Anything else needs an active PTT hold.
    transcribe(audio, opts = {}) {
      if (!v.voiceEnabled) throw voiceError('voice_disabled', 'voice_disabled: voice is off; the text channel stays available');
      if (v.pushToTalk && !pttActive && opts.explicit !== true) {
        throw voiceError('ptt_required', 'ptt_required: hold push-to-talk to record');
      }
      if (!v.pushToTalk && opts.explicit !== true) {
        throw voiceError('not_listening', 'not_listening: recording needs an explicit request (no covert listening)');
      }
      if (typeof stt !== 'object' || stt === null || typeof stt.transcribe !== 'function') {
        throw voiceError('stt_missing', 'stt_missing: no speech-to-text engine is wired');
      }
      listening = true;
      try {
        return stt.transcribe(audio);
      } finally {
        if (!pttActive) listening = false;
      }
    },

    speak(text) {
      if (!v.voiceEnabled) throw voiceError('voice_disabled', 'voice_disabled: voice is off; the text channel stays available');
      if (typeof tts !== 'object' || tts === null || typeof tts.speak !== 'function') {
        throw voiceError('tts_missing', 'tts_missing: no text-to-speech engine is wired');
      }
      speaking = true;
      try {
        const r = tts.speak(text);
        return r;
      } finally {
        speaking = false;
      }
    },
    // Interrupt speech mid-utterance.
    stopSpeaking() {
      if (tts && typeof tts.stop === 'function') tts.stop();
      speaking = false;
      listening = pttActive;
      return true;
    },

    // Wake: two gates (config + constructed engine). Returns a bridge the
    // audio pipeline feeds scored frames into; detections route to the
    // callback. Refuses cleanly when either gate is closed.
    wakeBridge(onDetection) {
      if (!v.wakeWord.enabled) {
        throw voiceError('wake_disabled', 'wake_disabled: wake word stays disabled until the compliant model exists and the owner enables it');
      }
      const engine = options.wakeEngine;
      if (!engine || typeof engine.feedScoredFrame !== 'function') {
        throw voiceError('wake_engine_missing', 'wake_engine_missing: no verified wake engine is wired');
      }
      if (typeof onDetection !== 'function') throw voiceError('invalid_wake_callback', 'invalid_wake_callback: callback required');
      return {
        feedScoredFrame(frame, score, frameIndex) {
          const fired = engine.feedScoredFrame(frame, score, frameIndex);
          if (fired) onDetection(engine.getPhrase());
          return fired;
        },
      };
    },
  };
}

module.exports = { createVoiceSession };
