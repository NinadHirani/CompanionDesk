# companiondesk-screen-speak

A standalone skill for diagnosing, verifying, and fixing CompanionDesk's screen Q&A, local push-to-talk voice input, OS-native speech output (`Read aloud`), and quick overlay state flows.

## What It Covers

- **Screen Q&A**: Window picker filtering, double-check sensitive-title protection, local-only vision routing via Ollama, and honest error/preview messaging.
- **Voice input (STT)**: `whisper-cli` detection, allowlisted short ID (`small.en`) to filename (`ggml-small.en.bin`) resolution, language mapping, and recording state guards.
- **Speech output (TTS)**: User-initiated `speechSynthesis` gating, `Read aloud` / `Stop` synchronization with the overlay character, and clean cancellation on `Esc`.
- **Health & Overlay**: Setup check alignment, theme background parity, and static test contract preservation.

## Usage

Ask your agent with trigger phrases such as:

- "Fix screen Q&A and voice input in CompanionDesk"
- "Debug Read aloud or overlay state bugs"
- "Check whisper.cpp model selection and health check"
- "Verify CompanionDesk screen and speech invariants"

## Installation

This skill is installed locally inside the repository at:

```text
.claude/skills/companiondesk-screen-speak/
├── SKILL.md
└── README.md
```

To install it globally for Claude Code as a symlink:

```bash
ln -sf "$(pwd)/.claude/skills/companiondesk-screen-speak" "$HOME/.claude/skills/companiondesk-screen-speak"
```

## Verification

Run the targeted CompanionDesk tests after making screen or speech edits:

```bash
node --test tests/screen.test.js tests/overlay-screen-guard.test.js tests/voice.test.js tests/voice-model-selection.test.js tests/voice-language.test.js tests/speech-output.test.js tests/speech-output-engine-throw.test.js tests/health.test.js tests/companion-chat-ui.test.js tests/screen-speak-fixes.test.js tests/character.test.js tests/ipc-sync.test.js tests/design-tokens.test.js
```
