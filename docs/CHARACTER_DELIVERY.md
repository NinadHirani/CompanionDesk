# Rin and Kai delivery notes

See [the questionnaire plan](CHARACTER_PLAN.md) for the full design and acceptance scenarios. This branch implements the initial team collection, character handoff, local check-ins and the live alpine landscape.

## Run and review

Use Node 22 and npm ci, then npm start. On a new desktop profile choose Rin or Kai in setup. After the interview, the character appears on the desktop unless declined. Existing installations retain their previous choices. Use About me → Character to change the look, show or hide the floating window, choose behavior and configure a daily brief. The 3D option applies to Pip. Web builds use npm run build:web and support in-page character choice only.

Click the character for the real quick conversation. Right-click the floating character to jump, rest, perch, move to a display, choose a legacy character or disable the window. Dragging changes its resting point. After the first desktop appearance, focusing an empty dashboard chat moves the selected anime character there. Switching away returns it to the desktop. Focus mode hides it. Hide persists through restarts. Show desktop character or explicitly enable Show at app launch to restore it.

Rin and Kai share the user's memory stores, local prompt builder, deadlines, access controls and existing task engine. Local model style comes from a fixed allowlist. Appearance never supplies a model prompt. Existing minimized cloud behavior is unchanged. Quick chat defaults to one-off questions. Enable Keep this chat locally before asking to continue a thread in the overlay, including across character changes. Open in dashboard loads that saved history. Stop answer, Escape and hiding the overlay invalidate the active stream. Screen questions remain separate. History is excluded from cloud fallback. A canceled request may retain the submitted question in a saved thread.

## Local assets and animation

The team collection uses two original generated WebP sheets under renderer/cast, based on the approved concept art. Each contains twelve illustrated poses. The renderer draws cropped frames on a transparent canvas, mirrors the gait and varies gesture timing. Front-facing eye, blink and mouth regions are separate drawing layers. Nearby pointer movement directs the eyes. Word timing uses available speech boundaries and bounded duration estimates, with rhythmic fallback when boundaries are absent. The team pack table in renderer/cast.js records version, license, voice, crop data and integrity digests. src/character/verify.js checks the installed WebPs at desktop startup. A corrupt selected pack reverts to Pip. These checks detect file damage. They do not authenticate downloads. The front view uses an articulated 2D hierarchy with independent joints for shoulders, elbows, wrists, hips, knees, ankles, neck, hair and clothing. Walking, sitting, sleeping and other side poses use illustrated frames. These packs have no 3D turnarounds. Manual English readout on macOS can map native phoneme events to six mouth shapes if the installed voice exposes a usable phoneme map. Unsupported voices keep the Web Speech fallback. Pip retains optional 3D in the dashboard. Previously saved custom data remains readable. New public JSON imports are retired under the team-only decision.

The landscape has separate cached and animated layers. Only visible landscapes animate. Reduced motion, pause and page visibility stop the motion clock. The motion toggle is local to the device.

## Privacy and limits

Speech is off by default. The Read answers aloud setting enables manual readout. Spoken check-ins require an additional opt-in, a local system voice and the selected character. Personal details require another explicit switch. The daily brief uses the count of open items dated today. It does not read raw event titles aloud. Speech never grants microphone access. System voice availability and language affect the result.

The optional daily brief is a local read-only routine. The existing minute scheduler checks the approved local time and records one occurrence per date. It waits for an active runtime, visible enabled character, a returning user, quiet hours to end and no foreground conversation. It does not run while the computer is off. Missed days are skipped. Social gestures wait at least 30 minutes and stop while a badge is unanswered. A pending badge survives a same-day restart without replaying audio. A failed brief source leaves the slot open for a retry. Invitations use local rules. User replies use the actual assistant. No model runs to animate the character.

Desktop geometry defaults to display work areas and CompanionDesk windows. A 96 × 116 alpha mask covers artwork and visible controls. This is sampled and can lag rapid cursor movement.

