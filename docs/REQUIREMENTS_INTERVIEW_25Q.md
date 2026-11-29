# CompanionDesk 25-Question User Requirements Interview

Verbatim record of the complete 25-question requirements interview, answers by Ninad Hirani, recorded 29 November 2026. Referenced from docs/REQUIREMENTS_BASELINE.md as the authoritative user-requirements source for the remaining M0-M9 implementation. Conflicts with existing architecture are flagged and resolved by proposal, never by silently weakening these requirements.
Master user-requirements specification: the complete 25-question requirements interview with Ninad Hirani's answers, recorded 29 November 2026. This is the authoritative baseline for the remaining M0-M9 implementation. If implementation discovers a conflict with existing architecture, the conflict is flagged and a solution proposed rather than silently weakening these requirements.

## 1. Memory & Personalization

### Q1. How should CompanionDesk store your data?
Answer: A - Local-first

- Conversations, memories, preferences and personal data stored locally by default.
- Core functionality should not require cloud infrastructure.
- Cloud AI can be used when configured.
- Cloud sync remains optional.
- Architecture should support optional encrypted sync later.

### Q2. How should CompanionDesk remember things about you?
Answer: A - Automatic memory

- Automatically learn useful preferences, facts, projects, goals and context.
- Retain information that helps future conversations.
- Provide a memory dashboard.
- Allow reviewing, editing, deleting, pausing and clearing memory.

### Q3. Should it automatically remember sensitive personal information?
Answer: C - Automatically remember it, with controls in Settings

- Personal understanding should become increasingly deep.
- Sensitive personal memories are included in the personalization system.
- User must have control through Settings.
- Memories should be distinguishable as facts, statements or AI inferences.

### Q4. How should it handle saved credentials?
Answer: Dedicated secure credential vault, biometric protection and configurable authorization periods

- Save credentials securely for future use.
- Never expose them in chat or ordinary UI.
- Never expose credentials in logs, memory summaries, debug output or notifications.
- Separate vault from conversational memory.
- OS-backed secure storage.
- Biometric authentication where supported.
- Explicit permission to use credentials.
- User may authorize a session or configure a trusted period.
- Authorization automatically expires.
- Re-lock immediately on request.
- Credentials should not enter model context.

### Q5. How should it handle other sensitive personal information?
Answer: C - Deeply personal memory

CompanionDesk should understand you increasingly over time:

- Personality.
- Values.
- Preferences.
- Thinking and decision-making patterns.
- Emotional patterns.
- Important relationships.
- Ambitions and goals.
- Habits and routines.
- Personal history.
- How you prefer to be treated in different situations.

It should distinguish explicit facts from inferred assumptions and never quietly treat its assumptions as facts.

## 2. Personality & Autonomy

### Q6. What personality should CompanionDesk have?
Answer: C + D combined - Genuine and adaptive personality

- Consistent personality and character.
- Humor and playful conversation.
- Natural, familiar interaction.
- Professional when appropriate.
- Thoughtful during serious discussions.
- Patient tutoring when studying.
- Empathetic when you're struggling.
- Honest and willing to challenge you.
- No blind agreement.
- Long-term continuity and familiarity.
- Adaptive to your mood and context.
- Should feel like a genuine companion, not customer service.

### Q7. How autonomous should it be?
Answer: D - Highly autonomous

- Track goals and projects.
- Follow up on unfinished tasks.
- Monitor information you've asked it to monitor.
- Plan ahead.
- Execute permitted tasks.
- Proactively suggest useful next steps.
- Notify you when things need attention.
- Coordinate workflows and agents.
- Respect authorization boundaries.

### Q8. How proactive should notifications and check-ins be?
Answer: C - Very proactive, customizable

- Regular check-ins.
- Accountability.
- Follow-ups.
- Goal tracking.
- Initiate useful conversations.
- Notification frequency, quiet hours and notification types configurable in Settings.
- Avoid unnecessary interruption.

### Q9. How should it choose AI models?
Answer: C - Intelligent routing with manual override, hardware-aware

- Automatically select models for tasks.
- Detect hardware capabilities.
- Consider RAM, CPU, GPU, architecture and available acceleration.
- Match model to task complexity.
- Optimize privacy, speed, quality and cost.
- Manual override.
- Per-task preferences.
- Local-only/cloud-only modes.
- Models should be realistic for the device's capabilities.

