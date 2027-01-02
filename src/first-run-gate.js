'use strict';

// Zero-Config Compulsory First-Run Setup Gate (Cross-Device, Fast, Accurate).
//
// Evaluates ONLY the requirements that actually apply to the user's device:
//   - darwin (macOS): Ollama + compatible chat model + Accessibility + Screen Recording
//                     (+ Microphone when voice is enabled)
//   - win32 / linux:  Ollama + compatible chat model (no macOS permissions)
//   - android / web:  Reachable Ollama endpoint OR cloud fallback (never blocks
//                     with impossible desktop OS permissions)
//
// Smart 3-state Ollama detection:
//   - running:           ready
//   - installed_stopped: 1-click auto-start (never asks to reinstall)
//   - missing:           install link / guided setup
//
// Model accuracy:
//   - Accepts ANY compatible chat model already installed (filters out
//     embedding-only models like nomic-embed-text), while still recommending
//     the best model for the device's RAM.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionFirstRunGate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { selectProfile } = (typeof module === 'object' && module.exports)
    ? require('./ollama-lifecycle')
    : root.CompanionOllamaLifecycle;

  const MAC_SETTINGS_URLS = Object.freeze({
    accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    screenRecording: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  });

  const PLATFORM_LABELS = Object.freeze({
    darwin: 'macOS',
    win32: 'Windows',
    linux: 'Linux',
    android: 'Android',
    web: 'Web',
  });

  const EMBED_MODEL_RE = /(?:^|[-_:/])(embed|embedding|bge|e5|nomic-embed|minilm)(?:$|[-_:/])/i;

  function normalizeModelName(m) {
    if (typeof m === 'string') return m.trim();
    if (m && typeof m.name === 'string') return m.name.trim();
    return '';
  }

  function isChatCompatibleModel(name) {
    if (!name) return false;
    return !EMBED_MODEL_RE.test(name);
  }

  function pickModelStatus(installedModels = [], recommendedModel = 'llama3.2:latest') {
    const names = (Array.isArray(installedModels) ? installedModels : [])
      .map(normalizeModelName)
      .filter(Boolean);
    const chatModels = names.filter(isChatCompatibleModel);
    const recFamily = recommendedModel.split(':')[0];
    const exactOrFamily = chatModels.find((n) => n === recommendedModel || n.split(':')[0] === recFamily);
    if (exactOrFamily) {
      return { satisfied: true, detectedModel: exactOrFamily, isRecommended: true, chatModels };
    }
    if (chatModels.length > 0) {
      return { satisfied: true, detectedModel: chatModels[0], isRecommended: false, chatModels };
    }
    return { satisfied: false, detectedModel: null, isRecommended: false, chatModels };
  }

  function evaluateSetupRequirements({
    platform = 'darwin',
    totalRamBytes = 8 * 1024 * 1024 * 1024,
    ollamaRunning = false,
    ollamaInstalled = false,
    installedModels = [],
    cloudConfigured = false,
    permissions = { accessibility: false, screenRecording: false, microphone: false },
    voiceEnabled = false,
  } = {}) {
    const normPlatform = PLATFORM_LABELS[platform] ? platform : 'linux';
    const isDesktop = normPlatform === 'darwin' || normPlatform === 'win32' || normPlatform === 'linux';
    const profile = selectProfile(totalRamBytes);
    const profileLabel = profile.maxContextTokens === 4096 ? 'Lightweight profile' : 'Standard profile';
    const recommendedModel = profile.defaultChat;
    const modelCheck = pickModelStatus(installedModels, recommendedModel);
    const modelEstimate = profile.defaultChat.includes('8b') ? '~4.7 GB · 2–4 min' : '~2.0 GB · 1–2 min';

    const items = [];

    if (!isDesktop) {
      // Android / Web: never demand desktop OS permissions or localhost-only Ollama
      const aiReady = ollamaRunning === true || cloudConfigured === true;
      items.push({
        id: 'mobile_ai_connection',
        kind: 'connection',
        title: 'AI Connection',
        why: 'Connect to a reachable Ollama server or enable an optional cloud key to answer questions.',
        estimate: '~1 min setup',
        required: true,
        satisfied: aiReady,
        actionLabel: 'Configure AI',
        actionKind: 'configure_ai',
        alreadyPresentMessage: ollamaRunning ? 'Connected to Ollama.' : 'Cloud fallback is ready.',
        declineWarning: 'An AI connection is needed for CompanionDesk to reply.',
      });
    } else {
      const ollamaState = ollamaRunning ? 'running' : (ollamaInstalled ? 'installed_stopped' : 'missing');
      items.push({
        id: 'ollama_runtime',
        kind: 'runtime',
        runtimeState: ollamaState,
        title: 'Local AI Engine (Ollama)',
        why: 'Runs AI privately on your device with no subscription or API key.',
        estimate: ollamaState === 'installed_stopped' ? '~3 sec start' : '~1 min install',
        required: true,
        satisfied: ollamaRunning === true,
        actionLabel: ollamaState === 'installed_stopped' ? 'Start Ollama' : 'Install Ollama',
        actionKind: ollamaState === 'installed_stopped' ? 'start_ollama' : 'install_ollama',
        alreadyPresentMessage: 'Ollama is installed and running.',
        declineWarning: 'Ollama is required to run CompanionDesk locally. Declining will close the app.',
      });

      const modelReady = ollamaRunning === true && modelCheck.satisfied;
      const modelTitle = modelReady && modelCheck.detectedModel
        ? 'Local AI Model (' + modelCheck.detectedModel + ')'
        : 'Local AI Model (' + recommendedModel + ')';
      items.push({
        id: 'local_model',
        kind: 'model',
        model: modelCheck.detectedModel || recommendedModel,
        recommendedModel,
        isRecommended: modelCheck.isRecommended,
        profileLabel,
        title: modelTitle,
        why: modelReady && !modelCheck.isRecommended
          ? 'Using your installed chat model (' + modelCheck.detectedModel + '). You can optionally pull ' + recommendedModel + ' later.'
          : 'Recommended for the memory available on this device.',
        estimate: modelReady ? 'Ready' : modelEstimate,
        required: true,
        satisfied: modelReady,
        actionLabel: 'Download ' + recommendedModel,
        actionKind: 'download_model',
        alreadyPresentMessage: (modelCheck.detectedModel || recommendedModel) + ' is ready.',
        declineWarning: recommendedModel + ' is required for CompanionDesk to think and act locally. Declining will close the app.',
      });
    }

    if (normPlatform === 'darwin') {
      items.push({
        id: 'perm_accessibility',
        kind: 'permission',
        permission: 'accessibility',
        title: 'Accessibility Permission',
        why: 'Lets CompanionDesk see window controls and interact with apps only when you approve.',
        estimate: '~10 sec toggle',
        required: true,
        satisfied: Boolean(permissions && permissions.accessibility === true),
        settingsUrl: MAC_SETTINGS_URLS.accessibility,
        actionLabel: 'Open Settings',
        actionKind: 'open_permission',
        alreadyPresentMessage: 'Accessibility is enabled.',
        declineWarning: 'Accessibility permission is required on macOS. Declining will close the app.',
      });

      items.push({
        id: 'perm_screen',
        kind: 'permission',
        permission: 'screenRecording',
        title: 'Screen Recording Permission',
        why: 'Needed only when you ask CompanionDesk to look at a window you choose.',
        estimate: '~10 sec toggle',
        required: true,
        satisfied: Boolean(permissions && permissions.screenRecording === true),
        settingsUrl: MAC_SETTINGS_URLS.screenRecording,
        actionLabel: 'Open Settings',
        actionKind: 'open_permission',
        alreadyPresentMessage: 'Screen Recording is enabled.',
        declineWarning: 'Screen Recording permission is required on macOS. Declining will close the app.',
      });

      if (voiceEnabled === true) {
        items.push({
          id: 'perm_microphone',
          kind: 'permission',
          permission: 'microphone',
          title: 'Microphone Permission',
          why: 'Used only when you press Speak or explicitly start voice listening.',
          estimate: '~10 sec toggle',
          required: true,
          satisfied: Boolean(permissions && permissions.microphone === true),
          settingsUrl: MAC_SETTINGS_URLS.microphone,
          actionLabel: 'Open Settings',
          actionKind: 'open_permission',
          alreadyPresentMessage: 'Microphone is enabled.',
          declineWarning: 'Microphone permission is required while voice input is enabled.',
        });
      }
    }

    const pending = items.filter((i) => i.required && !i.satisfied);
    const done = items.length - pending.length;
    return {
      ok: true,
      platform: normPlatform,
      platformLabel: PLATFORM_LABELS[normPlatform],
      ready: pending.length === 0,
      recommendedModel,
      detectedModel: modelCheck.detectedModel,
      profileLabel,
      counts: { done, total: items.length },
      progressPercent: items.length > 0 ? Math.round((done / items.length) * 100) : 100,
      items,
      pending,
      needsDownload: items.some((i) => (i.id === 'ollama_runtime' || i.id === 'local_model') && !i.satisfied),
      needsPermission: items.some((i) => i.kind === 'permission' && !i.satisfied),
    };
  }

  function handleDecline({ itemId = 'setup', confirmedClose = false } = {}) {
    if (confirmedClose !== true) {
      return {
        ok: true,
        action: 'warn',
        shouldCloseApp: false,
        itemId,
        message: 'This setup is required for CompanionDesk to run. Declining will close the app. Click "Close App" to confirm.',
      };
    }
    return {
      ok: true,
      action: 'close_app',
      shouldCloseApp: true,
      itemId,
      message: 'Closing CompanionDesk because a required dependency or permission was declined.',
    };
  }

  function handleInstallComplete({ downloadedSomething = false } = {}) {
    return {
      ok: true,
      shouldRestart: downloadedSomething === true,
      message: downloadedSomething
        ? 'Setup complete. Restarting CompanionDesk…'
        : 'All requirements are already ready.',
    };
  }

  return {
    MAC_SETTINGS_URLS,
    PLATFORM_LABELS,
    isChatCompatibleModel,
    pickModelStatus,
    evaluateSetupRequirements,
    handleDecline,
    handleInstallComplete,
  };
});
