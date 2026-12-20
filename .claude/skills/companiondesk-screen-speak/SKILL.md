---
name: companiondesk-screen-speak
description: "This skill should be used when diagnosing, verifying, or fixing CompanionDesk's screen Q&A, push-to-talk voice input, whisper.cpp model selection, OS-native speech output (Read aloud), wake word, or quick overlay state bugs."
version: "1.0.0"
date: "2026-12-20"
---

# CompanionDesk Screen & Speak Fixer

## Purpose

Diagnose and repair issues across CompanionDesk's screen capture Q&A, local whisper.cpp voice input, OS-native speech output (`Read aloud`), wake word controls, and quick overlay UI while upholding every privacy and local-first invariant in `CLAUDE.md`.

## Hard Invariants (Never Break)

1. **Local-only screenshots**: Keep screenshots in memory only, never write pixels to disk, and send screen asks only through `ai.chat` (Ollama), never `ai.complete` or any cloud fallback.
2. **One user-picked window**: Check window titles before and after requesting full-size pixels (`src/screen-capture.js`); refuse sensitive or blank titles.
3. **Narrow microphone permissions**: Allow audio media permissions only for `renderer/overlay.html` (`src/permissions.js`). Never enable voice or speech output automatically.
4. **Fixed binary and model allowlists**: Resolve `whisper-cli` and whisper models strictly from fixed locations, allowlisted IDs/filenames (`src/whisper.js`), or explicit env vars (`WHISPER_BIN`, `WHISPER_MODEL`), never from renderer input.
5. **User-initiated speech output**: Require both `voice_output_enabled === true` and `userInitiated: true` before invoking `speechSynthesis` (`renderer/speech-output.js`).
6. **Zero-retention and IPC allowlist**: Keep `src/ipc-channels.js` and `src/preload.js` in sync and never introduce native modules without owner discussion.

## Architecture Map

| Subsystem | Main / Service | Renderer | Tests |
| --- | --- | --- | --- |
| Screen Q&A | `src/screen.js`, `src/screen-capture.js`, `src/screen-service.js` | `renderer/overlay.html`, `renderer/overlay.js`, `renderer/errors.js` | `tests/screen.test.js`, `tests/overlay-screen-guard.test.js` |
| Screen modes | `src/screen-mode.js`, `src/screen-observation.js`, `src/companion-screen-policy.js` | `renderer/about.js` | `tests/screen-mode.test.js`, `tests/screen-observation.test.js` |
| Voice input (STT) | `src/voice.js`, `src/whisper.js`, `src/vad.js`, `src/wav.js` | `renderer/recorder.js`, `renderer/pcm.js`, `renderer/overlay.js` | `tests/voice.test.js`, `tests/voice-model-selection.test.js`, `tests/voice-language.test.js` |
| Speech output (TTS) | `src/main.js` (`voice:status`) | `renderer/speech-output.js`, `renderer/overlay.js`, `renderer/character-boot.js` | `tests/speech-output.test.js`, `tests/speech-output-engine-throw.test.js` |
| Overlay & Health | `src/overlay.js`, `src/health.js`, `src/hotkey.js` | `renderer/overlay.html`, `renderer/overlay.js`, `renderer/styles.css` | `tests/health.test.js`, `tests/companion-chat-ui.test.js`, `tests/screen-speak-fixes.test.js` |

## Diagnostic Workflow

### 1. Check Environment Prerequisites

Run read-only checks to separate missing local dependencies from code defects:

```bash
which whisper-cli whisper-cpp ollama
```

Confirm:
- `whisper-cli` is installed (e.g. `/opt/homebrew/bin/whisper-cli`) and a model matching the allowlist (`ggml-small.en.bin`, `ggml-base.en.bin`, `ggml-tiny.en.bin`, or multilingual twins) exists in `modelsDir` or `WHISPER_MODEL`.
- Ollama is running and has the configured vision model (default `gemma3:4b`, overridable via `COMPANIONDESK_VISION_MODEL` or `ai_model_vision`).
- On macOS, **Screen Recording** and **Microphone** permissions are granted in System Settings > Privacy & Security.

### 2. Verify Model IDs and Router Reason Mapping

- Verify `src/whisper.js` `normalizePreferred()` accepts both short setting IDs (`small.en`, `base.en`, `tiny.en`, `small`, `base`, `tiny`) and allowlisted filenames (`ggml-*.bin`), while rejecting paths and unknown strings.
- Verify `src/health.js` `collectHealth()` forwards `preferredModel` and points missing-model instructions to `ggml-small.en.bin`.
- Verify `renderer/errors.js` `friendlyError('vision_unavailable', detail)` translates router reason codes (`no_vision_model_local`, `ollama_down`, `ollama_unavailable`, `model_missing`, etc.) into valid user actions instead of interpolating reason codes into `ollama pull <reason>`.

### 3. Audit Overlay State Transitions

Check `renderer/overlay.js` and `renderer/character-boot.js` for stranded state:
- Guard `ov-screen` against `busy || starting` and `recording || processing`.
- Guard `choose(win)` against empty input before showing the preview banner; update the preview text honestly to `Not sent: <title>.` when `screen_ask` fails.
- Call `hidePicker()` inside `submit()` so Enter dismisses any open window picker.
- Guard `ov-mic` against `busy || starting` and `processing`; update `hint.textContent` when whisper is unavailable.
- Reset `readBtn.textContent = 'Read aloud'` inside `cancelRecording()`.
- In `renderer/character-boot.js`, drive `setTalking` from the visible `Read aloud` / `Stop` state via `MutationObserver`, and transition to `'error'` when `answer` carries the `.error` class.

### 4. Preserve Static Test Contracts

Before modifying `renderer/overlay.js`, `renderer/styles.css`, or IPC files, confirm compatibility with:
- `tests/overlay-screen-guard.test.js` (checks exact guard text `if (busy || starting)` and `is still answering`).
- `tests/companion-chat-ui.test.js` (checks try/catch guards, cancellation flags, live-region attributes, and error strings).
- `tests/design-tokens.test.js` (hex literals only in light/dark `:root` blocks; matching token sets).
- `tests/reduced-motion.test.js` (disable all animated selectors under `prefers-reduced-motion: reduce`).
- `tests/ipc-sync.test.js` (`src/ipc-channels.js` matches `src/preload.js`).

## Verification

Run the focused test suites after every fix:

```bash
node --test tests/screen.test.js tests/overlay-screen-guard.test.js tests/voice.test.js tests/voice-model-selection.test.js tests/voice-language.test.js tests/speech-output.test.js tests/speech-output-engine-throw.test.js tests/health.test.js tests/companion-chat-ui.test.js tests/screen-speak-fixes.test.js tests/character.test.js tests/ipc-sync.test.js tests/design-tokens.test.js
```

Note: Real macOS microphone capture, Screen Recording permission prompts, occluded window capture, and physical `speechSynthesis` playback require manual verification on the owner's Mac.
