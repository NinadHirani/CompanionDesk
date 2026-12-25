# CompanionDesk — Production Readiness Implementation Plan

**Scope:** local-first desktop + Android CompanionDesk, not a hosted multi-tenant SaaS.  
**Baseline:** `NinadHirani/CompanionDesk`, `main` at `1015bf192a6c86f8c7d0d1008e83348c69083049` (reviewed 2026-12-25).  
**Status:** proposed; no application code changes or test execution are represented by this plan.

## 1. Goal and constraints

Apply the 32 production-readiness ideas from the supplied reference video where they improve a personal AI companion. Preserve local Ollama-first inference, optional explicitly authorized privacy-filtered cloud fallback, offline functionality, existing Electron/Capacitor architecture, user data formats, and zero mandatory accounts, subscriptions or telemetry. Optimize for MacBook Air M1 and OnePlus 12R; do not assume RAM, model or device state without measuring. No UI redesign, mandatory new service, native npm addon, or cloud deployment. Keep existing settings, memory, vault, permissions, agent approval and read-only scheduled-run boundaries. No public build, release or push/merge into main without owner sign-off.

Read `CLAUDE.md`, `docs/MASTER_PLAN_DECISIONS.md`, `docs/FEATURE_MATRIX.md`, `docs/THREAT_MODEL.md`, `docs/RELEASE_GATE_CHECKLIST.md` and current roadmaps before editing. Reconcile stale documentation against code and actual runtime. This document supplements, not replaces, those decisions.

### What already exists (source inspection, not runtime verification)

- Electron + vanilla renderer, sql.js database, local AI, Android web build, GitHub Actions CI. Existing scripts: `npm test`, `npm run build:web` (confirm exact script name in package.json), `npm run smoke`, `npm run pack`, `npm run dist:mac`.
- `src/ai.js`: provider calls already have bounded timeouts, streaming idle handling, cancellation and typed faults; cold model load is distinct from a network probe.
- `src/reliability.js`: jittered backoff, circuit breakers, offline detection, idempotent read retry. Feature matrix explicitly flags live connector/search wiring for verification. `src/connector-actions.js` already handles bounded read retries and Retry-After; don't add a second retry loop.
- `src/secure-store.js`: OS-backed safeStorage, fail-closed behavior and durable atomic writes; `src/master-password.js` uses scrypt and authenticated key wrapping. Verify live wiring rather than assume coverage. `src/ipc-contract.js` validates the renderer/main boundary.
- `src/db.js` has schema versioning/durability code and an existing conversation index; `src/db-safety.js` contains safety primitives. Verify actual migration, persistence and restore paths.
- `src/diagnostics.js` is opt-in and content-restricted by design. Keep it that way. Audit modules, agent scheduling, approval, persistence, connector recovery, reduced motion and numerous unit/contract tests exist. Some capabilities may be fixture-only.
- The release checklist requires real-device, account and signing validation. A passing unit suite is not proof of production readiness.

## 2. Complete 32-item decision matrix

Priority P0 = data/security/reliability; P1 = measured performance/UX; P2 = conditional; D = defer/not applicable at present. "Verify" means inspect actual call paths and extend existing implementation only for demonstrable gaps.

