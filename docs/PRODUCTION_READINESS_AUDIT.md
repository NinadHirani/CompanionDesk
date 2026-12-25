# CompanionDesk production-readiness implementation — verification record

Date: 2026-12-25. Parent: plan commit 4bde819338b8c107c4b77c9718d85a0829a7891a (main baseline 1015bf192a6c86f8c7d0d1008e83348c69083049). This branch implements verified gaps from the approved plan; it is **not a release or a claim of complete production readiness**.

## Implemented

- History: parameter-bound, indexed keyset pagination (50 rows per UI page, max 100), exclusive older-message cursor, chronological order, model context reads only its existing 10-turn budget. Desktop and source web bridge share the implementation; existing no-options history helper remains compatible. Boot sweep skips conversations already known to contain messages, and explicit empty checks read one row.
- UX: loading/retry state and older-message control; discard results from stale thread selections; preserve reading anchor while loading older history. Memory search remains an explicit action; single-use sensitive consent is consumed before the request, and edited queries invalidate stale results. Workspace results similarly ignore obsolete requests. Connector filtering debounces local DOM updates for 150 ms and precomputes only derived connector labels, respecting IME composition; no additional query/cache retention.
- Web search: persistent shared transport guard for the existing Brave, configured SearXNG and zero-key sources, using the existing circuit breaker (one per source). Bounded concurrent network operations, per-source deadline (default 5 seconds), abort, 429/503 Retry-After cooldown, bounded 1 MiB streaming body, bounded query/result lengths, sanitized errors. No extra retries, endpoints, credentials, or cloud routing. Brave token-bearing requests refuse redirects.
- Interactive AI: reserve one dashboard/overlay/screen slot before awaited model discovery; duplicate requests cannot displace a cancellation controller. A cancellation is scoped to its originating Electron sender; web bridge refuses concurrent asks. Busy state has friendly UI wording. Agent scheduling and tool-execution approvals are unchanged.
- Persistence: always release SQL prepared statements after use, even on failure; log a fixed allowlist of persistence error codes, never arbitrary errors. No DB migration, KDF change, or data-copy mechanism introduced.
- Validation: new regression tests and reproducible dependency-free developer benchmark. Existing UI test updated to exercise delayed filtering instead of assuming instantaneous updates.

## Matrix disposition

Codes: **I** implemented/extended on this branch; **E** pre-existing implementation observed (not a certification of all paths); **P** pending/conditional verification or implementation; **D** deferred by the plan.

| Reel # | Disposition | Evidence / rationale |
|---:|---|---|
| 1 | I/P | Derived connector-label cache scoped to rendered catalog; no global sensitive query cache. Benchmark first before broader TTL/LRU. |
| 2 | I | Local debounced connector filter; explicit memory search retained for consent. |
| 3 | P | Profile large preview assets on devices before changing loading. |
| 4 | P | Only convert demonstrated expensive shipped assets; no conversion blindly. |
| 5 | I/P | Chat paging and capped context; other bounded views need measured follow-up. |
| 6 | I/P | Avoid per-thread full reads on boot and for model context; broader query profiling pending. |
| 7 | D | No HTTP compression service for packaged local assets. |
| 8 | I/P | Honest loading status in history/search; additional skeletons conditional. |
| 9 | P | No unverified optimistic writes or approval claims; consider reversible UI only with a demonstrated need. |
| 10 | I/P | Reading anchor retained in older-history load; validate layout on devices. |
| 11 | E/P | Responsive CSS exists; physical-device checks pending. |
| 12 | I/P | Honest search/loading/error and empty conversation announcement; broader panel survey pending. |
| 13 | E/P | Existing reduced-motion selectors tested; no extra gratuitous effects. |
| 14 | E/P | Existing scrypt, vault and master password; no unapproved Argon2id/KDF migration. |
| 15 | E/I | Existing OS secure-store tests pass; Brave token redirects blocked. |
| 16 | E/P | Existing IPC/grant/approval contracts; no multi-user RBAC or permission expansion. |
| 17 | I/P | New paging uses bound values; prepared statements safely released; complete SQL audit pending. |
| 18 | I/P | Search capacity, Retry-After and shared interactive inference guard; existing connector retry guards retained. |
| 19 | P | No new session system; OAuth/relay review requires its live configuration. |
| 20 | D/I | No server replication; interactive inference bounded to one slot. |
| 21 | E/P | Existing scheduling/persistence; new background CPU worker only after profiling. |
| 22 | D | Local durable state is intentional. |
| 23 | D | No load balancer or new cloud fallback. |
| 24 | I/P | Search live paths reuse breaker; remaining AI and connector integration needs full-suite/device verification. |
| 25 | E/I/P | Existing durable approvals/recovery, no duplicated active asks; external side-effect ledger remains unchanged pending live verification. |
| 26 | P | Existing durable atomic saves are not backups. Encrypted opt-in snapshot/restore and retention require full storage/device tests; do not create extra plaintext copies. |
| 27 | I/E/P | Sanitized persistence errors; existing diagnostics is opt-in, content-restricted, tested; broader timing wiring pending. |
| 28 | E/P | Existing request IDs; no external tracing. Further local span instrumentation conditional. |
| 29 | I/E | Web source deadlines and cancellation; existing AI stream timeout/failure tests pass. |
| 30 | I/P | Targeted regression suite passed below; complete CI/build/device checks pending. |
| 31 | P | Existing release gate; no automated downgrade or data overwrite. Test rollback on actual packaged versions. |
| 32 | I/P | Synthetic query p50/p95 measured below; real-device, model TTFT and startup measurements pending. |

