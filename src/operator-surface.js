'use strict';

// CompanionDesk 2.0 — Unified Operator Surface (Phases A–D wired).
// Wires all L-verified modules into live IPC handlers for main.js:
//   - Swift helper (app discovery, launch, Touch ID)
//   - Operator safety (sensitive blocklist, allowlist, kill switch)
//   - Connector governance (honest status badges across ~94 catalog adapters)
//   - Approval Center (single-use T0–T3 approvals, edit-before-approve)
//   - Run Timeline & Crash Recovery + Interrupt/Steer
//   - Scoped local files (search, preview, apply, undo)
//   - Zero-key multi-source web search + Brave/SearXNG fallback
//   - Native macOS apps (Mail, Calendar, Notes, Reminders, Safari, Chrome, Finder)
//   - Master Password + Vault v2 + Biometric Gate + Sensitive Memory Policy
//   - Local-first E2E Encrypted Sync v1 (QR pairing & device revocation)
//   - Proactive Morning Briefings & Watchlists

const os = require('node:os');
const { classifyCatalog } = require('./connector-governance');
const { createApprovalCenter } = require('./approval-center');
const { createRunTimeline } = require('./run-timeline');
const { createRunSteerController } = require('./run-steer');
const { createScheduledAgentRunner } = require('./scheduled-agent-runs');
const { createLocalFilesService } = require('./local-files-service');
const { createSearchService } = require('./web-search');
const { createSearchTransport } = require('./search-transport');
const { createZeroKeySearch } = require('./zero-key-search');
const { createMacNativeApps } = require('./macos-native-apps');
const { createAxHelperSupervisor } = require('./ax-helper-client');
const { createSwiftHelperTransport } = require('./swift-helper-transport');
const { createOperatorSafetyController } = require('./operator-safety');
const { createOllamaHealthCard } = require('./ollama-lifecycle');
const { redactText } = require('./model-context-shield');
const { createProviderResilience } = require('./reliability');
const { createMasterPasswordVault, encryptAesGcm, decryptAesGcm } = require('./master-password');
const { createVaultV2 } = require('./vault-v2');
const { createBiometricGate } = require('./biometric-gate');
const { createSensitiveMemoryStore } = require('./sensitive-memory-policy');
const { createSyncEngine } = require('./sync-v1');
const { createBriefingManager } = require('./proactive-briefing');
const { createWatchlistManager } = require('./watchlists');
const { createContextObserver } = require('./context-observer');
const { createRecallIndex } = require('./cross-conversation-recall');
const { classifyIntent } = require('./intent-classifier');
const { createSuggestionEngine } = require('./context-suggestions');
const { createLongTermMemory } = require('./long-term-memory');

