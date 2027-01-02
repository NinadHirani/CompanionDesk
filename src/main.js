'use strict';

// Electron entry. One process, one window for M0/M1; the companion overlay
// window arrives in M3. Nothing here requires a cloud service to start, and
// no billing, account, or telemetry path exists anywhere in this app.
// Handler logic lives in services.js and personal.js so it can be tested
// without Electron; this file only wires channels to those functions.

const { app, BrowserWindow, ipcMain, dialog, session, desktopCapturer, systemPreferences, shell, safeStorage } = require('electron');
const { createOverlayController } = require('./overlay');
const { createDesktopCharacter } = require('./desktop-character');
const Character = require('./character');
// M6 slice 4: wake word. The engine owns the gate chain and the session
// machine (src/wake-engine.js); main wires it to real settings, model
// files and, later, the listener page.
const { createWakeEngine } = require('./wake-engine');
const hotkey = require('./hotkey');
const voice = require('./voice');
const permissions = require('./permissions');
const SCREEN = require('./screen');
const { listWindows, captureWindow } = require('./screen-capture');
const { askAboutScreen } = require('./screen-service');
const { readDocs } = require('./docs');
const skills = require('./skills');
const { collectHealth } = require('./health');
const path = require('path');
const LocalDb = require('./db');
const { createAi } = require('./ai');
const { createSecureStore } = require('./secure-store');
const { resolveModelSelection } = require('./model-selection');
const chatHistory = require('./chat-history');
const OllamaSetup = require('./ollama-setup');
const { ingestSyllabus } = require('./ingest');
const { humanizeImportError } = require('./import-errors');
const { getBrief, setDone, editDeadline, addCourse, renameCourse, removeCourse, reclassifyAssignment } = require('./services');
const P = require('./personal');
const Settings = require('./settings');
const { createRuntimeDiagnostics, createRecoveryMonitor, canRecoverOllama, stagingProfile } = require('./runtime-readiness');
const G = require('./gradebook');
const CAL = require('./calendar');
const fs = require('fs');
const os = require('os');
const Hardware = require('./hardware');
const ProviderStatus = require('./provider-status');
const { chatFallbackForProfile, recommendedForProfile } = require('./model-selection');
const { todayIso, localNowIso, addDaysIso } = require('./dates');
const { createUpdateController } = require('./updater');
const policy = require('./update-policy');

// Gate 2 wiring: the agent runtime is owned by main. The renderer reaches
// it only through the six read-only channels of ipc-contract.js (wired by
// agent-surface.js). Run start/step/resume/abort, approvals, grants,
// emergency stop and persistence are main-only and are NOT wired to any
// handler in this slice: nothing in this file calls them either.
const { createRegistry } = require('./tool-registry');
const { createPlanner } = require('./agent-planner');
const { createLocalPlannerModel } = require('./agent-planner-model');
const { createPlannerSurface } = require('./planner-surface');
const { createProposalRunEntry, createRunnableRegistryView } = require('./proposal-run-entry');
const { createAwaitStep } = require('./async-step-guard');
const { lazyExecutor, createOperatorExecutors } = require('./planner-executors');
const { formatStepOutput } = require('./run-output');
const { createOperatorSurface } = require('./operator-surface');
const { createLongTermMemory, parseForgetCommand } = require('./long-term-memory');
let chatLtm = null;
const { evaluateSetupRequirements, handleInstallComplete, MAC_SETTINGS_URLS } = require('./first-run-gate');
const { installNativeMessagingManifests } = require('./native-messaging-installer');
const { resolveHelperBinary } = require('./swift-helper-transport');
const { MAIL_DIGEST_DEF, createMailDigestTool, buildDigestPrompt } = require('./agent-tool-mail-digest');
const nodeCrypto = require('crypto');
const { createApprovalDesk } = require('./approval');
const { createEmergencyStop } = require('./emergency-stop');
const { createAuditLog } = require('./audit');
const { createPolicyEngine } = require('./policy-engine');
const { createOrchestrator } = require('./agent-orchestrator');
const { createNotificationDesk } = require('./agent-notifications');
const { createNotificationsDisplayStore } = require('./agent-notifications-display');
const { createDisplayDelivery } = require('./agent-display-delivery');
const { createRunDriver } = require('./agent-run-driver');
const { createApprovalSurface } = require('./approval-dialog');
const { createRunEntry } = require('./agent-run-entry');
const { SCHEDULING_TOOL_DEFINITION, createSchedulingTool } = require('./agent-tool-scheduling');
const { FILE_ACCESS_TOOL_DEFINITION, createFileAccessTool } = require('./agent-tool-file-access');
const { CONNECTORS_TOOL_DEFINITION, createConnectorsTool } = require('./agent-tool-connectors');
const { FILE_OUTPUT_TOOL_DEFINITION, createFileOutputTool } = require('./agent-tool-file-output');
const { CALENDAR_UPCOMING_DEF, calendarUpcomingRun } = require('./agent-tool-calendar');
const { createFileOutputRootConfig } = require('./file-output-config');
// M7 capture engine wiring (30 Nov 2026, under Ninad's 29 Nov authorization
// reopening the M7 software build): the capture engine's main-process
// service and its driver bridge. The real screen source stays the
// device-validation lane's job; this slice wires the bridge, the master
// gate, the tick loop and the session controls, all of which fail closed.
const { createCaptureWiring } = require('./capture-wiring');
const { createCaptureDriver } = require('./capture-driver-adapter');
const fsPromises = require('fs').promises;
// Gate 4 execution slice: the real io adapter the file-access executor runs
// through. OS errors surface verbatim from these calls (code + message);
// the read cap keeps a huge file from being pulled into memory whole.
const MAX_FILE_READ_BYTES = 262144;
const workspaceFileIo = {
  exists: async (p) => { try { await fsPromises.stat(p); return true; } catch { return false; } },
  readFile: async (p) => {
    const st = await fsPromises.stat(p);
    if (st.size > MAX_FILE_READ_BYTES) { const e = new Error('file larger than ' + MAX_FILE_READ_BYTES + ' bytes'); e.code = 'EFTOOBIG'; throw e; }
    return fsPromises.readFile(p, 'utf8');
  },
  listDir: async (p) => {
    const ents = await fsPromises.readdir(p, { withFileTypes: true });
    return ents.slice(0, 500).map((e) => ({ name: e.name, kind: e.isDirectory() ? 'folder' : 'file' }));
  },
  writeFile: async (p, content) => { await fsPromises.writeFile(p, content, 'utf8'); return Buffer.byteLength(content, 'utf8'); },
  deletePath: async (p) => { await fsPromises.unlink(p); },
  mkdir: async (p) => { await fsPromises.mkdir(p); },
};
// Gate 2 file-output enable (28 Nov 2026, approved by Ninad): the io
// adapter for the file_write tool, the narrow contract the pure policy
// layer requires { exists, realpath, writeFileAtomic }. The atomic write
// is temp file + rename in the SAME directory, mode 0o600 (no execute
// bit); a failed write removes its temp file, so a refusal never leaves
// partial content behind.
const fileOutputIo = {
  exists: async (p) => { try { await fsPromises.stat(p); return true; } catch { return false; } },
  realpath: async (p) => { try { return await fsPromises.realpath(p); } catch (e) { if (e && e.code === 'ENOENT') return null; throw e; } },
  writeFileAtomic: async (fullPath, content) => {
    const dir = path.dirname(fullPath);
    const tmp = path.join(dir, '.' + path.basename(fullPath) + '.tmp-' + Date.now() + '-' + Math.floor(Math.random() * 1e9));
    try {
      await fsPromises.writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
      await fsPromises.rename(tmp, fullPath);
    } catch (err) {
      try { await fsPromises.unlink(tmp); } catch { /* already gone */ }
      throw err;
    }
  },
};
const { createReminderBook } = require('./agent-reminders');
const { createAgentSurface } = require('./agent-surface');
const { createWorkspaceRows } = require('./workspace-rows');
const workspaceViews = require('./workspace-views');
const { createWorkspaceStore } = require('./workspace-stores');
const { buildIndexRows } = require('./workspace-index-source');
const { buildWorkspaceIndex } = require('./workspace-index');
const { createConnectorCatalog } = require('./connectors');
const { createConnectorCredentialStore, refFor } = require('./connector-credential-store');
const { createCredentialAuthorizations } = require('./credential-authorization');
const { createConnectorRequestCenter } = require('./connector-requests');
// Real connector adapters + action engine (27 Nov 2026, Ninad's
// integration go-ahead): request builders live in pure modules; this file
// performs the HTTPS calls, resolves credentials from the OS vault and
// enforces the same user-initiated gate as every other connector handler.
const https = require('https');
const connectorAdapters = require('./connector-adapters');
const connectorActions = require('./connector-actions');
const connectorTokens = require('./connector-tokens');

// The credential vault keys its files by the 'companiondesk-<id>' shape
// (see src/connector-credential-store.js). Catalog ids are plain
// ('slack'), so every vault call here normalizes first. Without this the
// panel's credential entry was silently refused (bad_request) and no
// real credential could ever be saved; fixed 27 Nov 2026 when the action
// engine needed the same resolution path.
function connectorStoreId(id) {
  const s = String(id || '');
  return s.indexOf('companiondesk-') === 0 ? s : 'companiondesk-' + s;
}

// HTTPS executor for adapter requests. Bounded (256 KiB response cap,
// 15 s timeout), https-only, and it never logs or rejects with request
// material: some providers (Telegram, Gemini) carry the secret in the
// URL, so failures reject with a bare transport_error and nothing else.
function connectorHttpsTransport(req) {
  return new Promise((resolve, reject) => {
    let u = null;
    try { u = new URL(req.url); } catch (e) { return reject(new Error('transport_error')); }
    if (u.protocol !== 'https:') return reject(new Error('transport_error'));
    const headers = Object.assign({ Host: u.hostname }, req.headers || {});
    if (req.body) headers['Content-Length'] = Buffer.byteLength(req.body);
    const options = { method: req.method, hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, headers, timeout: 15000 };
    let settled = false;
    const r = https.request(options, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size <= 262144) chunks.push(c); });
      res.on('end', () => {
        if (settled) return; settled = true;
        // Headers are surfaced (node lowercases the names) so the action
        // engine can honor a provider's Retry-After on 429/503 reads. The
        // engine parses them into an internal decision only; headers and
        // the parsed value never reach the audit trail or any result.
        resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers || {} });
      });
    });
    r.on('timeout', () => { r.destroy(new Error('transport_error')); });
    r.on('error', () => { if (!settled) { settled = true; reject(new Error('transport_error')); } });
    if (req.body) r.write(req.body);
    r.end();
  });
}

let connectorActionEngine = null;
function getConnectorActionEngine() {
  if (connectorActionEngine) return connectorActionEngine;
  connectorActionEngine = connectorActions.createActionEngine({
    catalog: workspaceConnectorCatalog,
    adapters: connectorAdapters,
    transport: connectorHttpsTransport,
    credentialReader: (id) => {
      if (!connectorCredentialStore) return null;
      // Fail closed on an expired or re-locked grant: the connector action
      // then reports a missing credential instead of using a grant the
      // user let lapse. No record (the pre-lane default) stays authorized.
      if (connectorCredentialAuthorizations) {
        const auth = connectorCredentialAuthorizations.readAuthorized(id);
        if (!auth || !auth.authorized) return null;
      }
      return connectorCredentialStore.readCredential(connectorStoreId(id));
    },
    // OAuth refresh (batch 2): the rotated token blob is written straight
    // back to the OS vault; the old blob is overwritten in place so no
    // stale token survives. Only ok/failure leaves this closure.
    credentialWriter: (id, blob) => {
      if (!connectorCredentialStore) return false;
      try {
        const r = connectorCredentialStore.setCredential(connectorStoreId(id), blob);
        return !!(r && r.ok);
      } catch (e) { return false; }
    },
    // Failure-safe re-auth (batch 2): a 400/401 from the token endpoint
    // means the grant itself is dead. The connection is disconnected and
    // its stored credential dropped, the same lifecycle the panel's own
    // buttons run, so nothing stale masquerades as a live connection.
    // The user reconnects explicitly when they want to re-authenticate.
    onReauthRequired: (id) => {
      try {
        const r = workspaceConnectorCatalog.disconnect(id, { userInitiated: true });
        if (r && r.ok) {
          saveConnectorState();
          try {
            if (connectorCredentialStore) {
              const cr = connectorCredentialStore.removeCredential(connectorStoreId(id));
              if (cr && cr.ok === false) return;
            }
          } catch (e2) { /* best effort; the ref is dropped below regardless */ }
          CONNECTOR_CREDENTIAL_REFS.delete(id);
        }
      } catch (e) { /* never let the hook break the refusal */ }
    },
  });
  return connectorActionEngine;
}
const { createIntegrationRegistry } = require('./integrations');
const { createDeviceAccessCentre } = require('./device-access');
const { createSchedulerSurface } = require('./scheduler-surface');
const { createAgentRuntime, createAgentStack } = require('./agent-runtime');
const { createAgentPersistence } = require('./agent-persistence');

const SMOKE = process.argv.includes('--smoke');
const STAGING = process.argv.includes('--staging') || String(require('../package.json').companiondeskStaging) === 'true';
if (STAGING) {
  const isolated = stagingProfile(app.getPath('appData'));
  fs.mkdirSync(isolated, { recursive: true, mode: 0o700 });
  app.setPath('userData', isolated);
}
let runtimeDiagnostics = null;
let runtimeRecovery = null;
function noteRuntime(kind, component) {
  if (runtimeDiagnostics) runtimeDiagnostics.record(kind, component);
}
function syncRuntimeFlags(settings) {
  if (runtimeDiagnostics) runtimeDiagnostics.setEnabled(Settings.featureEnabled(settings, 'diagnostics'));
  if (runtimeRecovery) runtimeRecovery.setEnabled(!SMOKE && !STAGING && Settings.featureEnabled(settings, 'ollamaRecovery'));
}
process.on('uncaughtExceptionMonitor', () => noteRuntime('crash', 'main'));
app.on('render-process-gone', (_event, _contents, details) => {
  if (details && details.reason !== 'clean-exit') noteRuntime('crash', 'renderer');
});
app.on('child-process-gone', (_event, details) => {
  if (details && details.reason !== 'clean-exit') noteRuntime('crash', 'child-process');
});

