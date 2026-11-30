# CompanionDesk next decisions sheet
## 9. Gate 2 Stage B review (30 Nov 2026, run under Ninad's 29 Nov reopening)

A dated review pass over the run-driver owner gates on merged main
(`d591b6e`), evidence read live this morning; nothing changed in this review
except this note.

- **The production registry carries exactly five tools** (the same five
  literals the gate2 enable tests pin): `schedule_create`
  (SCHEDULING_TOOL_DEFINITION), `file_access`, the connector
  status/request tool, `file_write`, and the Stage B `calendar_upcoming`
  read-only projection (main.js, five `agentRegistry.define` calls).
- **No run can start**: `requestRun` is defined only in
  `src/agent-run-entry.js` and has no caller anywhere in the shipped app
  (main.js references are comments). D-S2 stays deferred per
  `docs/D_S2_DECISION_BRIEF.md`: the driver still refuses the `scheduled`
  kind.
- **Stage B holds its shape**: `calendar_upcoming` is registered only (28
  Nov enable), stays a read-only projection of user-imported local
  calendars with the service injected at the plan-forming site, drops uid
  and location, caps rows and the envelope, and the closed ICS generator
  files are untouched.
- **Guardrails green on current main**: 112/112 across
  `tests/gate2-scheduling-enable.test.js`, `tests/gate2-agent-safety.test.js`,
  `tests/calendar.test.js` and the scheduling / run-driver / run-entry
  suites. Full suite on merged main this morning: 2142/2142, doc-reference
  and release checks ok.
- **Standing**: every registered tool is sensitive, so a fresh one-time
  approval is required per call; a standing grant can never authorize one.
  Registration alone still lets no run start. Enablement state is unchanged
  by this review; the next owner input on this gate is the same as the
  roadmap's: a run entry point decision (D-S2) or the physical pass, both
  Ninad's calls.

Prepared by Fo, 26 Nov 2026 evening (docs-only, no code changed). The morning
decision sheet is fully executed: items 1, 2, 3, 5, 6 and 7 landed and are
CI-verified (run-driver Stage B, the schedule_create enable, the file-output
gate, M8 slice 4 schemas, the M4 sidecar, the M6 TTS decision); items 4 (M7
capture engine) and 8 (M9 release readiness) were deferred by Ninad.

Every remaining roadmap item is gated on one decision below or on the
physical device pass, with one exception: item 7 (the sensitive-memory UI)
is RESOLVED as of 26 Nov 2026 evening, commit `a0e69fc` -- Ninad reopened
the M2/M4 UI paths for that scoped slice and the memory panel landed.
Reply in chat with item numbers and choices; each approved item is
implemented red-first with targeted tests, the full suite plus selftest,
commit/push and exact-head CI verification, exactly as the morning sheet's
items were.

## 1. Physical device pass (no decision needed, only the pass)

docs/DEVICE_VALIDATION_CHECKLIST.md is ready and linked from the README.
Status: STILL PENDING as of 26 Nov 2026, 4:14 PM IST. Nothing in the repo,
CI, or build environment blocks it; the only missing input is the pass itself
(about 30-60 minutes on the MacBook Air M1 and OnePlus 12R, results back to
Fo). It unlocks device-verified claims, doubles as Gate 1 benchmarking
groundwork (`npm run test:benchmark` in the same session), and feeds M9
later.

## 2. M8 connectors -- RESOLVED (26 Nov 2026 evening)

Ninad approved (22:10 IST): build the Connector Settings/catalog with
free-first worldwide discovery and extensible integrations, and the
settings to manage connections. Prioritize free/open-source/free-tier/
self-hostable; surface paid requirements, costs and limits BEFORE
activation; secure credential storage (opaque references only); explicit
per-connector permission scopes; the full connection lifecycle
(connect/disconnect/reconnect/revoke/test); local-first where possible;
approval gates for sensitive/write/send/delete/external actions; NO
blanket auto-connect and NO connector or permission granted without his
explicit choice. Architecture is connector-ready and the catalog is
broad, but nothing is activated automatically. Implemented 26 Nov 2026
evening as src/connectors.js (pure policy core, 12 red-first tests,
AUTO_CONNECT false, unregistered in main.js, nothing connected).
Connecting a real service still needs a named service and an explicit
per-connector activation by Ninad. FOLLOW-ON APPROVED (26 Nov 2026 late
evening): commit 25990f5 accepted; proceed with the connector settings
UI and its integration within this approved scope (management UI for
the lifecycle, still nothing activated without his choice).

