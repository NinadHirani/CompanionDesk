# Companion: product requirements and implementation decisions

Source: Ninad's product requirements message, 29 Nov 2026 ~22:10 IST (Fo chat).
Committed as the companion product spec. Cross-referenced from
docs/REQUIREMENTS_BASELINE.md against docs/REQUIREMENTS_INTERVIEW_25Q.md (see
Reconciliation).

## 1. Decisions already made (do not ask again)

1. Name: user-defined in Settings. No forced name; changeable anytime.
2. Personality: genuine, consistent, adaptive (C + D). Stable core personality
   while adapting tone and behavior to context.
3. Appearance: minimal floating companion/orb initially, extensible to themes
   and mascots.
4. Visibility: floating desktop companion, hotkey summon/dismiss, system tray.
5. Replies: text and voice. Voice optional; text always available.
6. Proactivity: gentle, context-aware nudges, low-frequency by default,
   configurable, with quiet hours and DND.
7. Presence: persistent desktop companion with device awareness, contextual
   awareness, continuity across sessions.
8. Memory: remember user-approved context, conversations, projects,
   preferences, decisions, tasks, relevant device context, with
   inspect/edit/delete controls.
9. Device awareness: understand its host device and permitted capabilities.
10. Privacy: device/app/screen/microphone/activity awareness uses permissions
    and transparent controls. Never secretly monitor.

## 2. Persistent companion

Launch at startup (configurable). Persistent state and memory across sessions.
Recover conversations and ongoing tasks. Track tasks running, paused,
completed, failed, awaiting approval. Resume interrupted work safely. Crash
recovery. "What was I doing?" recap. "Resume where I left off."

## 3. Context and device awareness

Device identity and capability awareness. Hardware-aware model selection.
Resource and battery awareness where permitted. Active project/task context.
Optional application-awareness, screen awareness, activity-awareness. Context
used only when permission is enabled. Sensitive applications/windows
excludable.

## 4. Memory architecture

Segments: profile, episodic, project, task, knowledge, device, decision.
Implement: retrieval and search; deduplication and updates; source tracking;
confidence tracking; inspection; editing and deletion; retention and
expiration; project isolation; user-controlled pause; prevention of
assumptions being stored as confirmed facts.

## 5. Personality

Core: genuine, consistent, adaptive, warm, intelligent, honest, naturally
humorous when appropriate, respectful but not blindly agreeable,
emotionally/contextually aware, willing to respectfully disagree, not
excessively flattering, no forced greetings or repetitive conversation.
Adaptive: professional for work/career, precise for technical, relaxed and
friendly for everyday, calm and direct in serious situations, humor only when
appropriate. Personality is independent of the underlying AI model.

## 6. Proactive intelligence

Capabilities: unfinished-task reminders, deadline awareness, daily briefings,
long-running completion notifications, failure notifications, project
suggestions, blocker detection, commitment reminders, task prioritization,
context-aware nudges. Controls: frequency settings, quiet hours, DND,
pause/disable, category-level controls, explain-why. Default: low-frequency,
meaningful.

## 7. Voice

STT, TTS, push-to-talk, optional wake word, voice conversations, interrupt
speech, seamless voice/text switching, voice and speed settings, clear
listening indicators, no covert recording. Wake word stays disabled until the
compliant model/implementation exists and the user explicitly enables it.

## 8. Desktop interaction

Eventually support permitted: opening/switching applications, file discovery
and reading, coding assistance, approved command execution, workflow
automation, supported UI interactions, document creation, note-taking, task
management, browser assistance, background task execution. Sensitive,
destructive, external, financial, communication, or high-impact actions
require appropriate confirmation.

## 9. Screen intelligence

Optional: explain current screen, troubleshoot errors, summarize pages, guide
through interfaces, OCR, selected-content understanding, active-window
understanding, on-demand screenshots, optional contextual awareness. Privacy:
disabled by default, visible observation indicator, pause immediately,
sensitive-window and app exclusions, no continuous screenshot storage by
default, retention controls.

## 10. UI/UX

Floating companion: movable, resizable, adjustable opacity, always-on-top
toggle, themes, expand into chat, compact mode, hotkey summon/dismiss, tray
access, persist position, keyboard accessible. States: idle, listening,
thinking, speaking, working, paused, awaiting approval, error.