let db = null;
let ai = null;
// Detected once at startup from the OS's own APIs (local-only); the renderer
// only ever receives sanitized facts via hardware:report.
let hardwareRaw = null;
// In-flight ask abort controllers, keyed by request id (M1 slice 2): the
// renderer cancels through ai:cancel, the abort reaches the network call and
// the streaming reader, and no retry follows.
const askControllers = new Map();
const askOwners = new Map();
// Desktop chat, screen, and overlay share one interactive inference slot.
// Reserve it synchronously, before model discovery, so a repeated request
// cannot displace the previous controller or overload a small local model.
function claimAsk(requestId, sender) {
  if (askControllers.size !== 0 || requestId.length > 160) return null;
  const controller = new AbortController();
  askControllers.set(requestId, controller);
  askOwners.set(requestId, sender);
  return controller;
}
function releaseAsk(requestId) {
  askControllers.delete(requestId);
  askOwners.delete(requestId);
}
let secureStore = null;
let connectorCredentialStore = null;
let connectorCredentialAuthorizations = null;
let win = null;
let overlay = null;
let desktopCharacter = null;
let wakeEngine = null;

// The in-memory agent runtime (Gate 2). Constructed in init(); nothing in
// main starts or advances a run in this slice.
let agentRegistry = null;
let agentFileAccess = null;
let agentConnectors = null;
let agentFileOutput = null;
let agentMailDigest = null;
let agentFileOutputConfig = null;
let agentFileOutputRebuild = null;
let captureWiring = null;
let agentApprovals = null;
let agentStop = null;
let agentAudit = null;
  let agentPersistence = null;
  let agentRunDriver = null;
  let agentRunEntry = null;
  let agentApprovalSurface = null;
