# Zero-Config Setup & Store Readiness Guide

This setup removes technical friction for end users while keeping CompanionDesk local-first and honest.

## What Works Zero-Config Today (Zero User Keys / Zero Console Setup)
1. **Compulsory First-Run Setup Gate** (`src/first-run-gate.js`, `renderer/first-run-gate.js`):
   - Automatically detects if Ollama & the RAM-matched model (`llama3.2:latest` on 8 GB, `llama3.1:8b` on 16 GB+) are already installed — never re-downloads if present.
   - Guides required macOS permissions (Accessibility, Screen Recording, plus Mic if voice is enabled).
   - Warns clearly if a user declines: declining closes the app cleanly instead of leaving a broken install.
2. **Zero-Key Multi-Source Web Search** (`src/zero-key-search.js`):
   - Automatically queries Wikipedia, Hacker News Algolia, public SearXNG JSON instances, and DuckDuckGo Lite fallback. Automatically skips any source that rate-limits or challenges.
3. **Native macOS Apps Bridge** (`src/macos-native-apps.js`):
   - Works out of the box with Apple Mail, Calendar, Notes, Reminders, Safari, Chrome active tab, and Finder reveal (no OAuth client needed).
4. **Native Messaging Host Auto-Installer** (`src/native-messaging-installer.js`):
   - Writes `com.companiondesk.bridge.json` into Chrome/Edge `NativeMessagingHosts/` automatically.
5. **Easy macOS Preview Install**:
   - Local script: `bash scripts/install-mac.sh`
   - Homebrew Cask recipe: `packaging/homebrew/companiondesk.rb` (clears quarantine automatically).

## One-Time Publisher Steps (So Users Never Touch Developer Consoles)
- **Shared 1-Click OAuth (Google/GitHub/Notion):** Deploy `cloudflare/oauth-relay/worker.js` once on Cloudflare's free tier (`npx wrangler deploy`) and put your OAuth client secrets into Worker env vars.
- **macOS App Store / Developer ID:** Enroll in Apple Developer Program (\$99/yr), add `CSC_LINK`, `CSC_KEY_PASSWORD`, and Apple notarization secrets to `.github/workflows/release-stable.yml`.
- **Google Play Store:** Create Play Console account (\$25 one-time), configure upload keystore, and verify Play policies for any optional Accessibility Service / MediaProjection features (`G7.4`).
- **Chrome Web Store:** Publish `extension/` (\$5 one-time) and place the published extension ID into `native-messaging-installer.js`.
