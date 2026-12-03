# Companion lane plan (29 Nov 2026)

Maps docs/COMPANION_REQUIREMENTS.md (Ninad's 18-section spec, ~22:10 IST) onto
sequential, non-overlapping lanes under the standing methodology (red-first,
isolated branches, full regression, main integration, CI verification). Order
follows the spec's own implementation sequence (section 18). Existing modules
are extended, not duplicated.

| Lane | Requirement area | Builds on |
| --- | --- | --- |
| 68ae (MERGED f7d3726) | wake-word engine pure core + gate | voice-session, wake memo |
| 68af (this docs commit) | spec baseline + this plan | - |
| 68ag | companion settings/configuration architecture | settings.js, workspace settings view (lane 68aa) |
| 68ah | personality and behavior module (model-independent) | new pure module |
| 68ai | persistent companion state + state machine + crash recovery/recap | agent-persistence patterns |
| 68aj | proactive notification framework (frequency, quiet hours, DND, category controls, explain-why) | agent-notifications, agent-scheduler, agent-delivery |
| 68ak | memory architecture: 7 typed segments, source/confidence, no-assumption storage, inspect/edit/delete, retention, pause | memory-retrieval, strict-record |
| 68al | task-engine exposure: task cards + actions (continue/pause/stop/cancel/retry/inspect/resume) | agent-orchestrator, agent-run-driver, proposals |
| 68am | context/device-awareness abstractions (permission-gated, app/window exclusions, hardware-aware model hooks) | device-access.js |
| 68an | voice architecture integration: STT/TTS/push-to-talk/indicators/voice-text switching (wake stays behind 68ae's gate) | whisper, recorder, speech-output |
| 68ao | screen-awareness architecture (disabled default, indicator, exclusions, retention) | capture-engine, screen-mode |
| 68ap | renderer floating companion shell (movable/resizable/opacity/always-on-top/expand/compact/hotkey/tray/persist) | m84 float-toggle files (reopened 29 Nov), hotkey |
| 68aq | multi-model routing: task-based routing, health monitoring, fallback, cost consciousness | model-selection, provider-registry |
| 68ar | cross-device architecture: DOCUMENT ONLY (no implementation; long-term per section 13) | - |
| 68bd (3 Dec 2026, Ninad's request) | companion character: visible moving avatar, activity display, saved-as-skill definition (src/character.js, renderer/character.js + css + boot, character:get/save IPC, skills/persona wiring) | companion-state states, skills contract (docs/SKILLS.md), overlay page |

Owner-gated, never implemented autonomously:
- M8 connector activation (Ninad's credentials, per-connector picks). The
  registry's connector controls (status, permission visibility, least
  privilege, disable, error/retry, no-false-success) are software lanes.
- Wake enablement: lane 68ae's gate refuses until a compliant model exists
  (self-training pipeline lane) and Ninad explicitly enables it.
- Physical/device validation, paid signing, public release, spending: checklists
  and gatekeeping only, never claimed validated or executed.

Every lane carries the standing constraints: diagnostics OFF and unwired; no
capture/wake/cloud enablement by default; credentials vault isolation;
per-call approvals on sensitive tools; no physical-testing claims.
