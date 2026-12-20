'use strict';

// Zero-Config Compulsory First-Run Setup Gate.
//
// Evaluates what is REQUIRED before CompanionDesk opens:
//   1. Local AI runtime (Ollama) + hardware-matched model (never re-downloads if present)
//   2. Required OS permissions on macOS (Accessibility, Screen Recording)
//
// Policy locked with owner:
//   - If a requirement is already satisfied, it is NEVER downloaded or prompted again.
//   - If the user selects "No / Decline", surface a clear warning that the app
//     cannot run without it and will close on confirmation.
//   - On completion of an install/download, signal `shouldRestart: true`.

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

  function evaluateSetupRequirements({
    platform = 'darwin',
    totalRamBytes = 8 * 1024 * 1024 * 1024,
    ollamaRunning = false,
    installedModels = [],
    permissions = { accessibility: false, screenRecording: false, microphone: false },
    voiceEnabled = false,
  } = {}) {
    const profile = selectProfile(totalRamBytes);
    const recommendedModel = profile.defaultChat;
    const modelFamily = recommendedModel.split(':')[0];
    const hasModel = Array.isArray(installedModels) && installedModels.some((m) => {
      const name = String(typeof m === 'string' ? m : (m && m.name) || '');
      return name === recommendedModel || name.split(':')[0] === modelFamily;
    });

    const items = [];

    items.push({
      id: 'ollama_runtime',
      kind: 'runtime',
      title: 'Local AI Engine (Ollama)',
      required: true,
      satisfied: ollamaRunning === true,
      actionLabel: 'Install & start Ollama',
      alreadyPresentMessage: 'Ollama is already installed and running.',
      declineWarning: 'Ollama is required to run CompanionDesk locally. Declining will close the app.',
    });

    items.push({
      id: 'local_model',
      kind: 'model',
      title: 'Local AI Model (' + recommendedModel + ')',
      model: recommendedModel,
      profileLabel: profile.label,
      required: true,
      satisfied: ollamaRunning === true && hasModel,
      actionLabel: 'Download ' + recommendedModel,
      alreadyPresentMessage: recommendedModel + ' is already installed.',
      declineWarning: recommendedModel + ' is required for CompanionDesk to think and act locally. Declining will close the app.',
    });

    if (platform === 'darwin') {
      items.push({
        id: 'perm_accessibility',
        kind: 'permission',
        permission: 'accessibility',
        title: 'macOS Accessibility Permission',
        required: true,
        satisfied: Boolean(permissions && permissions.accessibility === true),
        settingsUrl: MAC_SETTINGS_URLS.accessibility,
        actionLabel: 'Open Accessibility Settings',
        alreadyPresentMessage: 'Accessibility permission is already granted.',
        declineWarning: 'Accessibility permission is required to control macOS apps safely. Declining will close the app.',
      });

      items.push({
        id: 'perm_screen',
        kind: 'permission',
        permission: 'screenRecording',
        title: 'macOS Screen Recording Permission',
        required: true,
        satisfied: Boolean(permissions && permissions.screenRecording === true),
        settingsUrl: MAC_SETTINGS_URLS.screenRecording,
        actionLabel: 'Open Screen Recording Settings',
        alreadyPresentMessage: 'Screen Recording permission is already granted.',
        declineWarning: 'Screen Recording permission is required for screen understanding. Declining will close the app.',
      });

      if (voiceEnabled === true) {
        items.push({
          id: 'perm_microphone',
          kind: 'permission',
          permission: 'microphone',
          title: 'macOS Microphone Permission',
          required: true,
          satisfied: Boolean(permissions && permissions.microphone === true),
          settingsUrl: MAC_SETTINGS_URLS.microphone,
          actionLabel: 'Open Microphone Settings',
          alreadyPresentMessage: 'Microphone permission is already granted.',
          declineWarning: 'Microphone permission is required for enabled voice input. Declining will close the app.',
        });
      }
    }

    const pending = items.filter((i) => i.required && !i.satisfied);
    return {
      ok: true,
      ready: pending.length === 0,
      recommendedModel,
      profileLabel: profile.label,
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
        message: 'This requirement is mandatory to run CompanionDesk. Declining will close the app. Are you sure?',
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
    evaluateSetupRequirements,
    handleDecline,
    handleInstallComplete,
  };
});