## 11. Task engine and agent management

Per-task exposure: goal, status, progress, current activity, model/agent,
relevant files, start time, elapsed time, errors, approval requirements,
result. Actions: continue, pause, stop, cancel, retry, inspect progress,
resume after restart where safe.

## 12. Multi-model intelligence

Local models prioritized when suitable; free providers/tiers where configured;
cloud fallback only when configured; hardware-aware recommendations;
task-based routing; context-window awareness; model health monitoring;
failure fallback; manual override; cost-conscious routing; transparency.

## 13. Cross-device ecosystem

Long-term: Mac companion first, then Android. Secure device pairing, shared
task continuity, shared memory where configured, device-specific
configuration, cross-device task continuation, conversation/context transfer,
offline-first, encrypted sync where feasible, device revocation.

## 14. Integrations

Modular connectors: calendar, email, tasks, notes, cloud storage, GitHub,
development tools, browser, messaging where supported, local files, others.
Controls: connected status, permission visibility, least privilege, secure
credential handling, disable/disconnect, error detection and retry, no false
success reporting.

## 15. Safety and privacy

Least-privilege permissions, secure credentials, encryption of sensitive local
data, action audit trail, visible activity indicators, confirmation gates,
safe command execution, sandbox where practical, prompt-injection defenses,
no covert cloud transmission, retention settings, export/delete controls,
emergency stop, pause-all.

## 16. Settings

UI-configurable: name, personality controls, appearance, floating mode,
startup, hotkeys, voice, wake word, proactivity, quiet hours, DND, memory
controls, screen awareness, activity awareness, app exclusions,
local/cloud models, connectors, sync, privacy, permissions, emergency stop.

## 17. Additional capabilities

Daily context briefing, personal command center, resume-work, context handoff
between apps/models/tasks/devices, smart interruption management, explainable
reminders and actions, searchable personal knowledge, learning/tutoring mode,
work mode, companion mode, focus mode, error recovery, self-health
monitoring, transparent autonomy, adaptive personalization.

## 18. Implementation approach

Software foundations first, in order: (1) settings/configuration
architecture, (2) floating companion shell, (3) personality and behavior
module, (4) chat integration, (5) persistent companion state, (6) context and
device-awareness abstractions, (7) memory integration, (8) task-engine
integration, (9) proactive notification framework, (10) voice architecture,
(11) permission and privacy framework, (12) screen-awareness architecture,
(13) connector integration, (14) cross-device architecture.

Method unchanged: red-first tests, isolated implementation lanes,
non-overlapping work, full regression, main integration, build/self-test/CI,
docs and changelog. Do not repeatedly ask for decided things. Do not pretend
unavailable hardware capabilities are validated: mark hardware/external
validation as gated and keep implementing all safe software work. The
companion is a real, persistent, contextual desktop assistant, not merely a
floating chat UI.

## Reconciliation (against docs/REQUIREMENTS_INTERVIEW_25Q.md and standing rulings)

- This document extends and details the 25Q baseline; where they differ the
  baseline and standing rulings govern unless Ninad amends in chat. Known
  divergence: interview Q13 treats wake word as optional/user-chosen at
  onboarding, while the 24 Nov standing ruling has wake REQUIRED by Ninad but
  gated. Section 7's own text ("disabled until the compliant model exists and
  the user explicitly enables it") matches the standing gate, so
  implementation follows the standing ruling: required by the owner, disabled
  by default, enabled only on a verified compliant model plus explicit owner
  enablement (lane 68ae implements the gate at the engine level).
- The 26 Nov closed-file list was partially reopened by Ninad on 29 Nov
  ~21:05 IST (chat-history.js, renderer/ask.js, ICS files, m84 float-toggle
  files, grades/planner). renderer/errors.js stays closed-for-quality absent
  a concrete defect (28 Nov ruling). The wake lane was separately reopened by
  Ninad in chat, 29 Nov ~22:05 IST.
- Standing constraints carried into every lane: diagnostics OFF and unwired;
  no capture/wake/cloud enablement by default; credentials in the isolated
  vault (connectors/credential-store patterns), never in model context or
  chat; sensitive tools keep per-call approvals; no physical/device testing
  claims (checklists only); no spending, paid signing, or public release;
  hardware-dependent behavior is implemented against abstractions and marked
  gated, never claimed validated.
