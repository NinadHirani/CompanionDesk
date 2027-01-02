# CompanionDesk Privacy Policy (draft)

Last updated: January 2, 2027.

CompanionDesk is a local-first personal AI companion.

- **We collect nothing.** CompanionDesk has no accounts, no analytics, no
  telemetry, and no servers. The developer operates no backend that receives
  your data.
- **Your data stays with you.** Notes, optional profile details, deadlines you
  add, settings, any documents or syllabi you import, and the activity log below
  are stored on your device: a SQLite database and a markdown folder you own.
  Deleting the app's data erases everything permanently.
- **What it remembers about you.** Things you tell the assistant live in a
  plain markdown file on your device (`_about-me.md`). You can read, edit or
  delete any line. Suggestions to remember something are made by the local
  model only and saved only if you accept them.
- **Voice.** If you use the Speak button, your voice is recorded in memory,
  converted to text by a program on your device (whisper.cpp), and the
  recording is deleted immediately. It is never sent anywhere.
- **Quick conversations.** Keep this chat locally saves typed or transcribed
  turns to local history. It starts unchecked on each new overlay session.
  Screen questions stay separate. Earlier saved chats remain until you delete them.
- **Desktop character.** The character uses cursor coordinates near its own
  surface and system idle time. An optional macOS Accessibility helper can
  check the focused window's bounds and fullscreen state for this session.
  The helper reads no titles, document text or screenshots. Geometry stays
  in memory. Hiding the character or quitting turns the option off. Check-in
  badges store a type and local date, with no text or audio.
- **Window questions.** If you click Screen and pick a window, one screenshot
  of only that window is taken, handed to a local model on your device, and
  discarded. You see a preview and the window's title while it is sent. It is
  never saved or sent anywhere, and the cloud fallback is never used for
  screenshots. Windows that look like password managers or sign-in forms cannot
  be chosen, but this is a title check and is not complete protection.
- **Calendar.** A calendar file you import is stored on your device only and
  is shown to the local model, never to the cloud fallback.
- **Optional grades & courses.** If you use the optional course and syllabus
  tools, scores and target grades you enter are stored on your device only and
  are never sent anywhere.
- **Activity log.** When you mark an item done, the app records which item
  and when, on your device only, to work out how early you usually finish.
  You can turn this off or clear it in the app at any time.
- **Optional local diagnostics.** Off by default. If you enable them, the
  desktop app keeps at most 100 records containing a fixed event category,
  component identifier, and timestamp in your local app profile. No message,
  stack trace, prompt, file, token, or personal content is included. On the
  web/Android shell, these records stay in the current page's memory. Inspect,
  copy, or clear the records yourself; disabling diagnostics clears them.
  Nothing is automatically uploaded. Optional Ollama recovery checks the
  local runtime only and can request a launch of an installed macOS app.
- **AI processing you control.** By default the app asks a local model running
  on your own machine (Ollama), which sends nothing anywhere. If you add your
  own Google Gemini API key as an opt-in fallback, nothing is sent to Google
  automatically: after a local failure, the app asks you to confirm it for
  that one question, and the confirmation states exactly what would be sent.
  By default that is a minimized prompt: your question, the assistant rules,
  and your upcoming schedule context (and course context only if you use the
  optional course tools); your calendar entries, your name, optional profile
  details, saved memories and activity habits are NOT sent. If you switch on the
  setting that shares full personal context, those categories may be sent,
  and the confirmation names them before you decide. Your conversation
  history and any screenshots are never sent to Google in either mode, and
  document/syllabus import and screen questions never use the cloud at all. The
  app works fully without any key.
- **No third-party trackers.** The app loads no advertising or tracking code.
- **Children.** CompanionDesk is a general-purpose personal AI companion and
  does not knowingly collect personal information from anyone, because it
  collects no information at all.
- **Contact.** Questions: the project's repository maintainer.

Note for the owner: both stores require this policy to be reachable at a
public URL before review; host it (e.g. GitHub Pages of the private repo is
not public — use any static host) and paste the link into the store forms.
