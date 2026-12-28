# CompanionDesk · Mac beta and guided setup pilot

**Free software, paid help only.** CompanionDesk remains MIT-licensed, local-first and usable without payment, cloud credentials, accounts or subscriptions. The possible ₹799 guided 45-minute setup service includes a written handover and one follow-up; it is a proposed demand test, not an active offer. Do not accept money before a repeatable clean installation and approved service terms.

## Developer preflight

From a reviewed checkout, run `npm run beta:preflight` (Node 18+). The read-only diagnostic inventories architecture, RAM, estimated home-volume disk space, and the existing recommended model via GETs to fixed local Ollama. It neither installs nor downloads anything, runs no inference, does not access the vault or user database, skips custom endpoints, and returns a nonzero exit if manual checks or setup remain. The diagnostic does not prove the packaged build or model responsiveness. Custom storage and endpoint settings require manual verification.

## Device acceptance (owner or consenting tester)

Use a clean test profile and synthetic files. Record version/commit, device model, OS, RAM, checklist result, and evidence without private content.

- On the Apple Silicon Mac, install the approved build from a verified distribution path. Do not bypass device security prompts or change the current installed app until there is a tested backup and rollback path.
- Follow the app's guided Ollama setup, then disconnect the internet and ask a synthetic question with the local model.
- Add a sample task, restart and confirm it persisted; import a synthetic syllabus; deny an optional permission and verify no unintended action.
- Export/backup test data, restore into a disposable test profile, and compare expected records. Repeat with a copied older test profile for upgrade continuity.
- Test emergency stop, confirm logs do not contain secrets, and record model responsiveness and memory pressure. Never claim device performance without evidence.
- Cross-check `docs/M9_SMOKE_CHECKLIST.md` and the owner approval gates in `docs/M9_RELEASE_CHECKLIST.md` before actual distribution.

## First commercial milestone

Recruit five consenting testers. Record installation time, independent core workflow completion, support minutes and repeat use. Target four successful workflows and no data-loss defects. Ask for willingness to pay for guided setup rather than requiring purchase. No live checkout, signing expense, public release or production account is authorized by this branch.
