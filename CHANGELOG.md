## Operator-core G1.1 and G1.2 (11 Dec 2026): proposal planner and native-confirmed model-planned runs

Owner decision D1-LIFT (Ninad, 11 Dec 2026, "approved for all"): model-planned runs are allowed for plans he confirms. Everything below keeps the audit-first, single-use, native-dialog, per-step-approval and emergency-stop rules. The scheduling-gate entry (D-S2, scheduled kind) is untouched and still has no caller.

- `src/agent-planner.js`: proposal-only planner. Strict JSON parse, every step re-checked against the tool registry, whole plan refused on any bad step, forbidden tools never shown to the model, output always `executable:false`.
- `src/agent-planner-model.js`: local-only Ollama adapter (never the cloud path), temperature 0, cancel support, fixed error codes.
- `src/planner-surface.js`: `planner:propose` (request in, plan to read out, plus a `proposalId` for kept plans) and `planner:requestRun` (id only). One in flight each, strict payloads, JSON-safe replies.
- `src/proposal-run-entry.js`: second run entry. Proposals live in main (bounded, expiring, single use). The run starts only after a NATIVE dialog the renderer cannot click (Cancel is the default). Durable `run.request` entry is written BEFORE `driver.run()`. `needsApproval` comes from the registry, never from the plan. Read-only tools get a 10-minute grant from the confirmation; anything above read-only still pauses for its own approval dialog.
- `renderer/planner-panel.js`: the command bar. Type a request, read the drafted plan, then "Run this plan..." opens the native confirmation. Text only (no innerHTML), two channels, friendly wording for every refusal code in `renderer/errors.js`, 9 tests.
- Engine (12 Dec 2026): a step may now return a promise. The orchestrator parks the run `in_flight`, the driver awaits it (main gives it a 60 s timeout through `src/async-step-guard.js`) and settles it through `orchestrator.settle()`. A late result after a timeout is refused. Sync behavior is unchanged: every earlier test passes untouched.
- Results are now visible: step output is kept IN MEMORY only (bounded to 32 KiB, JSON-safe, never in the audit log or ledger) and read through `driver.results()`. `src/run-output.js` turns it into plain text; `planner:status {runId}` returns state, progress and that text (never step arguments or approval details). The command bar follows the run and shows the output as text.
- Tools the command bar can run now: `calendar_upcoming`, `schedule_create`, `file_access`, `file_write`, `connector_status` (each sensitive one still pauses for its own native approval, with no standing grant) and the new read-only `mail_digest`.
- `mail_digest` (`src/agent-tool-mail-digest.js`): reads the newest unread mail through the consent-checked Gmail connector (sender, subject, date and Gmail's short preview only, via the new `gmail get_message` action; never full bodies, never sends) and summarizes it with the LOCAL model. Mail text is wrapped as untrusted data; a failed summary falls back to a plain list.
- Guards updated on purpose: "exactly five registrations" is now six (the read-only mail digest) in three gate2 tests.
- Executors: only `calendar_upcoming` (read-only) could execute at first; see the list above for today. The planner is shown that list only (`createRunnableRegistryView`).
- Guards updated for D1-LIFT: `gate2-run-driver` and `gate2-scheduling-enable` now require that `agentRunEntry.requestRun(` has no call site and that exactly one `requestRun(` call site exists in main, the proposal entry.
- Found and fixed along the way: a duplicate `let` in main.js and a wrong-scope declaration both compiled cleanly; added compile and scope guards.
- Known gap: a sensitive step is offered for approval even when its tool has no standing grant, then denied. Safe (nothing runs) but a poor experience; preflight the grant before the plan dialog.
- Tests: 2,261 pass on Linux (baseline 2,154). Not run in Electron, on a Mac or against a real model.

## Lane 68bc: M9 release readiness consolidated (30 Nov 2026)

- Added `docs/M9_RELEASE_CHECKLIST.md`: the consolidated owner-run release
  checklist (clean-clone acceptance, release-candidate tag, draft-gated
  stable build, packaged smoke run, publish decision), with the
  owner-gated decisions (signing, notarization, public distribution,
  tagged release candidate, physical smoke) and the release-notes honesty
  rules stated explicitly.
- Extended `tests/m9-release-readiness.test.js` with three pins: the
  checklist exists and stays owner-gated, package.json is the single
  version source that every release path derives from, and the tracked
  release surfaces (src/scripts/renderer/docs) carry no credential-shaped
  literals.
- Clean-clone acceptance verified on main at efee18e: fresh clone, 374
  packages installed, full suite 2142/2142, doc-reference and release
  checks green, no credential-shaped literals in the tree.

## lane68ba: M7 capture engine wiring (driver bridge, master gate, session controls)

- `src/capture-driver-adapter.js`: the bridge between the capture engine's synchronous driver contract and the real Electron screen source. One async `refresh()` populates the cache (descriptors plus frames, through `src/screen-capture.js`, whose sensitive-title and own-window rules stay in force); the engine reads synchronously from it. A failed refresh drops the whole cache, so nothing stale stays readable; a window that errored at capture surfaces its error verbatim.
- `src/capture-wiring.js`: the main-process service around the engine. The master switch (`screen_observation_enabled`) gates start and tick; stop stays available so a session can always be ended whatever the setting says. Settings are read fresh on every call, so a mode or consent change takes effect at the next start; the engine is rebuilt per start so the policy always matches the settings as they are right now. A driver that cannot refresh refuses the start: nothing begins blind. The tick loop is an injected 1 s timer; the engine's session decides when a tick is due, so the cadence floors stay with the policy.
- `src/main.js`: builds the wiring inside the agent stack (settings from the agent-state store, the real desktopCapturer source, and a frame handler with NO local vision route in this build: every captured frame is dropped immediately, reason `local_vision_unconfigured`, nothing stored, so the engine's zero-retention promise holds end to end). Registers the six session channels; `screen:status` (the manual-look surface) is untouched.
- `src/ipc-channels.js` + `src/preload.js`: the six new channels mirrored in both allowlists, in step per the ipc-sync rule: `screen:start`, `screen:stop`, `screen:pause`, `screen:resume`, `screen:grant`, `screen:session`.
- Consent model unchanged: start is only ever the policy's explicit `user_action` source, session mode still spends one grant per capture, background mode still needs its own consent plus a valid config (30 s floor, at least one exclusion) and is desktop-only. The master switch stays false by default, so nothing runs.
- 14 new tests: the wiring's fail-closed gates (master off, manual refusal, autostart refusal, grant flow, background consent/config, master-off mid-session, blind-start refusal, status shape, main.js wiring literals) and the driver bridge (cache mapping, verbatim errors, failed-refresh drop, constructor guard). Suite 2142/2142.

## lane68az: credential-vault biometric gate + model-context shield (interview Q4 follow-on)

- `src/credential-authorization.js` gains `setAuthorizationWithBiometric`: an explicit grant that additionally runs the platform biometric prompt where one exists, failing closed everywhere else. No prompter configured is `biometric_unavailable`, a refused prompt is `biometric_refused`, a crashed prompter is `biometric_failed`; in every refusal nothing is written and the vault's `readAuthorized` answer is untouched. Requests are validated BEFORE the prompt, so a malformed id or spec never reaches the user's finger.
- The module exports `shieldForSecrets()`, a context shield for anything headed toward model context: it redacts credential-bearing URL parameters and bearer tokens, counts what it removed, and never echoes the secret. Strings, arrays and objects pass through and are walked; other values are returned untouched.
- Spec validation is shared (`validateSpec`), so both the plain and biometric paths enforce the same session/period limits (1 minute to 30 days).
- 5 new tests in `tests/credential-authorization.test.js`: fail-closed without a prompter, refused/failed prompts write nothing, an approved prompt lands the same explicit grant, bad requests fail closed through the biometric path, and the shield redacts without echoing.

## lane68ay: sensitive-memory dashboard filter (interview Q3, 29 Nov 2026)

- Deeply personal (sensitive) entries are hidden from the memory dashboard by default, with one Settings toggle (memory_show_sensitive) to show them; a hidden-count line appears when entries are withheld, so nothing disappears silently. Storage untouched: sensitive entries stay session-only sidecar / marked bullets (display-control only).
- The desktop panel now reads the full item view (memory_items, ids + flags) with a legacy memory_list fallback; the web build hides the toggle where that channel is absent.
- Tests: new tests/memory-view-sensitive-filter.test.js (6), about-memory-reporting extended (panel ids), full suite 2123/2123 green; doc-reference-check + release-check pass.

## Lane 68ax (29 Nov 2026) - memory dashboard pause/clear controls (interview Q2)

- Added `shapePauseControl` to src/memory-view.js: shapes the pause record the session reports into one human line plus the single next action; a malformed or unreadable pause state still reads capture-on (fail-open per the memory-pause contract) but says it was unreadable instead of hiding it; reason/since clipped to the memory-pause bounds.
- Wired the controls into the About view's What-I-know card (renderer/about.js + index.html, mirrored in the web build): pause status line, one Pause/Resume toggle, one Clear-all button that asks before it deletes, refusals reported in place; the web build degrades to a status line instead of dead buttons (no pause/clear channels there).
- Red-first: tests/memory-view-pause-control.test.js (6 tests) written and failing before the shaper existed; tests/about-memory-reporting.test.js extended with the new element ids.

## 2026-11-29 - lane68aw: companion chat integration (text pipeline)

- **Scope:** the chat turn pipeline (src/companion-chat.js + tests), wiring
  the foundation cores together for one conversation turn: personality
  (context classification and tone directives out, never provider text),
  memory recall, and the privacy framework. Text-only by construction;
  voice stays an optional front-end owned by its own lane.
- **Memory in the turn:** recalled entries thread into the reply context,
  each flagged verified true/false so an ASSUMED entry can never be presented
  to the model layer as a confirmed fact (assumption prevention).
- **No execution here:** the pipeline never executes actions. proposeAction()
  routes through the privacy framework; a sensitive tool without per-call
  confirmation returns requiresApproval and the audit trail records the deny.
- **Tests:** tests/companion-chat.test.js (4 cases): tone/context directives
  with the no-forced-greeting gate, memory threading with verified flags,
  sensitive-tool approval gating, and the text-only path.

## 2026-11-29 - lane68av: companion orb wiring (Electron-side composition)

- **Scope:** the companion orb's desktop wiring (src/companion-orb.js + tests),
  composing the shell state machine, config, privacy framework and hotkey
  validation with the desktop through INJECTED adapters (BrowserWindow, Tray
  and globalShortcut stay thin call-throughs owned by their own lanes; no
  Electron import here).
- **Hotkey:** start() registers the configured accelerator (visibility.hotkeySummon,
  falling back to the safe default) through the shortcuts adapter only after
  src/hotkey.js validation; a hijacking combination (Shift alone, reserved
  keys) refuses before anything is registered, with the validator's own
  reason. stop() unregisters everything.
- **State to pixels:** every shell transition is forwarded to the window
  adapter (the NEW state), which renders the orb's visual for that state.
- **Tray from state:** rebuildTray() derives the menu from the CURRENT state:
  Show chat, Pause when active, Resume when paused, and Emergency stop wired
  to the privacy framework; handlers drive the shell through its legal edges
  only, so an illegal click is a no-op, never a forced transition.
- **Tests:** tests/companion-orb.test.js (4 cases): hotkey registration +
  state forwarding, invalid-hotkey refusal, tray-state mapping + handler
  behavior, stop teardown.

## 2026-11-29 - lane68ap: companion floating shell state machine

- **Scope:** the companion shell's state machine (src/companion-shell.js +
  tests), foundation item 2 of section 18 in Ninad's 29 Nov spec, as a pure
  core over an injected persistence store (the Electron window chrome,
  hotkeys, and tray keep their own wiring; this module governs STATES and
  persisted appearance).
- **The eight UI states of section 2** (idle, listening, thinking, speaking,
  working, paused, awaiting_approval, error) with a legal-edge table:
  illegal transitions are refused and the state holds; every accepted
  transition is announced to subscribers so the orb's visual follows the
  machine.
- **Approval gating lives in the machine:** an awaiting_approval shell holds
  the line until approved (working) or declined (idle); error recovers only
  to idle.
- **Appearance persistence:** position, size, opacity, always-on-top and
  theme persist through the injected store and restore on a fresh shell;
  before anything is stored it reads null, never invented defaults.
- **Tests:** tests/companion-shell.test.js (4 cases): the full state ring
  with announcements, illegal-transition refusal, the working/approval/
  pause/error branch, appearance round-trip.

## 2026-11-29 - lane68at: companion modular connector integration

- **Scope:** the companion's connector hub policy (src/companion-connectors.js
  + tests), foundation item 15 of section 18 in Ninad's 29 Nov spec, over
  injected connector clients (M8 connector-actions keeps its own lane; owner
  credentials stay in their vault, never here and never in model context).
- **Least privilege:** nothing is connected by default; every connector
  declares its scopes and operations outside them are refused
  (scope_exceeded).
- **Secure credentials:** a credential-requiring connector with no wired
  client refuses (credentials_unavailable) instead of fabricating success;
  the hub never touches credential values.
- **No false success:** a result is ok only when the client itself returns
  success; client refusals surface as client_refused and client errors
  propagate verbatim (client_error with detail), never swallowed into a fake
  yes.
- **Tests:** tests/companion-connectors.test.js (4 cases): default-off +
  unknown refusal, scope enforcement, credential gate + error propagation,
  success only from client success.

## 2026-11-29 - lane68ar: companion cross-device architecture

- **Scope:** the companion's cross-device pairing/continuity layer
  (src/companion-crossdevice.js + tests), foundation item 14 of section 18 in
  Ninad's 29 Nov spec (Mac first, then Android).
- **Pairing needs confirmation:** a device joins as pending_pair and syncs
  nothing until the primary device confirms it; unconfirmed devices are
  refused (not_paired).
- **Offline-first and encrypted by construction:** sync is an explicit
  handoff (the payload returns as a blob to carry; this module sends nothing
  anywhere), and nothing leaves unencrypted: without an encryptor, sync
  refuses (encryption_unavailable) rather than shipping plaintext. Shared
  continuity (tasks, memory refs, session) round-trips through sync/receive.
- **Revocation is immediate:** unpair removes the device at once; revoked
  devices can neither send (revoked) nor receive (no_paired_device).
- **Tests:** tests/companion-crossdevice.test.js (4 cases): pairing
  confirmation, encryption gate + continuity round-trip, immediate
  revocation, unknown-device receive refusal.

## 2026-11-29 - lane68as: companion multi-model routing

- **Scope:** the companion's multi-model intelligence routing
  (src/companion-model-router.js + tests), foundation item 13 of section 18
  in Ninad's 29 Nov spec, over an injected model registry (model-selection
  health probes keep their own lane).
- **Local first:** the smallest sufficient healthy local model wins; cloud is
  only ever considered when models.cloudFallback is configured, and a
  local-only failure refuses honestly (no_local_available) instead of
  silently reaching for the cloud.
- **Context-window awareness and health fallback:** oversized requests skip a
  model with the reason recorded; unhealthy models are skipped with the
  reason recorded; every decision carries considered[] so the chain is
  transparent.
- **Cost-conscious:** free tiers before paid; a paid model whose estimated
  request cost exceeds models.maxCostPerRequestUsd is refused
  (cost_cap_exceeded), never spent silently.
- **Manual override:** an owner-set override is respected while healthy and
  fitting; an unhealthy or overflowing override is reported honestly
  (override_unhealthy / override_context_overflow), never silently
  substituted.
- **Tests:** tests/companion-model-router.test.js (6 cases): local-first,
  context windows, health fallback chain, no-cloud-without-config,
  cost cap, manual override.

## 2026-11-29 - lane68aq: companion permission and privacy framework

- **Scope:** the companion's permission/privacy framework
  (src/companion-privacy.js + tests), foundation item 11 of section 18 in
  Ninad's 29 Nov spec, as a pure decision layer over tool authorization.
- **Least privilege:** no tool is enabled by default; an action naming a tool
  not explicitly authorized is refused (tool_not_authorized).
- **Sensitive actions always confirmed:** filesystem writes, deletions,
  network sends and root shell (default sensitive list, owner-extensible)
  answer confirmation_required even when the tool is authorized, and change
  nothing until confirmed: true arrives; per-call approval, never
  auto-approval.
- **Audit trail with export/delete:** every decision, granted or denied, is
  recorded with time, action, decision and reason; the user can export the
  whole trail and erase it.
- **Emergency stop:** one call pauses all authorization at once; refusals
  name it (emergency_stop) instead of failing silently.
- **Prompt-injection defense:** untrusted content that looks like instructions
  to the agent (ignore previous instructions, system prompt, you are now) is
  flagged instruction_like, never executed.
- **Tests:** tests/companion-privacy.test.js (5 cases): least privilege,
  confirmation + audit, export/erase, emergency stop, injection scanning.

## 2026-11-29 - lane68ao: companion screen-awareness architecture

- **Scope:** the companion's screen-awareness policy (src/companion-screen-policy.js
  + tests), foundation item 12 of section 18 in Ninad's 29 Nov spec, governing
  an injected capture engine (the M7 capture engine keeps its own lane).
- **Disabled by default; visible indicator:** the state machine starts at
  'disabled' and capture is refused (screen_disabled). Every capture marks
  indicatorRequired and status reports indicatorVisible, so the renderer
  cannot show captures without the indicator contract.
- **Immediate pause, terminal stop:** pause() blocks capture at once
  ('paused'), resume() restores, stop() is terminal until the owner
  re-enables. Exclusions guard sensitive applications: a capture naming an
  excluded app is refused (excluded) and never recorded.
- **No continuous screenshot storage:** the policy stores capture metadata
  only (never image bytes) and expires entries older than the retention
  window on demand against the injected clock.
- **Tests:** tests/companion-screen-policy.test.js (4 cases): disabled
  default, indicator + exclusion guard, pause/resume/stop, retention sweep.

## 2026-11-29 - lane68an: companion voice architecture integration

- **Scope:** the companion's voice contract layer (src/companion-voice.js +
  tests), foundation item 10 of section 18 in Ninad's 29 Nov spec, composing
  injected STT/TTS/wake engines (whisper, recorder and speech-output keep
  their own lanes; nothing is hardwired here).
- **Text always available:** the session always holds a text channel; voice is
  additive and off by default, and refusals name it (voice_disabled) without
  closing text.
- **No covert recording:** capture happens only on an explicit request (the
  mic button) or while push-to-talk is actively held; PTT configured but not
  held refuses (ptt_required), a non-PTT session without an explicit request
  refuses (not_listening), and isListening() is the visible indicator.
- **Interrupt and switching:** stopSpeaking() cancels playback mid-utterance
  through the engine's stop hook; transcribe/speak are both callable whenever
  voice is on.
- **Wake double gate:** the config flag AND a constructed engine from
  src/wake-word-engine.js; the bridge routes scored frames through the engine
  (cooldown and threshold intact) to the detection callback. Refuses cleanly
  at either gate (wake_disabled / wake_engine_missing).
- **Tests:** tests/companion-voice.test.js (4 cases): text-first defaults,
  engine wiring + interrupt, no-covert-recording + PTT, wake gates + bridge.

## 2026-11-29 - lane68am: companion context and device-awareness abstractions

- **Scope:** the companion's context/device-awareness abstractions
  (src/companion-context.js + tests), foundation item 6 of section 18 in
  Ninad's 29 Nov spec, over injected providers (device-access patterns own the
  real capability catalog; nothing is hardwired here).
- **Permission gating, fail-visible:** every area answers with
  { available, permission } — permission_off names its config flag, and an
  ENABLED area with a missing provider fails visibly (provider_missing), never
  with invented or silently empty data. Device awareness is the permitted
  default; app, screen, activity, and resources each gate on their own flag.
- **Exclusions:** sensitive apps/windows named in awareness.exclusions are
  filtered out of app/window context, case-insensitively, and the excluded
  names are reported (excluded[]) so the settings UI can show what was kept
  out.
