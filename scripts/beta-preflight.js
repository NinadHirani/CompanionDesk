'use strict';

// Source/developer beta preflight. Read-only, fixed loopback GET requests,
// no installer, no downloads, no model inference, no app data or secrets.
const fs = require('node:fs');
const os = require('node:os');
const setup = require('../src/ollama-setup');
const LOOPBACK = 'http://127.0.0.1:11434';
const GIB = 1024 ** 3;

function assess({ platform, arch, totalRamBytes, homeVolumeFreeBytes, customOllamaUrl,
  customModelLocation, runtime }) {
  const recommended = setup.RECOMMENDED_MODEL;
  const installed = setup.modelPresent(runtime?.models, recommended);
  const supportedTarget = platform === 'darwin' && arch === 'arm64';
  const disk = setup.diskVerdict({
    freeBytes: homeVolumeFreeBytes, neededBytes: setup.MODEL_SIZES[recommended].bytes,
  });
  const checks = [
    { id: 'mac_target', state: supportedTarget ? 'pass' : 'manual',
      detail: supportedTarget ? 'Apple Silicon Mac detected' : 'First beta targets Apple Silicon Mac; verify separately on other platforms.' },
    { id: 'ram', state: totalRamBytes >= 7.5 * GIB ? 'pass' : 'manual',
      detail: 'RAM inventory only; inference latency and memory pressure require a device smoke test.' },
    { id: 'local_runtime', state: customOllamaUrl ? 'manual' : runtime?.running ? 'pass' : 'action',
      detail: customOllamaUrl ? 'Custom Ollama URL: not contacted; verify its local-only configuration separately.' :
        runtime?.running ? 'Loopback Ollama API responded' : 'Install or start Ollama using the existing guided setup.' },
    { id: 'local_model', state: customOllamaUrl ? 'manual' : installed ? 'pass' : 'action',
      detail: installed ? 'Recommended model family present' : 'Use the app to download the recommended model after consent.' },
    { id: 'disk', state: customModelLocation || homeVolumeFreeBytes == null ? 'manual' :
      installed ? 'pass' : disk.enough ? 'pass' : 'action',
      detail: customModelLocation ? 'Custom model location: verify its actual free space manually.' :
        homeVolumeFreeBytes == null ? 'Home-volume free space could not be measured.' :
        installed ? 'Model already present; confirm room for backups.' :
        'Home-volume estimate for the recommended download plus headroom. Actual model volume may differ.' },
  ];
  return {
    target: { platform, arch, ramGiB: Math.round(totalRamBytes / GIB * 10) / 10 },
    homeVolumeFreeGiB: homeVolumeFreeBytes == null ? null : Math.floor(homeVolumeFreeBytes / GIB),
    checks,
    readyForSmoke: checks.every(c => c.state === 'pass'),
    scope: 'Readiness inventory only; not a device, installation, restore, inference, signing or release test.',
  };
}

function homeVolumeSpace() {
  try {
    const stats = fs.statfsSync(os.homedir());
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

async function probeRuntime({ configuredUrl, fetchImpl = globalThis.fetch } = {}) {
  if (configuredUrl && configuredUrl !== LOOPBACK) return null;
  // Never follow a local server redirect off-device.
  return setup.detectOllama({
    ollamaUrl: LOOPBACK,
    fetchImpl: (url, opts) => fetchImpl(url, { ...opts, method: 'GET', redirect: 'error' }),
  });
}

async function main() {
  const configuredUrl = process.env.OLLAMA_URL;
  const report = assess({
    platform: os.platform(), arch: os.arch(), totalRamBytes: os.totalmem(),
    homeVolumeFreeBytes: homeVolumeSpace(),
    customOllamaUrl: Boolean(configuredUrl && configuredUrl !== LOOPBACK),
    customModelLocation: Boolean(process.env.OLLAMA_MODELS),
    runtime: await probeRuntime({ configuredUrl }),
  });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.readyForSmoke ? 0 : 1;
}

module.exports = { assess, probeRuntime, LOOPBACK };
if (require.main === module) {
  main().catch(() => {
    console.error('Beta preflight failed; no changes have been made.');
    process.exitCode = 1;
  });
}
