'use strict';

// Zero-Config Compulsory First-Run Setup Gate UI Modal (textContent-only).
// Checks requirements on launch; NEVER shows if everything is already installed
// and granted. On decline, shows a warning that declining closes the app.

(function () {
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  async function checkAndShowGate({ force = false } = {}) {
    if (!window.companiondesk || typeof window.companiondesk.setup_check !== 'function') return { ready: true };
    let state;
    try {
      state = await window.companiondesk.setup_check();
    } catch (_) {
      return { ready: true };
    }
    if (!state || !state.ok) return { ready: true };
    // Never bother the user if everything required is already installed/granted!
    if (state.ready && !force) return state;

    let overlay = document.getElementById('cd-setup-gate');
    if (!overlay) {
      overlay = el('div', 'cd-approval-overlay');
      overlay.id = 'cd-setup-gate';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'Required CompanionDesk setup');
      document.body.appendChild(overlay);
    }
    clear(overlay);

    const card = el('div', 'cd-approval-card');
    card.appendChild(el('h2', '', 'Required Setup (' + state.profileLabel + ')'));
    card.appendChild(el('p', 'hint',
      'CompanionDesk checks these automatically and never re-downloads anything that is already installed.'));

    const list = el('ul', 'plain');
    for (const item of state.items || []) {
      const li = el('li', '');
      li.textContent = (item.satisfied ? '✓ ' : '• ') + item.title +
        (item.satisfied ? ' (ready)' : ' (required)');
      list.appendChild(li);
    }
    card.appendChild(list);

    const progressWrap = el('div', '');
    progressWrap.hidden = true;
    const progressText = el('p', 'hint', '');
    const progressBar = document.createElement('progress');
    progressBar.max = 100;
    progressBar.value = 0;
    progressWrap.appendChild(progressText);
    progressWrap.appendChild(progressBar);
    card.appendChild(progressWrap);

    const warning = el('p', 'error', '');
    warning.setAttribute('role', 'alert');
    warning.hidden = true;
    card.appendChild(warning);

    const actions = el('div', 'actions');
    const primaryBtn = el('button', 'primary', state.needsDownload ? 'Install & Set Up Automatically' : 'Open Settings');
    const recheckBtn = el('button', '', 'Re-check');
    const declineBtn = el('button', '', 'No, Decline');
    let confirmCloseArmed = false;

    primaryBtn.addEventListener('click', async () => {
      warning.hidden = true;
      confirmCloseArmed = false;
      declineBtn.textContent = 'No, Decline';

      const pendingDownload = (state.pending || []).find((i) => i.id === 'ollama_runtime' || i.id === 'local_model');
      if (pendingDownload && window.companiondesk.ollama_pullStart) {
        progressWrap.hidden = false;
        progressText.textContent = 'Downloading ' + state.recommendedModel + '…';
        progressBar.value = 15;
        primaryBtn.disabled = true;
        try {
          const res = await window.companiondesk.setup_install({ model: state.recommendedModel });
          if (res && res.ok) {
            progressBar.value = 100;
            progressText.textContent = res.shouldRestart
              ? 'Installed! Restarting CompanionDesk…'
              : 'All requirements are already installed!';
            if (res.shouldRestart && window.companiondesk.setup_restart) {
              await window.companiondesk.setup_restart();
              return;
            }
          } else {
            progressText.textContent = 'Setup step failed: ' + ((res && res.reason) || 'check connection and try again.');
          }
        } catch (_) {
          progressText.textContent = 'Setup error — please click Re-check.';
        } finally {
          primaryBtn.disabled = false;
        }
      }

      const pendingPerm = (state.pending || []).find((i) => i.kind === 'permission');
      if (pendingPerm && window.companiondesk.setup_openPermission) {
        await window.companiondesk.setup_openPermission({ permission: pendingPerm.permission });
      }
      setTimeout(() => checkAndShowGate({ force: false }), 1200);
    });

    recheckBtn.addEventListener('click', () => checkAndShowGate({ force: false }));

    declineBtn.addEventListener('click', async () => {
      if (!confirmCloseArmed) {
        confirmCloseArmed = true;
        warning.textContent = 'This setup is required to make CompanionDesk run. Declining will close the app. Click "Close App" to confirm.';
        warning.hidden = false;
        declineBtn.textContent = 'Close App';
        return;
      }
      if (window.companiondesk.setup_quit) {
        await window.companiondesk.setup_quit();
      }
    });

    actions.appendChild(primaryBtn);
    actions.appendChild(recheckBtn);
    actions.appendChild(declineBtn);
    card.appendChild(actions);
    overlay.appendChild(card);

    if (window.companiondesk.on) {
      window.companiondesk.on('ollama:pullProgress', (p) => {
        if (!p) return;
        progressWrap.hidden = false;
        if (typeof p.percent === 'number') progressBar.value = p.percent;
        if (p.status) progressText.textContent = String(p.status);
      });
    }

    return state;
  }

  // Expose helper and check automatically on first launch if pending.
  window.UI = window.UI || {};
  window.UI.setupGate = { checkAndShowGate };
})();
