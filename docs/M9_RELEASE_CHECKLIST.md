# M9 release checklist (consolidated)

Prepared by Fo, 30 Nov 2026, under the standing software authorization. This
is the owner-run checklist for the first coordinated desktop release. Every
spend decision on it stays owner-gated; nothing here publishes, signs or
distributes anything by itself.

## What is already true on main (software side, CI-verified)

- One version source: `package.json`. `scripts/build-dist.js` refuses a
  `STABLE_TAG` that does not match the package.json version, and the app
  surfaces its version from the same file. No other source file carries the
  version as a literal.
- Release engineering is draft-gated end to end: `DISTRIBUTION_PUBLISH`
  defaults to `never`, the stable publish drafts the release
  (`draft: true`), and nothing becomes publicly visible until a person
  publishes it. Pinned by `tests/ci-release.test.js`.
- The updater wiring is complete and honest: the About view shows the app
  version and channel, and a manual update check exists; an auto-update
  feed only follows a signing decision and never updates silently.
- First-run privacy defaults are pinned by `tests/first-run-defaults.test.js`:
  cloud off, voice off, proactive delivery off, nothing captured, no
  permission requested at startup.
- The packaged-app smoke steps live in `docs/M9_SMOKE_CHECKLIST.md`.

## Steps (owner runs each)

1. Clean clone acceptance: clone the repo fresh, `npm ci`, run the full
   test suite and both audits. Nothing in the tree may be a secret, and the
   packaged build must not need network access.
2. Cut the release candidate from `main`: pick the version, set it in
   `package.json` only, and tag `v<version>`. Tagging a release candidate
   is an owner decision.
3. Build: the stable workflow runs on `v*` tags and drafts the release
   (`DISTRIBUTION_PUBLISH: always` with `draft: true`); the artifacts
   appear as a draft on GitHub Releases, visible to nobody until published.
4. Run the smoke checklist in `docs/M9_SMOKE_CHECKLIST.md` on the packaged
   build (models dir, secure storage, notification paths, settings, first-run
   privacy defaults). This is the physical step only the owner performs.
5. Publish decision: the owner reviews the draft release and publishes it,
   or deletes it. A published release is a public distribution, which needs
   the owner's explicit approval as its own step.

## Owner-gated decisions (never Fo's to make)

- Signing and notarization (macOS Developer ID plus notarization is an
  Apple Developer Program spend; Windows signing is a separate cost).
  Unsigned builds ship with Gatekeeper/SmartScreen warnings: a documented
  tradeoff, never a silent one.
- Public distribution, any app-store presence, any auto-update feed.
- The tagged release candidate itself.
- The physical smoke run and the Gate 1 device measurements.

## Honesty rules for the release notes

- No performance claim appears in any release note without measured numbers
  from the Gate 1 device pass.
- Every default-privacy claim in the release notes is backed by a test that
  passes on the tagged commit.
- No device-tested claim may appear anywhere until the device pass runs.