- **Hardware-aware model class:** recommendModelClass maps machine size to a
  local-first class (<=8GB local-small, <=16GB local-medium); cloud is only
  ever allowed when awareness.cloudFallback is configured (new config key,
  default false — cloud fallback only when configured, per the spec).
- **Tests:** tests/companion-context.test.js (4 cases): default gating, provider
  fail-visible, case-insensitive exclusions, local-first recommendation.

## 2026-11-29 - lane68al: companion task-engine exposure (task cards)

- **Scope:** the companion's task-engine exposure (src/companion-task-cards.js
  + tests), foundation item 8 of section 18 in Ninad's 29 Nov spec. Every task
  exposes the section 11 card fields: goal, status, progress, current
  activity, model/agent, relevant files, start time, elapsed time (live for
  running tasks against the injected clock), errors, approval requirements,
  result.
- **Decision, never execution:** perform() returns what the orchestrator
  should do (next status, approval required) and NEVER mutates the task;
  destructive actions (stop/cancel/retry) on approval-gated tasks return
  approval_required and change nothing. Tracked statuses match section 2
  (running, paused, completed, failed, awaiting_approval, plus pending and
  cancelled). Resume after restart is checkpoint-gated: no checkpoint, no
  silent resume (no_safe_checkpoint).
- **Tests:** tests/companion-task-cards.test.js (4 cases): full card + live
  elapsed, per-status actions, approval gating, checkpoint-gated resume.

## 2026-11-29 - lane68ak: companion memory architecture (seven segments)

- **Scope:** the companion's memory architecture (src/companion-memory.js +
  tests), foundation item 7 of section 18 in Ninad's 29 Nov spec, over the
  spec's seven segments (profile, episodic, project, task, knowledge, device,
  decision).
- **Assumption prevention:** a record claiming confirmed status without a
  source AND at least 0.8 confidence is stored flagged 'assumed' instead;
  search results carry status, so a caller can never mistake an assumption
  for a confirmed fact.
- **The rest of section 4:** deduplication (same segment+key updates in
  place, original createdAt kept, revisions counted), source and confidence
  tracking, inspection, editing (append-only edit trail, prior content
  preserved), deletion, retention/expiration (entries older than the window
  purged on demand against the injected clock), project isolation (a project
  filter sees only its project plus shared null-project context), and
  user-controlled pause (writes refused while paused).
- **Tests:** tests/companion-memory.test.js (4 cases): segments + confirmed/
  assumed gate, dedupe, pause + search with project isolation and assumed
  flags, edit/delete/expire.

## 2026-11-29 - lane68aj: companion proactive notification framework

- **Scope:** the companion's proactive notification decision policy
  (src/companion-proactive.js + tests), foundation item 9 of section 18 in
  Ninad's 29 Nov spec. Section 6 rules as a pure policy: the ten spec
  categories carry individual on/off controls; default frequency is low with
  per-day total caps (silent 0 / low 3 / normal 8 / high 20) and per-category
  caps (0/2/4/8).
- **Decision order:** emergency stop and pause-all first (nothing gets
  through), then proactivity disabled, DND, quiet hours (overnight wrap
  handled: 22:00-09:00 suppresses 23:00 and 07:30, allows 14:00), category
  switch, then rate caps. Every suppression carries its reason so settings can
  explain itself.
- **Explain-why is required:** with explainWhy enabled (the default), a
  notification without an explanation is suppressed (no_explanation), never
  delivered mute; delivered notifications carry their explanation.
- **Tests:** tests/companion-proactive.test.js (4 cases): hard suppressors,
  quiet hours wrap + category controls, low-frequency caps, explain-why +
  silent frequency.

## 2026-11-29 - lane68ai: companion persistent state core (state machine + crash recovery)

- **Scope:** the companion's persistent state core (src/companion-state.js +
  tests), foundation item 5 of section 18 in Ninad's 29 Nov spec. The spec's
  eight UI states (idle, listening, thinking, speaking, working, paused,
  awaiting_approval, error) with an explicit legal-transition table; illegal
  transitions throw, nothing drifts.
- **Persistence and recovery:** snapshot()/restore() carry state, bounded
  history, and the working context as plain data with an injected store; a
  restored snapshot with the companion mid-approval stays held
  (isAwaitingApproval), never silently cleared. History is a bounded ring
  (default 200).
- **Resume:** "What was I doing?" recap reads the last working context back
  (title required, set during working, survives pause and restart), and
  restore validates version/state/history and refuses garbage.
- **Tests:** tests/companion-state.test.js (4 cases): transition legality +
  history, working-context recap through pause, snapshot/restore recovery with
  approval held, ring bound.

## 2026-11-29 - lane68ah: companion personality and behavior module

- **Scope:** the companion's pure personality/behavior policy
  (src/companion-personality.js + tests), foundation item 3 of section 18 in
  Ninad's 29 Nov spec. The spec's core traits are locked as data (genuine,
  consistent, adaptive, warm, intelligent, honest, humor when appropriate,
  respectful but not blindly agreeable, contextually aware, respectfully
  disagrees, not excessively flattering, no forced greetings or repetitive
  conversation); overrides are refused (personality_locked) because adaptive
  tone is the extension point, never a rewritten core.
- **Adaptive tone:** classifyContext sorts work/career, technical, everyday,
  and serious (high stakes outrank everything); toneFor returns per-context
  directives (professional/precise/relaxed-friendly/calm-direct; humor none in
  serious contexts; flattery none everywhere). greetingGate allows a greeting
  only into an empty session (no forced or repeated greetings). agreeJudgment
  follows evidence: concede when supported, pushback when contradicted, verify
  when unknown (never fake agreement).
- **Model independence:** the personality is policy data, not prompt text
  bound to a provider; isModelIndependent() asserts no model coupling, so the
  model layer can be swapped without touching it.
- **Tests:** tests/companion-personality.test.js (3 cases): locked core,
  context classification + adaptive tone, greeting gate + evidence-based
  agreement.

## 2026-11-29 - lane68ag: companion settings/configuration architecture

- **Scope:** the companion's pure settings/configuration core
  (src/companion-config.js + tests), the first foundation item in section 18
  of Ninad's 29 Nov product spec (docs/COMPANION_REQUIREMENTS.md). Encodes the
  spec's already-made decisions as defaults and validation rules: no forced
  name (identity.name null, user-defined and changeable in Settings), minimal
  orb appearance extensible to themes/mascots, floating + hotkey + tray,
  startup configurable, text always available with voice optional and off,
  wake word hard-gated (enabled:false default; the engine's provenance gate in
  src/wake-word-engine.js is independent, so a config flag alone can never
  wake it), proactivity low-frequency with quiet hours (22:00-09:00 default),
  DND, category-level controls over the spec's ten categories, and
  explain-why; device awareness on (permitted capabilities only), app/screen/
  activity awareness OFF by default with exclusions; the spec's seven memory
  segments with user-controlled pause; privacy (audit trail, visible
  indicators, least privilege); emergency stop and pause-all.
- **Refusal discipline:** unknown keys and bad values are REFUSED with a full
  error list (invalid_config), never silently dropped or coerced, so a
  mis-typed settings file fails loudly at load. Whole-value rules
  (quietHours HH:MM, categories, frequency enum, segments subset, exclusions)
  are checked before per-leaf recursion; nullable leaves (name, hotkey,
  retentionDays) accept null or their typed value. Config is deep-frozen and
  JSON round-trips through re-validation.
- **Tests:** tests/companion-config.test.js (4 cases): defaults encode the
  spec, deep merge preserves sibling defaults, unknown/bad keys refused, frozen
  + round-trip.

## 2026-11-29 - lane68ae: wake-word engine pure core (M6, gated, lane reopened by Ninad in chat)

- **Scope:** the M6 wake-word engine's pure decision core (src/wake-word-engine.js
  + tests). The engine is what the voice pipeline will hand scored frames to; it
  owns detection semantics, never audio. Pure: no fs, no network, no timers,
  no Electron.
- **Gate semantics kept intact:** the engine refuses to construct unless the
  owner explicitly enabled wake (wake_disabled by default) AND a model is
  configured (model_missing) AND that model carries verified provenance
  (provenance_unverified: verification memo under docs/, training audio
  documented fully synthetic, feature extractor documented Apache-2.0). This
  encodes the 24 Nov standing ruling: openWakeWord's pretrained models are
  CC BY-NC-SA (not shippable), the compliant route is our own model trained on
  fully synthetic speech over the Apache-2.0 shared feature extractor
  (docs/WAKE_TRAINING_VERIFICATION_MEMO.md, commit a48c091 residuals closed);
  Porcupine stays rejected (proprietary). Nothing here enables wake; the
  training pipeline and the settings wiring are separate lanes.
- **Engine semantics:** threshold decisions with a cooldown window
  (DEFAULT_COOLDOWN_FRAMES 40, about 1.25 s at the 16 kHz/512-hop frame rate)
  so one utterance fires at most one detection; scores below threshold never
  fire; the phrase is read from the configured model as owner-set data and the
  engine never picks, suggests, or asks for a phrase.
- **Tests:** tests/wake-word-engine.test.js (3 cases): refusal matrix
  (disabled / no model / unverified provenance), verified model detection with
  cooldown collapse, below-threshold silence + cooldown honored.

## 2026-11-29 - lane68ad: run-driver Stage B review + schedule_create enable completion

- **Stage B review (read end to end, gates reopened 29 Nov):** the approval
  mechanics chain is CLEAN under the concrete-defect bar - the policy engine's
  seven-step deny-by-default order (stop -> unknown -> forbidden -> bad args ->
  grant -> expiry -> per-call approval) is enforced with verify-never-consume
  at the door; the approval desk binds one action to a SHA-256 digest of the
  exact tool and args, one-time consume, 2-minute default TTL, secure-random
  ids with a fail-closed null when randomness is unavailable, non-plain args
  refused in both request and verify, and hydrate invalidates pending
  approvals so nothing survives a restart usable; the orchestrator pauses for
  approval before execution, re-verifies exact tool+args on resume, consumes
  the approval exactly once immediately before the step runs, sends a denied
  authorization to an audited abort, sends a retry on a consumed approval back
  to the approval pause instead of re-executing, and poisons itself on ANY
  audit append failure; the run driver stays the only main-side caller with a
  fire-and-forget Stage C approval hook that never changes a run outcome, and
  the runtime rebuilds a fresh stack on recovery. No red-first defect found in
  the read set this pass.
- **One concrete gap fixed (red-first proven):** the schedule_create
  definition was registered 26 Nov but the tool INSTANCE was never wired in
  main.js - the registered tool had no executor for a future plan-forming site
  to reach for, unlike the other four registered tools. main.js now
  instantiates `createSchedulingTool({ clock, book: stack.schedules, audit:
  stack.durableAudit })` right after the registration literal, exactly as the
  enable test's reference stack builds it. Nothing executes until the
  plan-forming site exists (requestRun still has no caller in this build);
  the sensitive class still demands a fresh one-time approval bound to the
  exact arguments per call, and the tool stays creation-only,
  reminder-scope-only, creation-only, with the durable audit entry after the
  create.
- **Tests:** tests/gate2-scheduling-enable.test.js extended red-first with
  three structural assertions (main instantiates the tool with the runtime
  schedule book and the durable audit writer); the gate passes 9/9. Full suite
  2042 pass / 0 fail; selftest PASS; doc-reference-check ok; release-check ok.

## 2026-11-29 - lane68ac: M7 capture engine orchestration core (gates reopened)

- **Change:** The engine that drives the M7 screen-observation stack now exists
  as pure code: `src/capture-engine.js` runs a screen-observation session
  (src/screen-observation.js) through the mode policy (src/screen-mode.js), so
  nothing it does can bypass either layer's pinned rules. It captures only
  through an injected driver (`listWindows() -> [{title, windowId}]`,
  `captureWindow(windowId) -> frame`); the real Electron window source is the
  device-validation lane's job, adapting src/screen-capture.js behind this same
  contract. Consent model, fail closed: an observation starts only through
  `policy.startObservation` whose only accepted source is an explicit user
  action (a refused start rolls the policy back, so it activates nothing);
  session mode additionally spends one `grantOnce()` per capture, so a visible
  session still asks before each look and grants never stack into multiple
  captures on one tick; background mode needs the policy's separate standing
  consent plus a valid `backgroundConfig` (30 s floor, at least one exclusion)
  before it starts and its ticks need no per-tick grant. Every lifecycle
  change, capture and capture failure writes a bounded audit entry (default
  1000, oldest dropped) and totals stay exact. Zero retention: a frame is
  dropped the moment its handler returns and the engine's snapshot exposes no
  window references and reports `framesRetained: 0` always. `LOCAL_ONLY` is
  re-exported from the observation contract.
- **Tests:** 8 new tests in tests/capture-engine.test.js (policy-refusal
  passthrough incl. no policy residue after a refused start, session/policy
  sync across pause/resume/stop, grant spending incl. no stacking, zero
  retention, driver-failure audit without session death, background standing
  consent, bounded audit ring under a 1200-tick hammer, constructor refusals).
  `capture-engine.js` added to the web bundle manifest as desktop-only with the
  screen-engine reason. Full suite 2042 pass / 0 fail; selftest PASS;
  doc-reference-check ok (36 files, 8 scripts, 5 workflows, web build ok);
  release-check ok.

## 2026-11-29 - lane68aa: workspace Settings view wired (gates reopened)

