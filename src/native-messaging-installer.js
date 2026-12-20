'use strict';

// Chrome/Edge Native Messaging Host Manifest Auto-Installer (Decision 6).
// Installs `com.companiondesk.bridge.json` automatically so end users never
// run terminal scripts to link the CompanionDesk browser extension.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOST_NAME = 'com.companiondesk.bridge';

function manifestTargets(homeDir = os.homedir(), platform = process.platform) {
  if (platform !== 'darwin') return [];
  return [
    path.join(homeDir, 'Library', 'Application Support', 'Google', 'Chrome', 'NativeMessagingHosts', HOST_NAME + '.json'),
    path.join(homeDir, 'Library', 'Application Support', 'Microsoft Edge', 'NativeMessagingHosts', HOST_NAME + '.json'),
  ];
}

function buildHostManifest({ hostBinaryPath, extensionIds = [] } = {}) {
  const allowedOrigins = (extensionIds.length > 0 ? extensionIds : ['companiondesk-placeholder-extension-id'])
    .map((id) => 'chrome-extension://' + id + '/');
  return {
    name: HOST_NAME,
    description: 'CompanionDesk local native messaging bridge',
    path: String(hostBinaryPath || ''),
    type: 'stdio',
    allowed_origins: allowedOrigins,
  };
}

function installNativeMessagingManifests({
  hostBinaryPath,
  extensionIds = [],
  homeDir = os.homedir(),
  platform = process.platform,
  fsImpl = fs,
} = {}) {
  if (!hostBinaryPath) return { ok: false, reason: 'host_binary_missing' };
  const targets = manifestTargets(homeDir, platform);
  if (targets.length === 0) return { ok: false, reason: 'platform_unsupported' };

  const manifest = buildHostManifest({ hostBinaryPath, extensionIds });
  const written = [];
  for (const target of targets) {
    try {
      fsImpl.mkdirSync(path.dirname(target), { recursive: true });
      fsImpl.writeFileSync(target, JSON.stringify(manifest, null, 2), 'utf8');
      written.push(target);
    } catch (_) { /* continue best-effort */ }
  }
  return { ok: written.length > 0, written };
}

module.exports = {
  HOST_NAME,
  manifestTargets,
  buildHostManifest,
  installNativeMessagingManifests,
};
