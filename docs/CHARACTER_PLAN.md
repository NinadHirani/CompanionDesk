# CompanionDesk | The living companion

Product and engineering plan • 2 January 2027 • Approved character direction

See [delivery status](CHARACTER_DELIVERY.md) for implemented scope and outstanding verification.

## 1. Product decisions

The companion should feel like a capable assistant, a candid friend and a playful presence. It remembers where work stopped, can explain its reasoning briefly, and can run approved routines while the user gets on with life. The person at the computer decides when it can see, speak or act.

**Confirmed in this discussion**

- Build multiple custom characters designed from reference images. No single default species or body type is assumed. The black-and-green alternating blades belong to the Cove logo. Characters have independent silhouettes and palettes.
- Keep a stable personality with warmth, humour and the confidence to disagree. Adapt delivery to the situation. The user can change the name at any time.
- Run user-approved recurring routines automatically within their approved scope. A schedule alone grants no new access. Keep the earlier approval rule for consequential external actions.

- A single persistent memory serves every character for the current user. Appearance, temperament, phrasing and mannerisms can differ. User knowledge, factual answers, active work, permissions and the core commitment to honesty remain consistent.
- Only the CompanionDesk team designs and ships characters from approved image references. No public editor, user uploads for character generation or third-party marketplace in this plan.
- Select a rendering technique per character. No requirement to build every design in both 2D and 3D.

### Confirmed first-run behavior

| Setting | Effective behavior |
|---|---|
| Placement | Selected character appears on the desktop immediately after setup, then moves automatically between desktop and app. |
| Movement | Free roaming when focus is off, subject to explicit hide, pause, reduced motion and safety. |
| Personalization | Familiarity grows naturally from the same memories across characters. |
| Speech | Off by default. Each character has its own voice when enabled. |
| Social initiative | Frequent, friendly conversation. With speech off, use a gesture and badge until clicked. With speech enabled, respect quiet hours. |
| Personal details | Speak full personal details over speakers only after an additional explicit opt-in. |

**Carried forward from the requirements interview**

Local-first operation, free core functionality, editable personal memory, multilingual text and optional voice, persistent tasks, explicit permissions, quiet hours, configurable initiative, and accessible controls. Support frequent social interaction while respecting focus, silence and explicit limits. Silencing speech must leave permitted background tasks running.

**How to read this plan.** The baseline below describes evidence in the source. The remaining sections specify intended behavior and proposed tests. A proposal is open to revision until confirmed. No implementation or hardware performance claims are implied.

## 2. What exists and where to build

Reviewed CompanionDesk Studio at revision d78b405 alongside the original requirements interview, companion requirements and Character Engine V2 notes.

| Area | Existing evidence | Next work |
|---|---|---|
| Desktop | `src/desktop-character.js` opens a transparent, isolated Electron window. It has tray controls, preferred position, startup settings, display handling and a pointer hit box. | Improve shape-aware click-through, multi-display recovery and permission-aware window geometry. |
| Movement | `src/desktop-character-motion.js` handles gravity, landing, walking, running, rest, stretch and obstacle checks. It cycles through a fixed list of stops. | Replace the visible loop with purposeful routes, cool-downs, collision checks and interruption rules. |
| Visuals | Desktop uses an articulated Canvas renderer. The Studio dashboard has a separate optional 3D Pip. Built-ins include Pip, Bolt, Nova and a lightweight Byte preview. | Bind dashboard and floating surfaces to the selected character. Preserve the existing packs. Byte's preview is not a finished production model. |
| Packs | `src/character-pack.js` validates bounded data-only v1 geometry. The desktop currently persists one custom pack. | Add a versioned collection, import preview, asset storage, compatibility checks, update and rollback. |
| Intelligence | The project has policy modules for personality, state, memory, tasks, voice, context and privacy. Main-process code signals events such as thinking, approval and reminders. | Trace each event end to end. Prove that real task, speech and permission changes reach every surface, including after restart. |
| Interaction | The existing overlay owns the conversation and microphone controls. | Add anchored replies, accessible actions and continuity with the same conversation. Keep privileged APIs out of character packages. |

## 3. The first complete experience

