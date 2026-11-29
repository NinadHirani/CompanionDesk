# CompanionDesk sync design (section 11)

STATUS: DESIGN ONLY. Nothing here is implemented. This document records the
sync architecture so the owner can approve, change or defer each part before
any code exists. It adds no network code, no transport, and no background
process to the product.

## Principles (inherited, not new)

1. Local-first. The device's own files remain the only source of truth.
   Sync never makes a remote copy authoritative.
2. Nothing leaves the device without an explicit, per-transfer user action.
   No background sync, no auto-upload, no silent retries, no accounts.
3. Privacy first. Sync moves the user's OWN data between the user's OWN
   devices. No third-party cloud, no telemetry, no analytics.
4. Fail closed. Any record that fails validation refuses the whole
   transfer for that store; a transfer is all-or-nothing per store, never
   partially applied (the same validate-all-then-apply rule
   src/agent-persistence.js already enforces for hydration).

## What is syncable

Only data that already has a validated, bounded export and hydrate
contract, because those contracts are the sync format:

- Memory: the About-me file (single-bullet writes survive manual edits)
  and the memory pause state file (src/memory-pause.js shape: whether
  capture is paused, why, since when).
- Schedules and reminders: src/agent-scheduler.js exportAll() records
  (sch-*) plus the scope-pause state, and src/agent-reminders.js exportAll()
  records (rem-*). Both validate strictly on import (validate() before
  hydrate()), refuse hostile input, and accept past dueAt as history.
- Notifications: src/agent-notifications.js exportAll() records (ntf-*),
  same validate-then-apply rule. Read/unread state travels with each record.
- Workspace stores: the row stores' validated shapes (per-field types,
  enums, bounded rows) once the owner wires their views.

## What is never syncable

- Connector credentials. They live only in the OS-backed vault
  (keychain:/vault:/credential-store: references via
  src/connector-credential-store.js). A credential reference is
  machine-local by design and MUST NOT travel; a synced device re-authenticates
  the user explicitly.
- The raw database image (src/db.js store). It is an internal, versioned
  page store, not a portable format. Sync always goes through the
  per-store validate/hydrate contracts, never by copying the image file:
  the schema version gate in src/db.js refuses a foreign or newer-store
  image outright, and that refusal is the correct behaviour to preserve.
- Sensitive session-only memory (the src/memory-sidecar.js sidecar). It is
  deliberately NOT on disk anywhere; it has nothing to sync and must never
  gain one.
- Conversation history and chat content: never leaves the device.
- Screen captures, wake-word training audio and their provenance:
  device-local, consented, never synced.
- Anything inside the closed sets (grades/planner, settings internals)
  until the owner reopens them, if ever.

## Transport: none shipped, two approved-by-design options

The design supports exactly two transports, both explicit and user-driven:

1. Sync-folder. The user points the app at a folder they already sync with
   whatever they use today (Syncthing, iCloud Drive, a USB stick, a plain
   network share). The app writes versioned export files into it and reads
   them back; it never talks to a network itself. This keeps "no network"
   literally true for the product.
2. Export/import file. A single .companionsync bundle (JSON manifest +
   sha256 per member) the user saves and moves by any means.

Both share one rule: the app only ever READS a folder or file the user
named for this purpose, and only when the user presses the action.

## Conflict model

- Per record, not per store. Each exported record carries its updatedAt
  stamp; on conflict the newer record wins (last-writer-wins at record
  granularity), and deletions are represented as explicit tombstones so a
  delete on one device is not resurrected by a stale copy on another.
- Append-only stores (the audit chain in src/agent-persistence.js) merge
  additively: records from the other side are appended only if the
  resulting chain still verifies link by link (sha256). A chain that
  fails to verify is refused wholesale and the local chain is kept.
- Timestamps are UTC epoch milliseconds, already the shape every module
  stores. Clock skew between devices cannot create phantom updates
  because acceptance is validation-driven, not trust-driven: an incoming
  record that fails validate() is refused, whatever its stamp says.

## Versioning and integrity

- Every export carries a schema version per store, mirroring the
  src/db.js app_meta gate: an incoming file written by a NEWER build is
  refused, never downgraded or guessed at.
- Every member file carries a sha256; the manifest carries each member's
  hash and the bundle is verified before anything is parsed into stores.
  A mismatched or truncated bundle is refused whole.

## Sequence of a transfer (import side)

1. Read the manifest, verify every member hash. Refuse whole on any mismatch.
2. Validate every store's records against its own contract. Refuse whole
   on any refusal, naming the store and the first offending record kind.
3. Only then apply: hydrate each store, one store at a time, reporting
   exactly what was restored. If a hydrate refuses mid-sequence, the
   already-applied stores stay applied (they are individually valid) and
   the report says so, store by store.

## Open owner decisions (nothing proceeds without them)

1. Transport: sync-folder, export/import file, or both.
2. Which stores sync at all (suggested default: memory + pause state only).
3. Whether schedules/reminders sync across devices is meaningful before
   the delivery wiring reaches more than one device.
4. UI surface: where the sync controls live, given settings.js stays
   unwired by the standing hard stop.
