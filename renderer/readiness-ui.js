'use strict';

// Fixed, local UI chunks: no URL, filename, or executable script is selected
// by user data. Sharing the in-flight promise prevents double initialization.
(function (root, factory) {
  const exports = factory();
  if (typeof module === 'object' && module.exports) module.exports = exports;
  else exports.mount(root, root.document);
})(typeof window !== 'undefined' ? window : this, function () {
  const CHUNKS = Object.freeze({
    grades: Object.freeze(['grades.js']),
    workspace: Object.freeze(['../src/workspace-views.js', 'workspace-panel.js']),
    operator: Object.freeze(['operator-panel.js']),
  });
  function createViewLoader(loadScript, web = false) {
    const scripts = new Map();
    const views = new Map();
    const loaded = new Set();
    function load(name) {
      if (!Object.prototype.hasOwnProperty.call(CHUNKS, name) || (web && name !== 'grades') || loaded.has(name)) return null;
      if (views.has(name)) return views.get(name);
      const promise = (async () => {
        for (const src of CHUNKS[name]) {
          if (!scripts.has(src)) {
            const pending = Promise.resolve().then(() => loadScript(src));
            scripts.set(src, pending);
            pending.catch(() => scripts.delete(src));
          }
          await scripts.get(src);
        }
        loaded.add(name);
      })();
      views.set(name, promise);
      promise.finally(() => views.delete(name)).catch(() => {});
      return promise;
    }
    return { load };
  }

  function mount(root, doc) {
    const UI = root.UI;
    if (!UI || !doc) return;
    const api = UI.api;
    const loader = createViewLoader(src => new Promise((resolve, reject) => {
      const script = doc.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); reject(new Error('panel_load_failed')); };
      doc.head.appendChild(script);
    }), api.bridgeMode === 'web');
    UI.loadView = loader.load;

    // One bounded, accessible status region; plain text only, no HTML. Errors
    // also remain in their originating form. No action is claimed optimistically.
    const live = doc.createElement('div');
    live.className = 'app-toast';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    live.hidden = true;
    doc.body.appendChild(live);
    let toastTimer;
    UI.toast = (message, error = false) => {
      clearTimeout(toastTimer);
      live.textContent = (error ? 'Error: ' : '') + String(message).slice(0, error ? 173 : 180);
      live.className = 'app-toast' + (error ? ' app-toast-error' : '');
      live.hidden = false;
      toastTimer = setTimeout(() => { live.hidden = true; live.textContent = ''; }, 5000);
    };

    const control = doc.getElementById('local-reliability');
    if (!control || typeof api.runtime_status !== 'function') return;
    const diag = doc.getElementById('runtime-diagnostics');
    const recovery = doc.getElementById('runtime-recovery');
    const recoveryLabel = doc.getElementById('runtime-recovery-label');
    const summary = doc.getElementById('runtime-status');
    const output = doc.getElementById('runtime-events');
    const clear = doc.getElementById('runtime-clear');
    const copy = doc.getElementById('runtime-copy');
    const refresh = doc.getElementById('runtime-refresh');
    let busy = false, generation = 0;
    const messages = {
      disabled: 'Automatic recovery is off.', unsupported: 'Automatic recovery is unavailable on this device.',
      checking: 'Checking the installed Ollama runtime…', healthy: 'Local Ollama is responding.',
      unavailable: 'Local Ollama is not responding.', cooldown: 'Waiting before another recovery attempt.',
      recovering: 'Local Ollama launch requested. Waiting for a health check.',
    };
    async function read() {
      const epoch = ++generation;
      try {
        const [runtime, record] = await Promise.all([api.runtime_status(), api.diagnostics_read()]);
        if (epoch !== generation) return;
        if (!runtime.ok || !record.ok) throw new Error('runtime_unavailable');
        diag.checked = record.enabled;
        recovery.checked = Boolean(runtime.flags.ollamaRecovery);
        recoveryLabel.hidden = !runtime.recovery || (!runtime.recovery.supported && !runtime.flags.ollamaRecovery) || runtime.staging;
        summary.textContent = (runtime.staging ? 'Staging profile — isolated data; updates and auto-recovery disabled. ' : '')
          + (runtime.recovery ? (messages[runtime.recovery.state] || 'Recovery status unavailable.') : 'Automatic recovery is macOS only. In this web session, diagnostics are held in memory.')
          + (record.enabled ? ' Local diagnostics on.' : ' Local diagnostics off.')
          + (record.saved === false ? ' Could not save or remove the local diagnostics file.' : '');
        output.textContent = record.events.map(e => e.at + '  ' + e.kind + '  ' + e.detail.component).join('\n') || 'No recorded events.';
        clear.disabled = record.events.length === 0 && record.saved !== false;
        copy.disabled = record.events.length === 0;
        if (runtime.staging) {
          doc.body.dataset.staging = 'true';
          doc.title = 'CompanionDesk Staging';
          const badge = doc.getElementById('staging-profile');
          if (badge) badge.hidden = false;
        }
      } catch {
        if (epoch === generation) summary.textContent = 'Local reliability status unavailable. Check again.';
      }
    }
    async function save(key, field) {
      if (busy) return;
      busy = true;
      generation++;
      diag.disabled = recovery.disabled = true;
      try {
        const res = await api.settings_save({ [key]: field.checked });
        if (!res || !res.ok) throw new Error('settings_save_failed');
        UI.toast('Local reliability setting saved.');
      } catch { UI.toast('Could not save the setting.', true); }
      finally { await read(); busy = false; diag.disabled = recovery.disabled = false; }
    }
    diag.addEventListener('change', () => save('diagnostics_enabled', diag));
    recovery.addEventListener('change', () => save('ollama_auto_recover', recovery));
    clear.addEventListener('click', async () => {
      if (busy) return;
      try {
        const res = await api.diagnostics_clear();
        UI.toast(res && res.ok && res.saved !== false ? 'Local diagnostics cleared.' : 'Could not clear local diagnostics.', !res || !res.ok || res.saved === false);
      } catch { UI.toast('Could not clear local diagnostics.', true); }
      await read();
    });
    copy.addEventListener('click', async () => {
      try { await root.navigator.clipboard.writeText(output.textContent); UI.toast('Local diagnostics copied.'); }
      catch { UI.toast('Select the text to copy it.', true); }
    });
    refresh.addEventListener('click', read);
    UI.readiness = { refresh: read };
    // Send a fixed event only; no exception, stack, filename or rejection value.
    let lastReport = null;
    const report = () => {
      const now = Date.now();
      if (lastReport !== null && now - lastReport < 1000) return;
      lastReport = now;
      Promise.resolve().then(() => api.diagnostics_report()).catch(() => {});
    };
    root.addEventListener('error', report);
    root.addEventListener('unhandledrejection', report);
    // Read the staging marker at boot so it remains visible on all tabs.
    if (api.bridgeMode !== 'web') void read();
  }
  return { createViewLoader, mount };
});