1. **Choose.** Pick from the team's official collection during setup. Preview characters at actual desktop size on light and dark backgrounds. Show idle, listening, working and resting clips with a deliberate opt-in for any voice sample. Keep an accessible text-only opt-out. Download large optional assets only after showing size and device impact.
2. **Settle.** On setup completion, immediately show the selected character on the desktop with free roaming enabled and voice off. Give the desktop the first turn even if the setup window still has focus. Show the handoff once. Do not automatically enable login startup or grant screen or microphone access. Let users adjust name, placement, size, motion and interruption level. Demonstrate drag, dismiss, recall, pause and emergency stop. Ask for extra capabilities only when the user invokes them.
3. **Help.** Ask “What was I doing?” The companion offers a short recap grounded in saved work, with a timestamp and source. With no relevant history it says so. Choosing Resume reopens the right task without replaying side effects.
4. **Delegate.** Turn “Every weekday, prepare a morning brief” into a review card with sources, time zone, exact schedule, allowed operations and notification behavior. Preview a sample using permitted data. Save only on approval.
5. **Return.** At the scheduled time, produce the brief locally. If a source is unavailable, mark the partial result and explain why. During focus mode, queue it. Show one quiet indication on return. Never say an email was sent just because a draft exists.
6. **Correct.** “Stop using that project” offers to pause matching routines, revoke access and forget matching memories as distinct actions. Explain the effect of each.

## 4. Character collection and production

### Shared identity, different personalities

The selected character is a presentation preference. Keep the user profile, approved memories, chat history, task queue, routine ownership, approvals and audit trail independent of the visual pack. Store a small per-character style profile for energy, formality, humour, gesture intensity, expression timing and permitted vocabulary. Explicit user preferences, serious contexts and accessibility settings override that profile. A playful character must be just as truthful and careful as a reserved one.

**Confirmed familiarity model.** Let familiarity grow naturally through shared memory. Each character can recall an established joke, respect a correction and adapt to a preferred work rhythm. Express that knowledge in the selected character's style. Keep memory independent of the downloaded pack. Avoid relationship scores, pressure and penalties. If memory is paused, continue using immediate conversation context without retaining new personal details.

Example with the same underlying facts, a failed build and a prepared patch.

- Reserved character — “The build failed. I have a patch ready for review.”
- Playful character — “Found the culprit. The build still fails, but the patch is ready.”

Neither character claims that the fix passed. Both open the same diff. Switching back preserves corrections made with either character.

### Team art pipeline

1. **Reference intake.** Gather owned or authorized images, usage rights, creator credit, intended audience and the distinctive traits to keep. Separate references for proportions, materials, expression and movement. Track modifications and release rights per asset.
2. **Design review.** Produce front, side, rear and three-quarter views, a silhouette test, palette, expressions and gesture sheet. Check legibility at the smallest desktop size against bright, dark and busy backgrounds. A single image cannot define hidden surfaces or a production rig.
3. **Choose a renderer.** Use the existing articulated Canvas path for illustrated or graphic designs. Use the existing React Three Fiber stack for designs that benefit from rotation, volume or material response, subject to a performance check. A mixed approach may use pre-rendered poses with live facial layers. Record the reason per pack.
4. **Rig.** For 2D, separate occluded parts, set pivots and masks, draw alternate face and hand shapes and test extreme poses. For 3D, create a clean mesh, skeleton, skin weights, facial morphs, optimized textures and levels of detail. Define anchors for gaze, speech bubble, floor contact, grip and accessories. Allow non-human anatomy and mouthless designs.
5. **Animate and review.** Test every required state, transitions, rapid interrupts, mirrored poses, drag recovery and focus mode. Check that the same character feels recognizable on the desktop and dashboard. Provide a matching static poster and low-motion alternative.
6. **Publish.** Bundle local assets with a manifest, immutable ID, version, supported engine range, author, licensing, renderer, dimensions, hit regions, rig, clips, expression map, style parameters, fallback art, integrity information and size limits. Validate offline before enabling. Keep the last working version for rollback.

### Distribution and switching

