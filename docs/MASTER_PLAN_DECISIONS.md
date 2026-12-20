# CompanionDesk Master Plan v1.1 — Locked Decisions

Recorded on branch `feature/operator-core` (branched from `origin/main` commit `8c43f66`, with the 9-commit `operator-core-all-changes.patch` applied).

These decisions resolve Section 15 of `CompanionDesk_Master_Plan.pdf` and govern all Phases 0–7 work.

| # | Area | Plan Ref | Decision |
|---|---|---|---|
| 1 | Git & Patch | Branching | Fast-forward local `main` to `origin/main` (`8c43f66`); apply 9-commit patch onto `feature/operator-core`; keep all new commits on `feature/operator-core` (no push/merge to `main` without explicit owner approval). |
| 2 | Execution Scope | Phases 0–7 | Implement all L-level (software/fixture-testable) goals across Phases 0–7 in ordered logical commits. Leave `[YOU]` hardware/account/signing items cleanly stubbed and documented. |
| 3 | Sensitive Memory | G6.6 / Sec 15 | Encrypted-at-rest in the OS vault, **opt-in per entry**, default session-only. |
| 4 | Browser Control | G4.4 / Sec 15 | Control installed browsers (Chrome/Edge) via a CompanionDesk browser extension + native messaging bridge; avoid building a built-in browser or relying on CDP alone. |
| 5 | Google OAuth | G2.1 / Sec 15 | User-supplied Google Cloud OAuth client (PKCE loopback) now, with a clean configuration hook to swap in a verified shared client later. |
| 6 | Connector Catalog | G2.7 / Sec 15 | Keep **all ~94 adapters visible** in the default UI with honest status badges (`verified`, `incomplete`, `definition_only`, `needs_paid_account`). Require contract tests + recorded fixtures before marking any adapter `verified`. |
| 7 | Scheduled Agent Runs | D-S2 / Sec 15 | **Allow now** behind explicit user opt-in and approval limits, restricted to **read-only steps only**. |
| 8 | Wake Word | G6.4 / Sec 15 | Stay **opt-in (off by default)** until real microphone accuracy is evaluated on Mac and phone. |
| 9 | Cloud Model Fallback | G1.1 / Sec 15 | Support **multiple cloud providers** (Gemini + OpenAI-compatible + Anthropic) behind one opt-in provider-independent interface. Local Ollama remains default (never inverted). |
| 10 | Approval UX | G1.2 / G1.3 | Keep the native OS confirmation dialog to start a run (G1.2) and add the in-app Approval Center modal (G1.3) for per-step edit-before-approve, tier badges T0–T3, diff view, expiry, and replay rejection. |
| 11 | macOS Native Helpers | G4.1 / G5.1 / Rule 5 | Zero native npm addons. Standalone Swift CLI helper source (JSON over stdio) for Accessibility, AppScripting, and Touch ID, paired with a fake helper for L-level testing. Compilation/signing happens on macOS later. |
| 12 | Live Watch Vision | G4.8 | Local vision model by default, with an explicit opt-in toggle to use the user's own cloud vision API key. Sensitive windows are blanked before leaving the helper. Frames are never saved to disk unless opted in. |
| 13 | Available Local Hardware | Verification | Apple M1, 8 GB RAM with Ollama installed (`llama3.2:latest`, `gemma3:4b`, `gemma3:1b`, `nomic-embed-text:latest`). Other accounts/devices remain at L-level until supplied. |
