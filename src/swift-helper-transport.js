'use strict';

// Real JSON-over-stdio transport for the compiled macOS Swift helper
// (`helpers/macos/companion-helper`). Handles dev checkouts and packaged
// Electron builds (asarUnpack / resourcesPath).

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

function resolveHelperBinary() {
  const candidates = [
    path.join(__dirname, '..', 'helpers', 'macos', 'companion-helper'),
    process.resourcesPath ? path.join(process.resourcesPath, 'helpers', 'macos', 'companion-helper') : null,
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'helpers', 'macos', 'companion-helper') : null,
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) { /* ignore */ }
  }
  return null;
}

function createSwiftHelperTransport({ binaryPath = resolveHelperBinary() } = {}) {
  let child = null;
  let rl = null;
  const pending = new Map();

  function ensureRunning() {
    if (child && !child.killed && child.exitCode === null) return true;
    if (!binaryPath || process.platform !== 'darwin') return false;
    try {
      child = spawn(binaryPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
      rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        let msg;
        try { msg = JSON.parse(line); } catch (_) { return; }
        const id = msg && msg.id;
        if (id && pending.has(id)) {
          const resolve = pending.get(id);
          pending.delete(id);
          resolve(msg);
        }
      });
      child.on('exit', () => {
        for (const [, resolve] of pending.entries()) resolve({ ok: false, reason: 'helper_exited' });
        pending.clear();
        child = null;
        rl = null;
      });
      return true;
    } catch (_) {
      child = null;
      rl = null;
      return false;
    }
  }

  function request(payload) {
    if (!ensureRunning()) {
      return Promise.resolve({ ok: false, reason: 'helper_unavailable' });
    }
    return new Promise((resolve) => {
      pending.set(payload.id, resolve);
      try {
        child.stdin.write(JSON.stringify(payload) + '\n');
      } catch (_) {
        pending.delete(payload.id);
        resolve({ ok: false, reason: 'helper_write_failed' });
      }
    });
  }

  async function restart() {
    dispose();
    return ensureRunning();
  }

  function dispose() {
    if (rl) { try { rl.close(); } catch (_) { /* ignore */ } rl = null; }
    if (child) { try { child.kill(); } catch (_) { /* ignore */ } child = null; }
    for (const [, resolve] of pending.entries()) resolve({ ok: false, reason: 'helper_stopped' });
    pending.clear();
  }

  return {
    binaryPath,
    available: () => Boolean(binaryPath && process.platform === 'darwin'),
    request,
    restart,
    dispose,
  };
}

module.exports = { resolveHelperBinary, createSwiftHelperTransport };
