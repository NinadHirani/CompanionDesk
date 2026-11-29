'use strict';

// Lane 68av (29 Nov 2026): the companion orb's Electron-side wiring.
//
// Composes the pure foundation cores (shell state machine, config, privacy)
// with the desktop through INJECTED adapters, so the composition is testable
// and the real Electron surfaces (BrowserWindow, Tray, globalShortcut) stay
// thin call-throughs owned by their own lanes:
//   - start() registers the configured global hotkey through the shortcuts
//     adapter AFTER src/hotkey.js validation (a hijacking combination refuses
//     before anything is registered); stop() unregisters all of them.
//   - Every shell transition is forwarded to the window adapter, which is
//     what renders the orb's state visual (idle/listening/thinking/...).
//   - rebuildTray() derives the tray menu from the CURRENT state: Pause when
//     active, Resume when paused, Emergency stop wired to the privacy
//     framework's emergencyStop(), plus Show chat. Menu handlers drive the
//     shell through its legal edges only; an illegal click is a no-op.
//
// Pure: no Electron import; adapters carry the real calls.

const { normalize, DEFAULT_HOTKEY } = require('./hotkey');

function orbError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createCompanionOrb(options = {}) {
  const config = options.config;
  const shell = options.shell;
  const privacy = options.privacy || null;
  const adapters = options.adapters || {};
  const shortcutAdapter = adapters.shortcuts || null;
  const windowAdapter = adapters.window || null;
  const trayAdapter = adapters.tray || null;

  if (!config || !shell || !shortcutAdapter || !windowAdapter || !trayAdapter) {
    throw orbError('invalid_orb_config', 'invalid_orb_config: config, shell and adapters required');
  }
  if (typeof shell.onTransition !== 'function' || typeof shell.to !== 'function') {
    throw orbError('invalid_orb_config', 'invalid_orb_config: shell state machine required');
  }

  let started = false;
  let detachTransition = false;

  function menuFor(state) {
    const items = [{ label: 'Show chat', click: () => shell.to('listening') }];
    if (state === 'paused') {
      items.push({ label: 'Resume companion', click: () => shell.to('working') });
    } else if (state !== 'idle') {
      items.push({ label: 'Pause companion', click: () => shell.to('paused') });
    }
    if (privacy) {
      items.push({ label: 'Emergency stop', click: () => { privacy.emergencyStop(); shell.to('idle'); } });
    }
    return items;
  }

  return {
    start() {
      const visibility = config.visibility || {};
      const check = normalize(visibility.hotkeySummon || DEFAULT_HOTKEY);
      if (!check.ok) {
        return { ok: false, reason: check.error || 'invalid_hotkey' };
      }
      if (!started) {
        started = true;
        shortcutAdapter.register(check.value, () => shell.to('listening'));
        detachTransition = shell.onTransition((from, next) => windowAdapter.setState(next));
        if (trayAdapter.setMenu) trayAdapter.setMenu(menuFor(shell.state()));
      }
      return { ok: true, hotkey: check.value };
    },

    rebuildTray() {
      if (!started) throw orbError('not_started', 'not_started: call start() first');
      trayAdapter.setMenu(menuFor(shell.state()));
      return true;
    },

    stop() {
      if (detachTransition) {
        detachTransition = false;
      }
      shortcutAdapter.unregisterAll();
      started = false;
      return true;
    },
  };
}

module.exports = { createCompanionOrb };