| # | Video technique | CompanionDesk decision / work | Priority |
|---:|---|---|---|
| 1 | Redis caching | Replace with small bounded in-process TTL/LRU for safe derived/public results only, keyed by query/provider/privacy context; invalidate on changes, clear on lock; no prompts, secrets or sensitive memory cached by default. Measure before adding. | P1 |
| 2 | Debounce search | Debounce history/memory/filter input only where beneficial; cancel stale requests and ignore obsolete results. Preserve IME and keyboard access. | P1 |
| 3 | Lazy-load images | Defer offscreen thumbnails and expensive panels/PDF previews, dispose object URLs; never defer essential controls. | P1 |
| 4 | WebP images | Convert oversized shipped raster assets or generated thumbnails only if visual quality and platform compatibility hold; never replace user originals. | P2 |
| 5 | Paginate results | Stable cursor/page limits for history, memory, search, audit and long lists; retain ordering/filtering and scroll position. | P1 |
| 6 | Fix N+1 queries | Profile actual SQL and IPC call counts; batch queries/fetches and select only needed columns, use EXPLAIN QUERY PLAN. Add indexes only with measured evidence and migration tests. | P1 |
| 7 | Brotli compression | Packaged local assets do not need HTTP compression. Only assess if an already-authorized HTTP web host serves compressible assets; don't compress user secrets or introduce a host. | D |
| 8 | Skeleton loaders | Lightweight placeholders for asynchronous panels; honest model-loading status and accessible busy states, no artificial delay. | P1 |
| 9 | Optimistic UI | Only reversible low-risk changes (e.g. local preferences or reversible title edit) with reconciliation and rollback. Never claim sent/deleted/approved until confirmed. | P1 |
| 10 | Stop layout shifts | Reserve space for previews/status/streaming controls; preserve focus and scroll; avoid jumping action buttons. | P1 |
| 11 | Responsive layouts | Verify macOS window resizing, Android sizes/orientation, touch and keyboard, small screens, zoom and overflow. | P1 |
| 12 | Empty states | Actionable empty, offline, error and unavailable states for chats, memory, connectors and tasks without misleading status. | P1 |
| 13 | Page transitions | Restrained CSS transitions only if helpful; honor reduced motion and avoid GPU/RAM overhead. | P2 |
| 14 | Argon2id hashing | Existing scrypt-based master password/key wrapping is not automatically defective; audit parameters, lockout and migration. Consider Argon2id only after threat review, device benchmark, compatibility and approval; no native addon by default. Never silently change a KDF. | P0 verify |
| 15 | Hide API keys | Keep secrets in OS-backed main-process store / approved platform secure storage; no renderer bundles, logs, IPC replies, diagnostics, exports or cloud requests except the intended authenticated provider. Fail closed if storage is insecure. | P0 verify |
| 16 | RBAC roles | No fake admin/viewer accounts. Apply least-privilege tool capabilities, scope, IPC validation and separately authorized side effects; retain approval and replay rejection. Multi-user RBAC only if a shared service is approved. | P0 adapt |
| 17 | Stop SQL injection | Verify parameter bindings for every user-influenced value; allowlist dynamic identifiers and sort orders. Tests for malformed input and unsafe search; preserve schema and transaction durability. | P0 |
| 18 | Rate limiting | Bounded per-provider/action concurrency, quotas, cooldown and queue limits; respect Retry-After; enforce at trust boundary not just buttons. No blanket limit on offline typing. | P0 |
| 19 | Secure cookies | No browser login system to invent. If OAuth/relay uses cookies, verify scoped Secure/HttpOnly/SameSite as compatible with the flow, CSRF/PKCE/state and short expiry; never expose OAuth tokens to renderer. Audit existing Electron session settings. | P0 conditional |
| 20 | Horizontal scaling | Local inference needs resource-aware scheduling, not duplicate servers. Limit concurrent model calls on M1 and allow cancellation. Revisit distributed workers only with a separately approved hosted design. | D / P1 local |
| 21 | Background queues | Reuse existing scheduler/run persistence; chunk/worker offload CPU-heavy parse/index jobs, bounded queue/backpressure, progress and cancellation. No new unattended side effects. | P1 |
| 22 | Stateless servers | Not applicable to a local app with durable conversations. Favor pure/testable helpers and an explicit persistence boundary; don't remove local state. | D / P2 local |
| 23 | Load balancing | No load balancer; preserve local-first routing, avoid overloading models. Never route content to cloud because local is busy unless the exact cloud permission and filtering are satisfied. | D |
| 24 | Circuit breakers | Reuse `src/reliability.js`; verify provider/connector/search live wiring, closed/open/half-open, offline and recovery; no double retry. | P0 |
| 25 | Idempotency keys | Preserve single-use approvals and durable attempt records; dedup repeat commands and resume safe reads. If remote write outcome is unknown, reconcile via read/status or ask user, never blindly replay; use provider idempotency where supported. | P0 |
| 26 | Automatic backups | Local, opt-in scheduled or existing approved backup mechanism with bounded retention, atomic snapshots, version/checksum validation and secure storage; exclude plaintext credentials. Test restore to isolated path before replacing live data. | P0 |
| 27 | Structured logs | Extend existing audit/diagnostics with allowlisted event codes, severity, durations and sanitized fault types; local only, bounded retention, diagnostics off by default, delete/export controls. No prompt, file content, API keys, raw URLs or tokens. | P0 |
| 28 | Trace requests | Correlate opaque ephemeral request/run IDs across renderer/main/provider/connector locally; don't require OpenTelemetry collector, external exporter, or new analytics vendor. Optional local timing spans only. | P1 |
| 29 | API timeouts | Verify existing timeouts, stream-idle and abort paths end-to-end; tune separately for local cold load, remote calls, probes and cancellation. Clear resources on exit. | P0 |
| 30 | Integration tests | Expand existing fixture/unit/contract tests into real renderer-main-db-provider flows, offline and failure injection; validate macOS and Android separately. No live account claims from mocks. | P0 |
| 31 | Auto rollbacks | CI gates prevent bad builds; prior known-good signed packages and compatible data snapshots enable rollback. Test failed migration recovery. Do not silently downgrade or restore over user data. Release automation requires explicit owner sign-off. | P0 conditional |
| 32 | Watch p95 latency | Local benchmark report: startup, search/history, IPC, time-to-first-token, render, cancellation and queue wait; compare fixed model/fixture and hardware. Diagnostics opt-in, no external metrics. | P1 |