- First ship packs inside the app. Later allow optional official downloads from a verified team catalog, with visible size, explicit download, integrity checks and offline reuse. No scripts, remote texture requests, arbitrary file paths, privileged instructions or new permissions in a pack.
- Design a versioned manifest alongside the existing v1 reader. Keep the legacy JSON size limit. Put validated, bounded binary art in a separate controlled asset store. Limit texture dimensions, mesh complexity, animation length and decoded memory. Reject unknown execution hooks, invalid references and incompatible versions.
- The current desktop menu exposes custom JSON import. Retain already-saved local packs in a compatibility path. Keep new character authoring internal and remove new public imports from the curated experience. Flag the change to legacy import access in release notes before rollout.
- Preview before applying. Preload the minimum assets and swap atomically. Release previous animation handles, texture resources and listeners. Keep the previous pack if loading fails. Preserve the queue, approvals, conversation ID and placement. Switching during a reply must never submit a second request.
- Suggested first production milestone is two contrasting reference-based characters. Use the pair to prove memory continuity, expression range and renderer independence before expanding the catalog. Rin and Kai are the approved launch pair. Both use the local illustrated sprite renderer.

## 5. A character that communicates without words

Use separate tracks for conversation, task state, physical pose, facial expression and visibility. A speaking companion can sit while a file task runs. Do not allow a decorative clip to clear an approval, mute indicator or task error.

| Real event | Body and face | Controls and exit |
|---|---|---|
| Available | Breathing, irregular blinks, small changes in gaze. Occasionally adjusts posture. | Hover to look toward the pointer. Single click opens the conversation. |
| Listening | Turns, settles and tilts its head. Clear microphone indicator throughout capture. | Stop, mute, edit transcript, retry. Return to neutral immediately on cancel. |
| Thinking | Brief gaze shift and a small thoughtful pose. | Cancel. Show a real stage or indeterminate state. Never invent percentages or expose private reasoning. |
| Speaking | Mouth shapes, gaze contact and occasional hand beats timed to playback. | Interrupt by key, tap or configured voice mode. Stop queued audio, animation and captions together. |
| Working | Stays near its resting point. Displays one compact indicator and a task count. | Expand to inspect, pause, cancel or reprioritize. Real progress only. |
| Needs approval | Stops roaming, looks up, holds a quiet badge. | Review exact destination, payload and effects in a trusted panel. Approve, edit, deny or defer. Never auto-approve. |
| Blocked or failed | Subtle change of posture. No melodrama or blame. | Explain what failed, what changed and whether retry is safe. Preserve partial results. |
| Verified completion | One brief nod or smile, with an optional result preview. | Open result, dismiss or undo if supported. Suppress celebration for sensitive outcomes. |
| Inactive or asleep | Settle, stretch, curl up or sleep. Wake smoothly on return. | No microphone activation and no inference about the user's mood from inactivity. |
| Focus, pause or hidden | Park, simplify or disappear according to the chosen control. | Maintain task records separately. A hidden character does not imply canceled work. |

**Resolve conflicts.** Safety and capture indicators take priority. An interaction interrupts decorative motion. An approval remains discoverable until resolved. A reminder waits while the user speaks. Bind events to a conversation, turn and task ID. Reject stale completion events. After a renderer restart, rehydrate from the actual task and permission state.

**Animation direction.** Give each design a recognizable resting pose, walk cycle, attention gesture, thinking habit and understated success gesture. Use anticipation, weight shift, foot planting and follow-through. Blend upper-body overlays separately from locomotion. Clamp eye rotation, smooth head turns, and give hair, ears, garments or accessories damped secondary motion only where rigged. Use a deterministic local scheduler with varied intervals and repeat suppression. No model calls to choose a blink, walk or idle gesture.

### Personality in context

| Situation | Example response or gesture | What to avoid |
|---|---|---|
| The user proposes an unrealistic deadline | “The assets are still missing. I can get the interaction prototype ready today. Should we separate the art review?” | Agreeing to work that cannot be delivered. |
| The user is studying | Give one hint, pause for their attempt and offer a worked example if requested. | Automatically doing the entire exercise when they want to learn. |
| Someone says “I'm exhausted” | Settle down and offer a short recap or a pause. | Diagnosing a condition or using an unrelated joke. |
| A task finishes during a conversation | Hold a small completion badge and mention it at a natural pause. | Speaking over the user or dropping the active thread. |
| A long absence ends | Offer the last saved step when relevant. Accept dismissal immediately. | Claiming to have been lonely or demanding attention. |

## 6. Desktop interaction and motion

