'use strict';

// Zero-Config Compulsory First-Run Setup Gate UI (Fast, Clear, Cross-Device).
// - Shows crisp Soft Blush per-item cards with minimal SVG icons, 1-line "Why",
//   and estimated size/time.
// - Auto-polls every 2s ONLY while visible; stops the instant ready === true.
// - Attaches ONE global ollama:pullProgress listener (no leak across re-checks).
// - Never shows at all if every requirement for this device is already satisfied.

(function () {
  let pollTimer = null;
  let progressBound = false;
  let activeProgressText = null;
  let activeProgressBar = null;
  let activeProgressWrap = null;
  let busyAction = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function svgIcon(kind) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    if (kind === 'check') path.setAttribute('d', 'M5 13l4 4L19 7');
    else if (kind === 'download') path.setAttribute('d', 'M12 4v11m0 0l-4-4m4 4l4-4M5 19h14');
    else if (kind === 'shield') path.setAttribute('d', 'M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z');
    else path.setAttribute('d', 'M12 6v6l4 2');
    svg.appendChild(path);
    return svg;
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function closeGate() {
    stopPolling();
    const overlay = document.getElementById('cd-setup-gate');
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    activeProgressText = null;
    activeProgressBar = null;
    activeProgressWrap = null;
  }

  function bindProgressListenerOnce() {
    if (progressBound || !window.companiondesk || typeof window.companiondesk.on !== 'function') return;
    progressBound = true;
    window.companiondesk.on('ollama:pullProgress', (p) => {
      if (!p || !activeProgressWrap) return;
      activeProgressWrap.hidden = false;
      const pct = typeof p.pct === 'number' ? p.pct : (typeof p.percent === 'number' ? p.percent : null);
      if (activeProgressBar && pct !== null) activeProgressBar.value = pct;
      if (activeProgressText && p.status) activeProgressText.textContent = String(p.status);
    });
  }

  async function runItemAction(item, state, statusEl) {
    if (busyAction) return;
    busyAction = true;
    try {
      if (item.actionKind === 'open_permission') {
        if (window.companiondesk.setup_openPermission) {
          await window.companiondesk.setup_openPermission({ permission: item.permission });
          statusEl.textContent = 'Toggle CompanionDesk on in Settings — this popup updates automatically.';
        }
        return;
      }
      if (item.actionKind === 'start_ollama' || item.actionKind === 'install_ollama' || item.actionKind === 'download_model') {
        if (activeProgressWrap) activeProgressWrap.hidden = false;
        if (activeProgressText) activeProgressText.textContent = item.actionLabel + '…';
        if (activeProgressBar) activeProgressBar.value = 10;
        const res = await window.companiondesk.setup_install({
          action: item.actionKind,
          model: item.recommendedModel || state.recommendedModel,
        });
        if (!res || !res.ok) {
          statusEl.textContent = 'Could not finish automatically: ' + ((res && res.reason) || 'try again');
          return;
        }
        if (res.openedInstaller) {
          statusEl.textContent = 'Installer page opened — finish installing Ollama, then this updates automatically.';
          return;
        }
        if (res.shouldRestart && window.companiondesk.setup_restart) {
          statusEl.textContent = 'All set! Restarting CompanionDesk…';
          await window.companiondesk.setup_restart();
          return;
        }
      }
    } catch {
      statusEl.textContent = 'Setup did not finish. Check the installation and try again.';
    } finally {
      if (activeProgressWrap) activeProgressWrap.hidden = true;
      busyAction = false;
      checkAndShowGate({ force: false, fromPoll: true });
    }
  }

  function renderGate(state, force) {
    bindProgressListenerOnce();
    let overlay = document.getElementById('cd-setup-gate');
    if (!overlay) {
      overlay = el('div', 'cd-approval-overlay');
      overlay.id = 'cd-setup-gate';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'CompanionDesk setup requirements');
      document.body.appendChild(overlay);
    }
    // Keep focus, scroll position and the close confirmation between polls.
    const snapshot = JSON.stringify(state);
    if (overlay.setupSnapshot === snapshot && overlay.firstChild) return;
    overlay.setupSnapshot = snapshot;
    clear(overlay);

    const card = el('div', 'cd-approval-card cd-setup-card');
    const head = el('div', 'cd-approval-header');
    const badge = el('span', 'cd-tier-badge', state.platformLabel + ' · ' + state.profileLabel);
    const title = el('h2', '', state.ready
      ? 'You are all set'
      : 'Set up CompanionDesk');
    head.appendChild(badge);
    head.appendChild(title);
    card.appendChild(head);

    // Overall progress bar
    const overall = document.createElement('progress');
    overall.className = 'cd-setup-overall';
    overall.max = 100;
    overall.value = state.progressPercent || 0;
    overall.setAttribute('aria-label', 'Overall setup progress');
    card.appendChild(overall);

    card.appendChild(el('p', 'hint',
      'Setup checks this device automatically every two seconds.'));

    // Per-item checklist cards
    const list = el('div', 'cd-setup-list');
    const statusLine = el('p', 'hint', '');
    statusLine.setAttribute('role', 'status');

    for (const item of state.items || []) {
      const row = el('div', 'cd-setup-item' + (item.satisfied ? ' cd-setup-item-ok' : ''));
      const iconWrap = el('span', 'cd-setup-item-icon');
      iconWrap.appendChild(svgIcon(item.satisfied ? 'check' : (item.kind === 'permission' ? 'shield' : 'download')));
      row.appendChild(iconWrap);

      const textCol = el('div', 'cd-setup-item-body');
      const titleRow = el('div', 'cd-setup-item-title', item.title);
      textCol.appendChild(titleRow);
      textCol.appendChild(el('div', 'cd-setup-meta', (item.satisfied ? item.alreadyPresentMessage : item.why)));
      if (!item.satisfied && item.estimate) {
        textCol.appendChild(el('span', 'cd-setup-est', item.estimate));
      }
      row.appendChild(textCol);

      if (!item.satisfied && item.actionLabel) {
        const btn = el('button', 'primary cd-setup-btn', item.actionLabel);
        btn.type = 'button';
        btn.addEventListener('click', () => runItemAction(item, state, statusLine));
        row.appendChild(btn);
      } else if (item.satisfied) {
        row.appendChild(el('span', 'badge badge-ok', 'Ready'));
      }
      list.appendChild(row);
    }
    card.appendChild(list);

    // Streaming download progress bar
    const progressWrap = el('div', 'cd-setup-progress-wrap');
    progressWrap.hidden = true;
    const progressText = el('p', 'hint', '');
    const progressBar = document.createElement('progress');
    progressBar.max = 100;
    progressBar.value = 0;
    progressWrap.appendChild(progressText);
    progressWrap.appendChild(progressBar);
    card.appendChild(progressWrap);
    activeProgressWrap = progressWrap;
    activeProgressText = progressText;
    activeProgressBar = progressBar;

    card.appendChild(statusLine);

    const warning = el('p', 'error', '');
    warning.setAttribute('role', 'alert');
    warning.hidden = true;
    card.appendChild(warning);

    const actions = el('div', 'cd-approval-actions');
    const recheckBtn = el('button', '', 'Re-check');
    recheckBtn.type = 'button';
    recheckBtn.addEventListener('click', () => checkAndShowGate({ force }));

    const declineBtn = el('button', 'cd-btn-reject', state.ready ? 'Continue' : 'Exit setup');
    declineBtn.type = 'button';
    let confirmCloseArmed = false;
    declineBtn.addEventListener('click', async () => {
      if (state.ready) { closeGate(); return; }
      if (!confirmCloseArmed) {
        confirmCloseArmed = true;
        warning.textContent = 'This setup is required for CompanionDesk to run. Declining will close the app. Click "Close App" to confirm.';
        warning.hidden = false;
        declineBtn.textContent = 'Close App';
        return;
      }
      stopPolling();
      if (window.companiondesk.setup_quit) await window.companiondesk.setup_quit();
    });

    actions.appendChild(recheckBtn);
    actions.appendChild(declineBtn);
    card.appendChild(actions);
    overlay.appendChild(card);
  }

  async function checkAndShowGate({ force = false, fromPoll = false } = {}) {
    if (!window.companiondesk || typeof window.companiondesk.setup_check !== 'function') {
      return { ready: true };
    }
    let state;
    try {
      state = await window.companiondesk.setup_check();
    } catch (_) {
      return { ready: true };
    }
    if (!state || !state.ok) return { ready: true };

    if (state.ready && !force) {
      if (fromPoll && document.getElementById('cd-setup-gate')) {
        renderGate(state, false);
        stopPolling();
        setTimeout(closeGate, 800);
      } else {
        closeGate();
      }
      return state;
    }

    if (!busyAction) renderGate(state, force);

    // Poll every 2s ONLY while the setup modal is open and waiting on the user.
    if (!pollTimer && !state.ready) {
      pollTimer = setInterval(() => {
        if (!document.getElementById('cd-setup-gate')) { stopPolling(); return; }
        if (!busyAction) checkAndShowGate({ force: false, fromPoll: true });
      }, 2000);
    }
    return state;
  }

  window.UI = window.UI || {};
  window.UI.setupGate = { checkAndShowGate, closeGate };
})();
