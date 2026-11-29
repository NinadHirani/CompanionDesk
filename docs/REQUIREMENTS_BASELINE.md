# CompanionDesk requirements baseline and reconciliation audit

Status: **canonical requirements index** (docs-only lane, 29 Nov 2026, main
`3bb2868`). This file reconciles every finalized requirement on record against
the governing M0-M9 roadmap (docs/IMPLEMENTATION_ROADMAP.md) and the actual
current code/state, classifies coverage, and defines the acceptance criteria
every remaining slice must meet. It adds no scope and changes no behavior.

**Audit-input note (updated 29 Nov 2026):** the finalized 25-question
user-requirements interview is now in this repository at
`docs/REQUIREMENTS_INTERVIEW_25Q.md`, recorded from Ninad Hirani on
29 Nov 2026. It is the authoritative user-requirements source for the
remaining M0-M9 implementation alongside the on-record corpus listed
below. If any of the 25 answers diverges from what is recorded here,
the diff belongs in the addendum section at the end and is applied as
a doc-first change.

## 1. Source-of-truth hierarchy (highest first)

1. `CLAUDE.md` hard rules 1-11 (free-first/no billing; Ollama-first chain;
   never invent a deadline; IPC allowlist; no native modules; data on-device;
   universal mac builds; personal context off-cloud by default; nothing
   remembered without a yes; narrow device access with overlay-only mic and
   in-memory screenshots; general-first skills).
2. `docs/PRODUCT_BLUEPRINT.md` principles 1-14 (general-first; local/free-first;
   no mandatory cloud; privacy-first with user-owned files; modular
   intelligence registry; four coordinated platforms; least-privilege agent
   registry; fresh per-action approval for consequential actions;
   cancellation/audit/recovery + global emergency stop; local editable memory;
   opt-in visible sensing; revocable integrations; proactive-only-with-
   authorization; untrusted external content).
3. `docs/IMPLEMENTATION_ROADMAP.md` M0-M9 + Gate 1/Gate 2 phase definitions.
4. Finalized decision records: `docs/NEXT_DECISIONS.md` sheet items 1-9 plus
   follow-ons (settings hard stop, row stores, connector marketplace, adapters
   batches 1-2), `docs/M4_MEMORY_DECISIONS.md` (all four resolved), 
   `docs/M6_VOICE_DECISIONS.md` (TTS: OS-native only), `docs/M7_SCREEN_DECISIONS.md`,
   `docs/D_S2_DECISION_BRIEF.md` (DEFER), `docs/DEVICE_ACCESS_ARCHITECTURE.md`
   (24 Nov), `docs/M9_RELEASE_BRIEF.md` (28 Nov definition).
5. Per-batch milestone reports in CHANGELOG.md and the verified-state lines in
   the roadmap.

## 2. Reconciliation table

Legend: COVERED (implemented and CI-verified), PARTIAL (implemented in part or
with a documented deferred remainder), IMPLICIT (required by a governing
principle but never broken out as an owned item), GATED (owner decision or
physical input), CONFLICT (a record contradicts another; resolution stated).