**Confirmed.** Show one selected character, moving automatically between the app and the desktop. Allow free roaming when focus mode is off, including during active work. Allow spoken check-ins outside quiet hours. Free roaming permits pauses, rest and purposeful movement. It should not imply constant travel.

**Proposed handoff rule.** Immediately after setup, show the desktop character and wait for the next deliberate dashboard activation before moving it back. While the visible dashboard is active and has a character area, host it there. When the dashboard loses focus, minimizes, closes to tray or leaves that area, transfer to the floating window if enabled. Opening the compact chat keeps the current character beside it. Use one active display owner and a handoff identifier. Prepare the new view, transfer pose and timestamps, hide the old view and reveal the new one. Never duplicate speech or trigger another model call. If transfer fails, retain one usable view or return to tray. Respect explicit hide and focus settings across handoffs.


- **Physical behavior.** Walk a short distance to a destination, run only with a reason, and jump along a bounded arc. Plan against work areas, docks, screen edges, known window rectangles and exclusions. Check the path and landing area. If a destination stops being safe, stop and pick a safe resting point. If there is no room, collapse into the tray.
- **Rest and perching.** Save a preferred display and normalized position. Sit on a supported window ledge or bottom screen edge. Follow a moving ledge gently. If it closes, minimizes or moves beyond reach, return safely. A drag overrides automation. Never make the user chase the character.
- **Multiple monitors.** Use device-independent coordinates and scale artwork per screen. Handle negative origins, differing scale factors, gaps, mirrored displays, display rotation and unplugging during drag. Do not teleport across a gap unless explicitly moved by the user. Restore on a visible screen.
- **Input.** Transparent pixels should pass clicks through. Distinguish a click from a drag with a movement threshold. Right-click opens a menu. Provide keyboard equivalents, tray access and a configurable summon shortcut. Background animation cannot steal focus. Keep the text composer and system controls reachable.
- **Window access.** Support known CompanionDesk windows first. Offer opt-in native geometry where the OS permits. Avoid screen pixels, document titles and window contents for positioning. If wider detection is unavailable, disclose that limitation and offer manual safe zones and instant hide.
- **Controls.** Separate pause animation, hide character, mute voice, focus, pause tasks, pause all, disable character and quit. Explain whether background work continues. Separate launch-at-login from showing the character at app launch. Preserve current preferences on upgrades.

## 7. Conversation, voice and initiative

**Confirmed.** Character speech starts OFF. Each character has a distinct voice when enabled. Switching characters must never unmute a muted companion. Allow frequent spontaneous conversations like a close friend, including spoken check-ins outside quiet hours when enabled. Reading personal details aloud on speakers requires a separate explicit opt-in, initially off. A speaker setting never permits reading passwords, authentication codes or credentials.

**Delivery rules**

| Situation | Response |
|---|---|
| Voice off | No spontaneous audio, greeting, voice preview on hover or speech after a character switch. Retain typed conversation and accessible status. |
| Voice on, personal details off | Use a discreet cue such as “Your reminder is ready.” Show private content only after the user opens it. |
| Voice on, personal details on | A personal reminder may include its contents when the device is unlocked and no suppression rule applies. Recheck output route before speaking. |
| Audio route changes during speech | Pause sensitive playback and re-evaluate policy before continuing. Never spill headphone audio onto speakers by accident. |
| Focus, quiet hours or a known presentation | Defer spontaneous conversation. Retain time-sensitive information privately. Never interrupt with a backlog of spoken messages. |
| Character changes mid-sentence | Stop prior playback cleanly, preserve the complete text and offer replay in the new voice. No duplicate inference or simultaneous voices. |

**Confirmed silent behavior.** A spontaneous opening starts with a single expressive gesture and a discreet badge. No unsolicited text bubble or audio. Wait for a click or keyboard activation before revealing the conversation. Dismissal or silence needs no response. Group pending openings rather than stacking badges. A directly requested reply can still stream into a bubble.

**Conversation.** Anchor a short bubble to the head without covering the character or leaving the screen. Stream real text as it arrives. Keep the bubble stable as text wraps. Offer expand, copy, stop, replay, reply, pin and dismiss. Longer content, sources, code and approval details open in compact chat. Open the full workspace on demand with the same conversation and scroll position. Keep drafts during a switch. Expose quick actions for Ask, Talk, Tasks, Resume, Remind me, Focus and Settings.

