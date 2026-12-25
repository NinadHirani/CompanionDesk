# Production readiness — second reference review

Baseline: main at `8d3fc6216b41d6c2e1e7485831110ac01ee15b17`.
Scope: the seven applicable gaps from the second 16-item reference.
No mandatory account, paid service, external error reporter, database migration,
native dependency, remote flag service or production release has been introduced.

| Recommendation | Implementation |
|---|---|
| Dependency monitoring | Weekly Dependabot npm and Actions review PRs; scheduled/manual high-severity npm audit. No unattended dependency merge. GitHub feature availability and actual advisory results are separate from source configuration. |
| Error/crash tracking | Existing content-free diagnostics core; opt-in local desktop ring (100 events), atomic replacement with 0600 file permissions, fixed event categories/components, renderer error and crash events, main-process uncaught exception monitor, child-process and storage faults. No exception messages, stacks, URLs or personal data; no automatic network export. Android/web records current page JavaScript faults in memory only. About me exposes status, clear and deliberate copy. Hard OS termination before a handler runs cannot be captured. |
| Feature flags | Typed, default-off registry in settings; cloud, proactive, voice, wake and screen live gates consume the registry without replacing existing key, per-request consent, scope or permissions. New diagnostics and local recovery flags opt in explicitly and take effect when saved. No remote rollout, no change to approval semantics. |
| Health/recovery | Existing setup checks remain; optional Mac local Ollama monitor checks a fixed loopback route, requests launch of an installed app after two failed probes, rate-limits to one attempt per five minutes, checks current consent after the probe, and reports recovery requested rather than healthy until a new probe succeeds. No kill, install, model pull, remote server restart, or auto-recovery on other platforms. |
| Code splitting | Grades, Workspace (with its shaper dependency), and Operator renderer scripts load once when their section is opened; the web shell lazily loads Grades. Shared concurrent promises avoid double binding and failed scripts can retry. Safety/approval surfaces remain eager. No claim of measured startup or RAM improvement yet. |
| Toasts | Shared bounded plain-text accessible status region for confirmed settings, task, chat and diagnostics actions; existing error and Undo affordances remain. No result is claimed before a successful operation. |
| Staging | `npm run start -- --staging` uses an isolated Electron userData directory, labeled profile, and disables automatic update/recovery; manually dispatched Isolated staging build workflow produces a distinct unsigned macOS arm64 artifact and a debug-signed Android staging APK with its own application ID and label, without creating any GitHub release. Neither copies production data; the local Ollama runtime is shared. |

## Validation

Dependency-free local tests exercise fixed diagnostic fields, bounded persisted
history, disabling/clearing records, recovery cooldown and consent revocation,
fixed chunk ordering/retry, staging profile and workflow, IPC alignment, UI
status and existing settings regressions. Full dependency-backed test/build
and real Electron smoke/package checks run in repository CI. Physical Mac and
Android end-to-end use, confirmed Ollama recovery, staging package/APK installation
and dependency-audit results still require verification. No release is implied.

## Deliberately not added
CDN for packaged assets, database connection pooling for the single-user
SQLite database, account MFA, server row-level security, and inbound webhook
verification for nonexistent inbound webhooks. Reassess if the architecture
changes. Existing dark mode, indexed history, form errors and scoped Undo remain.
