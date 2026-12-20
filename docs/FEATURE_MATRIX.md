# CompanionDesk Feature Completion Matrix (Master Plan v1.1)

Updated on branch `feature/operator-core`. Every row cites the real test file and honest verification level achieved:
- **L**: Verified with automated unit/contract/simulation tests and fakes.
- **C**: Verified on macOS CI runner (exact commit).
- **H**: Verified on real Mac or Android device by owner.
- **A**: Verified against a real third-party account/live call.

| Phase | Goal | Module(s) | Test File | Reached | Still Needed |
|---|---|---|---|---|---|
| P0 | G7.1 Reliability gaps | `src/reliability.js` | `tests/reliability.test.js` | **L** | Wire into live connectors/search |
| P0 | G2.7 Connector governance | `src/connector-governance.js` | `tests/connector-governance.test.js` | **L** | UI status badge rendering polish |
| P1 | G1.1 Multi-provider planner | `src/agent-planner.js`, `src/cloud-providers.js` | `tests/agent-planner.test.js`, `tests/phase1-agent-core.test.js` | **L** | Live Ollama M1 verification (**H**) |
| P1 | G1.2 Native-confirmed run entry | `src/proposal-run-entry.js` | `tests/proposal-run-entry.test.js` | **L** | Real Electron dialog click (**H**) |
| P1 | G1.3 Approval Center | `src/approval-center.js`, `renderer/approval-center.js` | `tests/phase1-agent-core.test.js` | **L** | macOS keyboard/focus check (**C/H**) |
| P1 | G1.4 Execution UX & crash recovery | `src/run-timeline.js` | `tests/phase1-agent-core.test.js` | **L** | Live mid-run kill test (**H**) |
| P1 | G1.5 Evidence verifier | `src/step-verifier.js` | `tests/phase1-agent-core.test.js` | **L** | Real tool deep links (**A**) |
| P1 | G1.8 Command bar | `renderer/planner-panel.js` | `tests/planner-panel.test.js` | **L** | Global hotkey & voice (**H**) |
| P1 | G1.9 Interrupt & steer | `src/run-steer.js` | `tests/phase1-agent-core.test.js` | **L** | Voice steer on Mac (**H**) |
| P1 | D-S2 Read-only scheduled runs | `src/scheduled-agent-runs.js` | `tests/phase1-agent-core.test.js` | **L** | Long-run soak test |
| P1 | G2.1 Google OAuth PKCE | `src/oauth-pkce.js` (with `relayUrl` hook) | `tests/gmail-service.test.js`, `tests/phases-ad-wiring.test.js` | **L** | Deploy `cloudflare/oauth-relay` + Google OAuth client (**A**) |
| P1 | G2.2 Gmail deep service | `src/gmail-service.js` | `tests/gmail-service.test.js` | **L** | `[YOU]` Real inbox test (**A**) |
| P2 | G2.3 Google Calendar | `src/calendar-service.js` | `tests/phase2-core-apps.test.js` | **L** | `[YOU]` Live calendar test (**A**) |
| P2 | G2.4 GitHub (no merge) | `src/github-service.js` | `tests/phase2-core-apps.test.js` | **L** | `[YOU]` GitHub fine-grained token (**A**) |
| P2 | G2.5 Notion | `src/notion-service.js` | `tests/phase2-core-apps.test.js` | **L** | `[YOU]` Notion integration token (**A**) |
| P2 | G2.6 Local files & Finder | `src/local-files-service.js` | `tests/phase2-core-apps.test.js` | **L** | Finder reveal (**C/H**) |
| P2 | G2.8 Messaging (Discord/Telegram) | `src/messaging-service.js` | `tests/phase2-core-apps.test.js` | **L** | `[YOU]` Bot tokens (**A**) |
| P2 | G1.6 Extended agent safety | `src/agent-safety-extended.js` | `tests/phase2-core-apps.test.js` | **L** | — |
| P2 | G1.7 Typed tools catalog | `src/typed-tools-catalog.js`, `src/planner-executors.js` | `tests/phase2-core-apps.test.js`, `tests/phases-ad-wiring.test.js` | **L** | — |
| P2 | G6.5 Proactive briefings | `src/proactive-briefing.js`, `src/operator-surface.js` | `tests/phase2-core-apps.test.js`, `tests/phases-ad-wiring.test.js` | **L** | — |
| P3 | G3.1 Web search (Zero-key + Brave/SearXNG) | `src/zero-key-search.js`, `src/web-search.js` | `tests/phase3-web-and-vault.test.js`, `tests/zero-config.test.js` | **L + A** (Wikipedia/HN live verified) | Optional Brave API key (**A**) |
| P3 | G3.2/G3.5 SSRF fetch & 30-page defense | `src/web-fetch.js` | `tests/phase3-web-and-vault.test.js` | **L** | Live web checks (**A**) |
| P3 | G3.3 Cited answers linter | `src/cited-answers.js` | `tests/phase3-web-and-vault.test.js` | **L** | — |
| P3 | G3.4 Watchlists & digests | `src/watchlists.js` | `tests/phase3-web-and-vault.test.js` | **L** | — |
| P3 | G5.1 Biometric gate | `src/biometric-gate.js`, `helpers/macos/CompanionHelper.swift` | `tests/phase3-web-and-vault.test.js` | **L** | Compile Swift helper & Touch ID (**H**) |
| P3 | G5.2 Master password & auto-lock | `src/master-password.js` | `tests/phase3-web-and-vault.test.js` | **L** | — |
| P3 | G5.3 Vault v2 | `src/vault-v2.js` | `tests/phase3-web-and-vault.test.js` | **L** | — |
| P4 | G4.1/G4.2 AX helper & permissions | `src/ax-helper-client.js`, `src/swift-helper-transport.js`, `helpers/macos/CompanionHelper.swift` | `tests/phase4-operator.test.js`, `tests/operator-surface.test.js` | **L + H** (`ping` & `list_apps` verified on M1 Mac) | `[YOU]` Grant macOS Accessibility for `read_tree`/input (**H**) |
| P7 | Live Operator Control Center | `src/operator-surface.js`, `renderer/operator-panel.js`, `src/main.js`, `renderer/index.html` | `tests/operator-surface.test.js`, `tests/ipc-sync.test.js` | **L + H** (smoke-ok, bundled in `.app`/`.dmg`) | Live OAuth accounts (**A**) |
| P4 | G4.3/G4.6/G4.7 Operator safety & native macOS apps | `src/operator-safety.js`, `src/macos-native-apps.js` | `tests/phase4-operator.test.js`, `tests/zero-config.test.js` | **L + H** (`chrome_active_tab` verified on Mac) | Full media/window tests (**H**) |
| P4 | G4.4/G5.4 Browser bridge & extension | `src/browser-bridge.js`, `extension/`, `scripts/pack-extension.sh` | `tests/phase4-operator.test.js` | **L** (zip packaged) | Upload to Chrome Web Store (**H**) |
| P4 | G4.5 Vision fallback | `src/vision-fallback.js` | `tests/phase4-operator.test.js` | **L** | Real local vision check (**H**) |
| P4 | G4.8 Live watch mode | `src/live-watch.js` | `tests/phase4-operator.test.js` | **L** | `[YOU]` Screen Recording perm (**H**) |
| P4 | G5.5 Model-context shield | `src/model-context-shield.js` | `tests/phase4-operator.test.js` | **L** | — |
| P5 | G6.6 Sensitive memory policy | `src/sensitive-memory-policy.js` | `tests/phase5-7-platform-release.test.js` | **L** | — |
| P5 | G7.2 Ollama lifecycle & M1 profiles | `src/ollama-lifecycle.js` | `tests/phase5-7-platform-release.test.js` | **L** | Start Ollama & pull/overflow check (**H**) |
| P5 | G7.3 Database safety | `src/db-safety.js` | `tests/phase5-7-platform-release.test.js` | **L** | — |
| P6 | G7.4 Android parity | `android/.../CompanionNativePlugin.java`, `src/android-bridge.js` | `tests/phases-ad-wiring.test.js` + Gradle APK build | **L + C** (compiled in APK) | `[YOU]` OnePlus 12R USB/ADB test (**H**) |
| P6 | G7.5 Local-first E2E sync | `src/sync-v1.js` | `tests/phase5-7-platform-release.test.js` | **L** | Two-device test (**H**) |
| P6 | G7.6 Platform interfaces | `src/platform-interfaces.js` | `tests/phase5-7-platform-release.test.js` | **L** | — |
| P7 | G5.6 Electron security audit | `src/security-audit.js` | `tests/phase5-7-platform-release.test.js` | **L** | External review checklist (**C**) |
| P7 | Intelligence & Context Awareness | `src/context-observer.js`, `src/cross-conversation-recall.js`, `src/intent-classifier.js`, `src/context-suggestions.js`, `renderer/operator-panel.js` | `tests/intelligence-context.test.js`, `tests/ipc-sync.test.js` | **L** | Live multi-app observation & OS notification check (**H**) |
| P7 | Long-Term Memory & Personalisation | `src/long-term-memory.js`, `src/personal.js`, `src/main.js`, `src/web/bridge.js`, `src/sync-v1.js` | `tests/long-term-memory.test.js`, `tests/ipc-sync.test.js` | **L + C** (in Desktop Ask + Android bundle; invisible, chat-only forget) | Two-device live LAN sync test (**H**) |