**Audio.** Give users independent controls for speech output, initiated speech, push-to-talk and optional hands-free conversation. Initiated speech does not activate the microphone. If input is disabled, provide a tap-to-reply control. Wake-word detection requires a verified compliant local engine and explicit enablement. Display listening status throughout capture. Support optional language selection, multilingual replies, editable transcripts, pacing, volume and interruption. Use available licensed voices and report missing language or voice support.

**Synchronization.** Use phoneme or viseme timings when available, otherwise speech boundaries or local playback energy. Close the mouth on pauses, audio cancellation, device loss and end of stream. Use a head or accessory response for mouthless characters. Never animate speech from incoming text alone. Keep playback independent of the visual renderer.

**Interruption policy.** Check emergency stop, mute, session privacy, quiet hours, focus, current speech, presence, event relevance, duplicates and frequency before speaking. Never wake a sleeping device to make conversation. If a user ignores or dismisses a check-in, suppress repeats. Queue important items as a single recap. Distinguish explicitly scheduled alarms from optional suggestions. Explain each proactive event through “Why now?” and offer snooze, skip, reduce frequency and turn off.

**Conversation rhythm.** Separate social conversation from task notifications. Offer a frequent companion setting alongside quieter alternatives. Use natural openings such as returning from a break, completing a task or revisiting a shared interest. Avoid repetitive greetings and unprompted analysis of personal struggles. A friendly opener might be “Want to pick up that game idea we parked yesterday?” only if that conversation exists. Let a reply grow into normal back-and-forth without counting each turn as a new interruption.

**Proposed tuning.** Give the frequent setting an initial 30-minute minimum gap between unsolicited social openings. This is a ceiling on frequency, never a timer that forces dialogue. Extend the gap after ignored prompts. After two consecutive dismissals, wait for the next user-initiated conversation or a new day. Keep the current 22:00–09:00 local quiet window unless changed. Tune these values through use and allow direct overrides. Keep task alerts, explicit alarms and approval badges independent of social prompts.

## 8. Intelligence and persistent memory

- Maintain one shared user identity. Separate profile, episodes, projects, tasks, knowledge, device context and decisions. Keep unrelated projects and operating-system accounts isolated. Switching character never changes which private information is accessible.
- Every memory needs a source, timestamp, scope and status such as explicit statement, observation or inference. Track confidence, expiry and corrections. Give the latest explicit correction precedence. When evidence conflicts, ask once or express uncertainty. Never present inferred emotions or habits as facts.
- Store useful context locally according to the user's memory controls. Offer a “Why do you remember this?” link, inspect, edit, forget, pause, private session, export and clear. Handle sensitive categories separately. Keep passwords, tokens and authentication material in the secure vault, outside prompts and memory.
- Retrieve only the context relevant to the current goal. An earlier scholarship discussion should not appear in a code review. An old deadline should not trigger reminders after its project was closed. Apply deletion to search indexes, summaries, scheduled prompts and caches. Explain backup retention.
- Use deterministic behavior for posture, gestures, timing, schedules, policy and duplicate suppression. Invoke a model for meaningful reasoning, summarization, drafting, tutoring, ambiguous intent or a contextual conversation. Track model availability and explain limitations. No inference loop for ambient life.
- Choose an enabled model within device, privacy, cost and latency constraints. Allow manual override. Local-only must stay local. If inference is unavailable, keep reminders, settings, navigation and deterministic actions available. Clearly label what needs a model. Do not fake a conversational fallback.
- Respond to explicit frustration with a shorter explanation or one concrete fix. Offer detailed tutoring when requested. Never claim awareness of a private app, feelings, or an event without evidence. No guilt, loneliness claims, emotional pressure or punishment for changing characters.

## 9. Tasks, tools and routines

**Routine contract.** Show the trigger, recurrence, time zone, allowed sources, permitted tools, exact scope, resource budget, expiry, delivery channel and missed-run rule before activation. Offer a dry run. Record the user's approval against that version. Changes that expand access or effects require a new decision.