let agentOrchestrator = null;
let agentNotifications = null;
let agentScheduling = null;
let agentScheduler = null;
let schedulerSurface = null;
let plannerSurface = null;
// Declared at module level on purpose: it is assigned during agent start-up
// and read by the planner IPC handlers, which live in another scope.
let proposalRunEntry = null;
let plannerRunDriver = null;
let plannerOrchestrator = null;
// Main-owned notification display store (blueprint 3j.3): separate from the
// persisted desk, in-memory only, no read semantics. The renderer reads it
// through the existing notifications:read channel and can never write it.
//
// Display delivery (blueprint 3j.6): the narrow MAIN-ONLY operation below
// copies unread desk records into this store. It never marks the desk read
// and never acknowledges; the 3j.4/3j.5 decision (option C) stands. The
// pass runs ONLY at two main-side moments: once after the agent runtime
// starts (restart reconciliation) and after every successful
// acknowledgement. A future main-side creation site must call
// runDisplayDelivery() in the same step. There is no renderer trigger, no
// timer and no other path into this store.
// Gate 2 3j.9 Stage C (28 Nov 2026): the out-of-renderer approval
// presenter, decision D2. A native main-side dialog; the renderer keeps
// zero approval channels and the preload contract stays untouched.
// Dismissal, Esc and Enter all land on Deny (the safe default), and Deny
// parks the run (D3): only an explicit Approve resumes it.
async function approvalPresenter(prompt) {
  const r = await dialog.showMessageBox({
    type: 'question',
    title: prompt.title,
    message: prompt.message,
    detail: prompt.detail,
    buttons: prompt.buttons,
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return r && r.response === 0 ? 'approve' : 'deny';
}
// Operator-core G1.2 (decision D1-LIFT, 11 Dec 2026): the native "run this
// plan?" confirmation. Same rules as the approval presenter: a main-side
// dialog the renderer cannot click, Cancel is the default, Esc and
// dismissal cancel. It can only answer a request, never start one.
async function planConfirmPresenter(prompt) {
  const r = await dialog.showMessageBox({
    type: 'question',
    title: prompt.title,
    message: prompt.message,
    detail: prompt.detail,
    buttons: prompt.buttons,
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return !!r && r.response === 0;
}
// The ONLY tools a model-planned run may execute today. A tool is listed
// here only after its executor exists and is tested; the planner is shown
// this list and nothing else. Today: the read-only local calendar view.
// Writing tools join one at a time, each with its own tests and its own
// per-step approval.
const PLANNER_EXECUTORS = {
  [CALENDAR_UPCOMING_DEF.name]: () => calendarUpcomingRun({ service: CAL, db, todayIso: todayIso() }),
  // The instances below are looked up when a plan is built (they can be
  // rebuilt, for example when the output folder changes). Sensitive ones
  // (reminders, file access, file writes) still pause for their own native
  // approval per call; none of them has a standing grant.
  [SCHEDULING_TOOL_DEFINITION.name]: lazyExecutor(() => agentScheduling),
  [FILE_ACCESS_TOOL_DEFINITION.name]: lazyExecutor(() => agentFileAccess),
  [FILE_OUTPUT_TOOL_DEFINITION.name]: lazyExecutor(() => agentFileOutput),
  [CONNECTORS_TOOL_DEFINITION.name]: lazyExecutor(() => agentConnectors),
  [MAIL_DIGEST_DEF.name]: lazyExecutor(() => agentMailDigest),
};
const notificationsDisplay = createNotificationsDisplayStore();
const displayDelivery = createDisplayDelivery({
  readDesk: () => (agentNotifications ? agentNotifications.list() : null),
  store: notificationsDisplay,
});
function runDisplayDelivery() {
  const r = displayDelivery.deliver();
  if (!r || r.ok !== true) {
    console.warn('[agent] display delivery refused: ' + String((r && r.reason) || 'unknown'));
  }
  if (r?.ok && r.delivered > 0) desktopCharacter?.signal('notification');
  return r;
}
let agentReminders = null;
let agentSurface = null;
// Gate 3/8 workspace surface (approved by Ninad on 26 Nov 2026): the
// app-level stores the workspace views mirror. The device access centre
// and the integration registry start EMPTY and stay empty until the user
// grants or registers something: no auto-exposure, no auto-connection.
const workspaceDeviceAccess = createDeviceAccessCentre({ clock: () => Date.now(), platform: process.platform });
const workspaceIntegrations = createIntegrationRegistry({ clock: () => Date.now() });
const workspaceConnectorCatalog = createConnectorCatalog({ clock: () => Date.now() });
// Gate 8 row stores (approved 26 Nov 2026): files/workflows/models. They
// start EMPTY and fill only through explicit app actions or user action;
// nothing auto-scans the filesystem, nothing auto-exposes itself, and no
// model downloads happen. In-memory this slice; persistence stays an
// approved-scope follow-on.
const workspaceFilesStore = createWorkspaceStore({ clock: () => Date.now(), name: 'files', prefix: 'f', fields: ['name', 'path', 'kind', 'size', 'modifiedAt', 'source'], types: { name: 'string', path: 'string', kind: 'string', size: 'number', modifiedAt: 'number', source: 'string' }, enums: { kind: ['file', 'folder'], source: ['app_data', 'user_picked'] } });
const workspaceWorkflowsStore = createWorkspaceStore({ clock: () => Date.now(), name: 'workflows', prefix: 'w', fields: ['name', 'kind', 'state', 'updatedAt', 'detail'], types: { name: 'string', kind: 'string', state: 'string', updatedAt: 'number', detail: 'string' }, enums: { kind: ['workflow', 'task'], state: ['draft', 'active', 'paused', 'done'] } });
const workspaceModelsStore = createWorkspaceStore({ clock: () => Date.now(), name: 'models', prefix: 'md', fields: ['name', 'kind', 'source', 'status', 'notes'], types: { name: 'string', kind: 'string', source: 'string', status: 'string', notes: 'string' }, enums: { kind: ['llm', 'stt', 'tts', 'embedding'], source: ['local', 'cloud'], status: ['available', 'configured', 'unavailable'] } });
// Gate 8 A continuation: local databases and structured app data. Same
// contract as the other row stores: they start EMPTY and fill only
// through explicit app actions, never background scans or auto-exposure.
const workspaceDatabasesStore = createWorkspaceStore({ clock: () => Date.now(), name: 'databases', prefix: 'db', fields: ['name', 'kind', 'state', 'updatedAt', 'detail'], types: { name: 'string', kind: 'string', state: 'string', updatedAt: 'number', detail: 'string' }, enums: { kind: ['sqlite', 'json', 'other'], state: ['available', 'configured', 'unavailable'] } });
const workspaceAppDataStore = createWorkspaceStore({ clock: () => Date.now(), name: 'appdata', prefix: 'ad', fields: ['name', 'kind', 'state', 'updatedAt', 'detail'], types: { name: 'string', kind: 'string', state: 'string', updatedAt: 'number', detail: 'string' }, enums: { kind: ['kv', 'document', 'other'], state: ['active', 'archived'] } });
// A connector's credential reference lands here only when the user
// saved a credential for it in the OS credential vault
// (src/connector-credential-store.js). The ref is deterministic from the
// id, so nothing about it is persisted in settings; a restart re-derives
// it from the vault after the catalog snapshot is restored. Until a
// credential exists every connect honestly refuses
// credential_ref_required, visibly.
const CONNECTOR_CREDENTIAL_REFS = new Map();
// Gate 2 AI-access connector flow (approved by Ninad on 27 Nov 2026): the
// request center behind the AI's ask. The agent tool can only RAISE a
// user-facing connect request here; only an explicit renderer gesture
// resolves one, and approval then runs the SAME explicit connect gate the
// user's own pick runs (exact declared scopes, explicit user action,
// credential reference). AUTO_CONNECT stays false and a request is never a
// grant. Connections persist in the settings table so a connection lasts
// until the user disconnects it; only ids, states, exact scopes and request
// text are stored, never credential material.
const workspaceConnectorRequests = createConnectorRequestCenter({ clock: () => Date.now(), exists: (id) => !!workspaceConnectorCatalog.describe(id) });
function connectorPersistJson() {
  return JSON.stringify({ catalog: workspaceConnectorCatalog.snapshot(), requests: workspaceConnectorRequests.snapshot() });
}
function saveConnectorState() {
  try { db.setSetting('connector_catalog_state', connectorPersistJson()); } catch (e) { console.warn('[connectors] persist failed:', e && e.message); }
}
function restoreConnectorState() {
  try {
    const raw = db.getSetting('connector_catalog_state', '');
    if (!raw) return;
    const snap = JSON.parse(raw);
    const c = workspaceConnectorCatalog.restore(snap && snap.catalog);
    const r = workspaceConnectorRequests.restore(snap && snap.requests);
    const probs = ((c && c.problems) || []).concat((r && r.problems) || []);
    if (probs.length) console.warn('[connectors] restore problems:', probs.join('; '));
  } catch (e) { console.warn('[connectors] restore failed:', e && e.message); }
}
// The rows provider: each wired view's owning rows, projected to exactly
// what the workspace-views schema accepts. Sensitive memory rows never
// reach the workspace view (the memory panel's per-search consent governs
// them; M4 defines any wider treatment).
const workspaceRows = createWorkspaceRows({
  conversations: () => chatHistory.listConversations(db).conversations,
  tasks: () => (agentReminders ? agentReminders.list() : []),
  memory: () => {
    const r = P.itemsMemory(ctx());
    return (r && r.ok === true) ? r.items.filter((it) => it && it.sensitive !== true) : [];
  },
  tools: () => (agentRegistry ? agentRegistry.list() : []),
  permissions: () => workspaceDeviceAccess.list(),
  activity: () => (agentAudit ? agentAudit.snapshot().entries : []),
  integrations: () => workspaceIntegrations.list(),
  settings: () => workspaceViews.settingsRows(P.getSettings(db), Settings.DEFAULTS),
  files: () => workspaceFilesStore.list(),
  databases: () => workspaceDatabasesStore.list(),
  appdata: () => workspaceAppDataStore.list(),
  workflows: () => workspaceWorkflowsStore.list(),
  models: () => workspaceModelsStore.list(),
  index: () => {
    const r = P.itemsMemory(ctx());
    const items = (r && r.ok === true) ? r.items.filter((it) => it && it.sensitive !== true) : [];
    const built = buildIndexRows(items, {});
    return built.ok ? built.rows : [];
  },
});
let agentRuntime = null;

function vaultDir() {
  return path.join(app.getPath('userData'), 'vault');
}

// The user's own about-me file lives in the vault folder. Its name starts with
// an underscore, which no course file can (course slugs never do).
function meFile() {
  return path.join(vaultDir(), '_about-me.md');
}

function modelsDir() {
  return path.join(app.getPath('userData'), 'models');
}

function lockDownPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(permissions.requestAllowed({ permission, mediaTypes: details && details.mediaTypes, url: wc ? wc.getURL() : '' }));
  });
  ses.setPermissionCheckHandler((wc, permission, _origin, details) =>
    permissions.checkAllowed({ permission, mediaType: details && details.mediaType, url: wc ? wc.getURL() : '' }));
}

function savedHotkey() {
  const n = hotkey.normalize(db.getSetting('overlay_hotkey', hotkey.DEFAULT_HOTKEY));
  return n.ok ? n.value : hotkey.DEFAULT_HOTKEY;
}

function ctx() {
  return { db, ai, meFile: meFile() };
}

// Which models actually answer: the user's saved choice when it is still
// installed, the built-in default otherwise. Nothing is pulled from here;
// the settings UI only ever offers models Ollama reports as installed.
// The hardware profile steers only the DEFAULT models, never an explicit
// choice; unknown hardware stays on the conservative lightweight tier.
function effectiveProfile(settings) {
  return Hardware.resolveProfile(settings.hardware_profile, Hardware.classifyProfile(hardwareRaw || {}));
}

async function modelSelection() {
  const settings = P.getSettings(db);
  return resolveModelSelection({
    settings,
    ai,
    chatFallback: chatFallbackForProfile(effectiveProfile(settings)),
    visionFallback: SCREEN.DEFAULT_VISION_MODEL,
  });
}

async function init() {
  const dataDir = path.join(app.getPath('userData'), 'data');
  db = await LocalDb.open({ file: path.join(dataDir, 'companiondesk.db') });
  runtimeDiagnostics = createRuntimeDiagnostics({
    file: path.join(app.getPath('userData'), 'local-diagnostics.json'),
    enabled: Settings.featureEnabled(P.getSettings(db), 'diagnostics'),
  });
  noteRuntime('startup', 'startup');
  runtimeRecovery = createRecoveryMonitor({
    supported: () => canRecoverOllama({
      platform: process.platform,
      url: OllamaSetup.defaultOllamaUrl(),
      installed: fs.existsSync('/Applications/Ollama.app'),
    }),
    probe: async () => {
      const res = await fetch('http://127.0.0.1:11434/api/version', {
        signal: AbortSignal.timeout(1500), redirect: 'error',
      });
      return res.ok;
    },
    start: () => new Promise((resolve, reject) => {
      require('node:child_process').execFile('/usr/bin/open', ['-a', '/Applications/Ollama.app'],
        { timeout: 5000 }, (err) => err ? reject(err) : resolve());
    }),
    onFault: () => noteRuntime('error', 'ollama'),
  });
  syncRuntimeFlags(P.getSettings(db));
  hardwareRaw = Hardware.detectNodeHardware(os);
  // The optional Gemini key lives in the OS credential vault, decrypted in
  // this process only when a cloud call needs it. Without a saved key the
  // cloud fallback is off.
  secureStore = createSecureStore({ safeStorage, filePath: path.join(app.getPath('userData'), 'gemini.key.bin'), platform: process.platform });
  // Gate 2 credential step (27 Nov 2026): the connector credential vault.
  // One opaque secret per connector, encrypted by the OS credential vault
  // and never rendered, logged or persisted anywhere else. Created before
  // any connector UI can ask for it; nothing connects here.
  connectorCredentialStore = createConnectorCredentialStore({
    safeStorage,
    dir: path.join(app.getPath('userData'), 'connector-vault'),
    platform: process.platform,
    log: (m) => console.log('[connectors] ' + m),
  });
  // Lane 67ah (interview Q4): WHEN a stored credential may be read. One
  // sidecar record per connector id beside the vault; no record means the
  // pre-existing default (authorized), a record means expiry and re-lock
  // govern. No secret value passes through this layer; it sees ids and
  // timestamps only.
  connectorCredentialAuthorizations = createCredentialAuthorizations({
    fs: require('fs'),
    dir: path.join(app.getPath('userData'), 'connector-vault', 'authorizations'),
    clock: () => Date.now(),
    log: (m) => console.log('[connectors] ' + m),
  });
  // Cloud fallback is double-gated: the saved key AND the explicit
  // cloud_enabled setting (default false). A key alone arms nothing.
  ai = createAi({ geminiKey: () => secureStore.readKey(), cloudEnabled: Settings.featureEnabled(P.getSettings(db), 'cloudFallback') });
  // M6 slice 4: wake word engine. Every gate is checked against the real
  // filesystem and settings, never assumed: the trained model must exist
  // for the EXACT phrase built from the current companion name, and the
  // listener runtime pieces must be present before a start can open the
  // microphone. Nothing autostarts and nothing is downloaded here.
  wakeEngine = createWakeEngine({
    getSettings: () => P.getSettings(db),
    modelPathFor: (modelId) => {
      try {
        const dir = path.join(modelsDir(), 'wake');
        const head = path.join(dir, `${modelId}.onnx`);
        // The shared feature extractor is a second required file; a head
        // without it is not a working model and fails closed as missing.
        if (!fs.existsSync(head) || !fs.existsSync(path.join(dir, 'embedding.onnx'))) return null;
        return head;
      } catch { return null; }
    },
    engineReady: () => {
      // The listener runtime must exist on disk before the mic can open;
      // each piece is checked, never assumed.
      for (const f of ['wake-listener.html', 'wake-listener.js', 'wake-mel.js', 'wake-eval.js', path.join('vendor', 'wake-ort', 'ort.min.js'), path.join('vendor', 'wake-ort', 'ort-wasm-simd-threaded.wasm')]) {
        if (!fs.existsSync(path.join(__dirname, '..', 'renderer', f))) return 'wake_engine_missing';
      }
      return true;
    },
    // Model files that exist on disk, head models only (embedding.onnx is
    // the shared feature extractor, not a phrase model). Without this the
    // engine cannot tell "nothing trained yet" from "trained, but for the
    // OLD companion name", so a rename would hide the real reason.
    listModelIds: () => {
      try {
        return fs.readdirSync(path.join(modelsDir(), 'wake'))
          .filter((f) => f.endsWith('.onnx') && f !== 'embedding.onnx')
          .map((f) => f.replace(/\.onnx$/, ''));
      } catch { return []; }
    },
    platform: process.platform,
    now: () => Date.now(),
  });
  // Agent runtime, now persistence-backed (Gate 2 slice P2). The stack is
  // built by a factory so every recovery starts from FRESH desks and never
  // reuses a possibly poisoned stack. The state store is a dedicated
  // LocalDb file next to the course database. Secrets never enter this
  // store: the Gemini key stays in the OS credential vault (secureStore),
  // which remains the only credential storage this app uses. No agent run
  // is ever resumed automatically across a restart.
  agentRuntime = createAgentRuntime({
    openDb: () => LocalDb.open({ file: path.join(app.getPath('userData'), 'agent-state.db') }),
    buildAgent: ({ db: agentDb }) => {
      // ONE shared factory (agent-runtime.js) builds the stack, so the
      // integration test proves the exact construction the app runs:
      // persistence FIRST, then the orchestrator wired to the persistence
      // layer's durable audit wrapper (never the raw audit log).
      const stack = createAgentStack({ db: agentDb, clock: () => Date.now() });
      // The defines below run on THIS build's registry, so the assignment
      // must precede them. The previous order read agentRegistry before
      // assigning it, so the first boot threw inside buildAgent and the
      // agent runtime stayed blocked (found 28 Nov 2026 during the
      // file-output enable; fixed as part of it).
      agentRegistry = stack.registry;
      // Gate 2 enable step (approved by Ninad on 26 Nov 2026): the
      // production registry carries the scheduling
      // gate's definition (capability sensitive) as its first registered tool. Registration alone lets
      // no run start: requestRun still has no caller in this build, tools
      // execute only inside driver-driven runs, and the sensitive class
      // means a fresh one-time approval is required for every call - a
      // standing grant can never authorize it.
      agentRegistry.define(SCHEDULING_TOOL_DEFINITION);
      // Stage B enable completion (29 Nov 2026, under Ninad's standing
      // authorization): the scheduling tool INSTANCE is wired here, built
      // exactly as the enable test's reference stack builds it - the runtime
      // stack's schedule book and the persistence layer's durable audit
      // writer. Registration (26 Nov) alone left the registered definition
      // without an executor for a future plan-forming site to reach for.
      // Nothing executes until that site exists (requestRun still has no
      // caller in this build), the sensitive class still demands a fresh
      // one-time approval bound to the exact arguments for every call, and
      // the tool stays creation-only, reminder-scope-only.
      agentScheduling = createSchedulingTool({ clock: () => Date.now(), book: stack.schedules, audit: stack.durableAudit });
      // Gate 4 file-access gate (approved by Ninad on 26 Nov 2026): the
      // second registered tool, mirroring the scheduling gate's enable step.
      // Registration alone lets no run start: requestRun still has no
      // caller, tools execute only inside driver-driven runs, and the
      // sensitive class means a fresh one-time approval is required for
      // every call - a standing grant can never authorize it. Every
      // operation runs through the policy core first; a refusal never
      // touches the filesystem, writes to existing files and all deletes
      // demand confirmed, and the executor surfaces OS errors verbatim
      // (no silent destructive operations, no swallowed failures).
      agentRegistry.define(FILE_ACCESS_TOOL_DEFINITION);
      agentFileAccess = createFileAccessTool({ clock: () => Date.now(), io: workspaceFileIo });
      // Gate 2 AI-access connector flow (approved by Ninad on 27 Nov
      // 2026): the third registered tool. It only reads the connector
      // catalog's states and raises a user-facing connect request the user
      // must approve in the Workspace panel; it never connects, never
      // grants a scope and never touches a credential, so the connector
      // gates stay exactly as they are. Ordinary capability: no per-call
      // approval is needed because nothing here changes connection state,
      // and requestRun still has no caller so nothing executes in this
      // build.
      agentConnectors = createConnectorsTool({ clock: () => Date.now(), catalog: workspaceConnectorCatalog, requests: workspaceConnectorRequests, engine: getConnectorActionEngine(), adapters: connectorAdapters });
      agentRegistry.define(CONNECTORS_TOOL_DEFINITION);
      // Operator core: mail_digest, READ ONLY. Reads the newest unread mail
      // through the same consent-checked Gmail connector the panel uses
      // (connected + scope granted by the person), headers and a short
      // preview only, and summarizes it with the LOCAL model. Untrusted
      // mail text reaches the model only as wrapped data.
      agentRegistry.define(MAIL_DIGEST_DEF);
      agentMailDigest = createMailDigestTool({
        engine: getConnectorActionEngine(),
        summarize: async (items) => {
          if (!ai) return null;
          const sel = await modelSelection();
          const p = buildDigestPrompt(items);
          return ai.chat({ system: p.system, prompt: p.prompt, model: sel && sel.chat && typeof sel.chat.model === 'string' ? sel.chat.model : undefined, temperature: 0.2 });
        },
      });
      // Gate 2 file-output enable (approved by Ninad on 28 Nov 2026): the
      // fourth registered tool, mirroring the schedule_create enable step.
      // Registration alone lets no run start: requestRun still has no
      // caller in this build, tools execute only inside driver-driven
      // runs, and the sensitive class means a fresh one-time approval
      // digest-bound to the exact name AND content is required for every
      // call - a standing grant can never authorize a write. Every call
      // runs the pure policy core first: strict basename with an
      // allowlisted extension (.ics/.txt/.md), text only, at most 64 KiB,
      // refuse-if-exists (overwrite is out of scope entirely), a symlink
      // escape guard, and the write itself is atomic (temp file + rename
      // in the same directory, mode 0o600, no execute bit) through the
      // fileOutputIo adapter above. The root comes ONLY from a main-side
      // user setting (file_output_root) and defaults to UNSET, so every
      // call is refused (file_output_root_unconfigured) until the owner
      // configures a folder on the product surface; the renderer and the
      // model can never set or widen the root; the only surface that sets or
      // clears it is the Workspace panel's explicit control (28 Nov 2026,
      // standing authorization), wired below
      let fileOutputRoot;
      try {
        const configuredRoot = agentDb.getSetting('file_output_root', '');
        if (typeof configuredRoot === 'string' && configuredRoot.trim()) fileOutputRoot = configuredRoot;
      } catch (e) { fileOutputRoot = undefined; }
      agentFileOutput = createFileOutputTool({ clock: () => Date.now(), io: fileOutputIo, audit: stack.durableAudit, root: fileOutputRoot });
      // File-output root config surface (28 Nov 2026, under Ninad's
      // standing authorization): the Workspace panel's explicit control
      // sets or clears the main-side file_output_root setting on the
      // agent-state store. The renderer and the model can never set the
      // root on their own: the only path is this panel's buttons through
      // the dedicated IPC channels. Setting or clearing rebuilds the
      // file-output tool instance so the change takes effect without a
      // restart; an unset root keeps every file_write call refused
      // (file_output_root_unconfigured), exactly as the enable shipped.
      agentFileOutputConfig = createFileOutputRootConfig({
        getSetting: (k, d) => agentDb.getSetting(k, d),
        setSetting: (k, v) => agentDb.setSetting(k, v),
      });
      agentFileOutputRebuild = (root) => {
        agentFileOutput = createFileOutputTool({ clock: () => Date.now(), io: fileOutputIo, audit: stack.durableAudit, root: root && root.trim() ? root : undefined });
        return { ok: true };
      };
      agentRegistry.define(FILE_OUTPUT_TOOL_DEFINITION);
      // Gate 2 run-driver Stage B enable (28 Nov 2026, under Ninad's
      // standing authorization): the calendar_upcoming tool is the fifth
      // registered tool. It is a READ-ONLY projection of the local
      // calendars the user imported themselves: uid and location are
      // dropped always, titles capped at 200 characters, rows capped at
      // 100 in the service's own sort order, and the envelope is capped
      // at 32 KiB; a standing grant suffices and no per-call approval is
      // ever required. The calendar service arrives by DEPENDENCY
      // INJECTION at the plan-forming site (calendarUpcomingRun({
      // service, db, todayIso }) from src/agent-tool-calendar.js) - the
      // closed ICS generator files stay untouched. Registration alone
      // lets no run start: requestRun still has no caller in this build,
      // and no plan is ever formed here.
      agentRegistry.define(CALENDAR_UPCOMING_DEF);
      // M7 capture engine wiring (30 Nov 2026, under Ninad's 29 Nov
      // authorization reopening the M7 software build): the engine's
      // main-process service. The master switch (screen_observation_enabled)
      // stays false by default, so nothing runs; start is only ever the
      // policy's explicit user_action source; session mode still spends one
      // explicit grant per capture; background mode still needs its own
      // consent plus a valid config (30 s floor, at least one exclusion)
      // and is desktop-only. The driver bridge refreshes the real window
      // list through src/screen-capture.js (its own sensitive-title and
      // own-window rules stay in force) and the engine reads the cache
      // synchronously. The frame handler has NO local vision route in this
      // build: every captured frame is dropped immediately (reason
      // local_vision_unconfigured) and nothing is stored, so the engine's
      // zero-retention promise holds end to end.
      captureWiring = createCaptureWiring({
        getSetting: (k, d) => agentDb.getSetting(k, d),
        platform: process.platform,
        driver: createCaptureDriver({
          fetchFrames: async () => {
            const r = await listWindows({ desktopCapturer, systemPreferences, platform: process.platform });
            if (!r || r.ok === false) throw new Error((r && r.error) || 'capture_failed');
            return r.windows
              .filter((w) => w && !w.blocked && w.thumbnail)
              .map((w) => ({ windowId: String(w.id), title: w.name, image: w.thumbnail }));
          },
        }),
        handleFrame: () => ({ ok: true, handled: false, reason: 'local_vision_unconfigured' }),
      });
      agentApprovals = stack.approvals;
      agentStop = stack.emergencyStop;
      agentAudit = stack.audit;
      // The acknowledgement writer needs the persistence LAYER (its
      // durable appendAudit and save), not the raw log. Blueprint 3j.5.
      agentPersistence = stack.persistence;
      // Gate 2 3j.9 Stage A: the run driver is constructed and ready but
      // nothing in this build calls it (decision D1: runs come only from
      // explicit user-initiated plans, whose entry point is a later gate).
      // The registry carries exactly one registered tool (the scheduling
      // gate's definition, enabled 26 Nov 2026); nothing in this build
      // starts a run, so no step can execute.
      agentRunDriver = createRunDriver({
        awaitStep: createAwaitStep({ timeoutMs: 60000 }),
        orchestrator: stack.orchestrator,
        persistence: stack.persistence,
        notifications: stack.notifications,
        registry: stack.registry,
        // Stage C (28 Nov 2026): when a run parks at awaiting_approval,
        // the out-of-renderer approval surface shows the native dialog.
        // agentApprovalSurface is created just below; the closure reads it
        // at fire time, so the order is safe. The hook is fire-and-forget
        // inside the driver and never changes a run outcome.
        onAwaitingApproval: (info) => { desktopCharacter?.sync(); return agentApprovalSurface ? agentApprovalSurface.offer(info.runId) : null; },
      });
      // Gate 2 3j.12, decision D1 (option a, 25 Nov 2026): the ONLY run
      // entry point. A run reaches driver.run() exclusively through
      // agentRunEntry.requestRun(), which fails closed unless the durable
      // audit carries the scheduling gate's own schedule.create entry for
      // the named schedule, then writes the durable user-intent entry
      // BEFORE driver.run() and always passes kind 'user' (the 'scheduled'
      // kind stays refused: D-S2 is a separate, unapproved gate).
      // Nothing in this build calls requestRun, so no run can start.
      agentRunEntry = createRunEntry({
        driver: agentRunDriver,
        book: stack.schedules,
        audit: stack.persistence.durableAudit(),
      });
      // Operator-core G1.2 (D1-LIFT): the second, native-confirmed run
      // entry for model-planned runs. Same driver, same durable audit
      // (intent entry BEFORE the run), kind always 'user'.
      plannerRunDriver = agentRunDriver;
      plannerOrchestrator = stack.orchestrator;
      proposalRunEntry = createProposalRunEntry({
        driver: agentRunDriver,
        audit: stack.persistence.durableAudit(),
        registry: stack.registry,
        executors: PLANNER_EXECUTORS,
        confirm: planConfirmPresenter,
        now: () => Date.now(),
        randomHex: (n) => nodeCrypto.randomBytes(Math.ceil(n / 2)).toString('hex').slice(0, n),
        grantTool: (a) => stack.engine.grantTool(a),
      });
      // Gate 2 3j.9 Stage C (28 Nov 2026), decision D2 resolved as the
      // OUT-OF-RENDERER surface: a run parked at awaiting_approval gets a
      // native main-side dialog; Approve issues the exact one-run approval
      // and resumes through the driver (still the only orchestrator
      // caller), Deny/dismissal parks it (D3). No renderer channel, no
      // preload-contract change, step arguments never leave main (D6).
      // Nothing here starts a run; no run can start in this build (D1).
      agentApprovalSurface = createApprovalSurface({
        driver: agentRunDriver,
        orchestrator: stack.orchestrator,
        desk: stack.approvals,
        presenter: approvalPresenter,
        registry: stack.registry,
      });
      agentOrchestrator = stack.orchestrator;
      agentNotifications = stack.notifications;
      agentReminders = stack.reminders;
      // M5 slice 1: the proactive scheduler rides the same stack and the
      // same durable persistence path as the Gate 2 desks.
      agentScheduler = stack.schedules;
      return stack;
    },
  });
  const agentStarted = await agentRuntime.start();
  if (!agentStarted.ok) {
    // Fail-closed and non-destructive: the agent surface reports the
    // blocked state and refuses every write path; the rest of the app runs
    // normally. No automatic reset, no fallback to an empty store.
    console.warn('[agent] persistence blocked:', (agentStarted.problems || []).join('; '));
  }
  // Restart reconciliation (blueprint 3j.6): repopulate the ephemeral
  // display store from the desk's unread records. A blocked runtime makes
  // this pass refuse honestly; the desk keeps every record either way.
  runDisplayDelivery();
  // Gate 2 3j.9 Stage A, decision D4: reconcile ledger rows still marked
  // 'running' from a previous session. Best effort: a refusal is logged and
  // never blocks startup.
  if (agentPersistence) {
    const rec = agentPersistence.reconcileInterruptedRuns();
    if (!rec || rec.ok !== true) {
      console.warn('[agent] run reconciliation refused: ' + String((rec && rec.reason) || 'unknown'));
    }
  }
  agentSurface = createAgentSurface({
    status: () => {
      if (!agentRuntime.isActive()) {
        return {
          agentActive: false,
          persistenceBlocked: true,
          persistenceProblems: agentRuntime.problems() || [],
          stopped: false,
          activeRun: null,
          notificationsPending: 0,
          remindersScheduled: 0,
          auditEntries: 0,
        };
      }
      const active = agentOrchestrator.activeRun();
      return {
        agentActive: true,
        persistenceBlocked: false,
        persistenceProblems: [],
        stopped: agentStop.isActive() === true,
        activeRun: active ? active.runId : null,
        notificationsPending: agentNotifications.pending().length,
        remindersScheduled: agentReminders.list().filter((x) => x.cancelled !== true).length,
        auditEntries: agentAudit.snapshot().entries.length,
      };
    },
    listRuns: (runId) => {
      if (!agentRuntime.isActive()) return [];
      if (runId) {
        const st = agentOrchestrator.getRun(runId);
        return st ? [st] : [];
      }
      const active = agentOrchestrator.activeRun();
      return active ? [active] : [];
    },
    readAudit: (f) => {
      if (!agentRuntime.isActive()) {
        return { base: { seq: 0, hash: null }, entries: [], lastHash: null, verified: true, persistenceBlocked: true };
      }
      const fromSeq = Number.isInteger(f.fromSeq) ? f.fromSeq : 1;
      const limit = Number.isInteger(f.limit) ? f.limit : 500;
      const snap = agentAudit.snapshot();
      const entries = snap.entries.filter((e) => e.seq >= fromSeq).slice(0, limit);
      return { base: snap.base, entries, lastHash: snap.lastHash, verified: agentAudit.verify().ok === true };
    },
    listProviders: async (name) => {
      const sel = await modelSelection();
      const status = ProviderStatus.buildProviderStatus({
        ollamaUp: sel.ollama,
        installed: sel.installed,
        chat: sel.chat,
        vision: sel.vision,
        secureStore: secureStore.status(),
        cloudEnabled: Settings.featureEnabled(P.getSettings(db), 'cloudFallback'),
        ollamaFault: sel.fault || null,
        caps: sel.caps,
        capsFaults: sel.capsFaults || null,
      });
      const list = [status].filter(Boolean);
      return name ? list.filter((x) => x && x.name === name) : list;
    },
    listNotifications: (limit) => (agentRuntime.isActive() ? agentNotifications.list().slice(0, Number.isInteger(limit) ? limit : 500) : []),
    listDisplayNotifications: (limit) => notificationsDisplay.list(limit),
    listReminders: (limit) => (agentRuntime.isActive() ? agentReminders.list().slice(0, Number.isInteger(limit) ? limit : 500) : []),
    // Blueprint 3j.5 (option C): the ONE writer the renderer can reach,
    // and only through the notifications:ack id-only request. The
    // persistence layer performs the transition and stays authoritative;
    // a blocked or failed runtime refuses here (fail closed), it never
    // falls back.
    acknowledgeNotification: (id) => {
      const r = agentRuntime.isActive() && agentPersistence
        ? agentPersistence.acknowledgeNotification(id)
        : { ok: false, reason: 'persistence_unavailable' };
      // Blueprint 3j.6: after a successful acknowledgement a delivery pass
      // frees the evicted slot deterministically (the acked record becomes
      // safe to displace) and the next unread record reaches the display
      // store. The pass never acknowledges anything; the response shape is
      // unchanged.
      if (r && r.ok === true) runDisplayDelivery();
      return r;
    },
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    title: STAGING ? 'CompanionDesk Staging' : 'CompanionDesk',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  desktopCharacter?.watchDashboard(win);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('closed', () => {
    win = null;
    // On macOS the app stays alive with the dashboard closed so the overlay
    // keeps working. Elsewhere there is no dock or tray to quit from, so
    // closing the dashboard quits.
    if (process.platform !== 'darwin') app.quit();
  });
}

function registerUpdates() {
  // Signed-or-not decides what macOS can do; the policy keeps that honest.
  const identity = require('../package.json').build && require('../package.json').build.mac
    ? require('../package.json').build.mac.identity
    : null;
  try {
    const { autoUpdater } = require('electron-updater');
    createUpdateController({
      autoUpdater,
      app,
      settings: { update_channel: db.getSetting('update_channel', 'stable') },
      broadcast: (state) => {
        for (const w of BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed()) w.webContents.send('update:state', state);
        }
      },
      openExternal: (url) => require('electron').shell.openExternal(url),
      platform: process.platform,
      appVersion: app.getVersion(),
      isPackaged: app.isPackaged && !STAGING,
      macSigning: app.isPackaged && require('../package.json').companiondeskSigning==='developer-id'
        ? 'developer-id' : policy.macSigningFromBuildConfig(identity),
    });
  } catch (err) {
    console.warn('updates unavailable:', err && err.message);
  }
}

// M5 slice 1: the proactive delivery loop. Main-process only, no network,
// no cloud. A scheduler tick marks due schedules fired EXACTLY ONCE; the
// user's opt-in settings decide whether an OS notification is actually
// shown. Quiet hours defer a due schedule to the window's end and never
// drop it (the scheduler enforces that). Every delivery attempt or skip is
// audited through the persistence layer's durable log. Nothing here runs
// unless the user both created a schedule AND turned delivery on.
function proactiveQuietHours(s) {
  return {
    enabled: s.proactive_quiet_enabled === true,
    start: typeof s.proactive_quiet_start === 'string' ? s.proactive_quiet_start : '22:00',
    end: typeof s.proactive_quiet_end === 'string' ? s.proactive_quiet_end : '08:00',
  };
}

function proactiveScopeAllowed(s, scope) {
  if (!Settings.featureEnabled(s, 'proactive')) return false;
  return scope === 'reminder' ? s.proactive_scope_reminder === true : s.proactive_scope_deadline === true;
}

// The OS notification adapter. Deliberately tiny and isolated: everything
// around it (ticks, quiet hours, exactly-once, audit) is pure and tested;
// this is the one impure boundary, guarded so an unsupported platform
// reports a clean refusal instead of throwing.
function createOsNotifier() {
  let Notification = null;
  try { Notification = require('electron').Notification; } catch (e) { Notification = null; }
  return (title, body) => {
    if (!Notification || typeof Notification.isSupported !== 'function' || !Notification.isSupported()) {
      return { ok: false, reason: 'unsupported' };
    }
    try {
      const n = new Notification({ title, body });
      n.show();
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'show_failed' };
    }
  };
}
const osNotifier = createOsNotifier();

let proactiveTimer = null;
function runProactiveTick() {
  if (proactiveTimer === null) return; // loop stopped
  // A blocked runtime or missing persistence means no tick at all: the
  // in-memory fired mark could not be persisted, so firing now could
  // re-fire after a restart. Fail closed by doing nothing.
  if (!agentRuntime.isActive() || !agentScheduler || !agentPersistence) return;
  let s;
  try { s = P.getSettings(db); } catch (e) { return; }
  try { desktopCharacter?.checkIn(s); } catch { /* keep scheduler independent of character delivery */ }
  const result = agentScheduler.tick(Date.now(), { quietHours: proactiveQuietHours(s) });
  if (!result.due.length && !result.deferred.length) return;
  for (const r of result.due) {
    let outcome;
    if (proactiveScopeAllowed(s, r.scope)) {
      const delivered = osNotifier(r.title, r.notes || (r.scope === 'reminder' ? 'Reminder' : 'Deadline'));
      outcome = delivered && delivered.ok === true ? 'shown' : 'failed:' + ((delivered && delivered.reason) || 'unknown');
    } else {
      outcome = 'skipped_settings';
    }
    try {
      agentPersistence.appendAudit({ actor: 'system', action: 'proactive.delivery', detail: { id: r.id, scope: r.scope, outcome } });
    } catch (e) { /* the fired mark is already durable-side pending; never throw from the timer */ }
  }
  try { agentPersistence.save(); } catch (e) { /* best effort; next tick converges */ }
}

function startProactiveLoop() {
  if (proactiveTimer !== null) return;
  proactiveTimer = setInterval(runProactiveTick, 60000);
  if (typeof proactiveTimer.unref === 'function') proactiveTimer.unref();
}

function registerIpc() {
  // Only allowlisted channels get handlers; anything else is refused by never
  // having a handler at all. tests/ipc-sync.test.js keeps this list, the
  // allowlist and the preload in step.
  ipcMain.handle('state:get', async () => {
    const today = todayIso();
    return {
      today,
      courses: db.listCourses(),
      due: db.listDue(today, addDaysIso(today, 7)),
      counts: db.counts(),
      student: (() => { const s = P.getSettings(db); return { enabled: skills.studentEnabled(s), active: skills.studentActive(db, s) }; })(),
      settings: (() => { const s = P.getSettings(db); return s; })(),
      identity: (() => { const s = P.getSettings(db); return { name: Settings.companionName(s), greeting: Settings.companionGreeting(s) }; })(),
      ai: await ai.status(),
    };
  });

  ipcMain.handle('syllabus:import', async () => {
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Syllabi', extensions: ['pdf', 'txt', 'md'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const summaries = [];
    for (const file of res.filePaths) {
      try {
        const summary = await ingestSyllabus({ file, ai, db, vaultDir: vaultDir() });
        summaries.push({ ok: true, file: path.basename(file), ...summary });
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        if (!e.code) e.code = String(e.message || 'import_failed').split(':')[0].trim();
        summaries.push({ ok: false, file: path.basename(file), error: e.code, message: humanizeImportError(e) });
      }
    }
    return { ok: true, summaries };
  });

  ipcMain.handle('brief:today', async () => getBrief(db, todayIso()));
  ipcMain.handle('assignment:setDone', async (_e, payload) => setDone(db, payload, localNowIso()));
  // One AbortController per ask, keyed by the renderer's request id, so a
  // cancel aborts the network call and the streaming reader, and nothing
  // retries afterwards. The controllers map sits above the handlers.
  const ltmFile = path.join(app.getPath('userData'), 'ltm.json');
  const ltmStorageAdapter = {
    load: () => {
      try {
        return fs.existsSync(ltmFile) ? JSON.parse(fs.readFileSync(ltmFile, 'utf8')) : null;
      } catch (_) { return null; }
    },
    save: (obj) => {
      const tmp = `${ltmFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmp, ltmFile);
    },
  };
  chatLtm = createLongTermMemory({ storageAdapter: ltmStorageAdapter });

  ipcMain.handle('ai:ask', async (_e, payload) => {
    if (askControllers.size !== 0) return { ok: false, error: 'ask_busy' };
    const promptText = payload && typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
    const forgetTopic = parseForgetCommand(promptText);
    if (forgetTopic) {
      const fRes = chatLtm.forgetByQuery(forgetTopic, { limit: 5 });
      const answer = fRes.forgotCount > 0
        ? `Done — I forgot that (${fRes.forgotCount === 1 ? '1 detail removed' : `${fRes.forgotCount} details removed`}).`
        : "I didn't find anything matching that to forget.";
      const convId = payload && Number.isInteger(payload.conversation_id) ? payload.conversation_id : null;
      if (convId) {
        const nowIso = new Date().toISOString();
        chatHistory.addMessage(db, convId, 'user', promptText, nowIso);
        chatHistory.addMessage(db, convId, 'assistant', answer, nowIso);
      }
      return { ok: true, answer, conversation_id: convId || undefined, saved: Boolean(convId) };
    }
    const requestId = payload && typeof payload.request_id === 'string' ? payload.request_id : `ask_${Date.now()}`;
    const controller = claimAsk(requestId, _e && _e.sender);
    if (!controller) return { ok: false, error: 'ask_busy' };
    try {
      desktopCharacter?.signal('thinking');
      const sel = await modelSelection();
      if (controller.signal.aborted) return { ok: false, error: 'cancelled' };
      if (promptText) chatLtm.autoSaveFromText(promptText);
      const ltmMemories = promptText ? chatLtm.search(promptText, { limit: 4 }) : [];
      const sender = _e && _e.sender;
      return await P.ask(ctx(), payload, todayIso(), {
        model: sel.chat.model,
        signal: controller.signal,
        ltmMemories,
        // Streaming: model tokens ride a push channel tagged with the
        // request id, so a window only ever sees its own ask's tokens.
        onToken: (piece) => {
          if (sender && !sender.isDestroyed()) sender.send('ai:token', { request_id: requestId, piece: String(piece) });
        },
      });
    } finally {
      releaseAsk(requestId);
      desktopCharacter?.signal('idle');
    }
  });
  ipcMain.handle('ai:cancel', (_e, payload) => {
    const id = payload && payload.request_id;
    const controller = id && askOwners.get(id) === (_e && _e.sender) ? askControllers.get(id) : null;
    if (controller) controller.abort();
    return { ok: true, canceled: Boolean(controller) };
  });

  // Default one-off overlay asks persist only on explicit opt-in.
  ipcMain.handle('chat:list', async () => chatHistory.listConversations(db));
  ipcMain.handle('chat:messages', async (_e, payload) => chatHistory.readMessages(db, payload));
  ipcMain.handle('chat:new', async () => chatHistory.createConversation(db, { now: localNowIso() }));
  ipcMain.handle('chat:rename', async (_e, payload) =>
    chatHistory.renameConversation(db, payload && payload.id, payload && payload.title));
  // Optional cloud key. The renderer gets masked status only; the key never
  // crosses the IPC boundary in either direction.
  ipcMain.handle('cloud:status', async () => ({ ok: true, ...secureStore.status() }));
  ipcMain.handle('cloud:setKey', async (_e, payload) => secureStore.saveKey(payload && payload.key));
  ipcMain.handle('cloud:testKey', async (_e, payload) => {
    const key = payload && payload.key ? String(payload.key) : undefined;
    const res = await ai.testGeminiKey(key != null && key ? { key } : {});
    return { ok: Boolean(res.ok), reason: res.reason || null };
  });
  ipcMain.handle('cloud:removeKey', async () => ({ ...secureStore.removeKey() }));
  ipcMain.handle('chat:delete', async (_e, payload) => chatHistory.deleteConversation(db, payload && payload.id));

  ipcMain.handle('ai:models', async () => ({
    ok: true,
    ...(await modelSelection()),
    defaults: { chat: chatFallbackForProfile(effectiveProfile(P.getSettings(db))), vision: SCREEN.DEFAULT_VISION_MODEL },
  }));

  ipcMain.handle('settings:get', async () => ({ ok: true, settings: P.getSettings(db) }));

  // Hardware facts for Settings: read once at startup from the OS's own APIs,
  // then sanitized before leaving this process (coarse memory buckets only:
  // no exact bytes, no architecture, no free-memory reading, nothing that
  // could fingerprint the device). The recommendation only names models
  // Ollama already has installed; nothing is downloaded.
  ipcMain.handle('hardware:report', async () => {
    const settings = P.getSettings(db);
    const profile = effectiveProfile(settings);
    let installed = null;
    try { installed = await ai.listModels(); } catch { installed = null; }
    const names = Array.isArray(installed)
      ? installed.map((m) => String((m && m.name) || '')).filter(Boolean)
      : null;
    return {
      ok: true,
      ...Hardware.sanitizeHardware(hardwareRaw),
      profile,
      recommendation: recommendedForProfile(profile, names),
    };
  });

  // One provider-status snapshot for Settings, on demand only. It gathers
  // the bounded LOCAL probes (Ollama tags/show) and the OS vault's masked
  // booleans; it never contacts the cloud and never polls. Key material is
  // never passed anywhere: only the vault's configured boolean is read.
  ipcMain.handle('provider:status', async () => {
    const sel = await modelSelection();
    return {
      ok: true,
      ...ProviderStatus.buildProviderStatus({
        ollamaUp: sel.ollama,
        installed: sel.installed,
        chat: sel.chat,
        vision: sel.vision,
        secureStore: secureStore.status(),
        cloudEnabled: Settings.featureEnabled(P.getSettings(db), 'cloudFallback'),
        ollamaFault: sel.fault || null,
        caps: sel.caps,
        capsFaults: sel.capsFaults || null,
      }),
    };
  });
  ipcMain.handle('settings:save', async (_e, payload) => {
    const res = await P.saveSettings(db, payload);
    // M8 customization: a float-toggle change applies to the open companion
    // window immediately, no restart needed.
    if (res && res.ok) { syncRuntimeFlags(res.settings); desktopCharacter?.sync(); }
    if (res && res.ok && overlay) overlay.setAlwaysOnTop(res.settings.companion_always_on_top !== false);
    return res;
  });

  // Lane 68bd (3 Dec 2026): the saved companion character (Ninad's request:
  // a visible character whose setup saves for later reuse). Read returns the
  // stored definition or null; save validates through src/character.js and
  // refuses bad data without touching the store.
  ipcMain.handle('character:get', async () => {
    try { return { ok: true, character: Character.loadCharacter(db) }; }
    catch (e) { return { ok: false, error: e.code || 'character_read_failed' }; }
  });
  ipcMain.handle('character:save', async (_e, payload) => {
    try {
      const def = Character.saveCharacter(db, payload && payload.character);
      return { ok: true, character: def };
    } catch (e) {
      return { ok: false, error: e.code || 'invalid_character', errors: e.errors || [] };
    }
  });

  ipcMain.handle('memory:list', async () => P.listMemory(ctx()));
  ipcMain.handle('memory:add', async (_e, payload) => P.addMemory(ctx(), payload));
  ipcMain.handle('memory:forget', async (_e, payload) => P.forgetMemory(ctx(), payload));
  ipcMain.handle('memory:suggest', async (_e, payload) => {
    // Lane 67ak (interview Q2): a paused memory stops automatic capture.
    // User-commanded paths (add/decide/forget) stay open; only the
    // suggestion flow is gated, and the refusal is explicit.
    const ps = P.memoryPaused(ctx());
    if (ps && ps.ok === true && ps.paused === true) return { ok: false, reason: 'memory_paused' };
    return P.suggest(ctx(), payload, localNowIso());
  });
  ipcMain.handle('memory:paused', async () => P.memoryPaused(ctx()));
  ipcMain.handle('memory:pause', async (_e, payload) => P.setMemoryPaused(ctx(), payload));
  ipcMain.handle('memory:clear', async () => P.clearMemory(ctx()));
  // Lane 67al (interview Q2): the dashboard's per-bullet edit; sensitive
  // entries refuse inside the session, the sidecar is never touched.
  ipcMain.handle('memory:edit', async (_e, payload) => P.memoryEdit(ctx(), payload));
  ipcMain.handle('memory:decide', async (_e, payload) => P.decide(ctx(), payload));

  // M2/M4 memory panel slice: the panel's four channels. items is
  // read-only; mark/persist/search are user-commanded and the persist
  // path stays fail-closed (sensitive_storage_blocked) by design.
  ipcMain.handle('memory:items', async () => P.itemsMemory(ctx()));
  ipcMain.handle('memory:mark', async (_e, payload) => P.markMemory(ctx(), payload));
  ipcMain.handle('memory:persist', async (_e, payload) => P.persistMemory(ctx(), payload));
  ipcMain.handle('memory:search', async (_e, payload) => P.searchMemory(ctx(), payload));

  ipcMain.handle('patterns:get', async () => P.getPatterns(db));
  ipcMain.handle('activity:clear', async () => P.clearActivity(db));

  ipcMain.handle('onboarding:get', async () => P.getOnboarding(db));
  ipcMain.handle('onboarding:answer', async (_e, payload) => P.answerOnboarding(ctx(), payload));
  ipcMain.handle('onboarding:complete', async () => P.completeOnboarding(db));

  ipcMain.handle('deadline:add', async (_e, payload) => P.addDeadline(ctx(), payload, todayIso()));
  ipcMain.handle('grades:get', async () => G.getGrades(db));
  ipcMain.handle('grades:setScore', async (_e, payload) => G.setScore(db, payload, localNowIso()));
  ipcMain.handle('grades:setTarget', async (_e, payload) => G.setTarget(db, payload));

  ipcMain.handle('calendar:import', async () => {
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Calendar', extensions: ['ics'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    try {
      if (fs.statSync(file).size > CAL.MAX_BYTES) return { ok: false, error: 'file_too_large' };
      return CAL.importCalendar(db, { name: path.basename(file), text: fs.readFileSync(file, 'utf8') }, localNowIso());
    } catch (err) {
      return { ok: false, error: 'read_failed' };
    }
  });
  ipcMain.handle('calendar:upcoming', async (_e, payload) => CAL.upcoming(db, payload, todayIso()));
  ipcMain.handle('calendar:remove', async (_e, payload) => CAL.removeCalendar(db, payload));

  ipcMain.handle('character:desktop', (e, payload) => desktopCharacter ? desktopCharacter.handle(e, payload) : { ok: false, error: 'not_ready' });
  ipcMain.handle('overlay:ask', async (_e, payload) => {
    const requestId = payload && typeof payload.request_id === 'string' ? `overlay_${payload.request_id}` : `overlay_${Date.now()}`;
    const controller = claimAsk(requestId, _e && _e.sender);
    if (!controller) { wakeQueryDone(); return { ok: false, error: 'ask_busy' }; }
    try {
      desktopCharacter?.signal('thinking');
      const sel = await modelSelection();
      if(controller.signal.aborted)return {ok:false,error:'canceled'};
      const keep=payload?.keep===true;
      let id=keep && Number.isSafeInteger(payload.conversation_id)?payload.conversation_id:null;
      if(keep&&!id){
        const created=chatHistory.createConversation(db,{now:localNowIso()});
        if(!created.ok)return {ok:false,error:'chat_create_failed'};
        id=created.conversation.id;
      }
      const result=await P.ask(ctx(), {...payload,conversation_id:id}, todayIso(), {
        model: sel.chat.model,
        onToken: (t) => { if(!controller.signal.aborted)overlay.send('overlay:token', {id:requestId,piece:String(t)}); },
        signal: controller.signal,
        ltmMemories: chatLtm && payload && typeof payload.prompt === 'string' ? chatLtm.search(payload.prompt.slice(0, 20000), { limit: 4 }) : [],
      });
      return result;
    } finally {
      releaseAsk(requestId);
      desktopCharacter?.signal('idle');
      wakeQueryDone(); // no-op unless a wake detection is holding the session
    }
  });
  ipcMain.handle('overlay:show', async () => { overlay.show(); return { ok: true }; });
  ipcMain.handle('overlay:hide', async () => { overlay.hide(); desktopCharacter?.signal('idle'); wakeQueryDone(); return { ok: true }; });
  ipcMain.handle('overlay:status', async () => ({ ok: true, hotkey: savedHotkey(), registered: overlay.getHotkey() !== null }));
  ipcMain.handle('overlay:setHotkey', async (_e, payload) => {
    const n = hotkey.normalize(payload && payload.accelerator);
    if (!n.ok) return n;
    const r = overlay.register(n.value);
    if (!r.ok) return r;
    db.setSetting('overlay_hotkey', n.value);
    return { ok: true, hotkey: n.value };
  });

  ipcMain.handle('voice:status', async () => {
    const s = voice.status({ modelsDir: modelsDir(), preferredModel: db.getSetting('voice_model', 'small.en') });
    return { ...s, enabled: Settings.featureEnabled(P.getSettings(db), 'voiceInput'),
      // M6 slice 3: spoken answers have their own gate, off by default.
      outputEnabled: Settings.featureEnabled(P.getSettings(db), 'voiceOutput') };
  });
  ipcMain.handle('voice:transcribe', async (_e, payload) => {
    if (!Settings.featureEnabled(P.getSettings(db), 'voiceInput')) return { ok: false, error: 'voice_disabled' };
    // M6 slice 2: the transcription language now follows the existing
    // `language` setting (mapped through the verified whisper.cpp table);
    // WHISPER_LANG stays the explicit, validated override.
    return voice.transcribe(payload, { modelsDir: modelsDir(), preferredModel: db.getSetting('voice_model', 'small.en'), language: voice.resolveLanguage({ setting: db.getSetting('language', 'English'), env: process.env.WHISPER_LANG }) });
  });
  ipcMain.handle('voice:cancel', async () => voice.cancelActiveRun());

  // M6 slice 4: wake word channels. wake:start carries the explicit user
  // action from the About control; the engine still refuses anything else
  // (autostart, missing model, name mismatch). The microphone permission
  // is requested only by that explicit start, never at startup.
  //
  // M6 slice 5: the listener is a hidden window created only by a start
  // that passed every gate. It reports single bounded scores; the engine
  // stays the only policy. On a detection the mic closes immediately (the
  // indicator contract), the overlay opens for the query, and the query
  // flow's end (ask settled or overlay hidden) hands back to the cooldown,
  // which a small timer in main drives back into listening.
  let wakeListenerWin = null;
  let wakeResumeTimer = null;

  async function startWakeListener() {
    const p = wakeEngine.phrase();
    if (!p.ok) return { ok: false, reason: p.reason };
    const dir = path.join(modelsDir(), 'wake');
    const embedding = fs.readFileSync(path.join(dir, 'embedding.onnx'));
    const head = fs.readFileSync(path.join(dir, `${p.modelId}.onnx`));
    if (!wakeListenerWin || wakeListenerWin.isDestroyed()) {
      wakeListenerWin = new BrowserWindow({
        show: false, width: 320, height: 240, skipTaskbar: true,
        webPreferences: {
          preload: path.join(__dirname, 'wake-listener-preload.js'),
          contextIsolation: true, nodeIntegration: false, sandbox: true,
          backgroundThrottling: false, // the hidden page must keep scoring in real time
        },
      });
      wakeListenerWin.on('closed', () => {
        if (wakeListenerWin) wakeListenerWin = null;
        if (wakeEngine.isListening()) wakeEngine.stop();
        if (wakeResumeTimer) { clearInterval(wakeResumeTimer); wakeResumeTimer = null; }
      });
      await wakeListenerWin.loadFile(path.join(__dirname, '..', 'renderer', 'wake-listener.html'));
    }
    wakeListenerWin.webContents.send('wake:listener:start', {
      embedding: embedding.buffer.slice(embedding.byteOffset, embedding.byteOffset + embedding.byteLength),
      head: head.buffer.slice(head.byteOffset, head.byteOffset + head.byteLength),
    });
    return { ok: true };
  }

  function wakeListenerMic(open) {
    if (wakeListenerWin && !wakeListenerWin.isDestroyed()) {
      wakeListenerWin.webContents.send('wake:listener:mic', { open });
    }
  }

  function stopWakeListener() {
    if (wakeListenerWin && !wakeListenerWin.isDestroyed()) wakeListenerWin.destroy();
    wakeListenerWin = null;
    if (wakeResumeTimer) { clearInterval(wakeResumeTimer); wakeResumeTimer = null; }
  }

  ipcMain.handle('wake:status', async () => wakeEngine.status());
  ipcMain.handle('wake:start', async () => {
    const r = wakeEngine.start({ userInitiated: true });
    if (!r.ok) return r;
    try {
      const lr = await startWakeListener();
      if (!lr.ok) { wakeEngine.stop(); return lr; }
      return r;
    } catch (err) {
      wakeEngine.stop();
      stopWakeListener();
      return { ok: false, reason: 'wake_listener_start_failed' };
    }
  });
  ipcMain.handle('wake:stop', async () => { stopWakeListener(); return wakeEngine.stop(); });
  ipcMain.handle('wake:pause', async () => { const r = wakeEngine.pause(); if (r.ok) wakeListenerMic(false); return r; });
  ipcMain.handle('wake:resume', async () => { const r = wakeEngine.resume(); if (r.ok) wakeListenerMic(true); return r; });

  ipcMain.on('wake:listener:score', (_e, score) => {
    const r = wakeEngine.reportScore(score);
    if (r.ok && r.detected) {
      wakeListenerMic(false); // indicator contract: mic closes the moment listening suspends
      try { overlay.show(); } catch {}
      if (!wakeResumeTimer) wakeResumeTimer = setInterval(() => {
        const t = wakeEngine.tick();
        if (t.ok) {
          if (wakeResumeTimer) { clearInterval(wakeResumeTimer); wakeResumeTimer = null; }
          wakeListenerMic(true);
        }
      }, 500);
    }
  });
  ipcMain.on('wake:listener:error', (_e, msg) => {
    stopWakeListener();
    wakeEngine.fail(String(msg || 'wake_listener_error').slice(0, 120));
  });

  // The wake query flow ends when the overlay's ask settles (any outcome)
  // or the overlay is hidden again; either way the session returns to its
  // refractory period. queryDone is a no-op outside 'suspended'.
  const wakeQueryDone = () => { wakeEngine.queryDone(); };

  ipcMain.handle('screen:status', async () => {
    const sel = await modelSelection();
    return { ok: true, model: sel.vision.model, available: await ai.hasModel(sel.vision.model) };
  });
  ipcMain.handle('screen:windows', async () => listWindows({ desktopCapturer, systemPreferences }));
  ipcMain.handle('screen:ask', async (_e, payload) => {
    const requestId = payload && typeof payload.request_id === 'string' ? `screen_${payload.request_id}` : `screen_${Date.now()}`;
    const controller = claimAsk(requestId, _e && _e.sender);
    if (!controller) return { ok: false, error: 'ask_busy' };
    try {
      desktopCharacter?.signal('thinking');
      return await askAboutScreen(ctx(), payload, todayIso(), {
        visionModel: (await modelSelection()).vision.model,
        capture: (windowId) => captureWindow({ desktopCapturer, systemPreferences, windowId }),
        onToken: (t) => { if(!controller.signal.aborted)overlay.send('overlay:token', {id:requestId,piece:String(t)}); },
        signal: controller.signal,
      });
    } finally {
      releaseAsk(requestId);
      desktopCharacter?.signal('idle');
    }
  });

  // M7 capture engine session controls (30 Nov 2026): every control goes
  // through the wiring's fail-closed gates (master switch, policy consent,
  // per-capture grants). With the master off, or the wiring not built, the
  // refusals below are what the renderer sees. screen:status already
  // serves the manual-look surface and is untouched.
  ipcMain.handle('screen:start', async (_e, payload) => captureWiring ? captureWiring.start(payload) : { ok: false, reason: 'screen_observation_disabled' });
  ipcMain.handle('screen:stop', async () => captureWiring ? captureWiring.stop() : { ok: false, reason: 'not_active' });
  ipcMain.handle('screen:pause', async () => captureWiring ? captureWiring.pause() : { ok: false, reason: 'not_capturing' });
  ipcMain.handle('screen:resume', async () => captureWiring ? captureWiring.resume() : { ok: false, reason: 'not_paused' });
  ipcMain.handle('screen:grant', async () => captureWiring ? captureWiring.grantOnce() : { ok: false, reason: 'screen_observation_disabled' });
  ipcMain.handle('screen:session', async () => captureWiring ? captureWiring.status() : { masterEnabled: false, mode: 'manual', active: false, indicator: { visible: false, label: null, persistent: false }, snapshot: null, driver: null });

  ipcMain.handle('health:check', async () =>
    collectHealth({
      ai, voice, modelsDir: modelsDir(), preferredModel: db.getSetting('voice_model', 'small.en'),
      visionModel: (await modelSelection()).vision.model, systemPreferences,
      hotkey: savedHotkey(), hotkeyRegistered: overlay.getHotkey() !== null, platform: process.platform,
    }));
  ipcMain.handle('runtime:status', async () => ({
    ok: true, staging: STAGING, flags: Settings.featureStatus(P.getSettings(db)),
    recovery: runtimeRecovery ? runtimeRecovery.status() : null,
  }));
  ipcMain.handle('diagnostics:read', async () => runtimeDiagnostics.read());
  ipcMain.handle('diagnostics:clear', async () => runtimeDiagnostics.clear());
  ipcMain.handle('diagnostics:report', async () => {
    // No renderer-supplied data is accepted, not even exception text.
    noteRuntime('error', 'renderer');
    return { ok: true };
  });
  ipcMain.handle('app:docs', async () => readDocs(path.join(__dirname, '..')));

  ipcMain.handle('deadline:remove', async (_e, payload) => P.removeDeadline(ctx(), payload));
  ipcMain.handle('deadline:edit', async (_e, payload) => editDeadline(db, payload, todayIso()));
  ipcMain.handle('course:add', async (_e, payload) => addCourse(db, payload));
  ipcMain.handle('assignment:setCategory', async (_e, payload) => reclassifyAssignment(db, payload));
  ipcMain.handle('course:rename', async (_e, payload) => renameCourse(db, payload));
  ipcMain.handle('course:remove', async (_e, payload) => removeCourse(db, payload));

  // Ollama onboarding. The main process detects, reports the official install
  // route, opens ONLY the allowlisted official URLs, checks disk space, and
  // streams a user-initiated model pull. It never runs an installer and never
  // starts a download on its own; every pull begins with a renderer click.
  let pullAbort = null;
  ipcMain.handle('ollama:detect', async () => OllamaSetup.detectOllama({ ollamaUrl: OllamaSetup.defaultOllamaUrl() }));

  ipcMain.handle('ollama:setupPlan', async () => ({
    ok: true,
    platform: process.platform,
    plan: OllamaSetup.installPlan(process.platform),
  }));

  ipcMain.handle('ollama:openInstall', async () => {
    const plan = OllamaSetup.installPlan(process.platform);
    if (!plan || !plan.url || !OllamaSetup.isOpenableUrl(plan.url)) return { ok: false, error: 'no_plan' };
    await shell.openExternal(plan.url);
    return { ok: true, url: plan.url, kind: plan.kind };
  });

  ipcMain.handle('ollama:diskCheck', async (_e, payload) => {
    const neededBytes = Math.max(1, Number(payload && payload.neededBytes) || 1);
    const dir = app.getPath('home');
    try {
      const st = await fs.promises.statfs(dir);
      return OllamaSetup.diskVerdict({ freeBytes: Number(st.bavail) * Number(st.bsize), neededBytes });
    } catch (err) {
      return { ok: false, error: 'statfs_failed', message: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('ollama:pullStart', async (e, payload) => {
    if (pullAbort) return { ok: false, error: 'pull_in_progress' };
    const model = payload && typeof payload.model === 'string' && payload.model.trim()
      ? payload.model.trim()
      : OllamaSetup.RECOMMENDED_MODEL;
    pullAbort = new AbortController();
    const sender = e.sender;
    try {
      const res = await OllamaSetup.pullModel({
        ollamaUrl: OllamaSetup.defaultOllamaUrl(),
        model,
        signal: pullAbort.signal,
        onProgress: (p) => {
          if (!sender.isDestroyed()) sender.send('ollama:pullProgress', p);
        },
      });
      return { ok: true, ...res };
    } catch (err) {
      const aborted = pullAbort.signal.aborted;
      return { ok: false, error: aborted ? 'cancelled' : String((err && err.message) || err) };
    } finally {
      pullAbort = null;
    }
  });

  ipcMain.handle('ollama:pullCancel', async () => {
    if (pullAbort) pullAbort.abort();
    return { ok: true };
  });
}

app.whenReady().then(async () => {
  await init();
  // Gate 2 wiring: register the read-only agent surface, one literal line
  // per contract channel so the ipc-sync structural guard can parse them
  // and prove main registers a handler for every channel and no others.
  // If construction failed, nothing registers and every renderer call
  // fails closed. The handlers themselves come from agent-surface.js,
  // whose tests prove its key set equals the contract's RENDERER_CHANNELS.
  try {
    if (!agentSurface) throw new Error('agent surface not constructed');
    ipcMain.handle('status:get', agentSurface.handlers['status:get']);
    ipcMain.handle('runs:get', agentSurface.handlers['runs:get']);
    ipcMain.handle('audit:read', agentSurface.handlers['audit:read']);
    ipcMain.handle('providers:get', agentSurface.handlers['providers:get']);
    ipcMain.handle('notifications:read', agentSurface.handlers['notifications:read']);
    ipcMain.handle('reminders:read', agentSurface.handlers['reminders:read']);
    // The ONE non-read channel (blueprint 3j.4 option C): an id-only
    // acknowledgement request from an explicit per-record user gesture.
    // Main stays authoritative: the persistence layer validates the id,
    // records the acknowledgement durably (audit row + anchor in ONE
    // transaction, flushed before the desk flips) and refuses on any
    // integrity or durability failure.
    ipcMain.handle('notifications:ack', agentSurface.handlers['notifications:ack']);
    // M5 slice 1: the scheduler's user surface. Product channels (like
    // settings:*), registered as literal lines so the ipc-sync structural
    // guard keeps the allowlist, the preload and these handlers in step.
    // The scheduler is NOT part of the agent contract and the agent
    // registry never sees it.
    if (!agentScheduler) throw new Error('scheduler not constructed');
    schedulerSurface = createSchedulerSurface({ schedules: agentScheduler, persistence: agentPersistence });
    ipcMain.handle('schedules:create', schedulerSurface.handlers['schedules:create']);
    ipcMain.handle('schedules:list', schedulerSurface.handlers['schedules:list']);
    ipcMain.handle('schedules:pause', schedulerSurface.handlers['schedules:pause']);
    ipcMain.handle('schedules:resume', schedulerSurface.handlers['schedules:resume']);
    ipcMain.handle('schedules:cancel', schedulerSurface.handlers['schedules:cancel']);
    ipcMain.handle('schedules:update', schedulerSurface.handlers['schedules:update']);
    // Operator-core G1.1: the proposal-only planner. Product channel, like
    // schedules:*. It plans with the LOCAL model only, returns display data
    // (executable:false) and never reaches the run driver, approvals or
    // persistence. Decision D1 (no model-driven execution) is unchanged.
    plannerSurface = createPlannerSurface({
      planner: {
        propose: async (request) => {
          if (!agentRegistry || !ai) return { ok: false, reason: 'planner_unavailable' };
          const model = createLocalPlannerModel({
            ai,
            getModel: async () => {
              const sel = await modelSelection();
              return sel && sel.chat && typeof sel.chat.model === 'string' ? sel.chat.model : null;
            },
          });
          const runnable = createRunnableRegistryView(agentRegistry, Object.keys(PLANNER_EXECUTORS));
          return createPlanner({ registry: runnable, model }).propose(request);
        },
      },
      remember: (p) => (proposalRunEntry ? proposalRunEntry.remember(p) : { ok: false, reason: 'run_unavailable' }),
      requestRun: (r) => (proposalRunEntry ? proposalRunEntry.requestRun(r) : { ok: false, reason: 'run_unavailable' }),
      getStatus: (runId) => {
        if (!plannerRunDriver || !plannerOrchestrator) return { ok: false, reason: 'status_unavailable' };
        const run = plannerOrchestrator.getRun(runId);
        if (!run) return { ok: false, reason: 'run_unknown' };
        const results = plannerRunDriver.results(runId) || [];
        return {
          ok: true,
          status: {
            state: String(run.state),
            stepsDone: Number.isInteger(run.stepIndex) ? run.stepIndex : 0,
            stepsTotal: Array.isArray(run.steps) ? run.steps.length : 0,
            output: results.map((r) => ({ stepId: r.stepId, tool: r.tool, ok: r.ok === true, text: formatStepOutput(r).text })),
          },
        };
      },
    });
    ipcMain.handle('planner:propose', plannerSurface.handlers['planner:propose']);
    ipcMain.handle('planner:requestRun', plannerSurface.handlers['planner:requestRun']);
    ipcMain.handle('planner:status', plannerSurface.handlers['planner:status']);

    const operatorSurface = createOperatorSurface({
      getConnectorEntries: () => (workspaceConnectorCatalog ? workspaceConnectorCatalog.list() : []),
      adaptersApi: connectorAdapters,
      getAiStatus: () => (ai && typeof ai.status === 'function' ? ai.status() : Promise.resolve({ ollama: false })),
      registry: agentRegistry,
      longTermMemory: chatLtm,
    });
    ipcMain.handle('operator:overview', operatorSurface.handlers['operator:overview']);
    ipcMain.handle('operator:listApps', operatorSurface.handlers['operator:listApps']);
    ipcMain.handle('operator:launchApp', operatorSurface.handlers['operator:launchApp']);
    ipcMain.handle('operator:killSwitch', operatorSurface.handlers['operator:killSwitch']);
    ipcMain.handle('operator:approvalDecide', operatorSurface.handlers['operator:approvalDecide']);
    ipcMain.handle('operator:filesSetRoot', operatorSurface.handlers['operator:filesSetRoot']);
    ipcMain.handle('operator:filesSearch', operatorSurface.handlers['operator:filesSearch']);
    ipcMain.handle('operator:filesPreview', operatorSurface.handlers['operator:filesPreview']);
    ipcMain.handle('operator:filesApply', operatorSurface.handlers['operator:filesApply']);
    ipcMain.handle('operator:filesUndo', operatorSurface.handlers['operator:filesUndo']);
    ipcMain.handle('operator:webSearch', operatorSurface.handlers['operator:webSearch']);
    ipcMain.handle('operator:shieldScan', operatorSurface.handlers['operator:shieldScan']);
    ipcMain.handle('operator:scheduleCreate', operatorSurface.handlers['operator:scheduleCreate']);
    ipcMain.handle('operator:schedulePause', operatorSurface.handlers['operator:schedulePause']);
    ipcMain.handle('operator:nativeApp', operatorSurface.handlers['operator:nativeApp']);
    ipcMain.handle('operator:vaultSetup', operatorSurface.handlers['operator:vaultSetup']);
    ipcMain.handle('operator:vaultUnlock', operatorSurface.handlers['operator:vaultUnlock']);
    ipcMain.handle('operator:vaultLock', operatorSurface.handlers['operator:vaultLock']);
    ipcMain.handle('operator:vaultSetCred', operatorSurface.handlers['operator:vaultSetCred']);
    ipcMain.handle('operator:vaultWipe', operatorSurface.handlers['operator:vaultWipe']);
    ipcMain.handle('operator:syncPair', operatorSurface.handlers['operator:syncPair']);
    ipcMain.handle('operator:syncRevoke', operatorSurface.handlers['operator:syncRevoke']);
    ipcMain.handle('operator:briefingNow', operatorSurface.handlers['operator:briefingNow']);
    ipcMain.handle('operator:timelineResolve', operatorSurface.handlers['operator:timelineResolve']);
    ipcMain.handle('operator:steerRevise', operatorSurface.handlers['operator:steerRevise']);
    ipcMain.handle('context:snapshot', operatorSurface.handlers['context:snapshot']);
    ipcMain.handle('context:toggle', operatorSurface.handlers['context:toggle']);
    ipcMain.handle('context:recall', operatorSurface.handlers['context:recall']);
    ipcMain.handle('context:classifyIntent', operatorSurface.handlers['context:classifyIntent']);
    ipcMain.handle('context:suggestions', operatorSurface.handlers['context:suggestions']);
    ipcMain.handle('context:dismissSuggestion', operatorSurface.handlers['context:dismissSuggestion']);
    ipcMain.handle('ltm:list', operatorSurface.handlers['ltm:list']);
    ipcMain.handle('ltm:save', operatorSurface.handlers['ltm:save']);
    ipcMain.handle('ltm:edit', operatorSurface.handlers['ltm:edit']);
    ipcMain.handle('ltm:delete', operatorSurface.handlers['ltm:delete']);
    ipcMain.handle('ltm:undo', operatorSurface.handlers['ltm:undo']);
    ipcMain.handle('ltm:dedupe', operatorSurface.handlers['ltm:dedupe']);
    ipcMain.handle('ltm:search', operatorSurface.handlers['ltm:search']);

    // Register zero-config operator executors cleanly onto PLANNER_EXECUTORS
    Object.assign(PLANNER_EXECUTORS, createOperatorExecutors({
      zeroKeySearch: operatorSurface.zeroKeySearch,
      nativeApps: operatorSurface.nativeApps,
      getFilesService: operatorSurface.getFilesService,
    }));

    // Best-effort auto-install Chrome/Edge native messaging manifest on macOS
    try {
      const helperBin = resolveHelperBinary();
      if (helperBin) installNativeMessagingManifests({ hostBinaryPath: helperBin });
    } catch (_) { /* non-fatal */ }

    function detectOllamaInstalled() {
      const candidates = process.platform === 'darwin'
        ? ['/Applications/Ollama.app', '/opt/homebrew/bin/ollama', '/usr/local/bin/ollama']
        : process.platform === 'win32'
          ? [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe')]
          : ['/usr/local/bin/ollama', '/usr/bin/ollama'];
      return candidates.some((p) => { try { return Boolean(p) && fs.existsSync(p); } catch (_) { return false; } });
    }

    async function waitForOllama(maxMs = 4500) {
      const start = Date.now();
      while (Date.now() - start < maxMs) {
        try {
          const st = ai && typeof ai.status === 'function' ? await ai.status() : null;
          if (st && st.ollama === true) return true;
        } catch (_) { /* keep waiting briefly */ }
        await new Promise((r) => setTimeout(r, 350));
      }
      return false;
    }

    ipcMain.handle('setup:check', async () => {
      // Run Ollama check and model listing in parallel for <1.5s responsiveness.
      const ollamaInstalled = detectOllamaInstalled();
      let ollamaRunning = false;
      let installedModels = [];
      let cloudConfigured = false;
      try {
        const [st, listed] = await Promise.all([
          ai && typeof ai.status === 'function' ? ai.status() : Promise.resolve({ ollama: false }),
          ai && typeof ai.listModels === 'function' ? ai.listModels() : Promise.resolve(null),
        ]);
        ollamaRunning = Boolean(st && st.ollama === true);
        cloudConfigured = Boolean(st && st.cloud === true);
        if (st && st.modelLoaded && st.model) installedModels.push(st.model);
        if (Array.isArray(listed)) installedModels = installedModels.concat(listed);
      } catch (_) { /* ignore */ }
      let screenGranted = false;
      try {
        if (process.platform === 'darwin' && systemPreferences && typeof systemPreferences.getMediaAccessStatus === 'function') {
          screenGranted = systemPreferences.getMediaAccessStatus('screen') === 'granted';
        }
      } catch (_) { /* ignore */ }
      let axGranted = false;
      try {
        if (process.platform === 'darwin' && systemPreferences && typeof systemPreferences.isTrustedAccessibilityClient === 'function') {
          axGranted = systemPreferences.isTrustedAccessibilityClient(false) === true;
        }
      } catch (_) { /* ignore */ }
      return evaluateSetupRequirements({
        platform: process.platform,
        totalRamBytes: os.totalmem(),
        ollamaRunning,
        ollamaInstalled,
        installedModels,
        cloudConfigured,
        permissions: { accessibility: axGranted, screenRecording: screenGranted, microphone: false },
        voiceEnabled: false,
      });
    });

    ipcMain.handle('setup:install', async (event, payload) => {
      const action = payload && typeof payload.action === 'string' ? payload.action : 'download_model';
      const sender = event && event.sender ? event.sender : null;
      const emitProgress = (obj) => {
        try { if (sender && !sender.isDestroyed()) sender.send('ollama:pullProgress', obj); } catch (_) { /* ignore */ }
      };

      if (action === 'install_ollama') {
        try { await shell.openExternal('https://ollama.com/download'); } catch (_) { /* ignore */ }
        return { ok: true, openedInstaller: true, shouldRestart: false };
      }

      if (action === 'start_ollama') {
        emitProgress({ percent: 25, status: 'Starting Ollama…' });
        try {
          const { spawn } = require('node:child_process');
          if (process.platform === 'darwin' && fs.existsSync('/Applications/Ollama.app')) {
            { const child = spawn('/usr/bin/open', ['-a', '/Applications/Ollama.app'], { detached: true, stdio: 'ignore' }); child.on('error', () => noteRuntime('error', 'ollama')); child.unref(); }
          } else {
            { const child = spawn('ollama', ['serve'], { detached: true, stdio: 'ignore' }); child.on('error', () => noteRuntime('error', 'ollama')); child.unref(); }
          }
        } catch (_) { /* fall through to readiness wait */ }
        const up = await waitForOllama(5000);
        if (!up) return { ok: false, reason: 'ollama_start_timed_out' };
        emitProgress({ percent: 100, status: 'Ollama is running!' });
        return { ok: true, started: true, shouldRestart: false };
      }

      const model = payload && typeof payload.model === 'string' ? payload.model : '';
      if (!model) return { ok: false, reason: 'model_missing' };
      try {
        emitProgress({ percent: 2, status: 'Connecting to Ollama to download ' + model + '…' });
        const res = await fetch('http://127.0.0.1:11434/api/pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: model, stream: true }),
        });
        if (!res.ok) return { ok: false, reason: 'ollama_pull_failed', status: res.status };
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const msg = JSON.parse(line);
                if (msg.total && msg.completed !== undefined) {
                  const pct = Math.min(99, Math.max(1, Math.round((msg.completed / msg.total) * 100)));
                  const mbDone = Math.round(msg.completed / 1048576);
                  const mbTotal = Math.round(msg.total / 1048576);
                  emitProgress({ percent: pct, status: 'Downloading ' + model + ' — ' + pct + '% (' + mbDone + ' / ' + mbTotal + ' MB)' });
                } else if (msg.status) {
                  emitProgress({ status: String(msg.status) });
                }
              } catch (_) { /* ignore malformed line */ }
            }
          }
        }
        emitProgress({ percent: 100, status: model + ' installed!' });
        return handleInstallComplete({ downloadedSomething: true });
      } catch (_) {
        return { ok: false, reason: 'ollama_not_running' };
      }
    });

    ipcMain.handle('setup:openPermission', async (_e, payload) => {
      const perm = payload && typeof payload.permission === 'string' ? payload.permission : '';
      const url = MAC_SETTINGS_URLS[perm];
      if (!url) return { ok: false, reason: 'unknown_permission' };
      try { await shell.openExternal(url); return { ok: true, url }; } catch (_) { return { ok: false, reason: 'open_failed' }; }
    });

    ipcMain.handle('setup:restart', async () => {
      app.relaunch();
      app.exit(0);
      return { ok: true };
    });

    ipcMain.handle('setup:quit', async () => {
      app.quit();
      return { ok: true };
    });
  } catch (e) {
    console.error('[agent] read-only surface unavailable:', e && e.message);
  }

  restoreConnectorState();
  // Gate 2 credential step: re-derive the credential refs for the
  // connections the snapshot restored. A connection whose vault entry is
  // missing (OS reinstall, profile move, manual cleanup) stays connected
  // in name but its connect gate stays fail-closed for any future
  // reconnect that would need the credential again.
  try {
    for (const e of workspaceConnectorCatalog.list()) {
      if (workspaceConnectorCatalog.state(e.id) === 'connected' && connectorCredentialStore && connectorCredentialStore.hasCredential(connectorStoreId(e.id))) {
        CONNECTOR_CREDENTIAL_REFS.set(e.id, refFor(e.id));
      }
    }
  } catch (e) { console.warn('[connectors] credential ref restore skipped:', e && e.message); }
  // Gate 3/8 workspace surface (approved by Ninad on 26 Nov 2026): the
  // wired views' rows through the pure rows provider, and the connector
  // catalog's lifecycle controls. Every connector action exists only as a
  // response to an explicit renderer click: main builds userInitiated
  // here, so nothing can connect, disconnect, revoke or readmit without a
  // real gesture. Nothing auto-connects; the catalog itself still refuses
  // any action lacking the user flag. No credential store exists yet, so
  // every connect honestly refuses credential_ref_required.
  ipcMain.handle('workspace:rows', async (_e, name) => workspaceRows.rows(typeof name === 'string' ? name : ''));
  ipcMain.handle('workspace:indexSearch', async (_e, payload) => {
    const q = payload && typeof payload.query === 'string' ? payload.query : '';
    const rows = workspaceRows.rows('index');
    if (!rows || rows.ok !== true) return { ok: false, reason: (rows && rows.reason) || 'rows_failed' };
    const built = buildWorkspaceIndex(rows.rows, {});
    if (!built.ok) return { ok: false, reason: built.reason };
    return built.index.search(q, {});
  });
  // Gate 2 credential step: disconnect and revoke both end the
  // authorization ("persistent until the user disconnects"), so both also
  // delete the stored credential: a reconnect is a fresh explicit connect
  // with a fresh credential entry. Best-effort removal; if the file
  // removal fails the map ref is still dropped, so nothing can silently
  // reuse a stale credential.
  function dropConnectorCredential(id) {
    try {
      if (connectorCredentialStore) {
        const cr = connectorCredentialStore.removeCredential(connectorStoreId(id));
        if (cr && cr.ok === false) return false;
      }
    } catch { return false; }
    CONNECTOR_CREDENTIAL_REFS.delete(id);
    return true;
  }
  // Batch 2: the payload carries each implemented adapter's actions (id,
  // label, scope, kind, params) so the panel and the AI tool can name what
  // they may run, and a token-state LABEL for oauth connectors (never the
  // credential itself, which never leaves this process).
  function connectorTokenState(id) {
    try {
      const desc = workspaceConnectorCatalog.describe(id);
      const adapter = connectorAdapters.get(id);
      if (!desc || !adapter || adapter.authShape !== 'oauth_json') return null;
      if (workspaceConnectorCatalog.state(id) !== 'connected') return null;
      if (!connectorCredentialStore || !connectorCredentialStore.hasCredential(connectorStoreId(id))) return null;
      const parsed = connectorTokens.parseBlob(connectorCredentialStore.readCredential(connectorStoreId(id)));
      if (!parsed.ok) return 'unreadable';
      const blob = parsed.blob;
      if (typeof blob.expires_at !== 'number' || !isFinite(blob.expires_at)) return null;
      const now = Date.now();
      if (now >= blob.expires_at) return 'expired';
      if (now >= blob.expires_at - 300000) return 'expiring';
      return 'ok';
    } catch (e) { return null; }
  }
  ipcMain.handle('workspace:connectors', async () => workspaceConnectorCatalog.list().map((e) => Object.assign({}, e, {
    state: workspaceConnectorCatalog.state(e.id) || 'discovered',
    hasCredential: connectorCredentialStore ? connectorCredentialStore.hasCredential(connectorStoreId(e.id)) : false,
    actions: e.integrationImplemented ? (connectorAdapters.listActions(e.id) || []) : [],
    tokenState: connectorTokenState(e.id),
  })));
  ipcMain.handle('workspace:connectorConnect', async (_e, id, scopes) => {
    if (typeof id !== 'string' || id.length === 0) return { ok: false, reason: 'bad_request' };
    const clean = Array.isArray(scopes) ? scopes.filter((x) => typeof x === 'string') : [];
    const r = workspaceConnectorCatalog.connect(id, { userInitiated: true, scopes: clean, credentialRef: CONNECTOR_CREDENTIAL_REFS.get(id) });
    if (r && r.ok) saveConnectorState();
    return r;
  });
  ipcMain.handle('workspace:connectorDisconnect', async (_e, id) => { const r = (typeof id === 'string' && id.length > 0 ? workspaceConnectorCatalog.disconnect(id, { userInitiated: true }) : { ok: false, reason: 'bad_request' }); if (r && r.ok) { saveConnectorState(); r.credentialRemoved = dropConnectorCredential(id); } return r; });
  ipcMain.handle('workspace:connectorRevoke', async (_e, id) => { const r = (typeof id === 'string' && id.length > 0 ? workspaceConnectorCatalog.revoke(id, { userInitiated: true }) : { ok: false, reason: 'bad_request' }); if (r && r.ok) { saveConnectorState(); r.credentialRemoved = dropConnectorCredential(id); } return r; });
  ipcMain.handle('workspace:connectorReadmit', async (_e, id) => { const r = (typeof id === 'string' && id.length > 0 ? workspaceConnectorCatalog.readmit(id, { userInitiated: true }) : { ok: false, reason: 'bad_request' }); if (r && r.ok) saveConnectorState(); return r; });
  ipcMain.handle('workspace:fileOutputRoot', async () => (agentFileOutputConfig ? agentFileOutputConfig.get() : { ok: false, reason: 'unavailable' }));
  ipcMain.handle('workspace:fileOutputRootSet', async (_e, payload) => {
    if (!agentFileOutputConfig) return { ok: false, reason: 'unavailable' };
    const r = agentFileOutputConfig.set(payload && typeof payload === 'object' ? payload.root : undefined);
    if (r.ok && agentFileOutputRebuild) agentFileOutputRebuild(r.root);
    return r;
  });
  ipcMain.handle('workspace:connectorRequests', async () => workspaceConnectorRequests.list());
  ipcMain.handle('workspace:connectorRequestResolve', async (_e, requestId, decision) => {
    if (typeof requestId !== 'string' || requestId.length === 0) return { ok: false, reason: 'bad_request' };
    const r = workspaceConnectorRequests.resolve(requestId, { userInitiated: true, decision: typeof decision === 'string' ? decision : '' });
    if (r && r.ok) saveConnectorState();
    return r;
  });
  // Gate 2 credential step: the user's own credential entry for a
  // connector. The secret goes straight into the OS credential vault in
  // this process; the renderer gets only ok/reason and hasCredential,
  // never the stored material. Set requires the connector to exist in the
  // catalog; remove is refused while connected so a live connection
  // cannot be silently unauthenticated behind its own back.
  ipcMain.handle('workspace:connectorCredentialSet', async (_e, id, secret) => {
    if (typeof id !== 'string' || !workspaceConnectorCatalog.describe(id)) return { ok: false, reason: 'unknown_connector' };
    if (!connectorCredentialStore) return { ok: false, reason: 'unavailable' };
    const r = connectorCredentialStore.setCredential(connectorStoreId(id), secret);
    if (r && r.ok) CONNECTOR_CREDENTIAL_REFS.set(id, refFor(id));
    return r && r.ok ? { ok: true, hasCredential: true } : r;
  });
  ipcMain.handle('workspace:connectorCredentialRemove', async (_e, id) => {
    if (typeof id !== 'string' || !workspaceConnectorCatalog.describe(id)) return { ok: false, reason: 'unknown_connector' };
    if (workspaceConnectorCatalog.state(id) === 'connected') return { ok: false, reason: 'disconnect_first' };
    if (!connectorCredentialStore) return { ok: false, reason: 'unavailable' };
    const r = connectorCredentialStore.removeCredential(connectorStoreId(id));
    if (r && r.ok) CONNECTOR_CREDENTIAL_REFS.delete(id);
    if (connectorCredentialAuthorizations) connectorCredentialAuthorizations.clearAuthorization(id);
    return r && r.ok ? { ok: true, hasCredential: false } : r;
  });
  // Lane 67ah (interview Q4): explicit authorization periods and immediate
  // re-lock. The renderer gets ok/reason and the grant shape only; the
  // secret material stays in the OS vault and never passes through here.
  ipcMain.handle('workspace:connectorCredentialAuthorize', async (_e, id, spec) => {
    if (typeof id !== 'string' || !workspaceConnectorCatalog.describe(id)) return { ok: false, reason: 'unknown_connector' };
    if (!connectorCredentialAuthorizations) return { ok: false, reason: 'unavailable' };
    const r = connectorCredentialAuthorizations.setAuthorization(id, spec && typeof spec === 'object' ? spec : {});
    return r && r.ok ? { ok: true, kind: r.kind, expiresAt: r.expiresAt } : r;
  });
  ipcMain.handle('workspace:connectorCredentialRelock', async (_e, id) => {
    if (typeof id !== 'string' || !workspaceConnectorCatalog.describe(id)) return { ok: false, reason: 'unknown_connector' };
    if (!connectorCredentialAuthorizations) return { ok: false, reason: 'unavailable' };
    return connectorCredentialAuthorizations.relock(id);
  });
  // Real connector actions (27 Nov 2026, Ninad's integration go-ahead).
  // The engine re-runs the full consent chain (connected, scope granted,
  // single-use approval for writes and sends) before any request is
  // built, resolves the credential only inside this process, and never
  // returns or logs credential material: results carry provider JSON
  // with credential-shaped URL parameters scrubbed.
  ipcMain.handle('workspace:connectorAction', async (_e, id, actionId, params, runOpts) => {
    if (typeof id !== 'string' || id.length === 0 || typeof actionId !== 'string' || actionId.length === 0) return { ok: false, reason: 'bad_request' };
    if (!runOpts || runOpts.userInitiated !== true) return { ok: false, reason: 'requires_user_action' };
    const useOpts = { approvalId: runOpts.approvalId };
    // Per-action approval for write/send actions: the renderer's second
    // explicit click (runOpts.confirmWrite) is the user's gesture, and
    // main mints the single-use approval for exactly this connector +
    // scope right before the engine consumes it. Read-only scopes need
    // no approval, so approve() refusing with approval_not_needed is not
    // an error; any other refusal surfaces verbatim.
    if (!useOpts.approvalId && runOpts.confirmWrite === true) {
      const acts = connectorAdapters.listActions(id) || [];
      const act = acts.find((x) => x.id === actionId);
      if (!act) return { ok: false, reason: 'unknown_action' };
      const ar = workspaceConnectorCatalog.approve(id, act.scope, { userInitiated: true });
      if (ar && ar.ok) useOpts.approvalId = ar.approvalId;
      else if (ar && ar.reason !== 'approval_not_needed') return { ok: false, reason: ar.reason };
    }
    try {
      const r = await getConnectorActionEngine().run(id, actionId, (params && typeof params === 'object' && !Array.isArray(params)) ? params : {}, useOpts);
      console.log('[connectors] action', id, actionId, 'ok=' + r.ok + (r.status != null ? ' status=' + r.status : ' reason=' + r.reason));
      return r;
    } catch (e) { return { ok: false, reason: 'engine_error' }; }
  });
  // OAuth setup for the adapters that need the user's OWN client. Main
  // never holds a shared client and never creates one: the authorize URL
  // is built from the user's own client id, and the exchange stores the
  // token blob straight into the OS vault. Only ok/hasCredential leaves
  // this process. The explicit panel Connect with exact scopes stays the
  // only thing that creates a connection.
  ipcMain.handle('workspace:connectorOAuthAuthorizeUrl', (_e, id, clientId, redirectUri) => {
    if (typeof id !== 'string' || !workspaceConnectorCatalog.describe(id)) return { ok: false, reason: 'unknown_connector' };
    return connectorAdapters.authorizeUrl(id, { client_id: clientId, redirect_uri: redirectUri }, '');
  });
  ipcMain.handle('workspace:connectorOAuthExchange', async (_e, id, clientId, clientSecret, redirectUri, code) => {
    if (typeof id !== 'string' || !workspaceConnectorCatalog.describe(id)) return { ok: false, reason: 'unknown_connector' };
    if (!connectorCredentialStore) return { ok: false, reason: 'unavailable' };
    const t = connectorAdapters.tokenRequest(id, { client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri }, code);
    if (!t.ok) return { ok: false, reason: t.reason };
    let res;
    try { res = await connectorHttpsTransport(t.request); } catch (e) { return { ok: false, reason: 'transport_error' }; }
    if (!res || res.status < 200 || res.status >= 300) return { ok: false, reason: 'oauth_exchange_refused', status: res ? res.status : null };
    let tok = null;
    try { tok = JSON.parse(res.body); } catch (e) { return { ok: false, reason: 'oauth_exchange_refused' }; }
    if (!tok || typeof tok.access_token !== 'string' || !tok.access_token) return { ok: false, reason: 'oauth_exchange_refused' };
    const blob = JSON.stringify({ client_id: String(clientId), client_secret: String(clientSecret), access_token: tok.access_token, refresh_token: typeof tok.refresh_token === 'string' ? tok.refresh_token : null, expires_at: typeof tok.expires_in === 'number' ? Date.now() + tok.expires_in * 1000 : null });
    const sr = connectorCredentialStore.setCredential(connectorStoreId(id), blob);
    if (sr && sr.ok) CONNECTOR_CREDENTIAL_REFS.set(id, refFor(id));
    return sr && sr.ok ? { ok: true, hasCredential: true } : { ok: false, reason: sr && sr.reason ? sr.reason : 'unavailable' };
  });
  // Custom connectors (27 Nov 2026, Ninad's marketplace instruction): the
  // user adds a connector for an app/website outside the built-in catalog.
  // The renderer click is the gesture and main builds userInitiated here;
  // the policy core still validates the auth-type allowlist, the
  // https-only URL rules and the exact name:class scopes. Scopes arrive as
  // "name:class" strings so the class is always explicit and never
  // guessed: a refused format surfaces verbatim. Removing a custom
  // connector also drops its stored credential so nothing stale survives.
  ipcMain.handle('workspace:connectorCustomAdd', async (_e, def) => {
    if (!def || typeof def !== 'object') return { ok: false, reason: 'bad_request' };
    const scopes = [];
    if (Array.isArray(def.scopes)) {
      for (const raw of def.scopes) {
        if (typeof raw !== 'string') continue;
        const cut = raw.lastIndexOf(':');
        if (cut === -1) continue;
        const name = raw.slice(0, cut).trim();
        const cls = raw.slice(cut + 1).trim();
        if (name && cls) scopes.push({ name: name, class: cls });
      }
    }
    const r = workspaceConnectorCatalog.addCustomConnector({
      userInitiated: true,
      id: typeof def.id === 'string' ? def.id : '',
      name: typeof def.name === 'string' ? def.name : '',
      authType: typeof def.authType === 'string' ? def.authType : '',
      url: typeof def.url === 'string' ? def.url : undefined,
      category: typeof def.category === 'string' ? def.category : undefined,
      description: typeof def.description === 'string' ? def.description : undefined,
      costNote: typeof def.costNote === 'string' ? def.costNote : undefined,
      scopes: scopes,
    });
    if (r && r.ok) saveConnectorState();
    return r;
  });
  ipcMain.handle('workspace:connectorCustomRemove', async (_e, id) => {
    if (typeof id !== 'string' || id.length === 0) return { ok: false, reason: 'bad_request' };
    const r = workspaceConnectorCatalog.removeCustomConnector(id, { userInitiated: true });
    if (r && r.ok) { saveConnectorState(); r.credentialRemoved = dropConnectorCredential(id); }
    return r;
  });
  // M5 slice 1: start the proactive delivery loop only after the surfaces
  // are registered. With no schedules and delivery off by default it is
  // inert: the first fire happens only for a schedule the user created.
  startProactiveLoop();
  overlay = createOverlayController({
    preloadPath: path.join(__dirname, 'preload.js'),
    htmlPath: path.join(__dirname, '..', 'renderer', 'overlay.html'),
    iconPath: path.join(__dirname, '..', 'build', 'icon.png'),
    // M8 slice 4: the companion remembers where the user moved and resized
    // it. Bounds live in the settings table as a JSON string; the pure
    // validator in companion-window-state.js refuses anything unusable.
    loadSavedBounds: () => db.getSetting('companion_window_bounds', ''),
    saveBounds: (json) => db.setSetting('companion_window_bounds', json),
    // M8 customization: the float choice rides the settings table; the
    // settings:save handler applies later changes to the open window.
    alwaysOnTop: P.getSettings(db).companion_always_on_top !== false,
  });
  lockDownPermissions();
  registerIpc();
  registerUpdates();
  overlay.ensure();
  overlay.register(savedHotkey());
  createWindow();
  desktopCharacter = createDesktopCharacter({
    db, overlay, dashboard: () => win,
    settings: () => P.getSettings(db),
    taskState: () => {
      const state = agentOrchestrator?.activeRun()?.state;
      return state === 'awaiting_approval' ? state : state === 'running' ? 'working' : '';
    },
    day: todayIso,
    brief: (id,daily) => {
      const day = todayIso();
      const count = db.listDue(day,day).length;
      if(daily)return count?'Today’s brief · '+count+' open item'+(count===1?'':'s')+' on your list for today. Want help prioritizing?':'Today’s brief · No open items dated today. Want to plan your day?';
      if(count) return 'You have '+count+' item'+(count===1?'':'s')+' on today’s list. Want to look together?';
      const options = id === 'rin'
        ? ['What are we making next?', 'Got time for a little brainstorming?', 'Want to take a stretch break?']
        : ['What’s the next small step?', 'Want a second opinion on anything?', 'Shall we review today’s plan?'];
      return options[Math.floor(Date.now()/1800000)%options.length];
    },
    openThread: id => {
      if(!win||win.isDestroyed()||askControllers.size||!Number.isSafeInteger(id)||
         !chatHistory.readMessages(db,{id,pageSize:1}).ok)return false;
      overlay.hide();
      if(win.isMinimized())win.restore();
      win.show();win.focus();
      win.webContents.send('character:presence',{openThread:id});
      return true;
    },
    push: (state) => {
      const {speak,greeting,...publicState}=state;
      if (win && !win.isDestroyed()) win.webContents.send('character:presence', publicState);
      overlay.send('character:presence', state);
    },
    iconPath: path.join(__dirname, '..', 'build', 'icon.png') });
  if (!SMOKE) desktopCharacter.restore();
  if (SMOKE) {
    console.log('smoke-ok');
    setTimeout(() => app.quit(), 400);
  }
});

app.on('activate', () => {
  if (!win) createWindow();
});

app.on('before-quit', () => {
  desktopCharacter?.destroy();
  if (runtimeRecovery) runtimeRecovery.stop();
  // The agent state store converges and closes first: an acknowledged
  // transition is already durable (each append flushes), so this final save
  // only converges desk state. A blocked runtime saves nothing. The result
  // is reported bounded: outcome and reason code only, never paths,
  // machine details, or secrets.
  if (agentRuntime) {
    const q = agentRuntime.beforeQuit();
    console.log('[agent-state] ' + (q.ok ? 'converged and closed' : 'save failed (' + String(q.reason || 'persist_failure') + '); store closed'));
  }
  if (db) {
    try {
      db.flush();
    } catch (err) {
      noteRuntime('error', 'storage');
      console.error('[store] flush failed');
    }
  }
});

app.on('will-quit', () => {
  if (overlay) overlay.unregisterAll();
  // The display store is in-memory only: closing it just refuses further
  // appends; its frozen snapshot stays readable and is then discarded.
  notificationsDisplay.close();
  // The main store closes with the app; a failed close changes nothing.
  if (db) {
    try { db.close(); } catch (err) { /* closing is best effort */ }
    db = null;
  }
});