- **Change:** The workspace Settings view is wired. Ninad reopened the m84-closed
  modules on 29 Nov ("all gates are open"), so `settings.js` may now own the view.
  `workspace-views.js` gains a fail-closed `settings` schema (fields key, value,
  default, kind; kind is boolean | number | text derived from the normalized
  value's own type) and the pure `settingsRows(normalized, defaults)` projection:
  one row per DEFAULTS key, keys outside DEFAULTS never render, hostile or
  exotic-prototype sources yield [], non-plain values are skipped never stringified.
  The catalog flips `settings` to wired; `main.js` supplies the provider from
  `P.getSettings(db)` + `Settings.DEFAULTS`.
- **Tests:** 4 new tests in tests/workspace-settings-view.test.js (catalog wired,
  shape skip discipline, projection round-trip incl. empty user_name value, fail
  closed on hostile inputs). Three stale pins updated: the unwired-view UI test now
  exercises the honest path through a simulated version drift; 2 catalog/rows pins
  reflect the reopening. Full suite 2034 pass / 0 fail; selftest PASS; audits ok.

## 2026-11-29 - lane67cq: sync design, section 11 (batch 64, docs only)
  - **What:** docs/SYNC_DESIGN.md records the sync architecture for owner review before any code exists: syncable stores are exactly the ones with validated bounded export/hydrate contracts (About-me memory + pause state, sch-/rem-/ntf- records, workspace stores), credentials and the raw db image and sensitive session-only memory and conversation history and captures are NEVER syncable, the only transports are a user-chosen sync folder or an explicit export/import bundle (no network code in the product), conflicts resolve per record via updatedAt with explicit tombstones, the append-only audit chain merges only if it still verifies link by link, schema versions mirror the db.js gate (newer builds refuse), every bundle is sha256-manifested and hash-verified before parsing, and imports validate all stores before applying any.
  - **Boundaries:** docs only; no src change, no closed file touched, no transport implemented. Schedule-sync scope and the UI surface are recorded as open owner decisions, with settings.js untouched under the standing hard stop.

## 2026-11-29 - lane67cp: design-system unification, section 7 (batch 64)
  - **Finding (red-first proven):** renderer/styles.css was already almost fully token-driven (12 tokens, identical light/dark sets, all 64 var() references resolving), but one stale hardcoded colour survived outside the token blocks: `.update-bar` declared `border-bottom: 1px solid var(--line, #ddd)`. The `#ddd` fallback is dead text (both :root blocks define --line), but it is exactly the hardcoded-colour pattern the design system forbids, and nothing pinned the invariant.
  - **Fix:** the dead fallback is dropped (`var(--line)`), and a new static suite tests/design-tokens.test.js pins the stylesheet's three unification invariants forever: (1) every hex colour literal sits on a token-declaration line, so no rule, border or var() fallback can reintroduce a hardcoded colour; (2) the light and dark :root blocks define exactly the same token names, so a theme can never silently miss one; (3) every var(--name) reference resolves to a defined token, so a typo can never ship as an invisible unset style. Zero visual change: the removed fallback never applied because --line is defined in both themes.
  - **Tests:** new tests/design-tokens.test.js, 3 tests red-first (the hex invariant failed on the stale fallback before the fix, 2/3 pass). Full suite 2030 tests / 2030 pass / 0 fail under Node 22; SELFTEST PASS; doc references ok; release metadata ok; web build ok.

## 2026-11-29 - lane67cn: capture-simulator input bounds (batch 63)
  - **Defects (real, red-first proven):** src/capture-simulation.js validated event.ts with typeof only, so NaN and Infinity timestamps entered the retained audit window and silently corrupted the ordering its "oldest dropped" contract relies on; and source/kind labels were unbounded strings retained forever (up to auditCap entries), unlike every other bounded store in this codebase. The factory also still accepted a never-read autoResetConsent option: consent is strictly per-call, so auto-reset is inherent and the option promised behavior it never delivered.
  - **Fix:** event.ts must be a finite number (Number.isFinite); source and kind labels are bounded at 200 characters each (MAX_LABEL_CHARS), rejected with explicit length errors; the dead consent-reset option is removed from the accepted defaults. No decision rule changed: disabled-default refusal, sensitive-consent refusal, consent_reset, the audit window cap and the exact-forever totals are all pinned unchanged by the existing suites.
  - **Tests:** new tests/capture-simulation-bounds.test.js, 5 tests red-first (4 failed before the fix); combined capture-simulation suites 14/14. Full suite 2014 tests / 2008 pass / the 6 known env failures unchanged; SELFTEST PASS; doc references ok; release metadata ok.

## Lane 67co: generation interruption detection (2026-11-29)

- A local-model stream that ends without Ollama's terminal `{ done: true }` event is now a typed interruption (`stream_interrupted`, displayed as 'Response interrupted'), never a silent partial answer. The partial text rides `err.partial`; the consented cloud fallback still runs when armed.
- An active stream that stalls between chunks fails fast on a bounded idle timeout (`streamIdleTimeoutMs`, default 30 s, measured from the last chunk) as a typed `timeout` fault, instead of holding the ask open until the full chat bound. Time-to-first-chunk stays bounded by the overall chat timeout, so cold model loads are unaffected.
- `classifyFailure` now maps typed provider-layer reasons (frozen allowlist, detail forced null) through the fault vocabulary; no unknown code can ride in through `err.code`.
- Fixtures model the real terminal event; 6 new interruption tests in `tests/ai-stream-interruption.test.js`. Suite 2027/2027 under Node 22, audits and selftest pass.

## 2026-11-29 - lane67cm: agent panel acknowledge button's accessible name follows its state (batch 63)
  - **Defect (narrow, red-first proven):** in renderer/agent-panel.js the per-record acknowledge button carried aria-label "Acknowledge notification <id>" forever. After a successful acknowledgement the visible text became "acknowledged <id>" and the button was disabled, but the accessible name still announced the action the button can no longer perform and contradicted the visible state for screen-reader users.
  - **Fix:** on ack success the button's aria-label updates to "Notification <id> acknowledged". The documented optimistic-disable contract is untouched: the disabled state still reflects only the RESPONSE, never an optimistic local assumption; no new channel, textContent-only rendering unchanged.
  - **Tests:** red-first behavioral test appended to tests/agent-panel-a11y.test.js (bridge with one unread record, click, asserts the disabled state, text, and the updated accessible name); 4/4 in the file. Full suite 2009 tests / 2003 pass / the 6 known env failures unchanged; SELFTEST PASS; doc references ok; release metadata ok.

## 2026-11-29 - lane67cl: connector Retry-After honored on read-only retries (batch 63)
  - **Defect (real, narrow, red-first proven):** the bounded read-only retry loop in src/connector-actions.js slept a linear backoff (100ms x attempt) and never consulted the provider's Retry-After header, because requestOnce discarded response headers at the transport boundary (src/main.js resolved only status + body). A rate-limited provider answering 429 with `Retry-After: 1` was retried after 100ms, hammering the exact endpoint that asked us to wait.
  - **Fix:** connectorHttpsTransport now surfaces response headers (node lowercases names) to the action engine. requestOnce parses Retry-After (integer seconds only; the HTTP-date form is never guessed, it falls back to linear), and the retry loop honors it when it fits a 5s cap (MAX_RETRY_DELAY_MS): the wait is max(RetryAfter, linear floor), so a `Retry-After: 0` never becomes a zero-wait hammer. A server asking LONGER than the cap is respected by STOPPING the loop (one attempt, the 429/503 reported as-is), never by a shortened sleep. Write/send actions are still never retried; 401 refresh-and-retry is unchanged; transport_error keeps the linear backoff.
  - **Secrets discipline:** the parsed value is an internal decision only - headers and the parsed value never reach the audit trail (status and duration only) and `retryAfterMs` is deleted from the action result before the engine returns it.
  - **Tests:** new tests/connector-actions-retry-after.test.js, 8 behavioral tests (red-first: 3 failed before the fix), all green with the existing retry suite (12/12 combined). Full suite 2008 tests / 2002 pass / the 6 known env failures unchanged; SELFTEST PASS; doc references ok; release metadata ok.

## 2026-11-29 - lane67ck: tool-registry object-argument bounds (batch 64)

- **Defect (found red-first):** rule 3 of the typed tool registry says
  bounded sizes, but an `object`-typed argument field bounded only its own
  key count. The shared plain-data checker guarantees shape, never size, so
  a nested string of any length (or a nested array of any length) inside an
  object field passed `validateArgs` and would reach the tool
  implementation, while every other type bounds string content at
  LIMITS.maxString.
- **Fix:** a recursive bounds walker now covers every value reachable under
  an object field: any string at any depth is bounded at LIMITS.maxString,
  any array at LIMITS.maxArray, any nested object at LIMITS.maxObjectKeys -
  the same bounds their dedicated types enforce at the top level, no new
  constants invented. The error code names the field and the specific bound
  that fired (`object_value_too_large:<field>:<bound>`). The walker
  terminates because plainDataProblem has already refused circularity and
  over-deep data.
- **Tests:** `tests/tool-registry-object-bounds.test.js` (6 tests): nested
  long string refused, deeply nested long string refused, nested oversized
  array refused, nested oversized object refused, values exactly at every
  bound still validate, and a small well-formed object validates untouched.
- **Gates:** tool-registry family 11/11; policy-engine/approval-dialog/
  device-access/file-access focused ring 26/26; full suite 2000 tests, 1994
  pass, the same 6 known environment fails as every prior lane; SELFTEST
  PASS; doc references ok; release metadata ok.

## 2026-11-29 - lane67cj: persona memory-row robustness (batch 63)

- **Defect (found red-first):** `selectMemories`' defensive sensitive filter
  was `.filter((m) => !m.sensitive)`, which threw on a corrupt row (null,
  undefined, or a non-object entry) inside the filter itself. One bad store
  row therefore took down the whole prompt build, killing every chat turn
  with it: a fail-open path in the module whose contract is defensive
  robustness.
- **Fix:** the filter now skips non-object entries the same way it skips
  sensitive ones (`m && typeof m === 'object' && !m.sensitive`), so a
  corrupt row degrades to "row skipped" and the valid memories still reach
  the prompt.
- **Tests:** `tests/persona-memory-robustness.test.js` (2 tests): a
  memories array containing null, undefined, a number and a string still
  returns exactly the valid Preferences entry, and `buildPersona` completes
  with the valid Goals memory in the prompt.
- **Gates:** persona family focused 31/31; full suite 1994 tests, 1988
  pass, the same 6 known environment fails as every prior lane; SELFTEST
  PASS; doc references ok; release metadata ok.

## 2026-11-29 - lane67ci: connector calendar datetime gate (batch 62)

- **Defect (found red-first):** the `google-calendar` and `microsoft-calendar`
  `create_event` builds validated `start`/`end` with only
  `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/`, which accepts impossible datetimes
  (month 13, February 30, February 29 outside leap years, hour 24, minute 60,
  offset 25h). Those strings reached the provider's live API in a WRITE action,
  spending the action's single-use approval on a guaranteed API failure.
- **Fix:** a strict `validIsoDateTime` validator (real month lengths, leap
  years, hour/minute/second ranges, offset ranges) now gates both builds with
  the module's standard `param_invalid` refusal before any request is built.
  The dead `isoOrDaysAhead` helper (a loose validator with no call sites) is
  removed and replaced by it.
- **Tests:** `tests/connector-adapters-datetime.test.js` (2 tests, 16
  assertions): eight impossible datetimes refused on both adapters before any
  write request exists; seven plausible forms (plain, seconds, Z, fractional
  seconds, +05:30, -0800, leap-year February 29) still build.
- **Gates:** focused connector family 161/161; full suite 1992 tests, 1986
  pass, the same 6 known environment fails as every prior lane; SELFTEST
  PASS; doc references ok (35 files, 8 scripts, build config ok, 5
  workflows, web build ok); release metadata ok.

## 2026-11-29 - lane67ch: db.js store schema-version + integrity gate (batch 61)

- **Defect (found red-first):** `LocalDb.open()` had no store-level schema-version gate
  and no structural integrity check. A database written by a NEWER build opened in an
  older build ran its queries against an unknown schema (missing columns surface as
  runtime SQL errors; writes can corrupt), and a structurally corrupt image whose
  version-stamp row became unreadable (index/data mismatch hides the row) would have
  been treated as "legacy, no stamp" and silently restamped - i.e. corruption
  "repaired" instead of refused. Fail-closed contract mirrors agent-persistence:
  a newer version on disk is never read, downgraded or repaired by an older build.
- **Fix:** dedicated `app_meta` stamp table (deliberately separate from agent_schema:
  that table and its `version` key belong to the agent persistence layer, whose load()
  fails closed on any unknown key, so a second owner writing there would break the
  agent store on every open). On every load: `PRAGMA integrity_check` first - a
  structurally damaged image refuses with `store_integrity_failure` and is never
  stamped, opened or repaired; then a version gate: newer than the build refuses with
  `schema_from_newer_build`, a corrupt stamp refuses with `schema_corrupt_version`,
  a legacy store (clean integrity, no stamp) is stamped additively, and an older
  version runs registered additive migrations (`DB_MIGRATIONS` hook, empty today).
  Fresh databases are stamped in the constructor. Error text is a code only: no
  paths, no contents. `LocalDb.DB_SCHEMA_VERSION` (currently 1) travels with the
  class so tests and the bridge can read it without a second export surface.
- **Tests:** tests/db-schema-version.test.js, 5 tests, red-first (all red before the
  fix): newer version fails closed; corrupt stamp fails closed; legacy store stamped
  additively with data preserved; structurally corrupt bytes refuse with
  `store_integrity_failure`, never flushed; fresh store stamped at open. The corrupt-
  bytes case was originally exposed by tests/gate2-runtime.test.js (corrupt store must
  stay blocked with the file byte-for-byte untouched), which the unstamped repair
  would have silently turned into active mode.
- **Gates:** focused 5/5; db + persistence neighbors 65/65 (storage, db-persist-
  durability, chat-history-persist, stage-b-calendar-tool, gradebook, personal,
  gate2-runtime, gate2-persistence-hardening, db-open-fault-sims, gate2-persistence);
  full 1990/1984/6 (6 known env fails unchanged); SELFTEST PASS; web build ok;
  doc-reference-check ok; release-check ok.

## Lane 67cg (file-output root config: bare-root refusal): the least-privilege root can no longer be the filesystem root itself

- Gap found in src/file-output-config.js: set() validated only absolute-path shape, length and control characters, so a bare filesystem root ("/" or "//") or a bare Windows drive root ("C:\\", "C:/") was accepted. The file_write gate's containment is fullPath = root + '/' + name (the name regex forbids separators), so such a root designated the filesystem root itself as the writable folder: every allowed call would write directly at the system root, defeating the config's stated least-privilege intent. No test pinned either behaviour.
- The fix: set() now refuses bare roots with a distinct reason, bare_root_refused, via a shared BARE_ROOT pattern alongside ABSOLUTE_PATH; the store stays unset after the refusal. Real folder paths (including drive-letter paths like C:\Users\...) store exactly as before, and clearing/case rules are untouched.
- Red-first: both refusal tests in tests/file-output-config-bare-root.test.js failed first (all five bare roots stored cleanly); the real-folder pin passed before and after.
- Focused set 33/33 (6 new + 27 file-output neighbours: config base, gate2-file-output-gate). Full suite, benchmark selftest PASS, web build, doc-reference-check and release-check all green.

## Lane 67cf (connector-requests restore reason parity): a restored reason obeys the same rule the live API enforces

- Gap found in src/connector-requests.js: request() refuses a reason containing control characters (reason_invalid, c < 32 or 127), but restore() only checked the reason's length, so a hostile or damaged snapshot could restore a request whose reason carries control characters - a shape no live request() call can ever have produced, violating the module's own stated restore invariant ("always a shape the live API could have produced"). The Workspace panel would then display that reason.
- The fix: the control-character check is now a shared predicate used by both paths. restore() refuses such a record with bad_reason exactly like its other malformed-field refusals; request() behaviour and its reason codes are unchanged.
- Red-first: the restore guard in tests/connector-requests-restore-reason.test.js failed first (newline, tab, NUL and DEL reasons all restored cleanly); the live-API parity pin and the clean-reason lengths pin passed before and after.
- Focused set 18/18 (3 new + 15 connector-requests neighbours: base, restore-invariants, restore-resolvedAt). Full suite, benchmark selftest PASS, web build, doc-reference-check and release-check all green.

## Lane 67ce (companion-window-state faults): a work area missing or carrying non-finite x/y is skipped, never a NaN placement

- Gap found in src/companion-window-state.js: restoreBounds() validated only width/height on each work area. An entry missing x/y (or carrying a non-finite coordinate) passed the guard, poisoned intersectionArea() and centerDistance() with NaN, compared its area as 0, and could win the selection (first entry, or the area tie-break with a NaN distance), after which fitInto() returned a placement with x: NaN. A NaN placement is not the module's documented "any malformed input returns null and the caller keeps the default placement"; it is a corrupt restore that hands NaN to Electron setBounds.
- The fix: restoreBounds() now requires finite numeric x and y on each work area and skips the entry exactly like any other malformed entry; fitInto() hardens the same guard, so a bad work area can never produce a NaN placement at either gate. Well-formed restore behaviour is unchanged (same-display restore, nearest-display rescue, capture round-trip all pinned).
- Red-first: two new guards in tests/companion-window-state-faults.test.js failed first (a missing-x work area winning the selection and returning a NaN placement; a non-finite-coordinate-only display set returning NaN instead of null). Three unchanged-behaviour pins (Infinity-coordinate beside a valid display never wins; well-formed restore; captureBounds floors) passed before and after.
- Focused set 16/16 (8 companion-window-state + 8 faults). Full suite, benchmark selftest PASS, web build, doc-reference-check and release-check all green.

## Gate 2 lane 67cd (delivery-bridge queue unblock): a malformed record is skipped and counted, never a permanent drain stop

- Gap found in src/agent-delivery.js: the drain stopped at the first failure of ANY kind, including record_invalid, and drains are oldest-first, so one malformed record at the queue head was re-refused by every later drain forever. Every record behind it starved, contradicting the module's own documented promise that records after a failure are "picked up by a later drain" - the promise is only true when the failure is transient, but the code treated a permanent record-local fault the same as a broken sink.
- The fix: a malformed record is still refused unread exactly as before (never reaches the sink, the desk is never mutated, nothing is delivered), but it is now SKIPPED and counted in a new refusedInvalid result field instead of stopping the drain, so the records behind it deliver. Transient failures (sink throw, sink refusal, invalid verdict, failed acknowledgment) still stop the drain at the first one, unchanged.
- Red-first: four new guards in tests/agent-delivery-queue-unblock.test.js failed first (refused head record blocking the record behind it; multiple poison records starving the queue; skipped-record re-offer behavior; sink-never-called pin). The two transient-stop pins (sink error, sink refusal still stop at the first failure) passed before and after. The old record_invalid pin in tests/gate2-delivery.test.js was updated to the new shape (stopped null, refusedInvalid 1), preserving its real guarantees: sink never called, nothing acked, nothing delivered.
- Focused set 22/22 (16 gate2-delivery + 6 queue-unblock). Full suite 1974 tests, 1968 pass, 6 fail = the known environment set (build-dist-release-coherence, fixture PDF parse, ingestSyllabus, bogus platform flag, publish config, updater). Benchmark selftest PASS; web build clean; doc-reference-check ok; release-check ok.

## M6 lane 67cc (memory-view search parity): malformed search results are skipped and counted, never rendered; the header quotes only validated accounting

- Gap found in src/memory-view.js: shapeSearch() rendered search rows in the same human-readable panel shapeItems() serves, but its result filter only checked `typeof r.text === 'string'`, so a result missing its id or section rendered literal "undefined [undefined] text" garbage in the panel - violating the module's own rule for rows ("malformed rows are skipped and counted, never rendered", stated for items). shapeSearch also kept no skipped count (shapeItems does), and the header quoted accounting fields it never validated: a response missing task/budget/candidates produced "task budget: undefined keeps undefined", and missing sensitive counts silently fell to the consent line "no sensitive entries" - a lie when the service simply never reported them. No test covered any of the three paths.
- The fix: shapeSearch() validates its inputs first (task is a non-empty string; budget, candidates, sensitiveTotal, sensitiveIncluded are finite non-negative numbers; otherwise the established { ok: false, error: 'unavailable' } refusal), requires id, section and text strings on every result row like shapeItems does, and returns a skipped count alongside hidden. The happy-path header, lines and consent language are unchanged.
- Red-first: the four new guards in tests/memory-view-search-parity.test.js failed first (undefined rendered in lines; unvalidated headers quoted undefined or lied about sensitive counts; no skipped count); after the fix the focused set is 5/5 (four guards plus the exact-contract pin). Neighbours 23/23 (memory-view, memory-panel-errors, memory-panel-guard). Full suite 1968 tests, 1962 pass, 6 fail = the known environment set (build-dist-release-coherence, fixture PDF parse, ingestSyllabus, bogus platform flag, publish config, updater). Benchmark selftest PASS; web build clean (40 files); doc-reference-check ok; release-check ok.

## M6 lane 67cb (task-router local chat capability parity): an installed local model explicitly lacking chat is skipped, never silently routed for chat

- Gap found in src/task-router.js: the local route honored an explicit negative for vision ("a text model never answers a screenshot question": v === false skips, unknown refuses vision_unverified) and the cloud route verifies the cloud model's chat capability (unknown refuses, unsuitable refuses), but the local chat path never consulted the chat capability at all, so an installed model whose capability map explicitly lacks chat (an embedding or otherwise non-chat model the user configured) was routed for chat on a silent guess, contradicting the module's own header policy "never guesses, never infers". No test covered an explicit non-chat local candidate.
- The fix: the local route's non-local-only branch now checks hasCapability(capabilities, candidate, 'chat') and skips an explicitly negative candidate the same way the vision branch does, falling through to the next candidate and the existing refusal path. Unknown capability stays permissive on the local path (Ollama does not report capabilities by default; documented in the comment); the cloud route's stricter verify-true rule is unchanged, and no new failure vocabulary is invented.
- Red-first: the two new guards in tests/task-router-local-capability.test.js failed first (an installed llama3.2:latest with ['vision'] routed ok:true for chat; a requested qwen2.5:7b with ['vision'] was routed as requested_model instead of falling through); after the fix the focused set is 4/4 (the two skips plus two pins: unknown capability still routes, explicit chat routes). Neighbours 55/55 (task-router 14, task-router-privacy-totality, provider-registry, provider-faults, provider-faults-totality). Full suite 1963 tests, 1957 pass, 6 fail = the known environment set (build-dist-release-coherence, fixture PDF parse, ingestSyllabus, bogus platform flag, publish config, updater). Benchmark selftest PASS; web build clean (40 files); doc-reference-check ok; release-check ok.

## Gate 2 lane 67bz (display-delivery orphan GC store faults): a drop fault is a failure, not a fallback

- Gap found in src/agent-display-delivery.js: deliver() wraps append (a throw or a lying verdict stops the pass with store_error, leaving the desk untouched) and wraps readDesk (source_error), but called store.drop() bare in the orphan garbage-collection loop. Two uncovered fault paths followed: a throwing drop escaped deliver() entirely as an uncaught exception instead of a stable refusal record, and an unrecognized drop verdict (undefined, or ok !== true) was silently ignored while the pass still returned ok:true with droppedOrphans 0 and no report of the stuck orphan, contradicting the module's own contract ("Store faults are failures, not fallbacks"; orphan drops are "explicit and reported, never silent"). tests/gate2-display-delivery.test.js covered the throwing/lying append, the closed store and the orphan happy path; no test covered a drop fault.
- The fix: the GC loop wraps the drop call and verdict-checks it like append: a throw or an unrecognized verdict stops the pass with { ok: false, reason: 'store_error', delivered: 0, duplicates: 0, refused, droppedOrphans }, leaving the desk untouched. No new failure vocabulary (store_error is the established sink-fault reason); the happy path and all existing reports are unchanged.
- Red-first: the two new guards in tests/display-delivery-drop-fault.test.js failed first (one threw, one reported ok:true with a silently stuck orphan); after the fix the focused set is 20/20 (drop-fault plus the full gate2-display-delivery suite). Full suite 1959/1959; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.
## M6 lane 67ca (schedule book binding totality): hydrate() and exportAll() no longer reach through `this`, so a detached/destructured/aliased call keeps the book's contracts instead of throwing a TypeError: hydrate keeps the fail-closed { ok: false } refusal (and 'not_array' for a non-list) and exportAll keeps returning the sorted, already-copied export. The validation body lives in a local validateRecords() and the sorted copy in listRecords(); validate()/list() delegate, behavior otherwise identical (renumbered from 67bz on rename: the parallel display-delivery orphan GC lane, src/display-delivery.js, commit 937f91f, landed first under that number; same class as lanes 67bx/67by on notifications and reminders; red-first tests/agent-scheduler-binding.test.js)

## Gate 2 lane 67bx (policy-engine authorizability parity): every entry point refuses or skips a grant authorize() can never accept

- Gap found in src/policy-engine.js: authorize() carries the belt-and-braces critical-name check (a name matching the critical namespaces whose registry entry is neither sensitive nor critical is denied critical_name_misclassified "even if a registry without the registration-time check produced it"), and grantTool() refuses forbidden-capability tools, but the other two entry points created grant records authorize() can never accept. grantTool() accepted a critical-name-misclassified tool, and hydrateGrants() restored both a forbidden-capability row (its only capability requirement was matching the registry's, and 'forbidden' is a real registry capability) and a critical-name-misclassified row. By the engine's own Batch 64 rationale, "a grant record that can never authorize is state noise in the security door", so a grant for a tool authorize() denies unconditionally is exactly that noise; a tampered or registry-defect persisted row could carry it across a restart. No test covered any of the three paths (hydrateGrants is exercised only for expiry hardening and calendar-tool skips).
- The fix: grantTool() now applies the same belt-and-braces check and refuses a misclassified critical-named tool with the reason authorize() already uses, critical_name_misclassified (no new failure vocabulary); hydrateGrants() skips forbidden-capability rows and critical-name-misclassified rows like every other invalid row (counted in skipped, so the one bounded grant.hydrate_skipped audit entry still covers them). authorize()'s behavior is unchanged.
- Red-first: the three new guards in tests/policy-engine-grant-authorizability-parity.test.js failed first (grant ok:true for a misclassified payments.* tool; hydrate restored:1 for a forbidden row and a misclassified row); after the fix the focused set is 26/26 (parity, expiry hardening, stage-b calendar tool, gate2 runtime). Full suite 1949/1949 (was 1946); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## M6 lane 67by (reminders book binding totality): detached book methods no longer escape the fail-closed contract with a TypeError

- Gap found in src/agent-reminders.js: hydrate() reached back through `this` (`const v = this.validate(records)`), the same binding-totality hole the notifications desk lane closed (entry below, main b574840) (src/agent-notifications.js, main b574840). A destructured, aliased, or callback-passed hydrate call threw a raw TypeError ("Cannot read properties of undefined (reading 'validate')") instead of the book's typed { ok: false } refusal, breaking the module's own fail-closed contract. Product callers today invoke the book as a method, but the contract is what the persistence and delivery wiring build on.
- The fix: the validation body moved into a local function validateRecords(records) inside createReminderBook; validate() delegates to it and hydrate() calls it directly, so neither depends on `this`. Behavior is otherwise identical (same refusals, same book semantics, same maxSeq hydration, past-dueAt restore rule unchanged).
- Red-first: the new tests/agent-reminders-binding.test.js pins the binding-totality contract (detached hydrate succeeds and restores 2 records, detached hydrate still refuses invalid records with { ok: false, reason: 'invalid_record' } and mutates nothing, detached hydrate keeps maxSeq so the next create() continues the id sequence). It failed first (all 4 red with the TypeError) and passes after the fix. Focused: lane 4/4 plus neighbours (agent-reminders, gate2-harmless-tools, gate2-agent-safety) all green. Full suite 1947 tests, 1941 pass, 6 fail = the known environment set (build-dist-release-coherence, fixture PDF parse, ingestSyllabus, bogus platform flag, publish config, updater). Benchmark selftest PASS; web build clean (40 files); doc-reference-check ok; release-check ok.

## Gate 4 lane 67bw (file-access existence-probe failure observability): a failed probe no longer reports the write as attempted

- Gap found in src/agent-tool-file-access.js: when a write needs the existence probe (no existsHint given, decision refused as overwrite_requires_confirmation) and the probe itself fails, the rejection handler called osError(err, 'write', target, true), so the refusal reported performed:true for a write that never reached the io layer. Only the read-only stat failed, yet a sensitive-capability tool's result claimed the write was attempted, which would mislead the approval/audit trail about whether the disk was touched. The module's own comment says "The probe itself never writes anything"; real io failures in finish() keep performed:true correctly, and no test covered the probe-failure path (the executor tests covered the probe's happy path and the write-guard covered content_required propagation through it).
- The fix: the probe's rejection handler passes attempted=false, so performed stays false while the OS reason still surfaces verbatim (reason os_error, the probe's own code and message). No new failure vocabulary is invented: os_error already names an OS-level failure, and the performed flag now tells the truth about which operation reached io.
- Red-first: the new test in tests/file-access-executor.test.js failed first (performed was true after a probe whose exists rejects with EACCES); after the fix the focused file-access set is 30/30 (executor, policy, write-guard, doc). Full suite 1946/1946 (was 1945); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## M6 lane 67bx (notifications desk binding totality): detached desk methods no longer escape the fail-closed contract with a TypeError

- Gap found in src/agent-notifications.js: hydrate() reached back through `this` (`const v = this.validate(records)`), so the desk's only method that depended on the receiver threw a raw TypeError ("Cannot read properties of undefined (reading 'validate')") whenever it was called detached from the desk object - destructured (`const { hydrate } = desk;`), aliased, or passed as a callback. Every other path in the desk returns a typed { ok: false } refusal, so a detached hydrate call broke the module's own fail-closed contract. Product callers today invoke the desk as a method, but the contract itself is what the delivery bridge and future wiring build on.
- The fix: the validation body moved into a local function validateRecords(records) inside createNotificationDesk; validate() delegates to it and hydrate() calls it directly, so neither depends on `this`. Behavior is otherwise byte-identical (same refusals, same queue semantics, same maxSeq hydration).
- Renumbered from 67bw on integration: the parallel file-access lane (src/agent-tool-file-access.js, commit 60808a4) landed first under 67bw.
- Red-first: the new tests/agent-notifications-binding.test.js pins the binding-totality contract (detached hydrate succeeds and hydrates 2 records, detached hydrate still refuses invalid records with { ok: false, reason: 'invalid_record' } and mutates nothing, detached calls use copies not caller references). It failed first (all 4 red with the TypeError) and passes after the fix. Focused: lane 4/4 plus the notification neighbours 48/48 (agent-notifications, agent-notifications-clock, gate2-notification-ack, gate2-notifications-display, gate2-notifications-view). Full suite 1942 tests, 1936 pass, 6 fail = the known environment set (build-dist-release-coherence, fixture PDF parse, ingestSyllabus, bogus platform flag, publish config, updater). Benchmark selftest PASS; web build clean (40 files); doc-reference-check ok; release-check ok.

## M6 lane 67bv (digest SHA-256 padding exact per FIPS 180-4): digests at lengths 55, 119, 183 ... no longer disagree with every standard SHA-256

- Gap found in src/digest.js: sha256OfBytes computed the padded-message length as (((len + 9) >> 6) + 1) << 6, which adds a whole extra 64-byte block whenever (len + 9) is itself a multiple of 64 (input lengths 55, 119, 183, ...). The FIPS 180-4 length field then sits one block later than the standard requires, so the digest disagrees with every standard SHA-256 implementation for those inputs. The module header promises a "self-contained FIPS 180-4 SHA-256", and these digests feed the approval and audit modules, so any cross-check of a recorded digest against an external tool would fail for such arguments. Classic short vectors ('' and 'abc') never hit the edge, which is why the existing vectors passed.
- The fix: the padded total is the smallest multiple of 64 that is >= len + 9 (Math.ceil((len + 9) / 64) << 6), with the formula's history and the failure mode documented in a comment. Verified by sweep: sha256Hex now matches Node's crypto for every input length 0..300 (before the fix the mismatch set was exactly {55, 119, 183}).
- Red-first: the new tests/digest-sha256-padding.test.js pins self-contained FIPS vectors for '' , 'abc', and the two edge lengths 55 and 119 ('a' x 55 -> 9f4390f8...34318, 'a' x 119 -> 31eba51c...dcfb); it failed first (the 55 and 119 vectors mismatched) and passes after the fix. Focused digest set 6/6 (padding, array-prototype 67bq, device-access-approval-digest); full suite 1945/1945 (was 1944); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## M6 lane 67bu (speech output cancel totality): a synchronous engine.cancel throw no longer wedges the visible playback state

- Gap found in renderer/speech-output.js: start() guards its engine.speak call with try/catch (the 24 Nov reliability pin exists because an unguarded speak throw wedged the phase in 'speaking' forever), but stop() calls engine.cancel() unwrapped between flipping the phase to 'cancelled' and firing onSettled. An engine whose cancel throws synchronously would propagate a raw exception to the caller AND skip the settle, so the caller's visible playback state (which the module's own contract says resets "without polling") never resets: the identical wedge class, on the stop path, uncovered by tests (tests/speech-output-engine-throw.test.js covered only the speak throw; the stop test in tests/speech-output.test.js uses a working engine).
- The fix: stop() wraps engine.cancel() in try/catch. The machine's own decision stands (the phase is flipped to 'cancelled' BEFORE the engine call, deliberately, so late engine callbacks cannot resurrect it), onSettled still fires exactly once, and the raw engine failure is never propagated to the caller. No new failure vocabulary is invented: the module has no allowlisted code for a failed engine cancel, and the phase/state contract already describes the outcome truthfully.
- Red-first: the new test in tests/speech-output-engine-throw.test.js failed first (doesNotThrow assertion, raw engine.cancel throw propagating); after the fix the full speech-output pair is 19/19. Full suite 1944/1944 (was 1943); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## Build lane 67bp (web bundle plan coverage guard): every top-level src module is accounted for by the web/mobile bundle plan, or the build refuses

- Gap found in the bundle tooling: scripts/web-wrap.js wraps a hand-picked MODULES list (10 modules), scripts/build-web.sh copies a hand-written "already dual-mode" list (13 modules), and nothing tied either list to the actual src/ contents. A new dual-mode module landing in src/ was silently absent from web/: the web/mobile shell would break at runtime, or the omission would only be discovered by hand. A fresh count confirmed the drift was already real: of the 88 top-level src modules, only 23 were wrapped or copied; the other 65 (including several dual-mode modules such as audit.js, tool-registry.js, workspace-stores.js, agent-notifications-view.js and strict-record.js) were in neither list, with no record of whether each omission was a decision or an accident.
- The fix: scripts/web-bundle-manifest.json is now the single decision record. Each of the 88 top-level src modules is either wrapped, copied, or manifest-excluded with a one-line reason (main-process and native audio/wake modules, the screen-capture engine, the OS-backed vault, the memory store, the agent runtime/tool layer, desktop policy surfaces; dual-mode modules carry "not carried in the web bundle plan today; add deliberately if a web surface needs it"). The new guard test tests/web-bundle-coverage.test.js enforces full accounting with name-level checks only: it parses the wrapped and copied names out of the build scripts, enumerates src/*.js by name, and fails with the exact unaccounted list if any module is in none of the three sets. It also catches stale plan entries (a wrapped or copied or manifest-excluded name that no longer exists on disk) and manifest entries without a real reason. It never opens module bodies, so closed-checkpoint files are untouched (grades.js and chat-history.js sit in the wrapped/copied lists by name; agent-ics.js and emergency-stop.js appear in the manifest as name-only records with closed-file reasons).
- Red-first: the accounting test failed on the first run naming all 65 unaccounted modules; after the manifest landed, 3/3. Full suite 1933/1933 (was 1930); benchmark selftest PASS; web build clean (40 files, bundle content unchanged); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## M1 lane 67bo (task router privacy-mode totality): a present-but-unrecognized privacyMode refuses instead of arming the cloud route

- Gap found in src/task-router.js: routeTask documented privacyMode as 'standard' | 'local_only' and its comment calls the privacy mode "the hard block it is", but any PRESENT value that was neither string fell through the only check (privacyMode === 'local_only') as if it were 'standard', i.e. the cloud-ALLOWING mode. A corrupted settings value ('local-only', a typo, undefined coerced through a config layer) would silently arm the cloud route, the exact opposite of the module's own contract: "It never guesses, never infers." The AI engine (src/ai.js) passes privacyMode straight from settings, so corruption there lands here unvalidated. The ABSENT case is different and stays as documented: the destructuring default privacyMode = 'standard' is part of the contract, so only a present-but-unrecognized value is corruption.
- The fix: routeTask now checks the privacy mode right after the unknown-task check and refuses 'privacy_mode_invalid' when privacyMode is present and not exactly 'standard' or 'local_only', before any route decision. The refusal is total: it fires even when ollama is healthy and the local route would serve, because a caller passing an unrecognized mode is a caller error to name, not a detail to absorb.
- Red-first tests in the new tests/task-router-privacy-totality.test.js (4 tests): a foreign privacyMode string refuses with cloudUsed false; a near-miss spelling ('local-only') refuses even when ollama is healthy and local would serve; an absent privacyMode keeps the documented standard default (regression guard, so the fix does not break callers that omit the field); and the two real modes behave exactly as before ('local_only' still refuses 'privacy_local_only', 'standard' still routes to cloud with every gate open). First red run 2 pass/2 fail; after the fix 4/4. Focused run 18/18 with the existing task-router suite. Full suite 1926/1926 (was 1922); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## Gate 2 lane 67bm (tool definition structural allowlist): definitions must be plain data before any value is read

- Gap found in src/tool-registry.js: validateDefinition read def.capability and every schema spec directly, while define() stored freshly re-read fields and a JSON round-trip of def.schema (JSON.parse(JSON.stringify)). An accessor property was therefore read TWICE: a nondeterministic getter could pass validation as one value and be stored as another. The sharpest case is a critical-name tool (payments.refund): the critical-name guard checked capability against 'sensitive' on the validation read, but the stored definition carried the getter's SECOND value, so a tool validated as sensitive could be stored as read_only, defeating the guard the module exists to enforce. The same hole let a maxLength getter pass validation as 5 and be stored as 100000 past LIMITS.maxString, and a throwing getter made define() crash with a raw TypeError from JSON.stringify instead of a typed refusal. Symbol keys on the schema were skipped by Object.keys and silently dropped by the storage round-trip. Same validate-with-one-value/store-with-another class already closed on audit entries (67bk), workspace store rows (67bl) and already refused for tool ARGS via plainDataProblem.
- The fix reuses the house validator: validateDefinition now runs plainDataProblem(def) FIRST, before any value read, refusing symbol keys, accessor properties, non-enumerable keys, exotic prototypes, sparse arrays, circularity and non-finite numbers anywhere in the definition tree ('definition_not_plain_data:<problem>'). plainDataProblem checks descriptors at every level before it recurses, so getters are never invoked by validation; define()'s storage reads and the schema round-trip can only ever see the exact validated data.
- Red-first tests in the new tests/tool-registry-definition-structural.test.js (5 tests): the nondeterministic capability getter on a critical-name tool refused with a zero read-count assertion; a throwing schema getter refused with a typed error instead of a raw crash; the nondeterministic maxLength getter refused; a schema symbol key refused; and a plain-definition regression guard keeping define/get/validateArgs, freezing, duplicate refusal and the critical-name guard intact. First red run 1 pass/4 fail; after the fix 5/5. Focused run 24/24 with the three existing tool-registry suites. Full suite 1922/1922 (was 1917); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## Gate 8 lane 67bl (workspace store row structural allowlist): symbol, accessor and non-enumerable row keys are refused before any value is read

- Gap found in src/workspace-stores.js: add() judged a row on Object.keys() (own enumerable STRING keys only) but built the stored frozen row with Object.assign, which also copies enumerable symbol keys and reads accessor properties a second time. An enumerable symbol key rode into the stored row entirely outside the declared field allowlist, and an accessor property was read once during validation and again by Object.assign, so a nondeterministic getter could pass validation as a short string (<=200 chars) and be stored past the field cap. A non-enumerable key was skipped by Object.keys and silently dropped rather than refused. Same validate-with-one-value/store-with-another class already closed on the audit entry allowlist (lane 67bk) and refused by the ipc-contract request validator.
- The fix mirrors the house convention: structuralRowErrors runs FIRST in add(), before any value read, refusing rows carrying symbol keys ('row_symbol_key'), accessor properties ('row_accessor_property:<key>', descriptor check, getter never invoked) and non-enumerable keys ('row_non_enumerable:<key>') via Reflect.ownKeys plus Object.getOwnPropertyDescriptor. Non-plain objects were already refused by isPlainObject and stay so.
- Red-first tests in the new tests/workspace-stores-structural.test.js (5 tests): symbol key refused and never stored; the nondeterministic accessor refused with a zero read-count assertion proving the structural check precedes every value read; a non-enumerable key refused instead of silently skipped; a class-instance row stays refused (regression guard); and a plain-row guard keeping add/get/list/search, freezing and the enum contract intact (the test's first red run also caught and fixed a missing enum in the harness itself). First red run 3/5 fail; after the fix 5/5. Focused run 15/15 with the three existing store suites. Full suite 1917/1917 (was 1912); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.
## Lane 67bo (persona screen-derived budget): D3 forcing moves into the wired product selection layer

- Gap found in src/persona.js: decision D3 (docs/M4_MEMORY_DECISIONS.md, resolved 24 Nov 2026) says ANY screen-derived ask retrieves ZERO memory by default, whatever the task. The forcing lived only in memory-retrieval.js selectForTask, which no product code calls; the wired path persona.selectMemories looked only at the task budget, so a screen-derived ask routed through a nonzero-task path (task 'chat', budget 12) would have retrieved memory, with the contract resting entirely on the single caller (src/screen-service.js) remembering to hardcode task 'vision'. persona.js's own comment already claimed "Vision and any screen-derived ask retrieve ZERO memory by default" while the code enforced only the budget===0 half.
- The fix: selectMemories accepts derivedFrom and collapses the budget to the vision budget (0) BEFORE anything else runs when derivedFrom is 'screen', always-on included, mirroring selectForTask exactly; buildPersona passes derivedFrom through. Behaviour for every non-screen ask is byte-for-byte unchanged (derivedFrom defaults to null and only the value 'screen' forces).
- Red-first tests in the new tests/persona-screen-budget.test.js (4 tests): screen-derived chat/goal/default-task asks all retrieve zero memory at the product layer; a plain chat ask still selects (always-on preferences surface); buildPersona with derivedFrom screen carries no memory lines (goals, preferences, constraints, routines, facts) while the minimized cloud fallback stays intact and name-free; and a no-derivedFrom buildPersona regression guard keeping chat selection and cloud_personal behaviour unchanged. Note: the settings-sourced user name line is NOT memory and stays (matches the existing vision guardrail). First red run 2 pass/2 fail; after the fix 4/4. Focused neighbours (persona, memory-retrieval, personal) all green. Full suite 1909 tests, 1903 pass with the 6 known environment-dependent failures unchanged; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-guard 3/3.
- Renumbered twice on integration: the workspace-store structural allowlist lane landed first under 67bl (2114780) and the tool-definition structural allowlist lane first under 67bm (9276013), so this lane takes the next free number. Branch name keeps lane67bl-persona-screen-budget.

## Lane 67bj (memory file persist durability): the About me atomic swap is fsync-durable

- Renumbered from 67bi on integration: the M4 memory forget write-failure lane landed on main first under 67bi (68f188b), so this lane takes the next free number. Branch name keeps lane67bi-memory-persist-durability.
## Gate 2 lane 67bk (audit entry structural allowlist): accessor, symbol and non-plain keys are refused before any value is read

- Gap found in src/audit.js: sanitize() judged an entry and its detail on Object.keys() plus direct value reads, so an accessor property could pass validation with one value and be stored with another (the exact class ipc-contract.js refuses: a spread copy invokes enumerable getters and carries enumerable symbol keys, so validation must reject every one of them before any value is read or copied). A nondeterministic getter on entry.actor passed sanitize as 'agent' and was stored as 'user'; a detail getter returning 'short' on the sanitize read stored a 500-char value the allowlist promises never to store. Enumerable symbol keys also rode into the frozen stored entry and its exports outside the declared field allowlist, and a non-plain prototype (class instance) passed as an object.
- The fix mirrors the ipc-contract precedent: isPlainObject is required for the entry and its detail, and structuralKeyErrors refuses symbol keys ('symbol_key' / 'detail_symbol_key'), accessor properties ('accessor_property:<key>' / 'detail_accessor_property:<key>') and non-enumerable keys ('non_enumerable:<key>' / 'detail_non_enumerable:<key>') via Reflect.ownKeys plus descriptor checks. The structural pass SHORT-CIRCUITS before any value read, so a getter (even a throwing one) is never invoked by validation.
- Red-first tests in the new tests/audit-entry-hardening.test.js (6 tests): the detail getter refused with a zero read-count assertion proving the descriptor check precedes every value read; the nondeterministic entry.actor getter refused; entry and detail symbol keys refused; a non-enumerable key refused instead of silently skipped; a class-instance entry refused; and a plain-entry regression guard keeping append and verify intact. First red run 1 pass/5 fail; after the fix 6/6. Full suite 1908/1908 (was 1902); benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## Lane 67bi (memory file persist durability): the About me atomic swap is fsync-durable

- Gap found in src/memory.js: writeText published the user's "About me" markdown (their memory source of truth) through a temp-then-rename swap but wrote the temp with writeFileSync and renamed WITHOUT an fsync, the exact defect class lanes 67aq/67be/67bg fixed in the store, secure-store and connector vault. A power loss right after the rename could leave the "new" file with pages the OS never committed, silently replacing good memory with a truncated one.
- writeText now: writes the temp through open/write/fsync/close, fsyncs the temp BEFORE the rename (a failing fsync fails closed: the previous file byte-for-byte intact, no temp left behind, the error propagates unchanged), renames, then fsyncs the containing directory best-effort after the swap so the swap itself survives (refused on platforms without directory fsync). A failed write never leaves its temp behind. No format, bullet, section or sensitive-memory behavior changed.
- Red-first offline fault simulation in the new tests/memory-persist-durability.test.js (4 tests: file fsync ordered before the rename; a failing fsync refuses with the previous file intact and no temp lingering; a directory fsync follows the swap; a refused directory fsync still leaves the write successful). First red run 3 fail / 1 pre-fix-green guard before the fix. The memory-session failing-environment fake moved from writeFileSync to openSync (the 67be/67aq precedent, same intent). Focused 95/95 across the nine memory test files; full suite 1892/1898 with the 6 failures identical to the pre-existing environment-dependent set; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-guard 3/3.

## M4 lane 67bi (memory forget write-failure contract): a failed disk write in forget() returns a typed refusal, never a raw throw

- Gap found in src/memory-session.js: forget()'s non-sensitive path called memory.writeText() with no try/catch, while every sibling mutation (add, clearAll, edit) wraps the write and returns a typed { ok: false, error: 'write_failed' } refusal on a failed disk write. A write failure (EACCES, ENOSPC, permission change) escaped forget() as a raw exception across the mutation contract, reaching the memory panel's IPC wiring as an unhandled error instead of a typed refusal the UI can render.
- The write is now wrapped with the same failure contract as the siblings. State on refusal is consistent by construction: the file never changed (removeBullet works on in-memory text), and forget() mutates the view only through the post-write sync, so the bullet stays listed and a retry after the write recovers removes it once. No cache invalidation is needed here, unlike add()'s phantom-prevention path: the view never gained a removal before the write.
- Red-first test added to tests/memory-session.test.js: patches memory.writeText to throw EACCES, asserts the typed refusal, asserts the bullet stays in both view and file, restores the write and asserts one clean retry removes the real line. First red run 25 pass/1 fail (the raw throw); after the fix 26/26. Full suite 1902/1902 (was 1901); benchmark selftest PASS; web build clean (40 files); npm audit --audit-level=high clean.

## M5 lane 67bf (scheduler quiet-hours DST accuracy): the deferral target advances the calendar date, not 24 real hours

- Gap found in src/agent-scheduler.js: nextQuietEnd() anchored the quiet window's end at today's midnight and then advanced it by adding 24 * 60 * 60 * 1000 of REAL time. On a DST-transition night that is one wall-clock hour wrong. Spring forward (1 hour lost): a schedule deferred at Saturday 23:30 (quiet 22:00-08:00) resurfaces Sunday 09:00 instead of 08:00, delivering the reminder an hour late. Fall back (1 hour gained): the target lands Sunday 07:00, still INSIDE the quiet window, so the next tick re-defers and the book records a phantom deferral. The contract is a local wall-clock moment ("the next moment the quiet window ends"), so the arithmetic must advance the calendar date.
- Both +24h additions now construct the end from the same wall-clock fields with date + 1 (getFullYear/getMonth/getDate+1, 0, endMin), which the Date constructor normalizes correctly across month, year and DST boundaries. inQuiet, parseQuietHours and every other scheduler rule are unchanged.
- Red-first offline fault simulation in the new tests/scheduler-quiet-dst.test.js (5 tests), run in America/New_York with explicit UTC-offset asserts pinning both 2027 US transitions so the sim cannot pass vacuously in a fixed-offset environment: spring forward targets Sunday 08:00 wall clock (first red), fall back targets Sunday 08:00 wall clock (first red), a plain EST night is unchanged, an end-to-end book sim defers a due deadline across the spring-forward night and fires it on the first tick after 08:00, and a zone guard proves the transitions are really observed. First red run 2 pass/3 fail before the fix. Existing nextQuietEnd and deferral expectations (non-transition dates) are unchanged by the fix. Focused 47/47 across the scheduler and persistence test files; full suite 1895/1895; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities; doc-reference-check ok.

## Q4 lane 67be (credential vault hardening): the key file's atomic publish is fsync-durable

- Gap found in src/secure-store.js: saveKey published the encrypted Gemini key through a temp-then-rename swap (28 Nov atomic-write lane) but wrote the temp with writeFileSync and renamed WITHOUT an fsync, the exact defect class lane 67aq fixed in the store's saver. A power loss right after the rename could leave the key file holding ciphertext bytes the OS never committed: status() then reports configured=true for a key readKey can never decrypt, and the cloud fallback silently dies. The write's 0600 mode also applied only at creation, so a stale temp file surviving an earlier crash could publish the vault file with wider permissions.
- saveKey now: removes a stale temp first, writes through open/write/fsync/close with mode 0o600, fsyncs the temp BEFORE the rename (a failing fsync fails closed with the sanitized key_file_write_failed error, the previous key file byte-for-byte intact, no temp left behind), renames, then fsyncs the containing directory best-effort after the swap (refused on platforms without directory fsync; the swap itself stays atomic). readKey, normalizeKey and every fail-closed refusal path are unchanged.
- Red-first offline tests in the new tests/secure-store-durability.test.js (4 tests: file fsync ordered before the rename with the directory fsync after it; a failing fsync refuses with the previous key intact and no temp lingering; the published file keeps mode 0600 even when a stale wider-permission temp pre-exists; a refused directory fsync still leaves the save successful). First red run 1 pass/3 fail before the fix. The two existing secure-store test fakes were updated to the changed write call (open/write/fsync/close, the fd carrying the file path), the 67aq precedent, same intent: the atomic-write sim's disk-full now fires on writeSync and the 0600 assertion moved to the openSync mode. Focused 23/23 across the three secure-store test files; full suite 1890/1890; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities.

## Gate 4 lane 67bd (device access centre hardening): wildcard scopes are refused at grant time

- Gap found in src/device-access.js: the Device Access Centre's own contract (Ninad's 24 Nov requirement, restated in the module header) is "per-app grants with exact least-privilege scopes, no wildcards", but the grant path validated scope shape only as a non-empty capped string, so a wildcard scope ('*', 'files:*', 'mi*') passed grant(), was merged into the grant state and recorded in the audit trail. authorize() still refuses any ungranted scope (and '*' outright), so no authorization was reachable through a wildcard grant, but the policy core recorded and exposed grants its own contract forbids.
- The grant() scope loop now refuses any scope carrying a '*' with the typed reason wildcard_scope, before anything is stored or audited; a refused grant leaves a prior legitimate grant byte-identical and adds no audit entry. authorize() is unchanged (already fail-closed for '*' and for anything not exactly granted).
- Red-first offline tests in the new tests/device-access-wildcard.test.js (4 tests: the bare wildcard refused with nothing stored or audited; wildcard-shaped prefixes and suffixes refused; a prior legitimate grant untouched by a refused wildcard grant; authorize stays closed for '*' and 'downloads/*'). First red run 1 pass/3 fail on the grant side before the fix. Focused 18/18 across the device-access files; full suite 1886/1886; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67bc (release-readiness): repo script dependencies join the reference preflight

- Gap found in scripts/doc-reference-check.js: the preflight validates names and paths (docs 67au, package.json scripts 67ax, electron-builder config 67ay, CI workflows 67az, web build 67ba, web-wrap modules 67bb) but not what the repo's own scripts import. A scripts/*.js file that requires an npm package package.json never declares passes locally (where the package happens to be installed transitively) and fails CI's fresh install with nothing in the preflight to catch it first.
- checkScriptDeps now validates every scripts/*.js file's require() calls: non-builtin, non-relative package names (node: prefixes stripped for the builtin test) must be declared in package.json dependencies or devDependencies, with the message naming both script and package. Relative requires and Node builtins pass by design, and a repo without a scripts directory or package.json is skipped silently (the 67ax check covers package.json's absence). run() folds the problems into the same preflight result and its green line reports "script deps ok".
- Red-first offline tests in the new tests/script-dependency-guard.test.js (5 tests: an undeclared package and an undeclared scoped package both named with their script; builtins, node: prefixes, relative requires and declared dependencies all pass; a scripts-less repo passes; the repo's own scripts pin green). First red run 0 pass/5 fail before the implementation existed. Focused 5/5; full suite 1882/1882; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67bb (release-readiness): the web-wrap module list joins the reference preflight

- Gap found in scripts/doc-reference-check.js: the 67ba guard validates the paths scripts/build-web.sh itself copies or invokes, but scripts/web-wrap.js keeps its own hard-coded MODULES list (the pure-logic modules wrapped into web/core/) with a per-module require map, and three things can drift there with nothing in the preflight to catch them: a wrapped src file renamed or moved, a require key pointing at a module that is neither wrapped nor copied into web/core (the bundle then loses that global at runtime), and a module both wrapped and separately copied into web/core (the bundle would define the same surface twice).
- checkWebWrap now validates scripts/web-wrap.js against scripts/build-web.sh's web/core copy list: every wrapped src must exist, no wrapped src may also be separately copied into web/core, and every './name' require key must resolve to a module that is either wrapped or copied. Shim keys (anything not starting with './') are skipped by design, and a repo without the wrap script is skipped silently; the 67ba check already covers its invocation. run() folds the problems into the same preflight result under the web build umbrella.
- Red-first offline tests in the new tests/web-wrap-reference-guard.test.js (5 tests: a missing wrapped src, a dangling require key and a double-shipped module all named with their file; shim keys, copied-set membership and a script-less repo all pass; the repo's own web-wrap.js pins green). First red run 0 pass/5 fail before the implementation existed. Focused 5/5; full suite 1877/1877; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67ba (release-readiness): the web build script joins the reference preflight

- Gap found in scripts/doc-reference-check.js: the 67au guard covers the docs, 67ax the package.json script commands, 67ay the electron-builder config and 67az the CI workflows, but scripts/build-web.sh itself was unchecked. It hard-codes every renderer, src and prompts file the browser bundle is assembled from, and a renamed or moved file breaks `bash scripts/build-web.sh` (and the CI step that runs it) with nothing in the preflight to catch it first.
- checkBuildScript now validates scripts/build-web.sh with the same reference rules: every renderer/, src/, prompts/ or scripts/ path the script copies or invokes must exist, with backslash continuations joined first so multi-line copy lists read as one statement. Paths under web/ (build output) and node_modules/ (installed dependencies) are skipped by design, globs are skipped, and the message names whether the script copies or runs the missing file. A repo without the script is skipped silently; the 67ax package.json script-target check already covers its absence. run() folds the problems into the same preflight result and its green line reports "web build ok".
- Red-first offline tests in the new tests/build-web-reference-guard.test.js (4 tests: a copy of a missing renderer file and a node invocation of a missing script both named with the correct verb; globs, build-output paths, node_modules paths and existing files all pass; a script-less repo passes; the repo's own build-web.sh pins green). First red run 0 pass/4 fail before the implementation existed. Focused 4/4; full suite 1872/1872; benchmark selftest PASS; web build clean (40 files); npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67az (release-readiness): the CI workflow files join the reference preflight

- Gap found in scripts/doc-reference-check.js: the 67au guard covers the docs, the 67ax extension covers package.json's script commands, and the 67ay extension covers the electron-builder config, but the .github/workflows files themselves were unchecked. A workflow step that chains a script package.json never defines, or invokes a repo script that no longer exists, breaks CI on the next push with nothing in the preflight to catch it first.
- checkWorkflows now validates every .github/workflows/*.yml|*.yaml file with the same reference rules: `npm run <name>` must name a defined script (npm test/start stay builtins), and node/bash/python invocations of scripts/ or experiments/ paths must exist, with expressions (${{ ... }}) and globs skipped by design. run() folds the workflow problems into the same preflight result and its green line reports the workflow count.
- Red-first offline tests in the new tests/workflow-reference-guard.test.js (4 tests: an undefined chained script and a missing repo script both named with the file; builtins, defined scripts, existing files and expressions all pass; zero workflow files is not a problem; the repo's own five workflows pin green). First red run 0 pass/4 fail before the implementation existed. Focused 15/15 across all four guard files; full suite 1868/1868; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.


## M7 lane 67ay (release-readiness): electron-builder config file references are validated like the docs

- Gap found in scripts/doc-reference-check.js: the 67au guard covers the install- and release-facing docs and the 67ax extension covers package.json's script commands, but the electron-builder `build` section's own file references were unchecked. A platform icon path that no longer exists, a buildResources directory that was renamed, or a packaged-in plain file (PRIVACY_POLICY.md, TERMS.md, LICENSE, package.json) that was renamed breaks dist at packaging time with no document to blame, and nothing checks before the build runs.
- checkBuildConfig now validates the references the platform builds actually read: the icon of each of mac/linux/win, directories.buildResources, `files` entries that are plain relative paths (glob metacharacters like * and ! are skipped by design), and string/from entries of extraResources and extraFiles. run() folds these problems into the same preflight result and its green line now says "build config ok".
- Red-first offline tests in the new tests/electron-builder-config-references.test.js (4 tests: a missing platform icon names the platform and path; a missing packaged-in file names the entry; globs, existing files, no-icon configs and an absent build section all pass; the repo's own build config pins green). First red run 0 pass/4 fail before the implementation existed; three fixture gaps (files the fixtures themselves assumed) fixed, then 4/4. Focused 11/11 with the 67au and 67ax guards; full suite 1864/1864; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.


## M7 lane 67ax (release-readiness): package.json script targets are validated like the docs

- Gap found in scripts/doc-reference-check.js: the 67au guard validated the install- and release-facing DOCS (links, chained script names, repo script paths) but never package.json's own script commands, so a script whose command names a moved or deleted file, or one that chains another script package.json never defines, breaks the documented install path with no document to blame. `npm run test` silently fails the moment `test:benchmark` is renamed, and nothing checks.
- checkReferences now validates the scripts themselves: every node/bash/sh/python invocation inside a script command must name an existing file (shell globs like tests/*.test.js and tool flags like `electron .` are skipped by design), and every chained script name inside a script command must itself be defined. The green run() line now reports the script count alongside the file count.
- Red-first offline tests in the new tests/pkg-script-targets.test.js (4 tests: a missing script target names the script and file; a chained script name that is not defined names both; existing targets, glob paths, flag-only commands and npm-run chains pass; the repo's own package.json pins green). First red run 2 pass/2 fail. Focused 7/7 with the 67au guard; full suite 1860/1860; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.


## M7 lane 67ar (update feed build metadata): the version parser accepts what semver accepts, exactly as its own contract states

- Gap found in src/update-policy.js: parseVersion's own contract comment says it "must accept exactly what semver accepts", but it rejected semver-VALID build metadata ('1.2.3+build.1'). electron-updater validates feed versions with the semver package, which accepts build metadata, so a feed carrying 'x.y.z+build' parsed as null here: compareVersions returned null and the update was silently never offered (the fail-safe direction, but against the stated contract).
- parseVersion now accepts the '+build' suffix with semver's own identifier rules: non-empty alphanumerics/hyphen, leading zeros allowed (unlike numeric prerelease identifiers), empty identifiers and illegal characters rejected. Build metadata is validated and then ignored for precedence, exactly like the semver package: it is not kept on the parsed value, so compareVersions('1.2.3+build.1', '1.2.3') === 0 and a build-only difference is never an update, while '1.2.4+build.7' is correctly offered over '1.2.3'.
- The batch 58 rejection contract is untouched (leading zeros in core numbers, empty/leading-zero prerelease identifiers still null). One test-assertion refinement: the parser's standing input-trim contract means trailing whitespace around a valid version parses, mirroring how batch 58 treats '1.02.3 '.
- Red-first offline regression in the new tests/update-policy-build-metadata.test.js (4 tests: parse parity with build ids incl. leading zeros; precedence neutrality both directions; rejection of empty/illegal build metadata; batch 58 rejections untouched). First red run 1 pass/3 fail. Focused 20/20 across all update-policy test files; full suite 1849/1849; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67aq (store persist durability): the temp image is fsynced before the atomic rename

- Gap found in src/db.js fsSaver: the atomic swap wrote the temp image with writeFileSync and renamed it WITHOUT ever fsyncing, so a power loss right after the rename could leave the "new" store image with pages the OS never committed, silently replacing a good store with a truncated one. The local-first backup promise (interview Q23) depends on the swap being durable, not just atomic.
- fsSaver.save now writes the temp image through open/write-loop/fsync/close and commits it with fsyncSync BEFORE the rename. A failing fsync fails closed: persist_failed_write with a sanitized code only, the previous image byte-for-byte intact, the temp file cleaned up.
- After a successful rename the containing directory is fsynced best-effort so the swap itself survives a power loss; platforms that refuse fsync on a directory fd (Windows) swallow the attempt by design.
- 3 red-first offline fault sims in the new tests/db-persist-durability.test.js (fsync before first rename; failing fsync fails closed with the old image intact and no temp lingering; a directory fsync follows the swap, distinguished by fd type). One existing test updated for the changed write call: tests/gate2-saver-failsafe.test.js's ENOSPC sim now fires on writeSync, the call the saver actually makes, same intent (sanitized non-rename write failure, intact target, no temp leftover). Focused 4/4 + 3/3; full suite 1845/1845; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67ap (local model reliability): an out-of-contract model list degrades to ollama_down instead of throwing

- Gap found in src/model-selection.js: resolveModelSelection guarded list.models === null, but any other out-of-contract result (undefined from a broken loader, a non-array value) reached list.models.map and threw mid-resolution, killing the whole ask path instead of degrading.
- The documented listModels contract is an array, or null when Ollama is unreachable. resolveModelSelection now treats any non-array result as the same ollama_down shape, fail closed: ollama false, installed/caps null, both models at their defaults with resolved 'ollama_down', and a typed sanitized fault (malformed) unless the loader supplied its own, which is kept. The genuine null path is unchanged (its existing test still passes untouched).
- 1 red-first test added to tests/model-selection.test.js (undefined via the detailed loader, a string via the plain loader, and a detailed list carrying its own timeout fault). Focused 20/20; full suite 1842/1842; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67ao (offline fault vocabulary regression hardening): fault() can no longer carry an impossible HTTP status

- Gap found in the lane67ao candidate inspection of src/provider-faults.js: classifyFailure bounds its own status detail to real statuses (100-599 via statusDetail), but the direct fault({ code: 'http_error', detail }) path only checked the 3-digit shape, so an impossible or fabricated status ('999', '099', '000', 999, 99, 0, '600', '700') could ride into the Settings line as a detail despite the classifier never being able to produce one.
- src/provider-faults.js fault() now applies the same numeric bound the classifier enforces: the coerced detail must be an integer 100-599 or it drops to null (fail closed). Real statuses ('100', '404', '599', 404, 500) survive unchanged.
- Everything else is unchanged and re-verified: the strict errno allowlist for unreachable, the 32-char detail bound, the no-raw-content shape guard, and the 24 Nov/26 Nov/28 Nov hardening passes. 1 red-first test added to tests/provider-faults.test.js (8 impossible statuses drop, 5 real ones survive, describeFault can never emit an impossible status as a detail; first run failed on the assertion itself after fixing the test's own binding). Focused 25/25; full suite 1841/1841; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67an (Q25 diagnostics hardening): component values are internal identifiers, never free text

- Review follow-up on lane 67am (owner's diff review): detail.component previously accepted any string <= 40 chars, which could carry free text or PII under an "internal identifier" label.
- src/diagnostics.js now validates component against a safe identifier pattern: /^[A-Za-z0-9][A-Za-z0-9._:-]{0,39}$/ (starts with a letter or digit, then token characters only: letters, digits, dot, underscore, colon, hyphen). Spaces, email-like strings (@), URLs and paths (/), quotes, and any other content are refused with bad_event, fail closed.
- Everything else from 67am is unchanged and re-verified: DEFAULT OFF, no transport of any kind (source-scan test), disable deletes collected events, inspect-first export() stays a read-only payload with no wiring to any share action, buffer bounded, list() copies.
- 1 red-first test added to tests/diagnostics.test.js (9 rejected content-like components: 'user@example.com', 'http://x/y', 'two words', 'C:/Users/ninad', 'foo/bar.js', '../secrets', quoted strings; 6 accepted identifiers). Diagnostics stays disabled and unwired. Focused 9/9; full suite 1840/1840; benchmark selftest PASS; web build clean; npm audit --omit=dev 0 vulnerabilities.

## M7 lane 67am (interview Q25 diagnostics core): minimal privacy-preserving diagnostics, DEFAULT OFF, local-only by construction

- Q25 (docs/REQUIREMENTS_INTERVIEW_25Q.md, read-only): minimal technical metrics, local aggregation preferred, NO conversations/memories/credentials/screenshots/personal files in telemetry, configurable settings, disable anytime, inspect before export/share, no secret third-party telemetry.
- src/diagnostics.js is a pure policy core and the whole of the capability: created({now, maxEvents, enabled}) with enabled DEFAULTING FALSE. record() refuses with diagnostics_disabled while off; a disable deletes everything collected (setEnabled(false) returns the cleared count), so nothing is retained while disabled.
- Fail-closed typing: record() accepts only the kinds startup/crash/performance/error and a detail of only bounded internal keys (component string <= 40, finite ms number). No free text, no unknown fields: no field exists that could hold content, so Q25's exclusions hold by construction.
- Strictly local-only by construction: the module contains no transport of any kind (no net/http/https, no fetch, no writer injection) and exposes no send/upload surface; a test reads the source and asserts it. The only egress is export(), an inspect-first read-only payload.
- Bounded buffer (default 500, drop-oldest, injectable for tests); list() hands out copies; clear() deletes; state() reports {enabled, count}.
- No wiring this lane: the opt-in control needs a surface decision (the renderer settings view stays owner-closed), so the core ships first per the established pure-core-first pattern. 8 red-first tests in tests/diagnostics.test.js; full suite 1839/1839, benchmark selftest PASS, web build clean, npm audit --omit=dev 0 vulnerabilities.

## M8 lane 67al (memory dashboard edit, interview Q2): a remembered bullet can now be edited in place from the dashboard

- Q2 requires a dashboard with review/edit/delete/pause/clear. Review, delete, pause (67ak) and clear all existed; edit did not - no edit path existed anywhere in src or the renderer. Now: replaceBullet (src/memory.js, pure) swaps one bullet's line in place with the same bullet syntax and the same 200-char bound, refuses an empty new text, an unknown bullet, an unknown section and a duplicate target, and never reorders the file or rewrites it whole.
- memory-session edit() runs it through the same single-bullet write-through path (exactly one line changes; the canonical About-me file is never rewritten wholesale), fails closed on bad input, unknown ids and duplicates, and REFUSES sensitive entries (sidecar content or a marked bullet) with sensitive_edit_not_supported, so the sidecar's format is never touched and nothing sensitive is ever rewritten.
- Wiring: personal.memoryEdit (shape-checked), the memory:edit channel (ipc-channels/preload/main). Panel: the memory controls block gains an edit form (picker + textarea with the 200-char cap + Save/Cancel, all with accessible names). Rows without a sensitivity flag are still offered and the session's refusal surfaces verbatim; rows with a sensitive flag are not offered, with an honest 'N sensitive entries are not editable by design' line; no memoryEdit channel means no edit controls; cancel never sends.
- Red-first tests: tests/memory.test.js +2 (replaceBullet in place preserving order, duplicate/empty/unknown refusals), tests/memory-session.test.js +3 (edit in place through the file, fail-closed refusals that never touch the file, sensitive refuse leaving the sidecar and file untouched), tests/workspace-ui.test.js +5 (exact-spec save + announced outcome, cancel never sends, no-channel degrade, refusal surfaced verbatim, sensitive rows excluded with the honest line). Full suite 1831/1831, benchmark selftest PASS, npm audit --omit=dev 0 vulnerabilities, web build clean.

## M4/M5 lane 67aj (connector restore atomicity): restoring the connector registry is now all-or-nothing

- Restore previously wrote state piecemeal, so a failure mid-restore could leave the registry half-restored (part of a prior state with part of the current one). restore() now stages the full restored registry first and swaps only when every part (catalog state, per-connector enabled/authorized bits, saved connection payloads) validates, returning an explicit error and leaving the previous registry intact on any validation failure. Red-first tests in tests/connectors-catalog.test.js (7) cover all-or-nothing on mid-restore failure, invalid payloads rejected without clobbering the live registry, and the no-op case staying a no-op.
- Integrated 29 Nov 2026 after lane 67ak (the numbering collision in the two lanes' notes is resolved in 67ak's changelog entry).

## M8 lane 67ak (memory dashboard pause/clear, interview Q2): memory capture can be paused and the whole memory cleared from the dashboard

- The 25-question interview (Q2, now the authoritative spec in docs/REQUIREMENTS_INTERVIEW_25Q.md) requires a memory dashboard with pausing and clearing. Neither existed: automatic capture had no off switch and clearing meant deleting bullets one by one.
- New pure module src/memory-pause.js (UMD): the pause-state contract. Absence of state is the pre-lane default (capture on, no error); a malformed record fails closed to capture-on with an explicit error the wiring surfaces, so a corrupt file can never silently pin the pause and never silently hides it either. A resume clears reason and since; a pause keeps a bounded reason (<= 200 chars).
- src/memory-session.js: the pause state lives in <about-me>.pause.json, CONTROL STATE beside the canonical file, never memory content and never a sensitive-storage format. pause()/resume()/pausedState() survive a session restart; automatic capture is gated where the suggestions flow (the suggest path refuses with memory_paused while paused; user-commanded add/decide/forget stay open). clearAll() removes EVERY bullet through the existing single-bullet write-through path (the file is never rewritten whole), clears an orphaned mark exactly as forget does, and removes session-only sidecar entries through the sidecar's public forget only; it returns the count removed and stops honestly mid-way on a refusal.
- Wiring: personal.js gains memoryPaused/setMemoryPaused/clearMemory; main.js gates the suggest handler and adds memory:paused / memory:pause / memory:clear (ipc-channels.js + preload.js three-way sync). Panel: the memory view renders the capture state line plus Pause/Resume and a two-step-confirm Clear (first click arms with an explicit 'cannot be undone' line, second clears); optional bridge methods degrade honestly when the channels are absent; aria-labels and a responsive wrap (.ws-mem-controls). The outcome is announced after the re-render so the refresh's own status line cannot overwrite it.
- Red-first tests: tests/memory-pause.test.js (4: round-trip, absent-state default, malformed fail-closed, bounds), tests/memory-session.test.js +2 (pause survives a restart with a non-string reason coerced, never a crash; clearAll removes file bullets, marked file bullets and session-only entries with the sidecar left empty), tests/workspace-ui.test.js +3 (pause/resume send the exact spec and announce the outcome, clear is a two-step confirm reporting the count, no channels means honest degrade with no controls). Full suite 1812/1812, benchmark selftest clean, npm audit --omit=dev 0 vulnerabilities, web build clean.
- Lane numbering note: this lane's notes were drafted as 67aj before the connector restore-atomicity lane (lane67aj-connector-restore-atomicity, another session) claimed that number; shipped as 67ak to keep the two lanes' records separate.

## M8 lane 67ai (credential authorize/re-lock panel controls, interview Q4): the grant surfaces Ninad asked for now exist where the credentials live

- Lane 67ah shipped the authorization periods (session grant, bounded trusted period, tombstone re-lock) and named the panel controls as the follow-up slice. This lane completes the surface: a connected connector with a stored credential now carries a grant picker (Session: until I re-lock, or trusted 1 hour / 1 day / 7 days / 30 days) plus an immediate Re-lock button, wired to the new workspace:connectorCredentialAuthorize and workspace:connectorCredentialRelock channels.
- Fail-closed and honest: refusals surface verbatim (authorize refused: <reason> / re-lock refused: <reason>); a build without the channels renders neither control (same optional-bridge-method pattern as the update-key and index-search slices); no secret value ever reaches the renderer, ids and grant specs only. A session grant announces it holds until re-lock; a trusted period announces it expires automatically.
- Keyboard and a11y: the picker and both buttons carry aria-labels, native focus order, and the row wraps responsively (styles.css .ws-cred-auth, flex-wrap).
- Red-first tests/workspace-ui.test.js +3: the chosen grant reaches the channel with the exact spec ({ kind: 'period', durationMs: 3600000 } for 1h, { kind: 'session' } with no expiry for session), the re-lock outcome and verbatim refusal are announced, and a build without the channels renders no controls. Full suite 1803/1803, benchmark selftest clean, npm audit --omit=dev 0 vulnerabilities, web build clean.

## M8 lane 67ah (credential vault authorization periods, interview Q4): a stored credential may now be read only while its grant says so

- The 25-question interview (Q4, now the authoritative spec in docs/REQUIREMENTS_INTERVIEW_25Q.md) requires configurable authorization periods, automatic expiry, and immediate re-lock. The credential store had none of it: any stored secret was readable forever until manually removed.
- New pure module src/credential-authorization.js (UMD): one sidecar record per connector id (beside the vault) answers readAuthorized(). A session grant holds until an explicit re-lock; a trusted period (bounded 1 minute to 30 days, bad_duration outside) expires automatically. Re-lock writes a tombstone record, NOT a deletion, so the authorized-by-default absence of a record can never be mistaken for a grant the user explicitly revoked. No record = the pre-lane default (authorized), so every credential saved before this lane keeps working; a malformed record fails closed with authorization_invalid. No secret value ever passes through this layer: ids and timestamps only. The OS-backed secret storage (connector-credential-store.js) is untouched.
- Wiring (main.js): credentialReader now consults the layer and fails closed on an expired or re-locked grant, so a connector action reports a missing credential instead of using a grant the user let lapse. New IPC channels workspace:connectorCredentialAuthorize and workspace:connectorCredentialRelock (ipc-channels.js + preload.js three-way sync), gated on the connector existing in the catalog; credential removal clears the record. Panel controls for authorize/re-lock are the named follow-up slice.
- Red-first tests/credential-authorization.test.js, 5 tests: period expiry, session + immediate re-lock with the tombstone contract (red first: a deletion-based re-lock wrongly fell back to authorized-by-default), bad requests and impossible periods, authorized-by-default + malformed fail-closed, clear-on-remove. Full suite 1800/1800, benchmark selftest clean.

## M8 lane 67ag (index-view provider wiring + panel slice): the ranked index is now a wired workspace view with ranked search

- Lane 67ae shipped the pure ranked index (workspace-index.js) but left the 'index' category not-wired ("provider wiring is the follow-up slice"). Lane 67ag completes the surface: the index view is wired, its provider is memory-backed, and the panel gains a ranked search box.
- New pure module src/workspace-index-source.js (UMD, same pattern as the index/rows modules): buildIndexRows(items, opts) projects memory-session items into index rows { id: 'ix-<source id>', source: 'memory', title, text }. Fail-closed and bounded: malformed rows are skipped and counted, never guessed; a sensitive bullet NEVER becomes an index row (excluded by construction, so the workspace index cannot leak it); the 500-row budget mirrors workspace-index's default; title/text clipped (120/200).
- Wiring: workspace-views.js sets the 'index' catalog entry wired: true and adds its schema (fields id/source/title/text with check + line). main.js wires the provider over the same memory items the memory view uses (sensitive rows already dropped there) plus the new workspace:indexSearch IPC channel (ipc-channels.js + preload.js three-way sync): each call builds the ranked index over the current index rows and returns workspace-index's search result, fail-closed on rows/index failures.
- Panel: renderer/workspace-panel.js renders the search UI only on the index view: one search input (aria-label 'Search indexed memory'), a labelled button, Enter submits; an empty term is refused without touching the bridge; a build without the channel degrades to an honest status line (optional bridge method, outside the api() required set); results render textContent-only through the new shapeIndexResults shaper (bounded to 20 lines, header shows shown-of-matched, plus a hidden count); failures surface, never a crash or an invented row. styles.css adds the wrapping search row.
- Red-first tests: tests/workspace-index-source.test.js (4: projection with sensitive exclusion, fail-closed reasons, schema shape, result shaping with bounds); tests/workspace-ui.test.js +4 (Enter submits the typed query, an empty term is refused without a bridge call, a rejected search degrades honestly with no invented rows, non-index views never render the search box); the catalog test moves wired:false -> true. Full suite 1795/1795, benchmark selftest clean.

## M8 lane 67ae (searchable/index views): Gate 8's sixth store category now exists as an explicit ranked index

- Decision sheet 8 approved "searchable/index views" alongside the five row-store categories; the requirements baseline (29 Nov) marked the remainder IMPLICIT and Ninad owned it explicitly this cycle. The five stores match by bounded substring only; there was no ranked, indexed view anywhere.
- New pure module src/workspace-index.js (UMD, same pattern as workspace-rows.js): buildWorkspaceIndex(rows, opts) tokenizes string fields (lowercase, alphanumerics, tokens >= 2 chars), scores rows by matched-token occurrences, ranks score desc with insertion-order ties, and caps everything (query <= 100 chars, results <= 25, index <= 500 rows, all fail-closed with named reasons bad_input / rows_too_many / query_invalid / query_too_long). Rows are never mutated; results carry the row plus a deterministic score.
- Safety contract: a row carrying its OWN sensitive === true never enters the index at all (counted in size().skipped), so memory-backed sources cannot leak sensitive bullets into any exported index view by construction. Nothing auto-exposes: a caller builds the index over rows it already holds and wires a view explicitly, exactly like every other Gate 8 store.
- Catalog: workspace-views.js gains the 'index' entry ("Index views", wired: false) after 'integrations' - the category exists and the panel shows it honestly not-wired until the provider wiring slice lands (the settings view precedent). Catalog tests updated 13 -> 14 (views catalog + panel select).
- Red-first tests/workspace-index.test.js, 4 tests (ranking + determinism, sensitive exclusion, fail-closed reasons, caps). Neighbour suites 54/54 (views, ui, rows, stores, panel a11y).

## M8 side lane 67u (memory store id reuse): createStore numbered new bullets from items.length + 1, and a forget shrinks that length, so the next addMemory reused an id a remaining bullet still held. Two records sharing one id corrupts forget/mark/list lookups (markSensitive after forget+add marked the collided older record) and a parse round-trip double-counts

- src/memory-store.js: new ids are handed out from a monotonic sequence instead of items.length + 1; the sequence is initialized above the highest numeric mN id the store was seeded with, so forget+add can never reuse a held id and round-tripped files keep their numbering.
- tests/memory-store-id-collision.test.js: red-first, 4 tests. Uniqueness across forget+add on the direct shape and through the parseMarkdown product shape, monotonicity above a high seeded id, and markSensitive after forget+add targeting the record the caller actually named (red: the mark landed on the collided older record). The sensitive storage gate is untouched: marked bullets still never export and persistSensitive still refuses.
- Wiring unchanged: the v2 store contract stays wired into memory-session.js only (the wiring lock test pins it); no sensitive-format work involved.


## M8 side lane 67x (28 Nov 2026) - model-selection probe faults degrade to typed failures

- Side lane run file-disjoint from the batch 67 work: branch lane67x-probe-faults off main 3bb2868; src/model-selection.js is untouched by batches 60-66 and outside the closed set.
- Red-first (tests/model-selection-probe-faults.test.js, 3 tests): one throwing /api/show probe rejected the whole Promise.all in resolveModelSelection, so a single flaky capability read crashed the entire chat/vision resolution for every installed model; callers got an exception, never a typed fault.
- Fix: the probe loop now catches per model. A failed probe records caps null (the documented unreadable contract) plus a typed, sanitized fault via provider-faults classifyFailure; healthy probes land unchanged, and the detailed probe path is caught identically. provider-status's fail-closed reading of caps/capsFaults is unchanged; no caller files edited.
- Tests: focused 3/3 green and original model-selection 19/19; full suite 1752/1752, benchmark selftest clean.
## M8 side lane 67y (provider-fault totality): the sanitizer can no longer be crashed by a crafted detail object

`fault()` is the one funnel every hostile fault object passes through on the way to the Settings line, so it must be total: it returns a sanitized fault or null and never throws. It called `String(detail)` directly, so a crafted detail with a throwing `toString()` crashed it instead of degrading. Only plain strings and finite numbers are coerced now; every other shape drops to `detail: null` fail-closed (arrays, `NaN`, exotic objects). No whitelisted detail carrier (3-digit HTTP status, strict errno allowlist) changed behavior. Red-first tests: tests/provider-faults-totality.test.js.
## M8 side lane 67z (28 Nov 2026) - hotkey prototype-chain hardening

- Red-first (tests/hotkey-prototype-safety.test.js, 3 tests): the modifier and named-key tables are plain objects, so a token naming an inherited property ('constructor', '__proto__') resolved to a truthy inherited value and slipped past validation: 'Constructor+Space' normalized to a bare modifier-less 'Space' and '__proto__+A' to a bare 'A' (exactly the system-wide-hijack shortcuts this module exists to refuse), and 'Ctrl+constructor' accepted garbage as the key.
- Fix: both table lookups now go through an own-properties-only helper; anything else is refused as invalid_hotkey. Real modifiers, keys, aliases, canonical ordering, and the reserved-shortcut checks are unchanged.
- Tests: focused red 2/3 then green 3/3; original hotkey suite green; full suite 1752/1752. File-disjoint from the batch-67 lane and from side lanes 67x/67y.
## M8 side lane 67w (ollama disk verdict): an unknown model size now fails the disk check closed

- diskVerdict() previously computed `Math.ceil(Number(null) * 1.2) = 0` when a model had no listed
  size (anything outside MODEL_SIZES gets `bytes: null`), so the disk-space check silently counted
  a huge download as "enough" and bypassed the size-and-space confirmation the user is meant to
  see before any pull starts.
- Now a neededBytes that is not a finite positive number returns `{ ok: false, reason:
  'unknown_needed_bytes', enough: false }` instead of an always-true verdict; the UI refuses to
  show a pass state for a model it cannot size. Valid sizes keep the exact headroom math.
- Mirrored to web/core/ollama-setup.js. Red-first test added (null, undefined, 0, negative,
  non-numeric, NaN, Infinity all fail closed; a real 2 GB size still passes with headroom).
## M8 side lane 67v (registry lookups): inherited property names can no longer pass as registry entries

- getProvider(), listModels() and getModel() indexed plain frozen objects directly, so a lookup
  for an inherited name served Object.prototype members as if they were real entries:
  getModel('ollama', 'constructor') returned the Object constructor and isSelectable() then
  treated it as registry-managed, breaking the module's own "exact id only" contract.
- All three lookups now use own-property checks only; unknown and inherited names return null /
  [] exactly like any other unknown id, and exact ids resolve unchanged. isSelectable() keeps its
  documented pass-through for unknown ids.
- Red-first test added (constructor/toString as model id and provider id must be null; exact ids
  still resolve). Mirrors nothing: provider-registry.js has no tracked web copy (web/core/ is
  build-generated and gitignored).
## M8 side lane 67t (persistence re-arm): a restart that invalidated pending approvals left lastPersistedSeq one entry behind the persisted chain, so the next save() re-inserted the invalidation audit row against the seq primary key and every later save failed forever; and load() counted pre-existing invalidated approvals as newly invalidated, appending a count-0 invalidation audit entry on later restarts

- src/agent-persistence.js load(): after the pending-approval invalidation transaction commits and flushes, the verified tail `last` now advances to the appended entry (seq + hash) before the final lastPersistedSeq assignment, instead of being overwritten with the stale phase-1 tail. Same never-converges class batch 62 lane B fixed for a failed flush, reached through the restart path instead.
- src/agent-persistence.js load(): invalidatedApprovals now reports only approvals this load actually invalidated (pending rows read in phase 3), not the desk's pre-existing-invalidated total, so the approvals.invalidated_on_restart audit entry fires only when something was pending and its detail count is truthful.
- tests/agent-persistence-restart-save.test.js: red-first, three sessions. Session 1 saves one audit entry and one pending approval; session 2 restarts (invalidated 1) and its FIRST save must succeed with agent_audit seqs [1, 2] persisted exactly once; session 3 reloads the saved bytes clean with 0 newly invalidated. Contract: load() -> save() converges; each seq lands once; round-trip verification stays clean.

## M8 side lane 67aa (file-access write content guard): a write with missing or non-string content escaped execute() as a raw TypeError from Buffer.byteLength(undefined) instead of a typed refusal; the execution slice now refuses content_required with the target named before any write io call, and the policy core stays content-agnostic

- src/agent-tool-file-access.js finish(): the write branch now validates that content is a string before the byte cap and the io call. Missing or non-string content returns { ok: false, action: 'write', target, performed: false, reason: 'content_required' }; an empty string stays a legitimate zero-byte write. The exists-probe path inherits the same refusal through its re-decided proposal.
- src/agent-tool-file-access.js decide() is UNCHANGED: the pinned policy contract (tests/file-access-policy.test.js 12-14) keeps the confirmation flow content-agnostic, so a known-new write without content remains a valid proposal and the enforcement lives in the slice that actually performs. The header safeguards list documents the new guard.
- tests/file-access-write-guard.test.js: red-first, six tests. execute() with missing or non-string content refuses content_required with target visible and no io call; the probe path propagates the same refusal; propose() stays content-agnostic; an empty-string write performs with bytes 0; non-write actions ignore content.
## M8 side lane 67ab (status modelLoaded match): status() reported the configured local model as loaded via startsWith(family), which matches across family boundaries (qwen2 vs qwen2.5) and accepts a same-family different-tag install that the router's isPresent() refuses; status() now uses the same tagged-exact / untagged-family semantics as isPresent and hasModel

- src/ai.js status(): modelLoaded now matches a configured id WITH a tag exactly and an untagged id by family equality, the same semantics as the router's isPresent() and hasModel(). Before, a configured qwen2:7b with only qwen2.5:7b (or even qwen2:8b) installed reported modelLoaded true while every ask was refused for a missing model, so the health panel told the user the model was there and health.js never suggested the pull.
- tests/ai-status-modelloaded.test.js: red-first, six tests. Tagged-vs-different-tag, tagged-vs-neighbour-family and untagged-vs-neighbour-family were red under startsWith (3 red first); exact-tag, untagged-family and empty-installs cases pin the true side. Neighbouring suites (ai, health, task-router, model-selection) stay 50/50.

## M8 batch 66 (28 Nov 2026, two lanes) - notification clock discipline + consent-record restore hardening

- Ran as two lanes in two live workspaces (true parallelism: separate sandboxes, file-disjoint branches, sequential merge into main after main verified clean at f35ce3e with no in-flight branches). Branches batch66a-notify-clock (2a3385d) and batch66b-connector-restore (c03d7fe).
- Lane A (red-first, tests/agent-notifications-clock.test.js, 3 tests): create() never validated what the clock returned, so a non-finite or non-number timestamp was stored as createdAt on a record that the desk's own validate() refuses on hydrate and the delivery bridge refuses at delivery - undeliverable state that poisons the whole queue's hydrate. create() now fails closed with clock_invalid before anything is stored, matching the batch-65 token clock invariant. A finite clock still creates normally.
- Lane B (red-first, tests/connector-requests-restore-resolvedat.test.js, 3 tests): restore() validated requestedAt with an isFinite check but validated resolvedAt with a bare typeof check, so a hostile or damaged snapshot carrying resolvedAt NaN or Infinity restored an invalid consent record. resolvedAt now follows its sibling's rule: a finite number or null, anything else refused as bad_ts. A finite resolvedAt and null still restore normally.
- Docs: ADR-0018 records both invariants (committed with the integration).
- Test-only hardening of pure modules plus docs: no network, no credentials, no external actions, no release.

## M8 batch 65 (28 Nov 2026, two lanes) - token lifecycle clock hardening + offline fault sims for the store's open path

- Ran as two file-disjoint lanes in one sandbox (the workspace cap was still held by the batch-64 sandboxes winding down), sequential merge into main after main verified clean at f443707 with no in-flight branches. Branches batch65a-db-faults (3ee4ba0) and batch65b-token-hardening (a6e90b0).
- Token lane (red-first, tests/connector-tokens-clock-hardening.test.js, 3 tests): applyRefresh accepted a non-finite now and minted expires_at NaN, which needsRefresh then treats as "no known expiry" - a silently dead credential that never refreshes again; it now refuses with clock_invalid. And needsRefresh accepted a negative skew, which moves the refresh window AFTER the real expiry (every refresh fires late); an unusable skew now falls back to the documented 60-second default. A finite clock still mints a real expiry (no over-tightening).
- Fault-sims lane (tests/db-open-fault-sims.test.js, 2 guard sims; defect-hunt verdict CLEAN): the load side of the local store had no pinned invariants - a corrupt / non-SQLite saved image must never hand back a writable store whose first flush would overwrite the real file, and a throwing storage.load must fail the open, never silently start an empty store. Both already hold (sql.js refuses the corrupt image outright; a throwing load rejects the open); kept as guard sims for the offline-fault-simulations roadmap lane. Schema-neutral: no course or planner rows involved.
- Docs-only follow-up in the central changelog batch: ARCHITECTURE_DECISIONS.md ADR-0017 records the clock invariant and the open-path invariants (committed with the integration).

## M8 batch 64 (28 Nov 2026, parallel lanes) - policy-engine grant-expiry hardening + the connector run-params bridge + docs

- Ran as three concurrent isolated lanes (separate workspaces, separate branches, sequential merge into main), launched after verifying main at 2a1310e with no in-flight branches. Branches batch64a-policy-engine (b4300db), batch64b-tool-bridge (7ab8531) and batch64c-docs (382be28) merged no-ff.
- Policy-engine lane (red-first, tests/policy-engine-grant-expiry-hardening.test.js, 3 tests): grantTool accepted an already-past expiresAt (dead on arrival; its own ttlMs path refuses ttlMs <= 0, so the symmetry was broken), and hydrateGrants silently restored rows whose expiry predates their grantedAt instead of skipping them like every other invalid row. Both are now refused/skipped; an already-expired but internally consistent row still restores (legitimate history, authorize() denies it). The door gets stricter, never looser.
- Tool-bridge lane (red-first, tests/connector-tool-params-schema.test.js, 2 tests): the registry refuses unknown argument fields and the connector_status schema declared no params property, so any run call carrying params (repo_read needing a repo, for example) was refused as invalid_args before execute's own params checks could run; the params path was dead in production. The registry gains a bounded object field type ('object' with maxKeys, plain JSON-like data already enforced by the existing plain-data gate) and the tool schema declares params { type: 'object', maxKeys: 20 }. execute keeps its own stricter bounds, defense in depth. The item-9 contract pin is updated for the newly declared field.
- Docs lane (docs only, no src, no CHANGELOG): CONNECTOR_ADAPTERS.md documents the connector_status params contract; ARCHITECTURE_DECISIONS.md gains ADR-0016 recording the grant-expiry invariants.
- Test-only hardening of pure modules plus a docs-only change: no network, no credentials, no external actions, no release.

## M8 batch 63 (28 Nov 2026) - audit-log encapsulation + offline posture survey

- Ran under the sandbox workspace cap as one sandbox with file-disjoint branch directories, sequentially: regression/security lane, offline fault-simulation survey, docs lane. Branches batch63b-regression-security (a2b21e5) and batch63c-docs (0dd0385) merged no-ff.
- Security lane (red-first, tests/audit-detail-encapsulation.test.js, 4 tests): read(), exportAll() and snapshot() on the audit log shallow-copied entries, so a caller mutating the returned copy's detail object reached the live entry and permanently broke chain verification; exportAll()'s own "copies only" promise was violated. Every outbound path now returns a true copy (detail deep-copied via copyEntry) and the stored detail object is frozen at append and hydrate. Full suite 1733/1733, selftest pass on the lane branch.
- Offline fault-simulation survey (two inspection passes over agent-orchestrator.js and agent-runtime.js, within the fresh-candidate budget): verdict CLEAN. The audit-poisoning contract ("any append failure poisons the orchestrator, every further op returns audit_failed") is documented and pinned by gate2-orchestrator-durable; beforeQuit reports a failed save as non-convergence rather than claiming it; agent-runtime has no automatic retry loop by design (documented header) and provider fault behavior is pinned by provider-faults.test.js. No narrow defect in scope; no branch pushed.
- Docs lane (docs only, no src, no CHANGELOG): ARCHITECTURE_DECISIONS.md gains ADR-0015 recording the audit entry encapsulation guarantee.
- Test-only hardening of pure modules plus a docs-only change: no network, no credentials, no external actions, no release.

## M8 batch 62 (28 Nov 2026, parallel lanes) - connector-action retry + save() flush-failure compensation + docs

- Ran as four concurrent isolated lanes (separate workspaces, separate branches, sequential merge into main), per Ninad's split: connector actions resilience, persistence/window-state/migration robustness, UI polish, docs-only. Branches batch62a-connector-resilience (6853321), batch62b-persistence-migrations (032764a) and batch62d-docs (ca3a7a5) merged no-ff; the UI lane came back CLEAN (agent-panel.js, dom.js, format.js and the workspace-panel a11y surface inspected within their two-inspection budget, aria-labels and focus-strand handling verified, no defect; the five UI test files pass, 21/21; no branch pushed).
- Connector lane (red-first, tests/connector-actions-retry.test.js): a read_only action that hits a transient failure (transport error or provider 429/502/503/504) is now retried a bounded number of times: default 2, hard clamp 5, per-call runOpts.maxRetries, 100ms linear backoff through an injectable sleep. Writes and sends are NEVER retried (not idempotent; a single-use approval must not multiply), a token-adapter 401 keeps its own single refresh-and-retry semantics and is excluded from the loop, and every attempt is audited with the same safe-key shape. Results carry an attempts count.
- Persistence lane (red-first, tests/agent-persistence-flush-failure.test.js): save() claimed every failure was a rolled-back transaction, but a db.flush() failure happens AFTER the COMMIT: the fresh rows and the advanced anchor lived only in the database image, the file never received them, and lastPersistedSeq had already advanced, so every later save re-inserted the same seqs into agent_audit (keyed by seq) and failed the same way, a silent persistence death loop after one disk-full or permission error. lastPersistedSeq now advances only after a successful flush, and the catch compensates the post-commit case (delete the fresh rows, restore the pre-save anchor) so the store matches its file and the next healthy save converges.
- Docs lane (docs only, no src, no CHANGELOG): CONNECTOR_ADAPTERS.md documents the retry semantics; ARCHITECTURE_DECISIONS.md gains ADR-0014 recording the flush-failure compensation decision.
- Test-only hardening of pure modules plus a docs-only change: no network, no credentials, no external actions, no release.

## M8 batch 61 (28 Nov 2026, parallel lanes) - connector-request invariants + secure-store atomicity + docs

- Ran as four concurrent isolated lanes (separate workspaces, separate branches, sequential merge into main), per Ninad's split: connector engine, persistence, UI polish, docs-only. Branches batch61a-connector-engine (23e8716), batch61b-persistence (6e63c44) and batch61d-docs (478e470) merged no-ff; the UI lane came back CLEAN (agent-notifications-view.js and agent-notifications-display.js inspected, both within their two-inspection budget, no defect; no branch pushed).
- Connector lane (red-first, tests/connector-requests-restore-invariants.test.js): restore() admitted a snapshot with more than MAX_TOTAL records (list() always trims to that cap, so a restored center could hold a shape the live API can never produce) and let a non-finite or negative repeats counter through, which then poisons the repeat refresh on the next request. restore() now keeps the newest MAX_TOTAL, dropping the oldest exactly as list() does, and normalizes repeats to a finite non-negative count.
- Persistence lane (red-first, tests/secure-store-atomic-write.test.js): the secure store's saveKey wrote the encrypted key file with a direct writeFileSync at the key path; a crash or disk error mid-write could leave torn partial bytes that report configured=true while readKey fails closed to null forever. The write now publishes atomically (temp file beside the target + rename); a failed write leaves no partial file and never touches an existing key. The test harness's fake fs grows a renameSync to match the real fs.
- Docs lane (docs only, no src, no CHANGELOG): DISTRIBUTION.md now states what batch 57 (0ca8516) actually enforces: a stable publish whose STABLE_TAG is missing, malformed, or disagrees with package.json's version is refused with an explicit error before anything builds, and stable release notes are cut at the tag.
- Test-only hardening of pure modules plus a docs-only change: no network, no credentials, no external actions, no release.

## M8 batch 60 (28 Nov 2026, parallel lanes) - runtime reliability + token lifecycle hardening

- Ran as three concurrent isolated lanes (separate workspaces, separate branches, sequential merge into main): runtime reliability, token lifecycle, release-doc coherence. Branches batch60-runtime-reliability (89fa69f) and batch60-token-lifecycle (ad2fe91) merged no-ff; the docs lane came back CLEAN (connector-catalog-doc and docs tests pass; no drift).
- Runtime lane (red-first, tests/connector-credential-store-atomic-write.test.js): a crash or disk error mid-write could leave a torn partial .bin credential file behind - hasCredential true while readCredential returns null, a half-authenticated connector. The credential file publish is now atomic (temp file + rename); a failed write leaves no partial file on disk. Existing credential-store pins pass unchanged.
- Token lane (red-first, tests/connector-tokens-expiry-hardening.test.js): a provider token response with expires_in <= 0 or non-finite reached applyRefresh and minted a credential born expired (needsRefresh fires immediately, risking a refresh loop). parseTokenResponse now treats a lifetime that is not a finite positive number as unknown: the stored expiry is kept, never computed from a non-positive lifetime. Existing lifecycle pins pass unchanged.
- Test-only hardening of pure modules: no network, no credentials, no external actions, no release.

## M8 batch 59 (28 Nov 2026) - connector-engine resilience: run() never rejects

- One real resilience gap in src/connector-actions.js, caught red-first by tests/connector-engine-resilience.test.js: run()'s contract everywhere else is a structured fail-closed refusal, but it had no outer exception boundary. A throwing injected dependency (a vault hiccup in the credential reader, a malformed adapter's validateOnly or refreshRequest) escaped run() as an unhandled rejection, which in the wired main process turns one connector's bad day into a crashed IPC handler.
- Fixed with an outer boundary: the gate chain moved to runInner and run() wraps it, returning { ok: false, reason: 'engine_error' } with an audit entry on any escape. All three escape paths are pinned (credential reader, adapter validation, refreshRequest builder); the existing 78 connector/tokens tests pass unchanged.
- Test-only hardening of pure modules: no network, no credentials, no external actions.

## M8 batch 58 (28 Nov 2026) - update-policy hardening: semver-faithful parsing and a platform fail-closed gate

- Two real contract gaps in src/update-policy.js, both caught red-first by tests/update-policy-version-hardening.test.js:
  1. parseVersion accepted semver-invalid versions that electron-updater's own semver parser rejects (leading zeros in core numbers '1.02.3', empty prerelease identifiers '1.0.0-alpha.', leading-zero numeric prerelease identifiers '1.0.0-alpha.01'), so the policy could declare an update "available" that the updater can never install. The parser now accepts exactly what semver accepts; comparisons with an unparseable side return null instead of a verdict. All previously pinned valid-version behaviour passes unchanged.
  2. modeFor had no platform whitelist: any non-darwin/win32/linux platform (an Android/Capacitor shell, an unknown platform) fell through to the Windows/Linux branch and was offered mode auto with in-app install, which cannot work there. Packaged builds on unsupported platforms now fail closed (mode disabled, no check, no install, reason named); the three wired platforms are pinned unaffected.
- Pure module, test-only hardening: no Electron, no network, no credentials, nothing released.

## M8 batch 57 (28 Nov 2026) - release coherence: stable tag/version agreement and tag-anchored release notes

- Two real defects in scripts/build-dist.js, both caught red-first by tests/build-dist-release-coherence.test.js:
  1. A stable publish (DISTRIBUTION_PUBLISH=always, channel=stable) validated STABLE_TAG's shape but never that it matches package.json's version. A draft release could be tagged v9.9.9 while every artifact self-reports 0.1.0, silently breaking the updater's version math. Now refused with an explicit error; the matching tag still drafts (releaseType release, draft true), and the never-publish local path stays tagless and unaffected.
  2. Stable release notes were cut from HEAD (git log -15), so rebuilding the same tag after more commits shipped different notes. releaseNotesFromGit now takes an optional ref and is anchored at STABLE_TAG when that tag exists in the checkout (continuous builds and builds without a tag keep HEAD); a pinned test proves an anchored list names its anchor and cannot drift as HEAD moves.
- CI follow-up (same batch): the anchoring test initially leaned on HEAD~30, which shallow CI checkouts do not have (run 46145081069). It now builds its own three-commit temp git repo, so it holds at any checkout depth; releaseNotesFromGit gained a cwd passthrough for that. No builds run, no network, no credentials, no tags created, nothing published.

## M8 batch 56 (28 Nov 2026) - offline-simulation hardening: bounded audit on the capture simulator

- Red-first hardening of the M7 capture simulator (owner-directed offline-safe scope, pure module, no screen capture or device API): the red test exposed a real defect beyond the unbounded log - stats().processed read audit.length, so under any audit cap the totals would silently understate the number of processed attempts.
- Fixed both: the audit log now holds a bounded window (most recent auditCap entries, default 1000, oldest dropped) and the processed/captured/refused totals are tracked explicitly and stay exact forever; a dropped audit entry never changes a decision or a counter (consent auto-reset still applies after the window slides).
- Three new pinned tests in tests/capture-simulation-hardening.test.js; the original six capture-simulation contract tests pass unchanged. Offline test-only: no device, no permission flow, no external action.

## M8 batch 55 (28 Nov 2026) - release-prep config coherence pin

- New tests/release-config-coherence.test.js hardens the static release config without building, publishing or releasing anything: package.json version is semver the STABLE_TAG format can carry; every icon path the build config references exists on disk; the build targets (mac dmg arm64+x64, win nsis x64, linux AppImage x64) match scripts/build-dist.js's target table; the linux artifact name is pinned; docs/DISTRIBUTION.md only names npm scripts and node scripts that exist and only names publish modes build-dist accepts; publish defaults to never in code as the doc promises; and a bogus platform flag exits 1 with the usage line, building nothing.
- Publish-pipeline decision logic (publishConfig, continuous/stable gates, draft-only stable releases) stays covered by the existing update-policy and ci-release test files; this batch adds only the coherence layer around it. Repo-file reads and one immediate-exit spawn; no device testing, no signing, no distribution.

## M8 batch 54 (28 Nov 2026) - uniform OAuth credential contract sweep

- New tests/connector-oauth-contract.test.js pins the OAuth surface for all 11 oauth_json adapters (gmail, google-docs/sheets/drive/calendar, microsoft-excel/word/teams/onedrive/outlook/calendar): authorizeUrl, tokenRequest and refreshRequest exist on every adapter; token and refresh POSTs carry client_id/client_secret/refresh_token in the form body only (never in the URL); grant_type is exact; endpoints are the provider's own; Microsoft scopes include offline_access and Google authorize URLs ask for offline consent.
- Least-privilege consent pinned exactly: the four read-only-only adapters (google-docs, google-sheets, microsoft-excel, microsoft-word) must request exactly their declared read scope and nothing wider. The adapter set itself is pinned, so a future OAuth adapter must join this contract.
- All mocked: fake config values, no connection, no credential, no external request. No production code changed; this is a contract pin over the existing factories.

## M8 batch 53 (28 Nov 2026) - local adapter inference coverage

- The two local model-server adapters (ollama, lm-studio) now implement the read-only `model.infer` scope their catalog rows already declared: `ollama.generate` (POST /api/generate) and `lm-studio.chat` (POST /v1/chat/completions, OpenAI-compatible shape).
- Both stay local-only: loopback URL guard unchanged, no credential rides the request, prompt capped at 4000 chars, stream pinned to false. Consent chain is unchanged (connect with model.infer granted, then the normal gate chain).
- Red-first tests in tests/connector-local-inference.test.js (request shape, custom loopback override, remote-host refusal, strict param validation); the batch-52 action-count pin updated to two actions per adapter.

## 28 Nov 2026 (evening)

- M8: the RSS feeds connector (the catalog's last keyless definition-only entry) now has a real read-only adapter: one `read_feed` action, GET on a user-supplied feed URL behind a strict guard (https only, public hostname, no localhost/IP literals/ports/embedded credentials). Execution still requires an explicit connect with the feed.read scope granted; nothing was connected.
- M8 (standing authorization): the two remaining keyless, credential-free catalog rows - local model servers `ollama` and `lm-studio` - get read-only `list_models` adapters (loopback http only via a strict local URL guard; nothing connects or activates automatically). 8 red-first tests. No account, credential or external action involved.
- M6/M7 (owner-directed offline-safe scope): two new pure modules - `src/wake-validation.js`, a wake-decision evaluation harness with a deterministic synthetic stream, and `src/capture-simulation.js`, a consent-gate policy simulator (capture disabled by default, per-call consent auto-reset, sensitive sources refused without consent, audit for every decision). 12 red-first tests. No wake or capture enablement; physical/device lanes stay excluded.


All notable changes to CompanionDesk. Dates are commit dates (UTC).
Format: Keep a Changelog-ish sections; version tags follow the existing
preview-tag precedent. Nothing in this file claims a capability that is
gated, disabled, or unmeasured; every line matches the roadmap evidence.

## [Unreleased]

### CompanionDesk Studio
- Choose Rin and Kai with shared memory and task history, animated front-facing rigs and desktop handoff. Existing saved characters remain available.
- Added optional quick-chat history, stream cancellation, check-ins, a local task brief, click-through masks, and opt-in macOS window geometry.
- Added adaptive scenery, appearance controls and keyboard search. Added Apple Silicon review builds and a local Whisper and Ollama integration test.
- Mac distribution builds now validate signing credentials and the signed app when configured. Review builds remain separate from production.

### Fixed
- Companion view switches now announce themselves to screen readers (29 Nov 2026). Lane 67aw. renderer/dom.js show() hid every section, flipped tab aria-current and recovered stranded focus, but the switch itself was silent, so a screen-reader user had no way to tell which view was now showing. Red-first behavioral test against the real dom.js (tests/dom-view-announce.test.js, red then green): a single polite live region (view-announcer) is created once on the first switch, appended to document.body, and rewritten on every switch to name the view now showing using the active tab's own label ("Ask view", "Workspace view"...); no duplicate regions. Guarded against environments without document.body. Suite 1856/1856, web bundle assembled, audit 0 vulnerabilities.

### Fixed
- First-run onboarding progress and message lines now announce to screen readers (29 Nov 2026). Lane 67av. The onboarding panel rewrote both lines with textContent on every step, so "Question 1 of 7..." and any skip confirmation or friendly error appeared silently. Red-first behavioral test against the real renderer (tests/onboarding-a11y.test.js, red 0/1 then green); fix sets aria-live="polite" on both elements at mount, matching the workspace/memory/schedules/agent panel pattern. No markup file touched. Suite 1855/1855, web bundle assembled, audit 0 vulnerabilities.

### Added
- Install/docs release-readiness guard: scripts/doc-reference-check.js (29 Nov 2026). Lane 67au. Validation only, no build/sign/publish. The new preflight reads the install- and release-facing documents (README, CHANGELOG, docs/*.md) and refuses when a local markdown link target is missing, when an `npm run <script>` a doc names is not defined in package.json, or when a repo script the docs invoke (node/bash/python under scripts/ or experiments/) does not exist, so a renamed script or moved doc cannot silently break the documented install path before a release. Red-first validated on synthetic broken fixtures (broken link, undefined npm script, missing repo script each named); a clean fixture passes; the current repo is pinned green (35 files scanned, no problems). tests/doc-reference-guard.test.js (3 cases). No production surface touched. Suite 1854/1854, web bundle assembled, audit 0 vulnerabilities.


### Fixed - agent status line announces to screen readers (29 Nov 2026)

- The agent status panel rewrote its content on every refresh without a
  live region, so the one line that changes meaning between refreshes
  ("agent: unavailable" on a refused channel, the stopped/active-run
  summary otherwise) was never announced. The status line now renders
  into a persistent aria-live="polite" element, matching the workspace,
  memory and schedules panels. Pinned behaviorally by
  tests/agent-panel-a11y.test.js.

### Fixed - workspace status region announces to screen readers (29 Nov 2026)

- The Workspace panel wrote every status, refusal and confirmation line
  into #ws-status without marking that region live, so a screen reader
  announced none of it (the memory and schedules panels already mark
  theirs). The panel now declares aria-live="polite" on the region at
  mount, on every path that renders; the element itself lives in
  index.html, which stays untouched. Pinned behaviorally by
  tests/workspace-panel-a11y.test.js.

### Added - Gate 2 3j.9 Stage C: per-call approval delivery (28 Nov 2026)

- Decision D2 resolved as the out-of-renderer surface: a run parked at
  awaiting_approval raises a native main-side dialog. Approve issues the
  exact one-run approval and resumes through the driver; deny,
  dismissal, or any dialog failure parks the run (D3). No renderer
  channel was added and the preload contract is untouched; step
  arguments never leave main (D6). A sensitive step still needs its
  per-tool standing grant first; approve without one fails closed.
- New src/approval-dialog.js (pure prompt builder + approval surface,
  bounded copy, fail-closed at every branch) and an optional
  fire-and-forget onAwaitingApproval hook on the run driver whose
  failure never changes a run outcome. Wired in main; nothing starts a
  run in this build (D1/D-S2 stand).

### 28 November 2026
- M9 defined by Ninad in chat: the coordinated-release brief
  (docs/M9_RELEASE_BRIEF.md) is adopted as the phase definition - one
  versioned, installable macOS build of the landed M0-M5 and Gate 2 slices
  plus the release engineering around it, no new product capability. The
  governing definition lives in docs/IMPLEMENTATION_ROADMAP.md; signing
  spend, public distribution and any auto-update feed stay Ninad's
  explicit decisions, and no release exists yet.
- Gate 2 file-output enable (approved by Ninad on 28 Nov 2026): the
  file_write tool is registered as the fourth production tool, mirroring
  the schedule_create enable step. Every call runs the pure policy core
  first: one text file into one user-configured root directory (strict
  basename, .ics/.txt/.md only), text only at most 64 KiB,
  refuse-if-exists (overwrite is out of scope), a symlink escape guard,
  and an atomic write (temp file + rename in the same directory, mode
  0o600, no execute bit) through the real fs-backed io adapter. The
  sensitive class demands a fresh one-time approval digest-bound to the
  exact name and content for every call - a standing grant can never
  authorize a write. The root is read only main-side from the
  file_output_root setting and stays UNSET by default, so every call is
  refused (file_output_root_unconfigured) until the owner configures a
  folder on a product surface; the renderer and the model can never set
  or widen it. Found and fixed in the same slice: the registration block
  read agentRegistry before assigning it, so the first boot threw inside
  buildAgent and the agent runtime stayed blocked; the assignment now
  precedes the defines (pinned by the enable test).
- Connector registry defect fixed (decision-sheet item 9, resolved under
  Ninad's standing authorization of 28 Nov 2026): the connector_status
  definition now registers on the strict registry (capability
  reversible_write, description within the 400-character limit, the
  object-typed params field validated inside the tool); the runtime
  registry carries it as the third tool with its own consent gates
  unchanged (write/send still come back approval_required).
- Gate 2 run-driver Stage B enable (same authorization): calendar_upcoming
  is registered as the fifth tool, a read-only projection of the
  user-imported local calendars (uid/location dropped, 200-character
  titles, 100 rows, 32 KiB envelope); the calendar service arrives by
  dependency injection at the plan-forming site and the closed ICS
  generator files stay untouched. Registration alone starts no run:
  requestRun still has no caller.
- File-output root config surface (same authorization):
  src/file-output-config.js (pure validation/store policy: absolute
  paths only, trimmed, at most 512 characters, no control characters;
  empty clears back to the unset default) plus a dedicated Workspace
  panel control wired through two new IPC channels; setting or clearing
  rebuilds the file-output tool instance without a restart. The renderer
  and the model can never set the root on their own; settings.js and the
  row-store categories stay untouched.
- In-place credential update: a connected connector's stored key can be
  replaced without disconnecting (two explicit clicks; the secret never
  renders, logs or persists anywhere but the OS vault; refusals surface
  verbatim).
- Flagged for an owner decision (connector band, untouched): the connector
  tool definition's registry define() returns ok:false against the strict
  registry (bad_description, bad_capability, bad_field_type:params), so
  the connector status/request tool never actually joined the production
  registry; the guardrail tests still pass because they count source
  literals. Fixing the definition is connector-band work awaiting Ninad's
  go-ahead (docs/NEXT_DECISIONS.md item 9).

### 26 November 2026
- Gate 2 run-driver Stage B: the first read-only tool, calendar_upcoming
  (blueprint 3j.10, approved by Ninad on 26 Nov 2026). A bounded projection
  of the local calendars the user imported, built by dependency injection
  (the tool module requires neither src/calendar.js nor src/ics.js), with
  uid and location dropped always, titles capped at 200 characters, rows
  capped at 100 in the service's own order, and a 32768-byte envelope cap
  that drops trailing rows. The step result body never reaches run state or
  the renderer projection. Grant, revocation and hydrate-skip entries now
  land in the audit before they take effect; a refused append refuses the
  grant (fail closed). Nothing is registered: D-B2 option (a) keeps the
  production registry empty, and the enable step stays a separate review.
  Suite 1197/1197 green, selftest, pack and the web bundle green.
- Decision sheet resolved: Ninad approved the remaining defaults on
  26 Nov 2026 (schedule_create enable with guardrails, file-output
  D-F1/F2/F3 root unset by default, M8 schemas-first, M4 sensitive sidecar
  markings with session-only sensitive content, M6 OS-native TTS only) and
  explicitly deferred M7 (capture engine) and M9 (release readiness).

### 25 November 2026
- Gate 2 scheduling: run entry point implemented (blueprint 3j.12) as the
  single lawful consumer of the scheduling gate's audit record; nothing
  fires (the run-driver kind stays 'user' only, D-S2 decided DEFER, and
  the scheduling tool stays unregistered).
- D-S2 decision recorded: DEFER; the scheduled kind stays out of the
  driver allowlist and the decision brief stays on file for the Stage B
  review.
- First-run polish: the privacy step shows a short heading with its
  explanation below it; choice questions now honor arrow keys and their
  roving focus, question changes are announced to screen readers, and
  "Skip the rest" needs a confirming second click (it ends the interview
  for good).
- Screen capture hardening: a window whose title is missing or blank can
  no longer be captured (error title_unavailable). The picker already
  refused to list untitled windows; the capture path now refuses them
  too, before any pixels are requested and again if the title goes
  blank between the title check and the pixel step, since an
  unverifiable title cannot be checked against the private-title
  rules.
- Screen-mode policy fixes: background cadence config is now defined only
  for background mode (it previously answered session-mode callers with
  the 30 s background floor), and its exclusions are validated like the
  observation module's (typed, non-empty, length- and count-capped,
  normalized for matching) instead of accepted as any array.
- Device Access Centre hardening: an explicit enable is now reversible
  (disable requires a user action and revokes that capability's grants
  first), grant scopes are validated as typed, non-empty, length- and
  count-capped strings, the audit log is bounded in memory, and the
  app-count bound no longer refuses a re-grant to an app already on the
  books.
- Proactive scheduler fixes: editing a schedule's due time now clears the
  stale quiet-hours deferral (a moved due no longer fires at the old
  deferred moment), and a failed audit append or save now rolls back
  pause/resume/cancel and edits to the exact last durable state instead
  of leaving a phantom in memory; the schedule book's update rollback
  test shared the wrong clock and is fixed.
- Release groundwork: this changelog, a first-run acceptance test
  pinning the standing privacy defaults on a fresh install, the first-run
  privacy explainer step, and a release-metadata preflight
  (scripts/release-check.js, wired into the test suite CI runs on every
  push) that validates the package.json / changelog / tag-convention
  consistency. It reads files only; it builds, signs, and publishes
  nothing.

### 24 November 2026
- M4 memory v2: the owner resolved all four open decisions; measured
  ranker wired into the persona/chat path (budgets chat 12 / screen 6 /
  goal 8 / vision 0; screen-derived asks retrieve zero memory); the v2
  store contract wired as the in-session memory view. Sensitive entries
  stay session-only and fail closed (no on-disk format yet).
- M6 voice: push-to-talk session machine (voice off until enabled, no
  audio retention, cancellable), transcription language wiring against
  the verified whisper.cpp language table, OS-native speech output
  groundwork (off until enabled, nothing speaks on its own), and the
  wake-word subsystem with its training pipeline. Wake stays disabled
  by default; no model trained, downloaded, or activated.
- M7 screen understanding: mode policy (manual default; background needs
  its own explicit consent and is desktop-only) and the observation
  session machine. No capture engine; nothing captures.
- M8: integrations registry (ships empty, least-privilege scopes),
  Device Access Centre policy core (nothing granted by default, no
  wildcards, no unrestricted access), and workspace-views groundwork
  (conversations view wired; every other view refuses until its schema
  is reviewed).
- M1 review fix: stricter errno allowlist and status normalization in
  provider fault classification.

### 23 November 2026
- M0 product foundation: model selection (separate local/vision pickers,
  installed-models-only, safe fallback), conversation history
  (device-only, last ten turns), Gemini key in the OS credential vault
  (fail-closed, cloud off by default with per-request consent).
- M1 intelligence core: deterministic task router, provider health
  snapshot, typed provider faults, per-ask routing with live local
  probes.

## [v0.1.0-android-preview.2] - 2026-11-24

Second Android preview tag on the distribution build path. No device
measurements yet (Gate 1 benchmarks need physical OnePlus 12R time).

## [v0.1.0-android-preview.1] - 2026-11-22

First Android preview tag; repository-only benchmark scaffold, no
on-device results claimed.

[v0.1.0-android-preview.2]: https://github.com/NinadHirani/CompanionDesk/releases/tag/v0.1.0-android-preview.2
[v0.1.0-android-preview.1]: https://github.com/NinadHirani/CompanionDesk/releases/tag/v0.1.0-android-preview.1
## M8 side lane 67ac (401-retry attempt count)

Defect: connector-actions.js set the run's action-attempt count (`out.attempts = attempts`) BEFORE the 401 refresh-and-retry block, then replaced `out` with the retry's own requestOnce result, which carries no attempts field. A provider 401 recovered by refresh-and-retry therefore returned `attempts: undefined` while the audit trail recorded two action calls, breaking the contract the batch-62 retry tests pin (attempts matches audited action calls). Fix: the refresh-retry result is stamped `retry.attempts = attempts + 1` before it replaces the outcome; a failed refresh keeps the standing 401 with its original count (unchanged). Tests: red-first tests/connector-actions-attempts-recovery.test.js, 3 tests (1 red first: recovered-401 count; 2 pins: standing-401 count 1, transport-retry count 3). Neighbour suites (connector-actions, connector-actions-retry, connector-tokens, connectors-catalog, connector-oauth-contract) all green. Full suite 1752/1752; benchmark selftest SELFTEST PASS.
## Lane 67bg: connector credential vault durability (29 Nov 2026, Ninad's red-first batch)
- src/connector-credential-store.js: setCredential's atomic publish is now durable, the 67aq/67be contract applied to the connector vault. The temp cipher is fsynced to disk BEFORE the atomic rename (a power loss right after the rename used to leave a credential file holding ciphertext bytes the OS never committed: hasCredential reported true for a credential readCredential could never decrypt, a half-authenticated connector). A failing fsync fails closed with the sanitized credential_file_write_failed reason and the previous credential byte-for-byte intact, no temp file lingers, and the containing directory is fsynced best-effort after the swap (platforms that refuse a directory fsync do not fail the save). The published file carries mode 0600 even when a stale temp file pre-exists (writeFileSync's mode only applied at creation).
- tests/connector-credential-store-durability.test.js: 4 red-first offline fault simulations pinning the durability contract (fsync-before-rename ordering, fail-closed refusal with intact previous credential, 0600 despite a stale wider-permission temp, refused directory fsync still succeeds).
- tests/connector-credential-store-atomic-write.test.js: the mid-write ENOSPC simulation now fires on writeSync, the call the saver makes through its fd.
- Full suite 1899/1899 (1895 before + 4 new), selftest PASS, web bundle assembled, npm audit 0 vulnerabilities, doc references ok.
## Lane 67bh: model-list loader fault totality (29 Nov 2026, Ninad's red-first batch)
- src/model-selection.js: resolveModelSelection no longer rejects when the model-list loader itself throws. The documented listModels contract is an array or null when Ollama is unreachable, and the 29 Nov totality fix already degraded out-of-contract VALUES (undefined, non-array) to the fail-closed ollama_down shape, but a loader that THROWS instead of returning null (an older stub, a broken wrapper) still rejected and killed the whole ask path. The list fetch is now caught the same way the 28 Nov probe-faults slice catches capability probes: the resolution degrades to ollama:false / resolved:'ollama_down' for chat and vision, installed and caps null, capsFaults empty, and a typed sanitized fault via provider-faults classifyFailure (never the raw error text). The detailed loader path (listModelsDetailed) gets the identical treatment, preserving its own fault when it supplies one.
- tests/model-selection-probe-faults.test.js: 2 red-first tests (3 red pre-fix total) pinning that a throwing listModels and a throwing listModelsDetailed resolve fail-closed to ollama_down with a typed unreachable fault, never reject.
- Full suite 1901/1901 (1899 before + 2 new), selftest PASS, web bundle assembled, npm audit 0 vulnerabilities, doc references ok.

## Lane 67bq: digest array-prototype totality (2026-11-29)
- `src/digest.js`: `plainDataProblem` now refuses any array whose prototype is
  not exactly `Array.prototype` with a typed `not_plain_array` reason.
  `Array.isArray` looks at the internal slot, not the prototype, so a dense
  array with a replaced (or removed) prototype previously passed validation
  and `canonicalJson` then consumed it through `value.map`, which would have
  been attacker-supplied code (or a missing function for a null-prototype
  array, crashing with a raw TypeError instead of a typed refusal). Digesting
  plain data can therefore never execute a function chosen by the argument's
  builder; this closes the same class on arrays that 67bk/67bl/67bm closed on
  audit entries, workspace rows and tool definitions. Accessor/symbol/non-
  enumerable/sparse refusals are unchanged.
- New `tests/digest-array-prototype.test.js` (4 tests, red-first: hostile-map
  arrays, null-prototype arrays, nested hostile arrays, regression guard for
  ordinary arrays and every pre-existing refusal).
- Suite 1937/1937 pass, selftest PASS, web bundle 40 files, npm audit clean,
  doc-reference-check ok.

## Lane 67br: strict-record outer-array prototype totality (2026-11-29)
- `src/strict-record.js`: `plainRecords` now refuses an outer array whose
  prototype is not exactly `Array.prototype` with a typed `not_plain_array`
  result. `Array.isArray` reads the internal slot, not the prototype, so a
  dense array with a replaced (or removed) prototype previously passed the
  outer guard, and the index probe `i in value` plus the read `value[i]`
  then walked the replacement chain: a getter inherited from it executed
  during validation itself, before the per-element descriptor checks that
  promise "a hostile getter is never invoked". Same totality rule digest.js
  enforces since lane 67bq. Per-record validation is unchanged.
- New `tests/strict-record-array-prototype.test.js` (3 tests, red-first:
  hostile-prototype array with an inherited getter that must never run,
  null-prototype outer array, regression guard for every pre-existing
  acceptance and refusal).
- Suite 1940/1940 pass, selftest PASS, web bundle 40 files, npm audit clean,
  doc-reference-check ok.

## Lane 67bt: db.js async saver failure observability (2026-11-29)
- `src/db.js`: `flush()` no longer drops a pluggable (async, web/mobile
  IndexedDB) saver rejection into an empty catch. The non-fatal design is
  unchanged, but the failure now produces the same bounded report the desktop
  fsSaver's synchronous failures already produce through the `persist()`
  debounce: 'local store flush failed (<code>)', error code only, no paths
  and no file contents. A durable write that did not land is visible in the
  log on both the direct-flush and debounced-persist paths instead of
  vanishing silently.
- New `tests/db-async-saver-observability.test.js` (3 tests, red-first:
  debounced async rejection is logged with its error, direct flush() logs
  the code and still never throws unhandled, successes stay silent and the
  sync-failure report path is unchanged).
- Suite 1943/1943 pass, selftest PASS, web bundle 40 files, npm audit clean,
  doc-reference-check ok.