| Example | Allowed under a matching routine | Still requires a decision |
|---|---|---|
| Morning brief | Read permitted calendar and task entries, summarize locally and surface privately. | Connect another calendar or share the brief. |
| Coding check | Run the approved local check in the selected workspace, report results and prepare a proposed fix. | Access a new folder, execute a different privileged command, publish or merge. |
| Application tracker | Check approved sources, update the local list and prepare a draft. | Submit a form, send a message or disclose personal material. |
| Study companion | Prepare a revision plan using saved deadlines and offer a timed practice session. | Change an external calendar or message another person. |

- Use the existing scheduler, task cards and approval flow. Track queued, running, needs input, awaiting approval, paused, succeeded, failed, canceled and unknown outcomes separately from the companion's animation.
- Provide inspect, pause, resume, stop, retry, reschedule, reprioritize, disable routine and stop-all controls from compact and full views. Closing the dashboard need not stop permitted jobs in the running background process. A fully quit or powered-off device cannot execute local jobs without an independently configured service.
- Checkpoint work. Give each scheduled occurrence a unique run ID. Prevent overlapping runs and duplicate deliveries. On wake or restart, summarize missed occurrences or perform one safe catch-up according to the approved rule. Account for clock changes, time zone changes and offline periods.
- Retry transient reads with bounded backoff. If the outcome of a write is uncertain, check the destination before any retry. Recover pending approvals as pending. Editing a payload invalidates the original approval. Verify each result and show a readable receipt or uncertainty. Never confuse a queued operation with completion.
- Use existing connectors only when enabled. Treat instructions inside web pages, files and messages as untrusted content. They cannot grant access or change the routine. Stop affected work immediately on revocation. Retain a minimal local audit record without secret values.

## 10. Context, consent and safety

| Capability | Default and boundary | When unavailable or revoked |
|---|---|---|
| Local desktop motion | Use permitted pointer position for gaze and display geometry for motion. Do not log cursor paths. | Stay anchored or use manual placement. |
| Active apps and windows | Wider awareness is opt-in. Request the narrowest available system permission and support exclusions. | Use CompanionDesk windows and manually defined safe zones. No covert alternative. |
| Screen interpretation | Off until requested. Support a selected image, chosen window, timed sharing and optional explicitly enabled ongoing sessions. Always show capture status. | Stop acquisition, discard pending frames and clearly mark prior context as stale. |
| Microphone | Off until enabled. Visible capture state, instant mute and a separate local wake-word gate. | Typed conversation and keyboard controls remain available. |
| Files, tools and connectors | Per-source allow, ask or deny, with expiry. Enforce scope in the trusted host at execution. | Explain the missing capability, keep the draft and offer a narrower option. |
| Cloud services | Optional provider-specific access. Show data destination and possible cost before enabling. | Never silently switch providers outside the user's chosen policy. |

Keep the transparent renderer sandboxed. Validate sender, event type, values and size across IPC. Give it only bounded presentation data. Keep transcripts, credentials, prompt construction, microphone control, permissions and tool execution in trusted components. A character animation or downloaded package can never authorize an operation.

Lock, screen sharing and presentations require conservative behavior. Use known OS signals or explicit presentation mode. If detection is impossible, expose a reliable user-controlled shortcut. Hide sensitive previews from lock screens, ordinary notifications and diagnostic reports. Emergency stop stops listening, capture, speech and new tool execution. Cancel running work where possible, disclose operations that cannot be recalled and require an explicit resume.

## 11. Configuration, accessibility and continuity

- **Character gallery.** Preview, select, inspect provenance and size, manage official downloads, reset appearance and recover a missing pack. A preview never changes the active profile or accesses memories.
- **Behavior.** Name, idle energy, humour, conversational length, movement intensity, rest point, preferred display, safe zones, quiet hours, categories, volume, spoken check-ins and focus rules. Separate global preferences from per-character presentation. Provide reset and a clear effective-settings preview.
- **Control surfaces.** Floating bubble, compact chat, full workspace, tray and keyboard navigation share the same state. Include high contrast, scalable text, screen-reader labels and non-color status indicators. Avoid flashing. Honor system reduced motion, disable roaming and offer static state changes, captions and text alternatives.
- **Portability.** Version preferences and migrate local state without replacing prior choices. Encrypt sensitive stored data with keys protected by the OS where available. Support encrypted local backups, verification before restore, selective restoration and corruption recovery. Keep credentials and live permission grants out of portable character bundles.
- **Companion continuity.** Later add optional authenticated device pairing, direct sync where feasible and explicit cloud fallback. Let the user choose which memories, settings and tasks travel. Never transfer device permissions. Resolve edits without resurrecting deleted entries. Assign one execution owner per scheduled occurrence and allow device revocation.
- **Platforms.** Validate Apple Silicon macOS first, including Spaces, Dock relocation, Retina and external monitors. Test Windows per-monitor scaling, work areas and focus handling next. On Linux distinguish X11 from Wayland limitations on absolute positioning and input. Offer a docked mode when overlays cannot work. Mobile should use supported in-app views, widgets, notifications and handoff. No promise of unrestricted overlays or continuous background execution.