## Verification

A normal Git clone failed because the allowed environment could not establish the GitHub TLS trust chain. Source files were read via the GitHub connector at the pinned parent and copied into a temporary partial tree. No certificate bypass, no user data and no secrets. Node v24.24.0 (Linux) was available. Offline npm ci failed with ENOTCACHED; no full dependency installation or Electron/sql.js/Android build is represented.

Targeted command (Node test runner, dependency-free suites and supplied fixtures):

```sh
node --test --test-reporter=tap tests/{production-readiness,reliability,diagnostics,secure-store,secure-store-atomic-write,secure-store-durability,gate2-ipc-contract,boot-strand-guard,reduced-motion,zero-config,phase3-web-and-vault,memory-panel-errors,memory-panel-guard,workspace-ui,workspace-ui-wiring,companion-chat-ui,ipc-sync,ai-stream-interruption}.test.js
```

**212 passed, 0 failed, 0 skipped**. Syntax checks passed for modified JS modules. These are fixture/local (L) checks; existing sql.js DB suites, complete npm test, web build and physical-device smoke are still required. Earlier partial-tree attempts lacked fixtures and supporting files; the targeted run above included those dependencies. An exact-commit draft PR is the next CI gate.

Run `node scripts/benchmark-readiness.js` with Node's built-in SQLite (Node 22.13+ or compatible). Synthetic 10k messages, five warmup calls, 30 measured samples, same fixture/index/host:

| Read | Rows returned | p50 (ms) | p95 (ms) |
|---|---:|---:|---:|
| Full conversation (existing helper / baseline) | 10000 | 28.399 | 54.142 |
| New initial history page | 50 | 0.257 | 0.453 |
| New local model context read | 10 | 0.072 | 0.282 |

This is a SQLite query + row materialization comparison on the execution host, **not** sql.js/WASM, model response latency, Electron UI latency, RAM savings, MacBook Air M1 or OnePlus 12R results. Do not extrapolate the speedup to the whole application. Measure on devices before declaring any production budget achieved.

## Release decision and remaining gates

No new npm dependency, mandatory backend, external telemetry, credentials, permissions, automatic backup, release or update channel. The owner-approved plan's remaining conditional features are tracked above rather than claimed complete. Apply the full-suite CI gate before merging; then verify desktop and Android pagination and scrolling, real local model and simultaneous overlay interaction, offline recovery, SQL persistence/fault injection, backup/restore and rollback on isolated data. Review the existing release checklist; no push/merge to main, release/tag, distribution branch update or automatic release without owner sign-off.