function createOperatorSurface({
  getConnectorEntries = () => [],
  adaptersApi = null,
  getAiStatus = async () => ({ ollama: false }),
  getBraveKey = async () => null,
  getSearxngUrl = () => null,
  registry = null,
  helperTransport = createSwiftHelperTransport(),
  initialRoot = null,
  trashFn = null,
  ltmStorageAdapter = null,
  longTermMemory: injectedLtm = null,
} = {}) {
  const resilience = createProviderResilience();
  const safety = createOperatorSafetyController();
  const approvalCenter = createApprovalCenter();
  const timeline = createRunTimeline();
  const steerController = createRunSteerController();
  const scheduledRunner = createScheduledAgentRunner({ registry });
  const axHelper = createAxHelperSupervisor({ transport: helperTransport });
  const filesRoots = initialRoot ? [initialRoot] : [];
  let filesService = createLocalFilesService({ roots: filesRoots, trashFn });
  const nativeApps = createMacNativeApps();
  const searchTransport = createSearchTransport({ breakerFor: resilience.breakerFor });
  const zeroKeySearch = createZeroKeySearch({ offlineDetector: resilience.offline, transport: searchTransport });

  const masterVault = createMasterPasswordVault();
  let vaultInitialized = false;
  const vaultV2 = createVaultV2({ getKey: () => masterVault.getVaultKey() });
  const biometricGate = createBiometricGate({
    prompter: helperTransport && helperTransport.available()
      ? { prompt: ({ reason }) => axHelper.send('touch_id_prompt', { reason }) }
      : null,
  });
  const sensitiveMemory = createSensitiveMemoryStore({
    encryptFn: (plain) => {
      const k = masterVault.getVaultKey();
      return k ? JSON.stringify(encryptAesGcm(k, Buffer.from(plain, 'utf8'))) : null;
    },
    decryptFn: (boxJson) => {
      const k = masterVault.getVaultKey();
      if (!k) throw new Error('vault_locked');
      return decryptAesGcm(k, JSON.parse(boxJson)).toString('utf8');
    },
  });
  const syncEngine = createSyncEngine();
  const briefingManager = createBriefingManager({ quietHours: { enabled: false, startHour: 22, endHour: 7 } });
  const watchlists = createWatchlistManager({ quietHours: { enabled: false, startHour: 22, endHour: 7 } });
  const recallIndex = createRecallIndex();
  const contextObserver = createContextObserver({
    sampleDevice: () => ({
      platform: process.platform,
      totalRamGb: Math.round(os.totalmem() / (1024 * 1024 * 1024)),
      freeRamMb: Math.round(os.freemem() / (1024 * 1024)),
      online: resilience.offline.isOnline(),
    }),
    sampleActiveApp: async () => {
      if (!helperTransport || !helperTransport.available()) return null;
      const r = await axHelper.send('list_apps');
      if (!r || !r.ok || !Array.isArray(r.apps) || r.apps.length === 0) return null;
      return r.apps[0];
    },
  });
  const suggestionEngine = createSuggestionEngine();
  const longTermMemory = injectedLtm || createLongTermMemory({ syncEngine, storageAdapter: ltmStorageAdapter });

  async function overview() {
    let aiStatus = { ollama: false };
    try { aiStatus = await getAiStatus(); } catch (_) { /* ignore */ }
    const entries = (() => { try { return getConnectorEntries() || []; } catch (_) { return []; } })();
    const governance = classifyCatalog(entries, { adaptersApi });
    return {
      ok: true,
      platform: process.platform,
      arch: process.arch,
      helper: {
        available: helperTransport ? helperTransport.available() : false,
        binaryPath: helperTransport ? helperTransport.binaryPath : null,
        permissions: axHelper.getPermissions(),
      },
      safety: safety.status(),
      ollama: createOllamaHealthCard({
        status: aiStatus,
        models: aiStatus && aiStatus.modelLoaded && aiStatus.model ? [aiStatus.model] : [],
        totalRamBytes: os.totalmem(),
      }),
      resilience: resilience.snapshot(),
      connectors: {
        keepAllVisible: governance.keepAllVisible,
        counts: governance.counts,
        items: governance.items,
      },
      approvals: {
        pending: approvalCenter.listPending(),
        history: approvalCenter.listHistory(),
      },
      runs: timeline.list(),
      schedules: scheduledRunner.list(),
      files: { root: filesRoots[0] || null },
      vault: {
        initialized: vaultInitialized,
        unlocked: masterVault.isUnlocked(),
        credentials: vaultV2.listMetadata(),
      },
      sync: {
        records: syncEngine.listRecords().length,
      },
      watchlists: watchlists.list(),
    };
  }

  const handlers = {
    'operator:overview': async () => overview(),

    'operator:listApps': async () => {
      if (!helperTransport || !helperTransport.available()) return { ok: false, reason: 'helper_unavailable' };
      return axHelper.send('list_apps');
    },

    'operator:launchApp': async (_e, payload) => {
      const appName = payload && typeof payload.name === 'string' ? payload.name : '';
      const bundleId = payload && typeof payload.bundleId === 'string' ? payload.bundleId : '';
      if (!bundleId) return { ok: false, reason: 'bundle_id_missing' };
      const gate = safety.checkAction({ app: appName || bundleId, action: 'read' });
      if (!gate.ok) return gate;
      return axHelper.send('launch_app', { bundleId });
    },

    'operator:killSwitch': async (_e, payload) => {
      const action = payload && payload.action === 'reset' ? 'reset' : 'trigger';
      return action === 'reset' ? safety.resetKillSwitch({ userInitiated: true }) : safety.triggerKillSwitch();
    },

    'operator:approvalDecide': async (_e, payload) => {
      if (!payload || typeof payload.id !== 'string') return { ok: false, reason: 'invalid_payload' };
      return approvalCenter.decide(payload.id, {
        approved: payload.approved === true,
        editedPayload: payload.editedPayload || null,
        userInitiated: true,
      });
    },

    'operator:filesSetRoot': async (_e, payload) => {
      const dir = payload && typeof payload.root === 'string' ? payload.root.trim() : '';
      if (!dir) return { ok: false, reason: 'root_missing' };
      filesRoots.length = 0;
      filesRoots.push(dir);
      filesService = createLocalFilesService({ roots: filesRoots, trashFn });
      return { ok: true, root: dir };
    },

    'operator:filesSearch': async (_e, payload) => filesService.searchFiles(payload && typeof payload.query === 'string' ? payload.query : ''),
    'operator:filesPreview': async (_e, payload) => filesService.previewOperations(payload && Array.isArray(payload.operations) ? payload.operations : []),
    'operator:filesApply': async (_e, payload) => filesService.applyOperations(
      payload && Array.isArray(payload.operations) ? payload.operations : [],
      { confirmed: Boolean(payload && payload.confirmed === true) }
    ),
    'operator:filesUndo': async () => filesService.undoLastBatch(),

    'operator:webSearch': async (_e, payload) => {
      const query = payload && typeof payload.query === 'string' ? payload.query : '';
      const mode = payload && typeof payload.provider === 'string' ? payload.provider : 'zero_key';
      if (mode === 'brave') {
        const key = await getBraveKey();
        if (key) return createSearchService({ provider: 'brave', getBraveKey, offlineDetector: resilience.offline, transport: searchTransport }).search(query);
      }
      if (mode === 'searxng' && getSearxngUrl()) {
        return createSearchService({ provider: 'searxng', searxngUrl: getSearxngUrl(), offlineDetector: resilience.offline, transport: searchTransport }).search(query);
      }
      return zeroKeySearch.search(query);
    },

    'operator:nativeApp': async (_e, payload) => {
      const action = payload && typeof payload.action === 'string' ? payload.action : '';
      const params = payload && payload.params && typeof payload.params === 'object' ? payload.params : {};
      return nativeApps.execute(action, params);
    },

    'operator:shieldScan': async (_e, payload) => Object.assign({ ok: true }, redactText(payload && typeof payload.text === 'string' ? payload.text : '')),

    'operator:scheduleCreate': async (_e, payload) => {
      if (!payload || typeof payload !== 'object') return { ok: false, reason: 'invalid_payload' };
      return scheduledRunner.createSchedule({
        id: payload.id,
        name: payload.name,
        steps: Array.isArray(payload.steps) ? payload.steps : [],
        intervalMs: Number(payload.intervalMs) || 3600000,
        userOptIn: true,
      });
    },
    'operator:schedulePause': async (_e, payload) => scheduledRunner.pause(payload && typeof payload.id === 'string' ? payload.id : ''),

    // Vault v2 & Master Password (Phase A)
    'operator:vaultSetup': async (_e, payload) => {
      const res = masterVault.setup(payload && payload.password);
      if (res.ok) vaultInitialized = true;
      return res.ok ? { ok: true, unlocked: true } : res;
    },
    'operator:vaultUnlock': async (_e, payload) => masterVault.unlock(payload && payload.password),
    'operator:vaultLock': async () => { masterVault.lock(); return { ok: true, unlocked: false }; },
    'operator:vaultSetCred': async (_e, payload) => vaultV2.setCredential(payload || {}),
    'operator:vaultWipe': async (_e, payload) => vaultV2.wipe(payload && payload.id),

    // Sync v1 & Proactive Briefings & Timeline Recovery (Phase A)
    'operator:syncPair': async (_e, payload) => syncEngine.pairDevice(payload || {}),
    'operator:syncRevoke': async (_e, payload) => syncEngine.revokeDevice(payload && payload.deviceId),
    'operator:briefingNow': async (_e, payload) => briefingManager.composeMorningBriefing(payload || {}),
    'operator:timelineResolve': async (_e, payload) => timeline.resolveInterrupted(payload && payload.runId, payload && payload.action),
    'operator:steerRevise': async (_e, payload) => steerController.reviseRemaining(
      payload && payload.runId,
      Object.assign({}, payload || {}, { userInitiated: true })
    ),

    // Intelligence & Context Awareness
    'context:snapshot': async () => ({ ok: true, snapshot: contextObserver.getSnapshot(), recallCount: recallIndex.size() }),
    'context:toggle': async (_e, payload) => {
      const action = payload && typeof payload.action === 'string' ? payload.action : 'pause';
      if (action === 'start') return contextObserver.start();
      if (action === 'resume') return contextObserver.resume();
      if (action === 'stop') return contextObserver.stop();
      if (action === 'clear') return contextObserver.clearTimeline();
      return contextObserver.pause();
    },
    'context:recall': async (_e, payload) => {
      const query = payload && typeof payload.query === 'string' ? payload.query : '';
      return { ok: true, results: recallIndex.search(query, { limit: (payload && payload.limit) || 5 }) };
    },
    'context:classifyIntent': async (_e, payload) => {
      const text = payload && typeof payload.text === 'string' ? payload.text : '';
      return Object.assign({ ok: true }, classifyIntent(text));
    },
    'context:suggestions': async (_e, payload) => {
      const snap = contextObserver.getSnapshot();
      const query = payload && typeof payload.query === 'string' ? payload.query : '';
      const recallMatches = query ? recallIndex.search(query, { limit: 2 }) : [];
      return suggestionEngine.generate({
        snapshot: snap,
        recallMatches,
        notifyOs: Boolean(payload && payload.notifyOs === true),
      });
    },
    'context:dismissSuggestion': async (_e, payload) => suggestionEngine.dismiss(payload && payload.id),

    // Long-Term Memory & Personalisation
    'ltm:list': async () => ({
      ok: true,
      memories: longTermMemory.list(),
      history: longTermMemory.getHistory({ limit: 20 }),
    }),
    'ltm:save': async (_e, payload) => {
      const p = payload || {};
      if (p.autoExtract === true) {
        return longTermMemory.autoSaveFromText(p.text || '');
      }
      const res = longTermMemory.add({
        text: p.text,
        section: p.section || 'Facts',
        source: 'user',
        sensitive: p.sensitive === true,
      });
      if (!res.ok) return res;
      const dedupe = longTermMemory.dedupeAndClean();
      return Object.assign({}, res, { dedupe });
    },
    'ltm:edit': async (_e, payload) => {
      const p = payload || {};
      return longTermMemory.edit(p.id, { text: p.text, section: p.section });
    },
    'ltm:delete': async (_e, payload) => longTermMemory.remove(payload && payload.id),
    'ltm:undo': async (_e, payload) => longTermMemory.undo(payload && payload.undoId),
    'ltm:dedupe': async () => longTermMemory.dedupeAndClean(),
    'ltm:search': async (_e, payload) => {
      const p = payload || {};
      return { ok: true, results: longTermMemory.search(p.query || '', { limit: p.limit || 5 }) };
    },
  };

  return {
    handlers,
    approvalCenter,
    timeline,
    steerController,
    safety,
    resilience,
    scheduledRunner,
    vaultV2,
    biometricGate,
    sensitiveMemory,
    syncEngine,
    zeroKeySearch,
    nativeApps,
    contextObserver,
    recallIndex,
    suggestionEngine,
    longTermMemory,
    getFilesService: () => filesService,
    dispose: () => {
      contextObserver.stop();
      if (helperTransport && typeof helperTransport.dispose === 'function') helperTransport.dispose();
    },
  };
}

module.exports = { createOperatorSurface };