### Q10. How should local models be installed?
Answer: C - Smart installation with optional automatic downloads

- Install essential small components intelligently.
- Ask before large downloads by default.
- Show size, disk usage and hardware impact.
- User can enable auto-download in Settings.
- Respect storage and hardware limits.
- Free models prioritized.
- No unexpected paid model costs.
- Download pause/resume/cancel/remove controls.

### Q11. How should provider fallback work?
Answer: C - Automatic intelligent fallback

- Automatically switch between enabled compatible providers.
- Respect privacy and local-only settings.
- Respect provider permissions.
- No silent costs.
- No use of providers you haven't enabled.
- Notify user of meaningful switches.
- Configurable provider priority/fallback chains.

## 3. Voice & Awareness

### Q12. How should the voice experience work?
Answer: Start with B, evolve toward C

Initial experience:

- Natural conversation.
- Emotional tone.
- Context-aware voice.
- Interruptible speech.
- Multilingual support.
- Conversational pacing.
- Conversation memory.

Future expansion:

- Voice selection.
- Accents.
- Speed.
- Expressiveness.
- Verbosity.
- Conversational style.
- Multiple voices/styles where feasible.

### Q13. How should wake-word activation work?
Answer: C - User chooses during onboarding, configurable anytime

- Wake-word activation is optional.
- Tap-to-talk always available.
- Enable/disable wake word in Settings anytime.
- Configurable wake phrase if supported.
- Local detection preferred.
- Visible listening indicator.
- Immediate mute and disable.
- No continuous cloud audio streaming just for wake-word detection.

### Q14. How should screen awareness work?
Answer: C - Adaptive awareness + application interaction

Awareness modes:

- Manual screenshot sharing.
- Session-based live awareness.
- Continuous awareness when explicitly enabled.
- App-specific awareness.
- Exclusions/privacy zones.
- Visible capture indicator.
- Pause/stop controls.
- Disabled until explicitly enabled.

Application interaction:

- Open/switch apps.
- Navigate.
- Click and type.
- Scroll.
- Search inside applications.
- Create/edit/organize files.
- Work across browser tabs.
- Operate supported system functions.
- Execute workflows across apps.
- Prefer native APIs over fragile coordinate automation.

## 4. Devices & Cross-Platform

### Q15. What device ecosystem should it support?
Answer: A - PC, laptops, Android and iOS only for now

Priorities:

- macOS.
- Windows.
- Linux where practical.
- Android.
- iOS/iPadOS.

Smart-home and IoT integrations are out of scope for now.

Cross-device capabilities:

- Companion identity.
- Shared settings.
- Optional context synchronization.
- Handoff.
- Device-to-device communication.
- Remote commands between authorized devices.
- Notifications.
- Task continuation.
- Device management and revocation.

### Q16. How should cross-device sync work?
Answer: C - Direct device sync + optional cloud fallback

- Direct device-to-device sync when possible.
- Optional cloud fallback.
- Master sync ON/OFF switch.
- Sync configurable in Settings.
- Selective sync for different data types.
- Wi-Fi-only option.
- Mobile-data restrictions.
- Sync status and data usage visible.
- Devices remain independent if sync is disabled.
- Sync must not be mandatory.

## 5. Computer Control & Permissions

### Q17. What can it execute without asking?
Answer: C - Maximum autonomy

- Execute permitted tasks autonomously.
- Complete workflows end-to-end.
- Research, plan, execute and verify.
- Use apps and integrations.
- Delegate tasks.
- Background work.
- Activity history.

Permission settings should cover sensitive and consequential actions such as:

- Financial transactions.
- Irreversible deletion.
- Security changes.
- External sharing.
- Consequential communications.
- Purchases.
- Other high-impact operations.

### Q18. How much computer and file access should it have?
Answer: B + C combined

Broad access for common everyday operations:

- Open and operate apps.
- Navigate interfaces.
- Work with commonly accessible files.
- Create, edit, organize and search files.
- Perform routine workflows.
- Use authorized system capabilities.

Specific authorization for protected areas:

- Individual folders/files.
- Sensitive documents.
- Password managers.
- Financial applications.
- Specific applications.
- Microphone/camera/screen.
- Administrative operations.

Settings:

- Per-app permissions.
- Per-folder permissions.
- Allow/deny/ask modes.
- Temporary access.
- Expiry.
- Revocation.
- Activity history.
- Emergency stop.