FOLLOW-ON APPROVED AND IMPLEMENTED (27 Nov 2026, ~4:45 PM IST): Ninad
decided the Connectors section is accessible by BOTH the user and the AI;
the AI may ask him to connect an app/website when a task requires it; a
connection is one-time and persistent until he disconnects; he can
disconnect/manage it. Implemented within the existing gates: the agent's
connector_status tool (third registration) only lists states and raises a
user-facing connect request (src/connector-requests.js, bounded queue, one
open request per connector, resolve requires userInitiated); approving a
request in the panel runs the SAME explicit connect gate as his own pick
(exact declared scopes, credential reference), so AUTO_CONNECT stays false
and a request is never a grant. Connections persist in the settings table
(ids, states, exact scopes only, never credential material) through a new
strict snapshot/restore pair on the catalog. No service is connected and
no credential exists yet, so nothing is granted today.


Follow-on (27 Nov 2026 ~17:35 IST, curated popular-provider tier, Ninad's
clarification): Ninad wanted VISIBLE popular connector options, not only
search/filter + custom. Verified the shipped catalog held 20 entries, all
FOSS-leaning plus GitHub/Hugging Face/OpenAI/Twilio/Open-Meteo - Google,
Microsoft, Slack, Discord, Notion and Dropbox were absent, so the catalog
was too sparse on mainstream services. Added a curated popular-provider
tier of 13 metadata-only built-in entries (Slack, Discord, Notion, Dropbox,
Google Drive/Gmail/Google Calendar, OneDrive/Outlook, Telegram, YouTube,
Spotify, Zoom), each with its real cost note, limits, auth shape and exact
scopes, and each honestly marked integrationImplemented:false with a
readiness note; authorizeCall now refuses any entry carrying that marker
(integration_not_implemented), even when connected, so no popular entry can
fake a working integration. Legacy built-ins keep their existing
authorizeCall behavior (verified by test). Panel rows show the label the
same way customs do; search/filter and the AI's list/describe surface pick
the new entries up automatically. Catalog is 33 entries; connector-tool
count test and the doc-sync test updated (docs/CONNECTOR_CATALOG.md table
regenerated from the live catalog). Suite 1398 tests, selftest PASS.