On macOS, About me → Character → Use focused window edges opts into a session-only read-only helper. With Accessibility access it samples focused window geometry approximately once a second. Use the tray to sit on an eligible window. The character returns to its work area when the edge disappears and hides for recognized fullscreen windows. Lock, focus mode, animation pause and quick chat suspend sampling. Hide and quit revoke this app's opt-in. Revoking OS permission stops the helper at its next read. No automatic OS permission prompt. Build on macOS with Xcode command line tools. The build creates an arm64 and x86_64 universal executable for macOS 12 or newer. Linux and Windows retain the work area and own-window implementation. Use Focus mode for unsupported fullscreen windows.

Cross-device character sync, signed downloadable packs, native mobile overlays and general autonomous workflow expansion remain outside this delivery. Existing permission checks and external-action approvals remain in force.

## Mac integration evidence

- The [Apple Silicon review run](https://github.com/NinadHirani/CompanionDesk/actions/runs/53278166609) mounted and verified an ad hoc arm64 DMG on a virtual M1 with 7 GiB RAM. From the harness launch, setup appeared after 10.37 seconds and the character appeared after 16.12 seconds including automated onboarding. Four short samples per mode with scenery paused showed 1.61–2.10% summed Electron CPU at idle, 0.43–1.44% in focus and 0.39–0.48% hidden. Total process working sets ranged from 861 to 892 MiB and include shared pages. GPU compositing was enabled. GPU utilization, energy and physical hardware behavior were not measured.
- The [speech integration job](https://github.com/NinadHirani/CompanionDesk/actions/runs/53277371973/job/164991894680) used a synthetic English question, Whisper.cpp tiny.en and local Ollama Qwen2.5 0.5B. Rin answered Paris and Kai answered France from the same stored thread. No physical microphone or personal audio was used. The review runner exposed no compatible native phoneme map, so native lip timing needs separate validation.
- Use the [review workflow](../.github/workflows/character-preview.yml) for the latest tested artifact. Test builds have no Developer ID notarization.

## Verification

Run npm test, npm run build:web and npm run smoke. Verify both themes, pause and reduced motion, first run, character switching, approved routines, sleep and restart in a separate profile. Before shipping, verify local inference, voice routing, lock and wake, task recovery, physical displays, screen reader, battery and M1 performance using the measurement protocol in the plan. A headless run is not a hardware benchmark.


## Evidence and remaining acceptance work

The Linux regression harness in scripts/check-character-linux.cjs needs Playwright available to Node as a development tool. After building the renderer run `node scripts/check-character-linux.cjs` on an isolated Linux test host. It uses a temporary profile, headless Chromium with software rendering and a loopback protocol fixture. Never treat its test replies as model output. The harness does not need a paid account or model. It disables Chromium sandboxing only for this isolated headless test.

| Scenario from the plan | Evidence in this revision | Remaining validation |
| --- | --- | --- |
| First launch | Linux setup, silent defaults, desktop selection and roaming | Clean M1 install and real model setup |
| Memory | Corrected memory survived restart and switching, deletion verified | Real inference following a correction |
| One owner | Handoff and thread expansion in Electron | Streaming across physical displays |
| Approvals | Existing runtime tests and suppression during pending approval | Full restart with an outstanding real task |
| Desktop safety | Mask, geometry, invalid bounds and overlap tests | Physical pointer, Spaces, scaling, monitor unplug and AX permissions |
| Voice | Word timing, local presets and stale boundary tests | Real microphone, device interruption and audio latency |
| Initiative | Lock, focus, quiet, duplicate, restart and failed source tests | Real reminders over sleep and wake |
| Approval boundary | Existing permission and approval regression suites | Full hostile-document scenario with an isolated connector |
| Recovery | Corrupt pack verification, provider cancellation and unavailable geometry tests | Interrupted external write and connector recovery |
| Accessibility | Reduced motion and keyboard chat controls | VoiceOver, high contrast and keyboard-only approvals |
| Cleanup | 100 switches, hide/show and overlay open/close cycles in Electron | Sustained M1 CPU, GPU, memory and battery measurements |

The second Linux stress run kept three windows, seven processes, one lock listener and three IPC event names. Summed process working sets rose from 1,015 to 1,027 MiB. Working sets include shared memory and software rendering. These two samples cannot rule out a leak or establish an M1 budget. No on-device performance claim is made.
