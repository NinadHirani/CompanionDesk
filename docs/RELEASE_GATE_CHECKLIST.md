# CompanionDesk Release Gate Checklist (G8.5 / G8.6)

No public build, release, or push to `main` proceeds without explicit owner sign-off.

## Owner `[YOU]` Actions Remaining
- [ ] **Phase 1 (A/H):** Create Google Cloud OAuth client (loopback redirect) and add yourself as test user; verify live Gmail/Calendar demo on MacBook Air M1.
- [ ] **Phase 2 (A):** Supply GitHub fine-grained token (test repo) and Notion integration token; test Discord/Telegram bot tokens if enabled.
- [ ] **Phase 3 (A/H):** Supply Brave Search API key (free tier) or SearXNG URL; compile `helpers/macos/CompanionHelper.swift` and verify Touch ID prompt on Mac.
- [ ] **Phase 4 (H):** Grant macOS Accessibility and Screen Recording permissions; load `extension/` MV3 scaffold in Chrome/Edge; verify kill switch and live watch blanking.
- [ ] **Phase 5 (H):** Run microphone & wake-word evaluation on real Mac and phone (wake word stays off by default until measured).
- [ ] **Phase 6 (H):** Install and benchmark Android APK on OnePlus 12R; run two-device encrypted sync test.
- [ ] **Phase 6/7 (Money/Signing):** Apple Developer account, Developer ID signing & notarization, Android release keystore, optional custom domain.
- [ ] **Phase 7 (Sign-off):** Review `docs/FEATURE_MATRIX.md` and `docs/THREAT_MODEL.md`; explicitly approve merging `feature/operator-core` into `main` and tagging RC.