Follow-on (27 Nov 2026 ~17:40 IST, catalog breadth expansion, Ninad's explicit
request "expand the connector catalog to as huge a variety as practical" on
main): the catalog grew 33 -> 182 entries across 26 categories. Added 149
curated expanded-tier entries (every one integrationImplemented: false with an
honest readinessNote, refused at authorizeCall even when connected) spanning
productivity (Google Docs/Sheets, Airtable, Confluence, Trello, Asana,
ClickUp, monday.com, Linear, Evernote, Todoist, TickTick), automation (Zapier,
Make, IFTTT), calendar/meetings (Cal.com, Calendly, MS Teams, Google Meet),
messaging (WhatsApp, Signal, Google Chat, Rocket.Chat, LINE), email
(SendGrid, Mailgun, Postmark, Proton Mail, Fastmail, Zoho Mail), developer
(Bitbucket, Jira, Azure DevOps, CircleCI, Jenkins, Vercel, Netlify, Railway,
Render, Fly.io, Supabase, Docker Hub, npm, PyPI, Heroku, Kaggle), monitoring
(Sentry, PagerDuty, Datadog, New Relic, Uptime Kuma, Better Stack), cloud
(AWS S3, GCS, Azure Blob, Backblaze B2, Wasabi, Cloudflare, DigitalOcean,
Hetzner, iCloud), AI (Anthropic, Gemini, Mistral, Cohere, xAI, Groq, Together,
OpenRouter, Perplexity, Replicate, ElevenLabs, Stability, Deepgram,
AssemblyAI, Pinecone, Qdrant, Weaviate, LM Studio), business (HubSpot,
Salesforce, Pipedrive, Zoho CRM, Intercom, Freshdesk, Zendesk, Mailchimp,
Shopify, Square, WooCommerce, Gumroad), finance (Stripe, Razorpay, Xero,
QuickBooks, Plaid, Zerodha Kite, Upstox, Coinbase, Splitwise), analytics
(GA4, PostHog, Amplitude, Mixpanel, Plausible, Matomo, Metabase), media
(Google Photos, Vimeo, Twitch, SoundCloud, Deezer, TMDB, Trakt, AniList,
Goodreads, Unsplash, Pexels, MusicBrainz), social (Instagram, X, Reddit,
Bluesky, LinkedIn, Pinterest, TikTok, Threads, Flickr), education (Canvas,
Moodle, Google Classroom, Udemy), research (OpenAlex, arXiv, Crossref),
travel (Amadeus, Booking.com, Tripadvisor, Uber), maps (Google Maps Platform,
OpenStreetMap, Mapbox), smart home (Philips Hue, Tuya, SmartThings, Nest,
Ring, ESPHome). A provider field was added to EVERY entry (list() and
describe() now pass it through). Every expanded entry also gained a
read-only baseline scope (15 send-only entries got models/stats/domains/etc.
read scopes) so least-privilege holds catalog-wide. No security, persistence
or consent gate changed: AUTO_CONNECT stays false, the explicit
user-selected-scope connect gate, HTTPS custom-URL validation,
no-embedded-secrets rule, disconnect/revoke/readmit semantics and the
approval classes are untouched. New tests/connector-catalog-expanded.test.js
(6 tests) pins the count, metadata completeness, least-privilege baseline,
honest labelling + authorizeCall refusal for all 162 definition-only entries,
26-category coverage and dedupe; connector-tool count test updated 33 -> 182;
doc table regenerated with a provider column. Suite 1404 tests, selftest PASS.
Next decision is WHICH services get real adapters first (each adapter must
honor the same explicit-connect + scope-approval + credential-vault flow);
still nothing connects by itself and no credential is requested anywhere.


Follow-on (27 Nov 2026 evening, marketplace slice, same authorization):
Ninad asked for a real Connector Catalog/Marketplace UI on main. Landed:
the Connectors section gained a client-side search box and category filter,
and CUSTOM CONNECTORS - the user may add a connector for an app/website
outside the built-in catalog via an explicit form (safe auth-type allowlist
api_key/access_token/oauth2/webhook/website, https-only URLs with loopback
http only, no userinfo/query strings so secrets never ride in a URL, exact
name:class scopes, 50-entry bound). Every custom row carries an honest
readiness label and authorizeCall refuses custom entries with
integration_not_implemented, so no custom connector can fake a working
integration; connect still runs the unchanged explicit gate and removal
drops the credential. New channels workspace:connectorCustomAdd /
connectorCustomRemove (renderer gestures, main builds userInitiated), 14
core tests + 5 panel tests, suite 1391/1391 and selftest PASS. Nothing is
activated automatically; naming a real service and approving its scopes
remain the owner's calls. (docs/CONNECTOR_CATALOG.md has the full rules.)

Follow-on (27 Nov 2026, credential-store slice, landed under Ninad's
continuous implementation authorization): the service-agnostic credential
store exists (src/connector-credential-store.js, OS credential vault,
fail-closed) and the connect gate reads its deterministic references, so the
approval flow and the storage layer are now wired end to end. Connecting a
REAL service still needs exactly what it needed before: Ninad names the
service, enters its credential in the Connectors panel, and approves the
scopes. Nothing is connected, nothing is granted.

## 3. Workspace renderer UI -- RESOLVED (26 Nov 2026 late evening)

Settings-view wiring, owner hard stop (27 Nov 2026, 00:27 IST): Ninad ruled the settings view stays UNWIRED. Do not reopen settings.js (m84 checkpoint-closed) and do not create a new settings row-store category without owner approval. This closes the last renderer-wiring candidate; the five row-store views (files, databases, appdata, workflows, models) remain the complete wired set, exactly as the c94dbb4 slice shipped them.

Ninad approved (a) FULL: implement the Workspace UI end to end --
functional interactions, responsive layouts, settings, wiring to the
existing architecture -- with the scoped renderer paths (overlay.js,
main.js, index.html) reopened for exactly this work. The m84 float
toggle's verified behavior in those files stays untouched; its existing
tests keep guarding it. Unwired views render an honest not-wired state.

