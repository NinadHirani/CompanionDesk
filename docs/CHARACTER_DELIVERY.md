# Rin and Kai delivery notes

See [the questionnaire plan](CHARACTER_PLAN.md) for the full design and acceptance scenarios. This branch implements the initial team collection, character handoff, local check-ins and the live alpine landscape.

## Run and review

Use Node 22 and npm ci, then npm start. On a new desktop profile choose Rin or Kai in setup. After the interview, the character appears on the desktop unless declined. Existing installations retain their previous choices. Use About me → Character to change the look, show or hide the floating window, choose behavior and configure a daily brief. The 3D option applies to Pip. Web builds use npm run build:web and support in-page character choice only.

Click the character for the real quick conversation. Right-click the floating character to jump, rest, perch, move to a display, choose a legacy character or disable the window. Dragging changes its resting point. After the first desktop appearance, focusing an empty dashboard chat moves the selected anime character there. Switching away returns it to the desktop. Focus mode hides it. A hidden desktop window and an explicitly disabled app startup are separate controls.

Rin and Kai share the user's memory stores, local prompt builder, deadlines, access controls and existing task engine. Local model style comes from a fixed allowlist. Appearance never supplies a model prompt. Existing minimized cloud behavior is unchanged. Overlay questions use shared memory retrieval but retain the existing single-turn overlay contract. Use dashboard history for a continuing thread.

## Local assets and animation

The team collection uses two original generated WebP sheets under renderer/cast, based on the approved concept art. Each contains twelve illustrated poses. The renderer draws cropped frames on a transparent canvas, mirrors the gait and varies gesture timing. Mouth opening uses speech boundary events with a timed fallback. These are pose animations. They do not provide phoneme-level sync, independently rigged hair and limbs, continuous eye tracking or complete 3D turnarounds. Pip retains optional 3D in the dashboard. Previously saved custom data remains readable. New public JSON imports are retired under the team-only decision.

The landscape has separate cached and animated layers. Only visible landscapes animate. Reduced motion, pause and page visibility stop the motion clock. The motion toggle is local to the device.

## Privacy and limits

Speech is off by default. The Read answers aloud setting enables manual readout. Spoken check-ins require an additional opt-in, a local system voice and the selected character. Personal details require another explicit switch. The daily brief uses the count of open items dated today. It does not read raw event titles aloud. Speech never grants microphone access. System voice availability and language affect the result.

The optional daily brief is a local read-only routine. The existing minute scheduler checks the approved local time and records one occurrence per date. It waits for an active runtime, visible enabled character, a returning user, quiet hours to end and no foreground conversation. It does not run while the computer is off. Missed days are skipped. Social gestures use a 30-minute minimum gap and back off when ignored. Invitations use local rules. User replies use the actual assistant. No model runs to animate the character.

Desktop geometry covers display work areas and CompanionDesk windows. Other applications are not monitored. Third-party perching and fullscreen detection, pixel-perfect hit masks, cross-device character sync, signed downloadable packs, native mobile overlays and general autonomous workflow expansion remain outside this delivery. Existing permission checks and external-action approvals remain in force.

## Verification

Run npm test, npm run build:web and npm run smoke. Verify both themes, pause and reduced motion, first run, character switching, approved routines, sleep and restart in a separate profile. Before shipping, verify local inference, voice routing, lock and wake, task recovery, physical displays, screen reader, battery and M1 performance using the measurement protocol in the plan. A headless run is not a hardware benchmark.