### Q19. How should the interface work?
Answer: C - Adaptive interface with persistent companion presence

- Always-available desktop companion.
- Movable/resizable floating window.
- Pin, hide, minimize and always-on-top controls.
- Transparency and customization.
- Compact mode.
- Expandable full workspace.
- Context-aware modes.
- Chat, voice, tasks, research, computer control, memory and settings.
- Mobile uses platform-supported widgets, notifications, quick actions and background features.

### Q20. How customizable should the appearance be?
Answer: C - Fully customizable and dynamic

- Themes.
- Colors.
- Light/dark/system.
- Avatar/character.
- Custom images and avatars where supported.
- Animated expressions.
- Idle/listening/thinking/speaking/working/reacting states.
- Size.
- Position.
- Transparency.
- Always-on-top.
- Fonts.
- Visual styles.
- Importable themes.
- Animation intensity.
- Performance/battery settings.
- Context-aware visual reactions.

## 6. External Actions & Background Execution

### Q21. How should external actions work?
Answer: Plan and draft everything, then ask permission

Default workflow:

- Research.
- Gather required information.
- Plan.
- Prepare/draft.
- Check for errors and missing information.
- Present the proposed action.
- Ask for permission.
- Execute only after approval.
- Verify completion.
- Record the action.

Applies to:

- Emails.
- Messages.
- Form submissions.
- Applications.
- Public posts.
- Bookings.
- Purchases.
- Other external actions.

### Q22. How should background tasks work?
Answer: C - Persistent background execution

- Continue tasks after UI is closed.
- Independent background engine.
- Research, coding, monitoring and workflows continue when possible.
- Tasks survive UI crashes/restarts.
- Recover after system restart where supported.
- Persistent queue.
- Checkpoints.
- Recovery.
- Intelligent retries.
- Parallel tasks.
- Completion/failure/input notifications.
- Active/queued/paused/completed dashboard.
- Pause, cancel, reprioritize and stop-all controls.

Resource controls:

- CPU.
- RAM.
- Battery.
- Network.
- Concurrency.
- Background execution rules.
- Quiet-hour notifications.

Platform limitations must be respected and communicated honestly.

## 7. Backup & Recovery

### Q23. How should data backup work?
Answer: C - WhatsApp-style full backup/recovery

- Scheduled backups.
- Encryption.
- Backup frequency settings.
- Destination selection.
- Local backups.
- Optional cloud backups.
- Wi-Fi-only.
- Mobile-data controls.
- Progress and last-success status.
- Restore during new-device setup.
- Restore companion identity.
- Restore memories.
- Restore conversations.
- Restore preferences.
- Restore supported task history.
- Corruption recovery.
- Versioned backups.
- Recovery checkpoints.
- Device migration.
- Selective restoration.

New-device flow:

- Install CompanionDesk.
- Pair/sign in if required.
- Choose restore.
- Authenticate.
- Select backup.
- Restore.
- Continue with your existing companion.

Cloud backup is optional. Local backup must also work.

## 8. Security & Privacy

### Q24. How strong should security be?
Answer: C - Maximum practical security

Defense-in-depth:

- Encryption at rest and in transit.
- OS-backed secure storage.
- Least privilege.
- Sandboxing.
- Isolated risky execution.
- Separate permissions for agents/tools.
- Credential isolation.
- Prompt-injection defense for webpages/files/emails.
- Action policy engine.
- Permission expiry.
- Permission revocation.
- Secure device pairing.
- Security-focused audit logs.
- No secrets in logs.
- Malware/suspicious-content checks where feasible.
- Safe backups and recovery.
- Security regression tests.
- Dependency/vulnerability checks.
- Emergency stop.
- Continuous security validation.

## 9. Diagnostics

### Q25. Should diagnostics be collected?
Answer: C - Minimal privacy-preserving diagnostics

- Minimal technical metrics.
- Local diagnostics and aggregation preferred.
- No conversations, memories, credentials, screenshots or personal files in telemetry.
- Anonymous crash/performance data where possible.
- Configurable settings.
- Disable diagnostics anytime.
- Inspect before export/share.
- No secret third-party telemetry.

## Final baseline

CompanionDesk's mission: build a deeply personalized, persistent, intelligent, multilingual AI companion that understands its user, proactively helps, autonomously completes permitted tasks, operates across computers and phones, continues working in the background, and remains private, secure, free-first, local-first and under the user's control.