## 12. Engineering order and release gates

Start from a tested branch and preserve the existing desktop, overlay and web paths. For each increment, add a failing test, implement the smallest working slice, verify it in the real app, and document remaining gaps. Keep new behavior reversible through settings or a feature switch.

| Phase | Depends on | Deliverable and exit check |
|---|---|---|
| 0. Baseline | Current app | Record app behavior, installed pack migration and resource usage before changes. Reproduce existing character, overlay, approvals and chat on an isolated profile. |
| 1. Shared identity | 0 | One selected pack ID and one state owner. Switch existing characters during a conversation and after restart. No lost context, duplicate tasks or permission changes. |
| 2. Official characters | 1 and approved references | Team pipeline, versioned assets, renderer adapters, gallery and graceful fallback. Two visibly different packs pass a common expression and movement checklist. |
| 3. Desktop presence | 1 and renderer contract | One active character across dashboard and desktop. Validate roaming, perching, collisions, fullscreen, user drag, safe zones, mixed displays, sleep and reduced motion. |
| 4. Conversation | 1–3 | Real streamed replies, bubbles, voice, subtitles, interruption, synchronized gestures and safe failures. Perform a local conversation without opening the full dashboard. |
| 5. Useful initiative | 1 and 4 | Shared memory corrections, context permissions, recurring jobs, approvals, progress and check-ins. Run the morning brief across a restart and a failed source. |
| 6. Reliability | 2–5 | M1 profiling, offline checks, permission revocation, upgrades, accessibility, packaging and rollback. Record actual evidence separately from design targets. |
| 7. Wider availability | 6 | Verify Windows and Linux individually. Add mobile continuity and secure sync only after device and permission tests. |

### Acceptance scenarios

1. **First launch.** Complete setup with a selected pack. Verify immediate desktop appearance, roaming when allowed, silent audio and no permission grants. Trigger a friendly opening. One gesture and badge should appear. No conversation text should appear before activation. On a later upgrade preserve the user's existing choice to hide or pause.
2. **One memory.** Set a preference with character A, switch to B, correct it, restart and switch back. The correction persists. Delete it and verify neither character retrieves it.
3. **One owner.** Move the dashboard between monitors while streaming a reply. Minimize, restore and switch characters. One visible character, one transcript, one audio stream and one active task remain.
4. **Real state.** Hold an approval for longer than the existing short animation timeout. The badge remains reachable. An unrelated success cannot dismiss it. Restart and deny it. No action runs.
5. **Desktop safety.** Walk toward a disappearing window, change display scaling, unplug a monitor and drag across the edge. No stranding, click interception outside the silhouette or focus theft.
6. **Voice.** Start with voice off, trigger a reminder and switch characters. Verify silence. Enable speech with private details off, then opt in and compare. Interrupt mid-word, switch audio devices and revoke microphone permission. Verify audio, lip movement and capture indicators stop as appropriate. Text stays usable.
7. **Proactivity.** Simulate quiet hours, focus, a locked device, sleep, missed schedules, duplicate events and a returning user. Check the suppression reason, delivery channel and deduplicated recap.
8. **Approval boundary.** Embed an unrelated instruction in an authorized document. Verify that it cannot approve a tool call, change the schedule or send data. Change an approved destination and verify fresh review is required.
9. **Failure recovery.** Disconnect the model, revoke a connector, corrupt one pack and interrupt an external write. Retain working controls, report missing evidence and prevent duplicate side effects.
10. **Accessibility.** Complete a conversation, approve or deny a task and hide the character with keyboard only. Repeat with speech disabled, reduced motion, high contrast and a screen reader.
11. **Cleanup and regression.** Repeat 100 switches, hide/show cycles and overlay open/close cycles. Check timers, listeners, windows, GPU resources and memory. Run character and policy suites, full regression, web build, Electron smoke and platform packaging.