## 3. Execution order and deliverables

### Phase 0 — Baseline and gap audit (start here)

- Create a private/local worktree or agreed feature branch from the current `main`; respect any newer work or uncommitted edits. Do not switch/delete another user's branch or force-push.
- Inventory each matrix row: implemented and wired / helper only / partial / missing / not applicable. Record exact call sites, existing tests, measured bottlenecks, potential privacy impact, and dependency cost.
- Inspect package scripts, current CI (macOS + Ubuntu, Node 22), Android benchmark scripts, existing open issues and relevant roadmaps. Reuse existing modules instead of duplicating them.
- Run `npm ci`, `npm test`, the actual web bundling script, and `npm run smoke` on supported desktop; record exact command, commit, environment, pass/fail/skip and reason. Use fake provider/network fixtures; never request or commit credentials.
- Add a reproducible baseline harness using synthetic data, 20+ measured warm samples after warm-up where feasible, separate cold samples; capture median/p95 and memory/CPU for a representative small and 10k-row dataset. Capture crash/recovery and offline behavior. No benchmark fabrication.
- Deliver `docs/PRODUCTION_READINESS_AUDIT.md` with baseline evidence, actual gaps and proposed narrow patches. If baseline fails, fix or document pre-existing blockers first. Stop for owner review before enabling any new capability or external service.

### Phase 1 — Security, privacy and data durability (P0)

- Trace Electron renderer/preload/main IPC, session/CSP, url/file boundaries, cloud routing, DB statements and secure-store paths. Check prompt injection, approval replay, SSRF, path containment and malicious provider output against threat model. Fix concrete bypasses first.
- Verify secure store and master password/vault integration; preserve existing KDF, encrypted blob versions, opt-in sensitive memory semantics and no-secret logs. Use test credentials only.
- Extend DB open/save/migration and recovery tests: interrupted write, disk full/permissions, corrupt snapshot, mismatched version, lock/unlock. For approved backup feature, implement bounded local snapshot management and restore preview/confirmation; do not copy plaintext data into new locations. Backup/restore must not create a path for credential exposure.
- Regression: denied IPC and agent capabilities, input injection, double approval, privacy filter, offline mode, secret redaction and persistence survive restart. No sensitive sample files.

### Phase 2 — Reliable execution and local observability (P0)

- Review and wire existing reliability primitives into actual provider, connector and search call paths where absent. One bounded retry owner per path; only idempotent reads; provider-specific limits, bounded backoff/jitter, Retry-After and cancellation. Preserve typed, sanitized provider faults.
- Verify persisted run/approval state across crash, restart, duplicate triggers, transient network, partial streaming, 429 and unknown remote write outcomes. Never authorize automatically or rerun external side effects blindly.
- Keep UI usable during unavailable model/provider. Report status and recovery options, don't invert privacy defaults.
- Add opt-in local structured timing/diagnostic coverage only when missing; bounded event ring/retention; tests confirm no personal content or keys. Audit trail and diagnostics are distinct.
- Regression: circuit-breaker transitions, duplicate command, timeout, cancel, offline, recovery, permission refusal and stale response.

### Phase 3 — Performance and resource budget (P1)

- Profile startup, DB/history/memory queries, search, IPC and renderer work. Implement only high-impact changes from rows 1–7, 20–21 and 28–32; avoid extra infrastructure.
- Start with bounded search debounce and latest-response semantics, stable pagination, batch queries/indexes if justified, lazy-load previews and heavy optional panels. Keep query/output equivalence and preserve scrolling.
- Measure image assets and reduce only expensive non-user originals. Ensure object URLs, event handlers and jobs are released.
- Offload truly blocking CPU work to an existing suitable worker or bounded chunks; avoid repeated model loading, duplicate memory copies and unbounded concurrent inference. Retain fast cancellation and UI feedback.
- Record before/after same-model same-fixture measurements on Mac M1 and Android when available. No comparison between different models or thermal states without labeling.

### Phase 4 — UX polish and cross-platform behavior (P1)

