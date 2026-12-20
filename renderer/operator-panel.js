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
    ollCard.appendChild(el('h3', '', 'Local AI Profile (' + data.ollama.profile.label + ')'));
    ollCard.appendChild(el('p', 'hint',
      'State: ' + data.ollama.state +
      ' · Recommended chat: ' + data.ollama.profile.defaultChat +
      ' · JSON planner: ' + data.ollama.profile.jsonPlanner +
      ' · Vision: ' + data.ollama.profile.vision));
    if (data.ollama.profile.warning) {
      ollCard.appendChild(el('p', 'hint', data.ollama.profile.warning));
    }
    root.appendChild(ollCard);

    // 2. Desktop Control & Kill Switch (live macOS Swift helper)
    const deskCard = el('section', 'card');
    deskCard.appendChild(el('h3', '', 'macOS Desktop Control'));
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
    deskControls.appendChild(listBtn);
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
    shIn.placeholder = 'Paste sample text to test secret redaction';
    shIn.setAttribute('aria-label', 'Text to scan for secrets');
    const shBtn = el('button', '', 'Test redaction');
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
    const pairBtn = el('button', '', 'Pair Phone (QR Payload)');
    const briefBtn = el('button', '', 'Generate Morning Briefing');
    pairBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_syncPair({ deviceId: 'oneplus-12r', name: 'OnePlus 12R' });
      sOut.textContent = res && res.ok ? ('QR Payload ready: ' + res.qrPayload) : ('Sync error: ' + ((res && res.reason) || 'failed'));
    });
    briefBtn.addEventListener('click', async () => {
      const res = await window.companiondesk.operator_briefingNow({ emails: [], events: [], tasks: [], watchlists: [] });
      sOut.textContent = res && res.ok ? res.briefing.why : ('Skipped: ' + ((res && res.reason) || 'unavailable'));
    });
    const sRow = el('div', 'actions');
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
      intIn.placeholder = 'Test intent (e.g., "I have a meeting at 4")…';
      intIn.setAttribute('aria-label', 'Test intent phrase');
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

    // 12. Long-Term Memory & Personalisation
    if (typeof window.companiondesk.ltm_list === 'function') {
      const ltmCard = el('section', 'card');
      ltmCard.appendChild(el('h3', '', 'Long-Term Memory & Personalisation'));
      const ltmStatus = el('p', 'hint', 'Auto-saves non-sensitive facts with undo history; removes duplicates after saving.');
      const ltmIn = el('input', '');
      ltmIn.type = 'text';
      ltmIn.placeholder = 'e.g. "I prefer dark mode and concise answers"';
      ltmIn.setAttribute('aria-label', 'Memory or sentence to save');
      const ltmSaveBtn = el('button', 'primary', 'Save memory');
      const ltmAutoBtn = el('button', '', 'Auto-extract');
      const ltmDedupeBtn = el('button', '', 'Deduplicate');
      const ltmUndoBtn = el('button', '', 'Undo last');
      let lastUndoId = null;
      const ltmList = el('ul', 'plain');

      async function renderLtm() {
        const res = await window.companiondesk.ltm_list();
        clear(ltmList);
        if (!res || !res.ok || !Array.isArray(res.memories) || res.memories.length === 0) {
          ltmList.appendChild(el('li', 'hint', 'No long-term memories saved yet.'));
          return;
        }
        for (const m of res.memories) {
          const row = el('li', 'row');
          const label = '[' + m.section + '] ' + m.text + (m.sensitive ? ' (session-only)' : '');
          row.appendChild(el('span', '', label));
          const editBtn = el('button', '', 'Edit');
          editBtn.addEventListener('click', async () => {
            const next = window.prompt('Edit memory:', m.text);
            if (next === null || !next.trim()) return;
            const er = await window.companiondesk.ltm_edit({ id: m.id, text: next.trim() });
            if (er && er.ok) {
              lastUndoId = er.undoId || null;
              ltmStatus.textContent = 'Memory updated. Click "Undo last" to revert.';
              await renderLtm();
            }
          });
          const delBtn = el('button', '', 'Delete');
          delBtn.addEventListener('click', async () => {
            const dr = await window.companiondesk.ltm_delete({ id: m.id });
            if (dr && dr.ok) {
              lastUndoId = dr.undoId || null;
              ltmStatus.textContent = 'Memory deleted. Click "Undo last" to restore.';
              await renderLtm();
            }
          });
          row.appendChild(editBtn);
          row.appendChild(delBtn);
          ltmList.appendChild(row);
        }
      }

      ltmSaveBtn.addEventListener('click', async () => {
        const text = ltmIn.value.trim();
        if (!text) return;
        const res = await window.companiondesk.ltm_save({ text, autoExtract: false });
        if (res && res.ok) {
          ltmIn.value = '';
          lastUndoId = res.undoId || null;
          const dupNote = res.dedupe && res.dedupe.removedCount > 0
            ? ' · Removed ' + res.dedupe.removedCount + ' duplicate(s).'
            : '';
          ltmStatus.textContent = (res.persisted ? 'Saved.' : 'Saved for this session only (sensitive).') + dupNote;
          await renderLtm();
        }
      });

      ltmAutoBtn.addEventListener('click', async () => {
        const text = ltmIn.value.trim();
        if (!text) return;
        const res = await window.companiondesk.ltm_save({ text, autoExtract: true });
        if (res && res.ok) {
          ltmIn.value = '';
          const dupNote = res.dedupe && res.dedupe.removedCount > 0
            ? ' · Removed ' + res.dedupe.removedCount + ' duplicate(s).'
            : '';
          if (res.saved && res.saved.length > 0) lastUndoId = res.saved[res.saved.length - 1].undoId || null;
          ltmStatus.textContent = 'Auto-saved ' + (res.savedCount || 0) + ' fact(s)' + dupNote;
          await renderLtm();
        }
      });

      ltmDedupeBtn.addEventListener('click', async () => {
        const res = await window.companiondesk.ltm_dedupe();
        if (res && res.ok) {
          ltmStatus.textContent = 'Dedupe complete: removed ' + (res.removedCount || 0) + ' duplicate(s).';
          await renderLtm();
        }
      });

      ltmUndoBtn.addEventListener('click', async () => {
        const res = await window.companiondesk.ltm_undo(lastUndoId ? { undoId: lastUndoId } : {});
        if (res && res.ok) {
          lastUndoId = null;
          ltmStatus.textContent = 'Undid last action (' + res.action + ').';
          await renderLtm();
        } else {
          ltmStatus.textContent = 'Nothing to undo.';
        }
      });

      const ltmRow1 = el('div', 'actions');
      ltmRow1.appendChild(ltmIn);
      ltmRow1.appendChild(ltmSaveBtn);
      ltmRow1.appendChild(ltmAutoBtn);
      const ltmRow2 = el('div', 'actions');
      ltmRow2.appendChild(ltmDedupeBtn);
      ltmRow2.appendChild(ltmUndoBtn);
      ltmCard.appendChild(ltmStatus);
      ltmCard.appendChild(ltmRow1);
      ltmCard.appendChild(ltmRow2);
      ltmCard.appendChild(ltmList);

      // Relevance search + compact "Memories used (N)" toggle pill (Decision 3)
      const qIn = el('input', '');
      qIn.type = 'text';
      qIn.placeholder = 'Search relevant memories…';
      qIn.setAttribute('aria-label', 'Search long-term memories');
      const qBtn = el('button', '', 'Search');
      const pillBtn = el('button', '', 'Memories used (0)');
      pillBtn.setAttribute('aria-expanded', 'false');
      const whyList = el('ul', 'plain');
      whyList.hidden = true;

      pillBtn.addEventListener('click', () => {
        const open = whyList.hidden;
        whyList.hidden = !open;
        pillBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });

      qBtn.addEventListener('click', async () => {
        const res = await window.companiondesk.ltm_search({ query: qIn.value, limit: 5 });
        clear(whyList);
        const hits = (res && res.ok && Array.isArray(res.results)) ? res.results : [];
        pillBtn.textContent = 'Memories used (' + hits.length + ')';
        if (hits.length === 0) {
          whyList.appendChild(el('li', 'hint', 'No matching memories for this query.'));
        } else {
          for (const h of hits) {
            whyList.appendChild(el('li', '', h.text + ' — ' + h.why + ' (score ' + h.score + ')'));
          }
        }
      });

      const qRow = el('div', 'actions');
      qRow.appendChild(qIn);
      qRow.appendChild(qBtn);
      qRow.appendChild(pillBtn);
      ltmCard.appendChild(qRow);
      ltmCard.appendChild(whyList);

      root.appendChild(ltmCard);
      renderLtm();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const refreshBtn = document.getElementById('op-refresh');
    if (refreshBtn) refreshBtn.addEventListener('click', refresh);
    const tabBtn = document.querySelector('#tabs button[data-view="operator"]');
    if (tabBtn) tabBtn.addEventListener('click', refresh);
  });

  window.UI = window.UI || {};
  window.UI.operator = { refresh };
})();