| Requirement (source) | Roadmap home | Current state on main `3bb2868` | Verdict |
|---|---|---|---|
| Free-first, no billing/accounts/telemetry; core works with zero network and zero keys (CLAUDE.md 1; Blueprint 2-3) | M0-M1 | Enforced by tests; no Stripe/Supabase/accounts anywhere; opt-in Gemini fallback only with a user key | COVERED |
| Ollama-first provider chain, never inverted (CLAUDE.md 2; Blueprint 5) | M1 | src/ai.js chain (Ollama -> opt-in Gemini); health.js tells the user the exact fix; local model reliability lanes 67w/67x/67v/67ab harden it | COVERED |
| Never invent a deadline; extraction validates or nulls (CLAUDE.md 3) | M1 | validateExtraction in src/ingest.js, pinned by tests; property carried to new extraction paths | COVERED |
| IPC allowlist, sandboxed preload, contextIsolation (CLAUDE.md 4) | M0 | src/ipc-channels.js static frozen registry; tests/ipc-sync.test.js enforces preload/main agreement; new channels go through the same pair | COVERED |
| No native modules without discussion (CLAUDE.md 5) | M0 | sql.js (WASM) + pdfjs-dist legacy; unchanged | COVERED |
| Data stays on the machine; deletion of data dir erases everything (CLAUDE.md 6) | M0 | sql.js + user-owned markdown vault; no cloud persistence | COVERED |
| Universal (arm64+x64) unsigned mac builds (CLAUDE.md 7) | M9 | `npm run dist:mac` present; packaging/signing/distribution unstarted (M9 defined 28 Nov) | PARTIAL (build target exists; M9 release engineering GATED) |
| Personal context stays off the cloud by default (CLAUDE.md 8; Blueprint 4) | M2/M4 | cloudArgs minimal cloud prompt; memory suggestions local-only; M4 v2 wired with budgets and fail-closed sensitive storage | COVERED |
| Nothing remembered without a yes (CLAUDE.md 9; Blueprint 10) | M4 | _about-me.md single-bullet writes; approve-first proposals; memory panel marks/persists with visible status; sidecar session-only | COVERED (sensitive persistence design GATED) |
| Device access narrow: overlay-only mic, click-taken in-memory screenshot, never cloud (CLAUDE.md 10) | M6/M7 | permissions.js overlay-audio-only; screen Q&A local-only; capture engine deferred (M7) | COVERED for the landed surface; capture engine GATED |
| General-first; student tools one optional skill (CLAUDE.md 11; Blueprint 1) | M1 | src/skills.js auto-active only with course data; fresh install has no student framing | COVERED |
| Broad-but-consented device/app access; Device Access Centre with capability catalog, least-privilege per-app grants, revocation, audit, visible indicators, no OS-sandbox bypass (Ninad 24 Nov) | M8 | src/device-access.js pure policy core + docs; per-app grants and revocation implemented in the core | COVERED (device-side enablement and UI automation desktop-only paths need the device pass; no OS bypass by design) |
| Least-privilege agent; typed tool registry; policy outside the model; no unrestricted shell/fs/browser access (Blueprint 7) | Gate 2 | Registry carries exactly five registered tools (schedule_create, file_access, file_write, connector_status, calendar_upcoming); approval classes enforced outside the model | COVERED |
| Fresh, explicit per-action approval for consequential actions; no standing grants for payments/destructive/legal (Blueprint 8) | Gate 2 | approval.js single-use per-call approvals for sensitive classes; connectors re-run the full consent chain per action | COVERED |
| Cancellation, append-only audit, recovery, global emergency stop (Blueprint 9) | Gate 2 | audit-log with allowlist + chain fields; emergency-stop.js landed and closed (untouched by design) | COVERED |
| Local editable memory; inspect/edit/export/delete (Blueprint 10) | M4 | about-me file user-editable; memory panel surfaces provenance | COVERED |
| Opt-in, visible, pausable sensing; never continuous or silent (Blueprint 11) | M6/M7 | wake default-off pending physical mic validation; capture engine deferred | COVERED for landed surface; remainder GATED (physical + owner reopening) |
| Revocable integrations with explicit least-privilege scopes (Blueprint 12; decision sheet 2) | M8 | connectors.js catalog (182 entries, 26 categories, exact scopes, AUTO_CONNECT false), lifecycle connect/disconnect/reconnect/revoke/readmit, per-scope classes, single-use approvals, audit; adapter engine + token refresh + consent request center | COVERED for the framework + 14 implemented adapters; 168 catalog entries are definition-only and honestly refused; real activations GATED |
| Proactive only with authorization; user-set schedules and quiet hours (Blueprint 13) | M5 | scheduler + panel + settings + quiet-hours visibility; D-S2 (scheduled-kind runs) DEFER by decision | COVERED |
| Untrusted external content treated as hostile (Blueprint 14) | Gate 2 | prompt-injection red-team corpus (slice 5); scrubbing of credential-shaped values in connector results; injection tests in the suite | COVERED |
| Memory v2 contracts: budgets, ranker, session-only sensitivity, no on-disk sensitive format, no embeddings (M4 decisions) | M4 | memory-store/session/sidecar/retrieval landed; per-bullet sensitivity marks; embeddings deferred | COVERED (store persistence design GATED) |
| TTS = OS-native only; piper1-gpl deferred (M6 decision 7) | M6 | guarded by tests/m6-tts-decision.test.js | COVERED |
| Wake word: dynamic-name engine + reproducible eval, default-off (M6 wake milestones) | M6 | landed with provenance + reproducible eval; stays default-off | COVERED; enablement GATED on physical mic validation |
| M7 capture engine (deferred item 4/5) | M7 | policy slice + observation-session machine + offline consent-gate simulator landed; engine unbuilt | GATED (owner reopening) |
| Row stores: files, databases, appdata, workflows, models + searchable/index views, no auto-exposure (decision sheet 8) | M8 | five bounded row stores + five wired views, EMPTY by default; bounded search in the stores; the sixth category LANDED 29 Nov (src/workspace-index.js ranked index, sensitive rows never indexed, catalog entry 'index' wired:false awaiting provider wiring) | COVERED for the pure core; provider wiring + panel slice is the follow-up |
| Workspace UI end to end incl. settings (decision sheet 3) | M8 | five row-store views wired; settings view UNWIRED by owner hard stop (00:27, 27 Nov); m84 float-toggle files closed | PARTIAL (settings remainder GATED) |
| Filesystem access wherever the OS allows, with visible-target/confirm/sandbox rules (decision sheet 4) | Gate 2 | file-access policy core + execution slice, 64 KiB write cap, 256 KiB read cap, overwrite/delete confirmations, root unset by default | COVERED |
| M9: one versioned installable macOS build + release engineering, no new capability (28 Nov definition) | M9 | release brief + changelog discipline + first-run defaults pin landed; packaging/signing/distribution/auto-update unstarted | PARTIAL (signing spend, public distribution, auto-update feed GATED; device pass feeds it) |
| Four coordinated platforms (Blueprint 6) | Gate 1/M9 | desktop mac landed; Android Gate 1 implementation + validation matrix landed, device pass pending; Windows/Linux untested (packaging target exists via Electron but no verified runs) | PARTIAL (physical inputs GATED) |
| Companion-first core: chat, identity, personality, responsive parity, reliability (Ninad's candidate rule) | M1/M2 | persona.js per-user prompt, onboarding, overlay/ask surfaces; responsive parity has no owned acceptance item in the roadmap | IMPLICIT (addendum candidate: an owned responsive-parity acceptance item) |

## 3. Conflicts found

None unresolved. Two near-conflicts worth recording because they are easy to
misread later:

1. CLAUDE.md hard rule 10 ("device access is narrow") versus the 24 Nov Device
   Access Centre decision ("broad device/app access"). Resolution: rule 10's
   concrete guarantees (overlay-only mic, in-memory screenshots, no cloud,
   visible-while-active) remain enforced verbatim; "broad" means the catalog
   of offerable capabilities, each enabled explicitly, never a blanket grant.
2. The roadmap's Gate 2 note that the runtime registry carries "exactly five
   tools" versus earlier reports saying "third" or "fourth" tool: those were
   point-in-time counts during the enable sequence (schedule_create first, then
   file_access second, connector_status third, file_write fourth,
   calendar_upcoming fifth). Current truth: five.

## 4. Missing / implicit (addendum candidates, no owner approval implied)

1. Responsive-parity acceptance item: no owned, testable criterion for
   desktop window resize behavior outside the closed m84 set.
2. The "searchable/index views" remainder of decision sheet 8 (see table).
3. Windows/Linux install-readiness: OLLAMA_SETUP.md covers the flows, but no
   verified Windows/Linux run exists; M9's macOS-first definition means this
   is documentation-honest rather than a gap unless the owner widens M9.
4. The external 25-answer list: attach it to this file as an addendum section
   and diff it against section 2; any answer that disagrees with a recorded
   decision is a conflict to resolve, and any requirement absent here but
   present there becomes a new GATED item until the owner scopes it.

## 5. Must remain out of scope or approval-gated (unchanged)

- Physical/device testing of any kind (owner-only; checklists prepared only).
- Paid signing certificates, public distribution/release, auto-update feeds.
- Spending of any kind; creating OAuth clients or third-party accounts;
  storing real credentials; activating any real connector.
- Destructive operations; bypassing OS sandbox/security or consent gates.
- Closed files absent a concrete defect: grades.js + planner/course/grade
  features, src/chat-history.js, renderer/ask.js, renderer/errors.js, the ICS
  generator files (agent-ics.js, ics.js, calendar-adjacent generator
  surfaces), emergency-stop.js, the wake-word lane, the m84 float-toggle set,
  the screen-capture engine, sensitive memory formats.
- Owner decisions outstanding: row-store persistence design, settings.js
  reopening, D-S2, M7 capture engine reopening, connector service picks,
  device pass scheduling.

## 6. Acceptance criteria for every remaining slice

1. Red-first: a failing test pins the defect or the new invariant before the
   fix; no-over-tightening guards green alongside.
2. Scope: outside the closed set above; file-disjoint from live lanes.
3. Neighbour suites green, then the full suite and the benchmark selftest
   (`SELFTEST PASS`), then commit/push and both CI workflows green at the
   pushed head (Android APK workflow when src/ outside pure modules changes).
4. Changelog entry per lane with defect, fix, branch, commit, tests.
5. Docs-sync tests stay green whenever a docs table mirrors live code.
6. Honest reporting: branch, commit, test counts, CI run ids, and anything
   blocked stays blocked and documented, never claimed done.