- Preserve CompanionDesk's design and navigation. Improve loading/offline/error/empty states, responsive panels, stable streaming layout and accessibility. Use reversible optimistic state only for safe operations; roll back on persistence error.
- Verify keyboard/focus, accessible names/announcements, reduced motion, text scale, window resize, touch and offline status. Don't imply an action succeeded until verified.
- Inspect representative conversations, memory, agent approval, connectors and settings on actual devices; document unsupported hardware separately.

### Phase 5 — Release gates and long-run verification (P0/P2)

- Run complete existing test suite, web/Android build path, desktop smoke and relevant device tests; use CI exact-commit evidence. Add bounded soak/restart/backup-restore tests using synthetic data.
- Maintain a versioned migration and rollback playbook: pre-update compatible snapshot, isolated restore validation, last-known-good app, no automatic overwrite/downgrade. Keep signing and publication behind existing owner approval.
- Update feature matrix with L (fixture/local software tests), C (exact-commit runner), H (real device) and A (authorized real account) evidence separately. Leave owner-only OAuth, permissions, signing and device checks marked pending until verified.
- Deliver final gap matrix with file/commit links, test results, benchmark deltas, remaining risks, and release recommendation. Do not label "production-ready" until release gates and real-device checks are satisfied.

## 4. Proposed measurable acceptance criteria

These are initial targets, not measured results; refine after Phase 0. No feature may pass solely on a microbenchmark.

| Area | Proposed gate |
|---|---|
| Security / privacy | No newly introduced secret exposure, permission bypass, unapproved cloud transfer, injection, repeat external write or diagnostics exfiltration in applicable tests. Retain explicit approval and fail closed. |
| Persistence | Existing records and migrations preserve content; simulated interrupted save leaves a valid recoverable state; restore verifies schema/integrity before confirmed replacement. |
| UI | Latest search wins; pagination returns no duplicate/skipped rows in fixed fixtures; no persistent layout shift or keyboard/focus regression; cancellation and offline status visible. |
| Performance | Record cold/warm startup, p50/p95 local list/search/IPC, time to first token, main event-loop delay, renderer peak/RSS and queue wait. Aim for ≥20% p95 reduction on measured hotspots with no >10% regression in unaffected comparable metrics, unless justified by security/correctness. Establish budgets from baseline and sample variability. |
| Reliability | Bounded retries and queues; no indefinite pending operations; cancel and restart tests; no duplicate side effects; circuit breaker recovers safely. |
| Cost | No new mandatory subscription, server, hosted cache, analytics service or account; no unapproved traffic. |
| CI | Existing and added tests pass, changed flows have regression coverage, supported packaging/smoke/device checks are recorded; no fake green status by skipping tests. |

## 5. Change management and rollback

- Keep PRs small and independent (audit; security/persistence; reliability; performance; UX; verification). Mark every change as existing, extended, added, deferred or not applicable.
- One implementation commit per coherent slice, with scoped tests and notes; avoid major refactor without a measured reason. Avoid unrelated formatting/dependency churn.
- Snapshot before migrations; version schema and avoid destructive irreversible migrations. If phase fails, revert its code-only commits; for data recovery, use a validated compatible backup with owner confirmation. Never force-reset working copy or rewrite history.
- Apply feature flags only where genuinely necessary; default off for new privacy-sensitive or background capabilities. Stop and seek approval for new outbound data, paid/cloud services, native dependencies, KDF migration, new permissions, live account actions, automatic updates or public release.

## 6. Codex execution prompt (copy into CompanionDesk checkout)

> Work on CompanionDesk using this document as the production-readiness backlog. Start with Phase 0 only. Read repo instructions, locked decisions, threat model, feature matrix, release gate and package scripts. Inspect the current working tree, commit and existing source/tests. Identify which of the 32 recommendations are already implemented and wired versus partial or not applicable. Run the baseline tests/build/smoke where supported and measure reproducible performance with synthetic data. Write an audit with file-level evidence, exact commands and results, current gaps, dependencies, risks and proposed patch order. Do not fabricate measurements, duplicate existing helpers, introduce Redis/servers/accounts/telemetry, modify real user data, or change agent/cloud defaults. Do not push or merge into main, publish a release or enable new capabilities. Once the audit is complete, report evidence and proceed with approved P0 slices in small reversible commits, then P1 only after the gates pass. Test every changed path and update this plan/feature matrix with honest verification levels. Stop for any owner decision or release gate listed above.

**Immediate next action:** Phase 0 baseline audit inside an actual CompanionDesk checkout. This plan is documentation only; no code, metrics, CI run, physical device checks or production release are claimed.

