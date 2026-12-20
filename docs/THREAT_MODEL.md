# CompanionDesk Threat Model (Master Plan v1.1 — G5.6)

Updated for `feature/operator-core` (Phases 0–7).

## Assets
1. OAuth tokens & API keys (OS vault, `src/vault-v2.js`, `src/oauth-pkce.js`)
2. Master password & wrapped vault key (`src/master-password.js`)
3. User local files inside approved roots (`src/local-files-service.js`)
4. Sensitive memories & screen frames (`src/sensitive-memory-policy.js`, `src/live-watch.js`)
5. Outbound external actions (email send, calendar write, PR create, Discord/Telegram post)

## Key Threats & Mitigations
| Threat | Mitigation |
|---|---|
| Prompt injection via email/web/files triggers side effects | Untrusted-data wrapping (`<untrusted_email>`, `<untrusted_web_page>`, `<untrusted_tool_output>`), hidden-text stripping (`src/web-fetch.js`), approval center single-use tokens (`src/approval-center.js`), extended corpus (`src/agent-safety-extended.js`). |
| Approval replay or stale approval reused on revised plan | Single-use consumed token set + strict scope binding `(id, runId, stepId, tool)` + expiry + `run-steer.js` strips all approvals on plan revision. |
| Secret leakage into prompts, logs, IPC, or URLs | `model-context-shield.js` scanner, Gemini key in header (not URL), `oauth-pkce.js` token scrubbing, `vault-v2.js` `revealToModel()` hard refusal. |
| SSRF against localhost / LAN / cloud metadata | `web-fetch.js` blocks private IPv4/IPv6 ranges, link-local `169.254.*`, non-HTTP(S) schemes, and caps redirects. |
| Unsafe filesystem operations | `local-files-service.js` enforces canonical root containment, dry-run preview before apply, undo log, Trash-only delete. |
| Rogue desktop/browser automation | `operator-safety.js` sensitive app blocklist (banking, password managers), per-app scripting allowlist, global kill switch, CAPTCHA/MFA pause (`browser-bridge.js`), sensitive-window blanking (`live-watch.js`). |
| Unattended scheduled side effects | `scheduled-agent-runs.js` (Decision 7 D-S2) strictly refuses non-`read_only` steps at creation and again at execution time. |
| Unauthorized PR merge / destructive repo action | `github-service.js` and `typed-tools-catalog.js` never implement or expose `merge` or `publish`. |
| Electron renderer compromise | `security-audit.js` asserts `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and CSP presence. |

## Known Limitations
- Swift helper (`helpers/macos/CompanionHelper.swift`) and MV3 extension (`extension/`) require macOS compilation, signing, and real OS permission grants before trusting at **H** level.
- Title/bundleId sensitive-window detection is defense-in-depth, not infallible protection.