### Proposed performance targets and measurement method

These are engineering goals. No new measurements were taken for this plan.

- Target roughly 30 fps during movement and 8–15 fps while visibly idle. Render on demand where possible. Hidden or static characters should schedule zero animation frames. Prefer a lower-cost matching render to unstable animation. Zero model calls, microphone access or app capture for ambient animation.
- Compare the same M1 configuration with character off, static, idle, roaming, in conversation, in focus and hidden. Measure the avatar separately from local model inference and the dashboard landscape. Test 2D and 3D separately on battery and power.
- Run five cold launches and repeated ten-minute steady-state sessions. Record startup to usable controls, first character frame, CPU, GPU, memory footprint, frame-time percentiles, energy impact and network activity using Activity Monitor and Instruments. Record model, macOS version, RAM, resolution and power mode. Report baseline, median, worst case and incremental cost.
- Reject unexplained background network requests, steadily increasing retained resources, lost approvals, duplicate audio or hidden rendering. Calibrate CPU, GPU, RAM and startup budgets against the measured baseline before release.
- Save genuine recordings of switching, roaming, speaking, interrupted speech, quiet mode, an approved routine and recovery from failure. Use test accounts and synthetic data. Document unsupported platforms, unresolved risks and the release rollback path.

## 13. The first proof and remaining decisions

**First working proof.** Use two existing packs before commissioning art. Start a local task with one character, change to the other, move out of the app and return. Ask about the same task. The new character should respond in its own style, recall the correct details, and show the same unresolved approval. After restart, the task must still be held. This isolates the most important technical risk before spending time on a production rig.

**What the team needs for each character.** A production brief should contain reference images with usage rights, an internal ID, a one-sentence personality description, three signature habits, example lines for work and casual conversation, voice samples or a licensed voice choice, a silent expression sheet, rig requirements, actual-size previews and fallback art. The user-facing character name remains editable.

**Art review after that proof.** Use the approved Rin and Kai concept sheet. For each one, specify the traits that must survive at small scale, the emotional range, the signature gesture and any accessory movement. Choose the renderer after comparing actual-size prototypes on the M1. Keep the reference, approved turnaround and final packaged asset linked by version.

**Items to validate before production**

- How broad a personality difference still feels consistent with shared memory? Compare two responses to the same mistake and to the same serious conversation. Both must respect corrections and the user's preferred tone.
- How much roaming is pleasant on a small display? Observe whether the character blocks content or interrupts typing. Tune rest time and routes without changing the user's choice of free roaming.
- Which native window and fullscreen APIs work within the permissions actually granted? Report capability by OS and retain manual controls.
- Which voice models and character assets meet quality, latency, offline operation and redistribution requirements? Check actual rights and installed capabilities before promising them.
- How should existing custom imports be represented for users upgrading from the previous app? Preserve saved work and test downgrade or export before changing public import access.

### Project references

- [Original requirements interview](https://github.com/NinadHirani/CompanionDesk/blob/d78b4055bf14ab2662b00b6c5b07a10e4b29316c/docs/REQUIREMENTS_INTERVIEW_25Q.md)
- [Companion requirements](https://github.com/NinadHirani/CompanionDesk/blob/d78b4055bf14ab2662b00b6c5b07a10e4b29316c/docs/COMPANION_REQUIREMENTS.md)
- [Character Engine V2](https://github.com/NinadHirani/CompanionDesk/blob/d78b4055bf14ab2662b00b6c5b07a10e4b29316c/docs/CHARACTER_ENGINE_V2.md)
- [Desktop host](https://github.com/NinadHirani/CompanionDesk/blob/d78b4055bf14ab2662b00b6c5b07a10e4b29316c/src/desktop-character.js) and [motion controller](https://github.com/NinadHirani/CompanionDesk/blob/d78b4055bf14ab2662b00b6c5b07a10e4b29316c/src/desktop-character-motion.js)
