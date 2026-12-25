'use strict';

// Local, content-free desktop diagnostics and opt-in bounded Ollama recovery.
// No network destination except the fixed loopback health probe. No log of
// exception messages, stacks, URLs, models, prompts, or arbitrary payloads.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { created } = require('./diagnostics');

const COMPONENTS = Object.freeze(['main', 'renderer', 'child-process', 'ollama', 'storage', 'startup']);
const KINDS = new Set(['startup', 'crash', 'error']);
const MAX_EVENTS = 100;
const MAX_BYTES = 32 * 1024;

function createRuntimeDiagnostics({ file, enabled = false, now = () => new Date().toISOString(), io = fs }) {
  let replayAt = null;
  const ring = created({ enabled, maxEvents: MAX_EVENTS, now: () => replayAt || now() });
  let saved = true;
  const recent = new Map();
  function persist() {
    let temp;
    try {
      if (!ring.state().enabled) {
        try { io.unlinkSync(file); } catch (err) { if (err.code !== 'ENOENT') throw err; }
      } else {
        temp = file + '.' + randomUUID() + '.tmp';
        io.writeFileSync(temp, JSON.stringify(ring.list()), { mode: 0o600, flag: 'wx' });
        io.renameSync(temp, file);
      }
      saved = true;
    } catch {
      saved = false;
      if (temp) { try { io.unlinkSync(temp); } catch { /* best effort */ } }
    }
    return saved;
  }
  if (enabled) {
    try {
      const st = io.lstatSync(file);
      if (st.isFile() && st.size <= MAX_BYTES) {
        const records = JSON.parse(io.readFileSync(file, 'utf8'));
        if (Array.isArray(records)) {
          for (const e of records.slice(-MAX_EVENTS)) {
            if (!e || !KINDS.has(e.kind) || !e.detail || !COMPONENTS.includes(e.detail.component)
                || typeof e.at !== 'string' || e.at.length !== 24 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(e.at)) continue;
            replayAt = e.at;
            ring.record(e.kind, { component: e.detail.component });
          }
        }
      }
    } catch (err) { if (err.code !== 'ENOENT') saved = false; }
    finally { replayAt = null; }
  } else persist();

  function record(kind, component) {
    if (!ring.state().enabled || !KINDS.has(kind) || !COMPONENTS.includes(component)) return false;
    const key = kind + ':' + component;
    const t = Date.parse(now());
    if (recent.has(key) && t - recent.get(key) < 1000) return false;
    recent.set(key, t);
    ring.record(kind, { component });
    persist();
    return true;
  }
  function setEnabled(next) {
    if (typeof next !== 'boolean') return false;
    const old = ring.state().enabled;
    ring.setEnabled(next);
    if (old !== next || !saved) { recent.clear(); persist(); }
    return saved;
  }
  function read() { return { ok: true, ...ring.state(), saved, events: ring.list() }; }
  function clear() { ring.clear(); recent.clear(); persist(); return read(); }
  return { record, setEnabled, read, clear };
}

// The monitor never launches/install/downloads from a URL or starts a remote
// runtime. Its caller provides one fixed installed-app launch, only on macOS.
// Two failed probes precede recovery; at most one attempt per 5 minutes.
// Recheck consent after each awaited probe, and never restart a running server.
function createRecoveryMonitor({ probe, start, supported = () => false, now = Date.now, cooldownMs = 300000, intervalMs = 30000, onFault = () => {} }) {
  let enabled = false, timer = null, busy = false, generation = 0;
  let failures = 0, lastAttempt = null, lastCheck = null, state = 'disabled';
  function status() { return { enabled, supported: supported(), state, lastCheck, lastAttempt }; }
  async function check() {
    if (!enabled || busy || !supported()) return status();
    busy = true;
    const epoch = generation;
    try {
      let up = false;
      try { up = (await probe()) === true; } catch { /* failed probe */ }
      if (!enabled || epoch !== generation || !supported()) return status();
      lastCheck = now();
      if (up) { failures = 0; state = 'healthy'; return status(); }
      failures += 1;
      state = 'unavailable';
      if (failures < 2) return status();
      if (lastAttempt !== null && now() - lastAttempt < cooldownMs) { state = 'cooldown'; return status(); }
      lastAttempt = now();
      state = 'recovering';
      onFault();
      try { await start(); } catch { if (enabled && epoch === generation) state = 'unavailable'; }
      // A launch request isn't proof of health. Only a later probe says healthy.
      return status();
    } finally { busy = false; }
  }
  function setEnabled(next) {
    next = next === true;
    if (next === enabled) return status();
    enabled = next;
    generation++;
    failures = 0;
    if (timer) { clearInterval(timer); timer = null; }
    state = !enabled ? 'disabled' : supported() ? 'checking' : 'unsupported';
    if (enabled && supported()) {
      void check();
      timer = setInterval(() => { void check(); }, intervalMs);
      timer.unref?.();
    }
    return status();
  }
  return { status, check, setEnabled, stop: () => setEnabled(false) };
}

function canRecoverOllama({ platform, url, installed }) {
  return platform === 'darwin' && installed === true
    && ['http://127.0.0.1:11434', 'http://localhost:11434'].includes(String(url).replace(/\/$/, ''));
}

function stagingProfile(base) { return path.join(base, 'CompanionDesk-Staging'); }
module.exports = { createRuntimeDiagnostics, createRecoveryMonitor, canRecoverOllama, stagingProfile };