## 4. file_write / filesystem access (Gate 2) -- RESOLVED (26 Nov 2026 late evening)

Ninad chose C, the broader path: filesystem access is authorized wherever
the OS allows it, implemented with safeguards -- the real target path is
always visible before any action, overwrite and delete require explicit
confirmation, the OS sandbox and permissions are respected and never
bypassed, and nothing destructive ever happens silently. Registration
mirrors the schedule_create enable step (guardrails tested); any scoped
root starts unset by default. Implemented as the file-access policy core
plus its Gate 2 enable step.

Follow-on (26 Nov 2026 night, f239a93): the EXECUTION slice landed the same
evening under this approval - real filesystem operations run through the
policy core (injected io adapter, main.js wires the fs-backed one), the
executor probes real existence before refusing a write as an overwrite,
OS errors surface verbatim, and file_access is now the registry's second
tool with the two-registration-literal guardrail. Nothing auto-runs:
requestRun still has no caller and the sensitive class still demands a
fresh one-time approval per call.

## 5. M7 capture engine (deferred item 4)

Decision: (a) green-light now (it brings the real permission flows and
device-testing needs with it), or (b) keep deferred.

## 6. M9 release readiness -- RESOLVED (28 Nov 2026, ~12:45 IST)

Ninad defined M9 in chat: the coordinated-release brief
(docs/M9_RELEASE_BRIEF.md) becomes the phase definition - one versioned,
installable macOS build of the landed M0-M5 and Gate 2 slices plus the
release engineering around it, no new product capability. The governing
definition lives in docs/IMPLEMENTATION_ROADMAP.md ("M9 - Release
readiness (owner-defined 28 Nov 2026)"). Signing spend, public
distribution and any auto-update feed remain Ninad's explicit decisions;
the physical device pass remains the owner's. Implementation proceeds
slice by slice; nothing here starts packaging or distribution.

## 7. Sensitive-memory UI -- RESOLVED (26 Nov 2026 evening)

Done, not open: Ninad reopened the M2/M4 UI paths for this scoped slice and
the memory panel landed at `a0e69fc`: explicit mark/unmark with visible
status lines, session-only/nonpersistent labels from `persisted()`
provenance, the fail-closed persistSensitive refusal surfaced verbatim, and
consent-gated retrieval with the budget and matched-terms header. No
on-disk sensitive format was created and none is proposed.

## 8. Workspace row stores -- RESOLVED (26 Nov 2026 late evening)

Ninad approved (a) FULL extensible support: owning row stores for
files/folders, local databases, structured app data, workflow/task data,
model/AI views, and searchable/index views. Configurable permissions; NO
auto-exposure and NO auto-connection. The stores are pure, bounded,
fail-closed rows their views mirror exactly; schemas in
src/workspace-views.js wire once the stores exist.

Not on this sheet: the wake-word lane stays closed per the owner's standing
closure; reopening it is always the owner's call and no question about it is
asked here.

Follow-on to the Gate 8 row-store decision (26 Nov 2026 night, c923013): Ninad confirmed Gate 8 A covered local databases and structured app data, so the two remaining categories landed as bounded row stores (databases prefix db, appdata prefix ad) with view adapters in workspace-views.js, same EMPTY/no-auto-exposure contract. Update 27 Nov 2026 00:00 IST: Ninad confirmed in chat that Gate 3 full Workspace UI + Gate 8 A cover renderer wiring (the later-lane note was outdated), and the five row-store views went wired true the same hour (c94dbb4): the panel fetches through the existing pure rows provider, shapes fail-closed, and shows an explicit empty state; settings stays the only unwired view. Still owner-gated: any persistence design for the stores (not clearly covered by Gate 8 A; M2/M4 sensitive persistence and the canonical markdown format stay untouched).

Follow-on to the connector marketplace slice (27 Nov 2026, ~18:20 IST,
Ninad's explicit go-ahead in chat): batch 1 of real connector adapters
landed. Fourteen providers have pure request builders (src/
connector-adapters.js) behind an action engine (src/connector-actions.js)
that re-runs the full consent chain per call: connected, scope granted,
single-use approval for write/send, credential resolved only in main from
the OS vault. New IPC: workspace:connectorAction,
workspace:connectorOAuthAuthorizeUrl, workspace:connectorOAuthExchange
(user-created OAuth clients only; the app never creates or shares one).
A real defect in the credential path shipped in this batch's fix: the
vault keys files companiondesk-<id> but the panel handlers passed the
plain id, so no credential could ever be saved; all vault call sites now
normalize. Still open (not implemented, honestly refused): panel
action-invocation UI, AI action-calling surface (same gates), OAuth
refresh loop, Zapier/Make (need their own OAuth apps), custom webhook
sends (consent surface needs its own design).

Batch 2 (27 Nov 2026, Ninad's continuing go-ahead): connector action
surfaces shipped. The panel renders per-action Run buttons for the
implemented adapters (one click for read-only actions without
parameters; a small form for parameterised actions; a second explicit
Confirm click for send/write kinds, which main turns into the
single-use per-action approval). The AI's connector tool gained a run
action over the same engine and gates; it never mints approvals and
bounces sends/writes to the panel. OAuth refresh is live for the Google
and Microsoft adapters: expired tokens refresh before the action with
the user's own client credentials, rotation persists to the OS vault, a
dead grant disconnects the connector and drops its credential
(reauth_required), transient failures keep the credential, and a
provider 401 earns exactly one refresh-and-retry. Eight new read
actions shipped (GitHub get_issue, Slack get_channel, Google Drive
get_file_meta, Gmail search_messages, Google Calendar get_event,
Microsoft OneDrive get_file_meta, Microsoft Outlook search_messages,
Microsoft Calendar get_event). Suite 1457/1457, selftest pass. Still
owner-gated: real credentials, own OAuth clients, per-service
activation, device validation.

Follow-on (28 Nov 2026, ~12:55 IST): the file-output ENABLE landed under
Ninad's explicit authorization: file_write is the fourth registered tool
with the real fs-backed io adapter and the root read only from the
main-side file_output_root setting (unset by default, so every call
refuses until the owner configures a folder on a product surface; the
renderer and the model can never set or widen it). The enable also fixed a
found boot-order defect: the registration block read agentRegistry before
assigning it, so the first boot threw inside buildAgent and the agent
runtime stayed blocked; the assignment now precedes the defines.

## 9. Connector tool registration defect (found 28 Nov 2026)

Found during the file-output enable's runtime check: the connector tool's
definition (CONNECTORS_TOOL_DEFINITION, src/agent-tool-connectors.js)
FAILS the strict registry's define() (bad_description, bad_capability,
bad_field_type:params), so the connector status/request tool never
actually joined the production registry - main.js carries the define
literal and the guardrail tests count source literals, but the runtime
registry does not carry the tool. Fixing the definition is connector-band
work awaiting Ninad's decision; nothing about connection state, scopes or
credentials changes either way.

RESOLVED (28 Nov 2026, under Ninad's standing authorization): the
definition registers on the strict registry - capability reversible_write
(list reads, request_connect writes a dismissible user-facing request
row, run executes read-only actions behind the tool's own consent gate),
the description within the 400-character limit, and the object-typed
params field removed from the schema and validated inside the tool
(plain object, at most 20 keys, as before). Nothing about connection
state, scopes or credentials changed; the runtime registry carries the
tool as the third of five.
## 10. Decision D2 resolved: out-of-renderer per-call approval delivery (28 Nov 2026)

Resolved under the standing broad authorization (28 Nov 2026) as a
technical-lead call; the security-preserving option of the two the run
driver design offered. A run parked at awaiting_approval now gets a
NATIVE main-side dialog (src/approval-dialog.js, wired through the
driver's optional onAwaitingApproval hook in src/agent-run-driver.js).
Approve issues the exact one-run approval (same tool + args digest) and
resumes through the driver; Deny, dismissal, Esc, Enter, or any
presenter failure leaves the run parked (D3), and restart reconciliation
(D4) aborts parked rows. The preload contract is untouched: no renderer
channel of any kind was added, and step arguments never leave main (D6;
the projection already drops them, the dialog is main-side). Boundary
kept: a sensitive step still needs its per-tool standing grant first
(the dialog delivers the per-call yes only; approve without a grant
fails closed with no_grant). Nothing in this build starts a run (D1/D-S2
stand), so the path is wired and tested but never fires today. 14 new
tests (8 approval-dialog, 6 driver-hook); suite 1656/1656, selftest
PASS.
