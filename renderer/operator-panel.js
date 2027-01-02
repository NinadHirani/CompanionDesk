'use strict';

// CompanionDesk 2.0 — Operator Control Center UI Panel (textContent-only, accessible).
// Connects to the allowlisted `operator_*` IPC channels exposed by src/preload.js.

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

  async function refresh() {
    const root = document.getElementById('op-body');
    const statusLine = document.getElementById('op-status');
    if (!root || !window.companiondesk || typeof window.companiondesk.operator_overview !== 'function') return;

    statusLine.textContent = 'Loading operator status…';
    let data;
    try {
      data = await window.companiondesk.operator_overview();
    } catch (_) {
      statusLine.textContent = 'Failed to load operator status.';
      return;
    }
    if (!data || !data.ok) {
      statusLine.textContent = 'Operator unavailable.';
      return;
    }

    clear(root);
    statusLine.textContent = 'Platform: ' + data.platform + '/' + data.arch +
      ' · Helper: ' + (data.helper && data.helper.available ? 'ready' : 'unavailable') +
      ' · Kill switch: ' + (data.safety && data.safety.killed ? 'ACTIVE' : 'off');

    // 1. Ollama Hardware Profile
    const ollCard = el('section', 'card');
    ollCard.appendChild(el('h3', '', 'Local AI · ' + data.ollama.profile.maxContextTokens + ' token context'));
    ollCard.appendChild(el('p', 'hint',
      'State: ' + data.ollama.state.replaceAll('_', ' ') +
      ' · Recommended chat: ' + data.ollama.profile.defaultChat +
      ' · JSON planner: ' + data.ollama.profile.jsonPlanner +
      ' · Vision: ' + data.ollama.profile.vision));
    if (data.ollama.profile.warning) {
      ollCard.appendChild(el('p', 'hint', data.ollama.profile.warning));
    }
    root.appendChild(ollCard);

    // 2. Desktop Control & Kill Switch (live macOS Swift helper)
    const deskCard = el('section', 'card');
    deskCard.appendChild(el('h3', '', 'Desktop controls'));
    const deskControls = el('div', 'actions');
    const listBtn = el('button', 'primary', 'Discover running apps');
    const killBtn = el('button', '', data.safety && data.safety.killed ? 'Reset kill switch' : 'Trigger kill switch');
    const appsList = el('ul', 'plain');
    listBtn.addEventListener('click', async () => {
      clear(appsList);
      appsList.appendChild(el('li', 'hint', 'Querying macOS Swift helper…'));
      const res = await window.companiondesk.operator_listApps();
      clear(appsList);
      if (!res || !res.ok) {
        appsList.appendChild(el('li', 'hint', 'Unavailable: ' + ((res && res.reason) || 'error')));
        return;
      }
      for (const app of res.apps || []) {
        appsList.appendChild(el('li', '', app.name + ' (' + app.bundleId + ', pid ' + app.pid + ')'));
      }
    });
    killBtn.addEventListener('click', async () => {
      await window.companiondesk.operator_killSwitch({ action: data.safety && data.safety.killed ? 'reset' : 'trigger' });
      refresh();
    });
    if (data.platform === 'darwin') deskControls.appendChild(listBtn);
    else deskCard.appendChild(el('p', 'hint', 'App discovery requires the macOS helper.'));
    deskControls.appendChild(killBtn);
    deskCard.appendChild(deskControls);
    deskCard.appendChild(appsList);
    root.appendChild(deskCard);

    // 3. Approval Center
    const aprCard = el('section', 'card');
    aprCard.appendChild(el('h3', '', 'Approval Center (' + data.approvals.pending.length + ' pending)'));
    if (data.approvals.pending.length === 0) {
      aprCard.appendChild(el('p', 'hint', 'No pending step approvals.'));
    } else {
      for (const apr of data.approvals.pending) {
        const row = el('div', 'row');
        row.appendChild(el('span', '', '[' + apr.tier + '] ' + apr.tool + ' — ' + (apr.summary || 'Approval required')));
        const openBtn = el('button', 'primary', 'Review');
        openBtn.addEventListener('click', () => {
          if (window.CompanionApprovalCenterUI && typeof window.CompanionApprovalCenterUI.mountApprovalModal === 'function') {
            window.CompanionApprovalCenterUI.mountApprovalModal({
              doc: document,
              approval: apr,
              onDecision: async (d) => {
                await window.companiondesk.operator_approvalDecide({
                  id: apr.id,
                  approved: d.approved,
                  editedPayload: d.editedPayload,
                });
                refresh();
              },
            });
          }
        });
        row.appendChild(openBtn);
        aprCard.appendChild(row);
      }
    }
    root.appendChild(aprCard);

    // 4. Scoped Local Files
    const fsCard = el('section', 'card');
    fsCard.appendChild(el('h3', '', 'Scoped Local Files'));
    const rootInput = el('input', '');
    rootInput.type = 'text';
    rootInput.placeholder = '/Users/you/Downloads';
    rootInput.value = (data.files && data.files.root) || '';
    rootInput.setAttribute('aria-label', 'Approved folder root');
    const setRootBtn = el('button', '', 'Set root');
    const searchInput = el('input', '');
    searchInput.type = 'text';
    searchInput.placeholder = 'Search filename…';
    searchInput.setAttribute('aria-label', 'Search files');
    const searchBtn = el('button', 'primary', 'Search');
    const undoBtn = el('button', '', 'Undo last move');
    const fsOut = el('ul', 'plain');
    setRootBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_filesSetRoot({ root: rootInput.value });
      clear(fsOut);
      fsOut.appendChild(el('li', 'hint', res && res.ok ? 'Approved root: ' + res.root : 'Error: ' + ((res && res.reason) || 'failed')));
    });
    searchBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_filesSearch({ query: searchInput.value });
      clear(fsOut);
      if (!res || !res.ok) {
        fsOut.appendChild(el('li', 'hint', 'Refused: ' + ((res && res.reason) || 'failed')));
        return;
      }
      if (!res.hits || res.hits.length === 0) {
        fsOut.appendChild(el('li', 'hint', 'No matching files found.'));
        return;
      }
      for (const h of res.hits) fsOut.appendChild(el('li', '', h.path));
    });
    undoBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_filesUndo();
      clear(fsOut);
      fsOut.appendChild(el('li', 'hint', res && res.ok ? 'Reverted ' + res.reverted + ' file(s).' : 'Nothing to undo.'));
    });
    const fsRow1 = el('div', 'actions');
    fsRow1.appendChild(rootInput);
    fsRow1.appendChild(setRootBtn);
    const fsRow2 = el('div', 'actions');
    fsRow2.appendChild(searchInput);
    fsRow2.appendChild(searchBtn);
    fsRow2.appendChild(undoBtn);
    fsCard.appendChild(fsRow1);
    fsCard.appendChild(fsRow2);
    fsCard.appendChild(fsOut);
    root.appendChild(fsCard);

    // 5. Connector Governance (honest badges across all adapters)
    const govCard = el('section', 'card');
    const c = data.connectors.counts;
    govCard.appendChild(el('h3', '', 'Connector Catalog Status (' + c.total + ' total)'));
    govCard.appendChild(el('p', 'hint',
      'Verified: ' + c.verified +
      ' · Incomplete: ' + c.incomplete +
      ' · Definition only: ' + c.definition_only +
      ' · Needs paid account: ' + c.needs_paid_account));
    root.appendChild(govCard);

    // 6. Secret Redaction Shield Test
    const shCard = el('section', 'card');
    shCard.appendChild(el('h3', '', 'Model-Context Secret Shield'));
    const shIn = el('input', '');
    shIn.type = 'text';
    shIn.placeholder = 'Check text for sensitive data (keys, tokens, passwords)…';
    shIn.setAttribute('aria-label', 'Text to scan for sensitive data');
    const shBtn = el('button', '', 'Scan');
    const shOut = el('p', 'hint');
    shBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_shieldScan({ text: shIn.value });
      shOut.textContent = res && res.redacted
        ? 'Redacted ' + res.count + ' secret(s): ' + res.text
        : 'No secret pattern detected.';
    });
    const shRow = el('div', 'actions');
    shRow.appendChild(shIn);
    shRow.appendChild(shBtn);
    shCard.appendChild(shRow);
    shCard.appendChild(shOut);
    root.appendChild(shCard);

    // 7. Zero-Key Live Web Search
    const wsCard = el('section', 'card');
    wsCard.appendChild(el('h3', '', 'Zero-Key Live Web Search'));
    wsCard.appendChild(el('p', 'hint', 'Uses SearXNG, Wikipedia, Hacker News, and DuckDuckGo Lite with no API key required.'));
    const wsIn = el('input', '');
    wsIn.type = 'text';
    wsIn.placeholder = 'Search the web…';
    wsIn.setAttribute('aria-label', 'Web search query');
    const wsBtn = el('button', 'primary', 'Search');
    const wsOut = el('ul', 'plain');
    wsBtn.addEventListener('click', async () => {
      clear(wsOut);
      wsOut.appendChild(el('li', 'hint', 'Searching…'));
      const res = await window.companiondesk.operator_webSearch({ query: wsIn.value });
      clear(wsOut);
      if (!res || !res.ok) {
        wsOut.appendChild(el('li', 'hint', 'No results: ' + ((res && res.reason) || 'offline')));
        return;
      }
      for (const item of res.results || []) {
        wsOut.appendChild(el('li', '', '[' + (item.source || 'web') + '] ' + item.title + ' — ' + item.url));
      }
    });
    const wsRow = el('div', 'actions');
    wsRow.appendChild(wsIn);
    wsRow.appendChild(wsBtn);
    wsCard.appendChild(wsRow);
    wsCard.appendChild(wsOut);
    root.appendChild(wsCard);

    // 8. Native macOS Apps (zero OAuth)
    const naCard = el('section', 'card');
    naCard.appendChild(el('h3', '', 'Native macOS Apps (No OAuth Needed)'));
    const naOut = el('p', 'hint');
    const naRow = el('div', 'actions');
    const mailBtn = el('button', '', 'Mail unread count');
    const safariBtn = el('button', '', 'Active Safari tab');
    const chromeBtn = el('button', '', 'Active Chrome tab');
    for (const [btn, action] of [[mailBtn, 'mail_unread_count'], [safariBtn, 'safari_active_tab'], [chromeBtn, 'chrome_active_tab']]) {
      btn.addEventListener('click', async () => {
        const res = await window.companiondesk.operator_nativeApp({ action });
        naOut.textContent = res && res.ok ? (res.output || 'Done') : ('Unavailable: ' + ((res && res.reason) || 'error'));
      });
      naRow.appendChild(btn);
    }
    naCard.appendChild(naRow);
    naCard.appendChild(naOut);
    root.appendChild(naCard);

    // 9. Vault v2 & Master Password
    const vCard = el('section', 'card');
    vCard.appendChild(el('h3', '', 'Vault v2 (' + (data.vault && data.vault.unlocked ? 'Unlocked' : 'Locked') + ')'));
    const vPass = el('input', '');
    vPass.type = 'password';
    vPass.placeholder = 'Master password (8+ chars)';
    vPass.setAttribute('aria-label', 'Master password');
    const vBtn = el('button', 'primary', data.vault && data.vault.initialized ? 'Unlock' : 'Set Master Password');
    const vLockBtn = el('button', '', 'Lock');
    const vOut = el('p', 'hint');
    vBtn.addEventListener('click', async () => {
      const fn = data.vault && data.vault.initialized
        ? window.companiondesk.operator_vaultUnlock
        : window.companiondesk.operator_vaultSetup;
      if (!fn) return;
      const res = await fn({ password: vPass.value });
      vPass.value = '';
      vOut.textContent = res && res.ok ? 'Vault unlocked.' : ('Refused: ' + ((res && res.reason) || 'error'));
      if (res && res.ok) refresh();
    });
    vLockBtn.addEventListener('click', async () => {
      if (window.companiondesk.operator_vaultLock) await window.companiondesk.operator_vaultLock();
      refresh();
    });
    const vRow = el('div', 'actions');
    vRow.appendChild(vPass);
    vRow.appendChild(vBtn);
    vRow.appendChild(vLockBtn);
    vCard.appendChild(vRow);
    vCard.appendChild(vOut);
    root.appendChild(vCard);

    // 10. Local-First E2E Encrypted Sync & Briefing
    const sCard = el('section', 'card');
    sCard.appendChild(el('h3', '', 'Device Sync & Morning Briefing'));
    const sOut = el('p', 'hint');
    const devNameIn = el('input', '');
    devNameIn.type = 'text';
    devNameIn.placeholder = 'Device name (e.g., My Phone)';
    devNameIn.setAttribute('aria-label', 'Device name to pair');
    const pairBtn = el('button', '', 'Pair Device (QR Payload)');
    const briefBtn = el('button', '', 'Generate Morning Briefing');
    pairBtn.addEventListener('click', async () => {
      const name = devNameIn.value.trim() || 'Companion Device';
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device';
      const suffix = Math.random().toString(36).slice(2, 8);
      const res = await window.companiondesk.operator_syncPair({ deviceId: slug + '-' + suffix, name });
      sOut.textContent = res && res.ok ? ('Pairing ready for ' + name + ': ' + res.qrPayload) : ('Sync error: ' + ((res && res.reason) || 'failed'));
    });
    briefBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_briefingNow({ emails: [], events: [], tasks: [], watchlists: [] });
      sOut.textContent = res && res.ok ? res.briefing.why : ('Skipped: ' + ((res && res.reason) || 'unavailable'));
    });
    const sRow = el('div', 'actions');
    sRow.appendChild(devNameIn);
    sRow.appendChild(pairBtn);
    sRow.appendChild(briefBtn);
    sCard.appendChild(sRow);
    sCard.appendChild(sOut);
    root.appendChild(sCard);

    // 11. Intelligence & Context Awareness (continuous observer, recall, intent clarifier, suggestions)
    if (typeof window.companiondesk.context_snapshot === 'function') {
      const ctxCard = el('section', 'card');
      ctxCard.appendChild(el('h3', '', 'Context & Suggestions'));
      const ctxStatus = el('p', 'hint', 'Loading observer state…');
      const ctxControls = el('div', 'actions');
      const ctxStartBtn = el('button', 'primary', 'Start observer');
      const ctxPauseBtn = el('button', '', 'Pause');
      const ctxClearBtn = el('button', '', 'Clear timeline');
      const ctxAppsList = el('ul', 'plain');

      async function renderSnapshot() {
        const res = await window.companiondesk.context_snapshot();
        clear(ctxAppsList);
        if (!res || !res.ok || !res.snapshot) {
          ctxStatus.textContent = 'Observer unavailable.';
          return;
        }
        const snap = res.snapshot;
        const stateLabel = snap.running ? (snap.paused ? 'paused' : 'observing') : 'stopped';
        const cur = snap.current;
        const activeLabel = cur && cur.sensitiveFiltered
          ? 'sensitive app filtered'
          : (cur && cur.activeApp && cur.activeApp.name)
            ? cur.activeApp.name + (cur.activeTab && cur.activeTab.title ? ' — ' + cur.activeTab.title : '')
            : 'none';
        ctxStatus.textContent = 'Observer: ' + stateLabel +
          ' · Active: ' + activeLabel +
          ' · Excluded: ' + (snap.excludedCount || 0) +
          ' · Recall index: ' + (res.recallCount || 0);
        if (!snap.recentApps || snap.recentApps.length === 0) {
          ctxAppsList.appendChild(el('li', 'hint', 'No recent app entries yet.'));
        } else {
          for (const item of snap.recentApps.slice(0, 5)) {
            const label = (item.app || 'Unknown app') +
              (item.tabTitle ? ' — ' + item.tabTitle : '') +
              (item.timeOfDay ? ' (' + item.timeOfDay + ')' : '');
            ctxAppsList.appendChild(el('li', '', label));
          }
        }
      }

      ctxStartBtn.addEventListener('click', async () => {
        await window.companiondesk.context_toggle({ action: 'start' });
        await renderSnapshot();
      });
      ctxPauseBtn.addEventListener('click', async () => {
        await window.companiondesk.context_toggle({ action: 'pause' });
        await renderSnapshot();
      });
      ctxClearBtn.addEventListener('click', async () => {
        await window.companiondesk.context_toggle({ action: 'clear' });
        await renderSnapshot();
      });
      ctxControls.appendChild(ctxStartBtn);
      ctxControls.appendChild(ctxPauseBtn);
      ctxControls.appendChild(ctxClearBtn);
      ctxCard.appendChild(ctxStatus);
      ctxCard.appendChild(ctxControls);
      ctxCard.appendChild(ctxAppsList);

      // Cross-conversation recall search
      const recIn = el('input', '');
      recIn.type = 'text';
      recIn.placeholder = 'Search past conversations & tasks…';
      recIn.setAttribute('aria-label', 'Search past conversations');
      const recBtn = el('button', '', 'Recall');
      const recOut = el('ul', 'plain');
      recBtn.addEventListener('click', async () => {
        clear(recOut);
        const res = await window.companiondesk.context_recall({ query: recIn.value, limit: 5 });
        if (!res || !res.ok || !res.results || res.results.length === 0) {
          recOut.appendChild(el('li', 'hint', 'No matching past context found.'));
          return;
        }
        for (const r of res.results) {
          recOut.appendChild(el('li', '', '[' + r.sourceType + '] ' + (r.title ? r.title + ': ' : '') + r.snippet));
        }
      });
      const recRow = el('div', 'actions');
      recRow.appendChild(recIn);
      recRow.appendChild(recBtn);
      ctxCard.appendChild(recRow);
      ctxCard.appendChild(recOut);

      // Intent classifier check
      const intIn = el('input', '');
      intIn.type = 'text';
      intIn.placeholder = 'Enter a message to check intent…';
      intIn.setAttribute('aria-label', 'Message to check intent');
      const intBtn = el('button', '', 'Check intent');
      const intOut = el('p', 'hint');
      intBtn.addEventListener('click', async () => {
        const res = await window.companiondesk.context_classifyIntent({ text: intIn.value });
        if (!res || !res.ok) {
          intOut.textContent = 'Intent check unavailable.';
          return;
        }
        if (res.mode === 'explicit_command') {
          intOut.textContent = 'Explicit command → tool: ' + (res.tool || 'unknown');
        } else if (res.mode === 'clarify') {
          intOut.textContent = 'Clarify: ' + (res.clarify || 'Could you specify what you would like me to do?');
        } else {
          intOut.textContent = 'Question: answered directly without running a tool.';
        }
      });
      const intRow = el('div', 'actions');
      intRow.appendChild(intIn);
      intRow.appendChild(intBtn);
      ctxCard.appendChild(intRow);
      ctxCard.appendChild(intOut);

      // Context-aware suggestion chips (max 3, with mandatory `why` & Dismiss)
      const sugBtn = el('button', 'primary', 'Refresh suggestions');
      const sugList = el('ul', 'plain');
      async function loadSuggestions() {
        clear(sugList);
        const res = await window.companiondesk.context_suggestions({ query: recIn.value || '', notifyOs: false });
        if (!res || !res.ok || !res.suggestions || res.suggestions.length === 0) {
          sugList.appendChild(el('li', 'hint', 'No new suggestions right now (filtered by anti-repetition guard).'));
          return;
        }
        for (const sg of res.suggestions.slice(0, 3)) {
          const row = el('li', 'row');
          row.appendChild(el('span', '', sg.label + ' — ' + sg.why));
          const dismissBtn = el('button', '', 'Dismiss');
          dismissBtn.addEventListener('click', async () => {
            await window.companiondesk.context_dismissSuggestion({ id: sg.id });
            row.remove();
            if (!sugList.firstChild) {
              sugList.appendChild(el('li', 'hint', 'All current suggestions dismissed.'));
            }
          });
          row.appendChild(dismissBtn);
          sugList.appendChild(row);
        }
      }
      sugBtn.addEventListener('click', loadSuggestions);
      const sugRow = el('div', 'actions');
      sugRow.appendChild(sugBtn);
      ctxCard.appendChild(sugRow);
      ctxCard.appendChild(sugList);

      root.appendChild(ctxCard);
      renderSnapshot();
    }
  }

  const boot = () => {
    const refreshBtn = document.getElementById('op-refresh');
    if (refreshBtn) refreshBtn.addEventListener('click', refresh);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  if (window.UI && typeof window.UI.onShow === 'function') window.UI.onShow('operator', refresh);

  window.UI = window.UI || {};
  window.UI.operator = { refresh };
})();
