# CompanionDesk Studio

Run `npm ci` and `npm start` for desktop. Use `npm run build:web` before serving the web folder or updating the Capacitor app. Both builds compile the shared interface from ui/studio.js, copy the two Latin variable font subsets, and include upstream licenses. The script uses pinned local dependencies. No CDN or additional IPC channel is required.

## Character controls

Use About me → Character to change the active character. Rin and Kai use the
local Canvas rig. Pip retains the optional 3D rendering path. Quick chat starts
as a one-off exchange. Select Keep this chat locally to save a thread and use
Open in dashboard to resume it. Stop answer retires an active request. Screen
questions remain separate. See [character delivery](CHARACTER_DELIVERY.md).

## Using the redesigned interface

- Cmd/Ctrl K searches loaded chat titles and navigation actions. Arrow keys select a result and Enter opens it. Escape closes the dialog. Cmd/Ctrl N opens a new thread.
- The conversation title opens the picker and rename/delete controls. Quick prompts insert a draft for review. Planner opens the existing proposal flow on desktop. Running a proposal still requires its own approval.
- About me includes jump links to local setup, profile, voice, memory, privacy and provider settings where available.
- Workspace uses expandable connector disclosures. Search only filters the local list. Opening an entry does not activate it.
- Select a day in Today to prefill the deadline form. A dot marks a date with an upcoming deadline. Saving requires Add deadline.
- Light, system and dark controls live at the foot of the desktop sidebar and under About me on compact screens. The choice stays on this device. The overlay follows changes and offers draft shortcuts without submitting text or starting screen capture.
- The landscape follows the OS color scheme by default. The empty desktop chat renders Pip with React Three Fiber on demand. Pip follows the cursor within the chat and gives a short wave on hover, click or keyboard activation. The renderer sleeps between blinks and gestures. Web, compact layouts, reduced motion, WebGL failure and 3D opt-out use a static illustration. The separate desktop companion uses Canvas 2D. Selecting a different desktop pack does not change the dashboard mascot.

## Release checks

Run `npm test`, `npm run build:web` and `npm run smoke`. In a clean test profile, check both color schemes, keyboard search, an existing conversation, empty chat, planner and the floating overlay. Verify Workspace returns its real rows and connector disclosures, with zero automatic connections. Check the short mobile viewport and a narrow desktop window. Recheck local generation, voice, transparency, scaled monitors and energy usage on physical hardware before release.
