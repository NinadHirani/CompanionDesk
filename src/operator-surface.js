'use strict';

// CompanionDesk 2.0 — Unified Operator Surface (IPC handlers for main.js).
// Wires the L-verified Phase 0–7 modules cleanly into the live desktop app:
//   - Real compiled macOS Swift helper (app discovery & launch)
//   - Operator safety (sensitive-app blocklist, scripting allowlist, kill switch)
//   - Connector governance (honest status badges for all ~94 catalog adapters)
//   - Approval Center (single-use T0–T3 approvals, edit-before-approve)
//   - Run Timeline (history & crash recovery status)
//   - Opt-in read-only scheduled runs (D-S2)
//   - Scoped local files (search, dry-run preview, apply, undo)
//   - Live web search (Brave / SearXNG with honest offline/key-missing state)
//   - Ollama M1 8 GB / 16 GB hardware profile
//   - Model-context secret scanner

const os = require('node:os');
const { classifyCatalog } = require('./connector-governance');
const { createApprovalCenter } = require('./approval-center');
const { createRunTimeline } = require('./run-timeline');
const { createScheduledAgentRunner } = require('./scheduled-agent-runs');
const { createLocalFilesService } = require('./local-files-service');
const { createSearchService } = require('./web-search');
const { createZeroKeySearch } = require('./zero-key-search');
const { createMacNativeApps } = require('./macos-native-apps');
const { createAxHelperSupervisor } = require('./ax-helper-client');
const { createSwiftHelperTransport } = require('./swift-helper-transport');
const { createOperatorSafetyController } = require('./operator-safety');
const { createOllamaHealthCard } = require('./ollama-lifecycle');
const { redactText } = require('./model-context-shield');
const { createProviderResilience } = require('./reliability');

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
} = {}) {
  const resilience = createProviderResilience();
  const safety = createOperatorSafetyController();
  const approvalCenter = createApprovalCenter();
  const timeline = createRunTimeline();
  const scheduledRunner = createScheduledAgentRunner({ registry });
  const axHelper = createAxHelperSupervisor({ transport: helperTransport });
  const filesRoots = initialRoot ? [initialRoot] : [];
  let filesService = createLocalFilesService({ roots: filesRoots, trashFn });
  const nativeApps = createMacNativeApps();
  const zeroKeySearch = createZeroKeySearch({ offlineDetector: resilience.offline });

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
      files: {
        root: filesRoots[0] || null,
      },
    };
  }

  const handlers = {
    'operator:overview': async () => overview(),

    'operator:listApps': async () => {
      if (!helperTransport || !helperTransport.available()) {
        return { ok: false, reason: 'helper_unavailable' };
      }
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
      if (action === 'reset') return safety.resetKillSwitch({ userInitiated: true });
      return safety.triggerKillSwitch();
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

    'operator:filesSearch': async (_e, payload) => {
      const query = payload && typeof payload.query === 'string' ? payload.query : '';
      return filesService.searchFiles(query);
    },

    'operator:filesPreview': async (_e, payload) => {
      const ops = payload && Array.isArray(payload.operations) ? payload.operations : [];
      return filesService.previewOperations(ops);
    },

    'operator:filesApply': async (_e, payload) => {
      const ops = payload && Array.isArray(payload.operations) ? payload.operations : [];
      return filesService.applyOperations(ops, { confirmed: Boolean(payload && payload.confirmed === true) });
    },

    'operator:filesUndo': async () => filesService.undoLastBatch(),

    'operator:webSearch': async (_e, payload) => {
      const query = payload && typeof payload.query === 'string' ? payload.query : '';
      const mode = payload && typeof payload.provider === 'string' ? payload.provider : 'zero_key';
      if (mode === 'brave') {
        const key = await getBraveKey();
        if (key) {
          return createSearchService({ provider: 'brave', getBraveKey, offlineDetector: resilience.offline }).search(query);
        }
      }
      if (mode === 'searxng' && getSearxngUrl()) {
        return createSearchService({ provider: 'searxng', searxngUrl: getSearxngUrl(), offlineDetector: resilience.offline }).search(query);
      }
      return zeroKeySearch.search(query);
    },

    'operator:nativeApp': async (_e, payload) => {
      const action = payload && typeof payload.action === 'string' ? payload.action : '';
      const params = payload && payload.params && typeof payload.params === 'object' ? payload.params : {};
      return nativeApps.execute(action, params);
    },

    'operator:shieldScan': async (_e, payload) => {
      const text = payload && typeof payload.text === 'string' ? payload.text : '';
      return Object.assign({ ok: true }, redactText(text));
    },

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

    'operator:schedulePause': async (_e, payload) => {
      const id = payload && typeof payload.id === 'string' ? payload.id : '';
      return scheduledRunner.pause(id);
    },
  };

  return {
    handlers,
    approvalCenter,
    timeline,
    safety,
    resilience,
    scheduledRunner,
    dispose: () => { if (helperTransport && typeof helperTransport.dispose === 'function') helperTransport.dispose(); },
  };
}

module.exports = { createOperatorSurface };
