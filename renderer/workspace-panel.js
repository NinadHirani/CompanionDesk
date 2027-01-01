'use strict';
// Workspace panel (Gate 3 slice, approved by Ninad on 26 Nov 2026): the
// Workspace surface over the workspace-views catalog. The panel renders
// the view picker, fetches each wired view's owning rows through the
// companiondesk bridge, shapes them with the pure shaper
// (CompanionWorkspaceViews), and renders them as textContent-only lines.
// The connector settings section (Gate 2 follow-on, same approval) lists
// the catalog with cost and limits visible BEFORE activation; connecting,
// disconnecting, revoking and readmitting happen only from an explicit
// click, and every refusal is surfaced verbatim. No auto-connect: nothing
// activates on load. Missing bridge, missing shaper or a failing fetch
// degrades to an honest status line, never a crash and never an invented
// row. Unwired views say so instead of guessing. This module does not
// touch any closed file.
(function () {
  const METHODS = [
    'workspace_rows',
    'workspace_connectors',
    'workspace_connector_connect',
    'workspace_connector_disconnect',
    'workspace_connector_readmit',
    'workspace_connector_revoke',
  ];

  function api(preferred) {
    let a = preferred;
    if (a === undefined) a = typeof window !== 'undefined' ? window.companiondesk : null;
    if (!a || typeof a !== 'object') return null;
    // Electron maps only the colon in e.g. workspace:connectorConnect.
    // Normalize the older panel spellings without mutating the frozen preload.
    a = {
      ...a,
      workspace_connector_connect: a.workspace_connectorConnect || a.workspace_connector_connect,
      workspace_connector_disconnect: a.workspace_connectorDisconnect || a.workspace_connector_disconnect,
      workspace_connector_revoke: a.workspace_connectorRevoke || a.workspace_connector_revoke,
      workspace_connector_readmit: a.workspace_connectorReadmit || a.workspace_connector_readmit,
      memoryPaused: a.memory_paused || a.memoryPaused,
      memoryPause: a.memory_pause || a.memoryPause,
      memoryClear: a.memory_clear || a.memoryClear,
      memoryEdit: a.memory_edit || a.memoryEdit,
    };
    for (const m of METHODS) {
      if (typeof a[m] !== 'function') return null;
    }
    return a;
  }

  // Current IPC replies include the view with the records. Older web
  // bridges returned a bare array. Never display another view's data.
  async function readRows(a, name) {
    const reply = await a.workspace_rows(name);
    if (Array.isArray(reply)) return reply;
    if (reply?.ok === true && reply.view === name && Array.isArray(reply.rows)) return reply.rows;
    throw new Error('Workspace records unavailable');
  }

  function shaper() {
    return (typeof window !== 'undefined' && window.CompanionWorkspaceViews) || null;
  }

  function el(tag) {
    return document.createElement(tag);
  }

  function line(text) {
    const d = el('div');
    d.textContent = text;
    return d;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  let statusEl = null;

  let lastIndexQuery = '';

  function say(text) {
    if (statusEl) statusEl.textContent = text;
  }

  // Index view search (lane 67ag): one input + button over the ranked
  // index IPC. Optional bridge method: a build without the channel degrades
  // to an honest status line, never a crash. Results render textContent-only
  // through the shaper; Enter submits; empty input is refused with a status.
  function buildIndexSearch(a, v) {
    const box = el('div');
    box.className = 'ws-index-search';
    const input = el('input');
    input.id = 'ws-index-search';
    input.type = 'search';
    input.setAttribute('aria-label', 'Search indexed memory');
    input.value = lastIndexQuery;
    const out = el('div');
    out.id = 'ws-index-results';
    let searchGeneration = 0;
    input.addEventListener('input', () => { searchGeneration++; clear(out); });
    async function run() {
      const q = input.value.trim();
      if (!q) { say('workspace: enter a search term first'); return; }
      if (!a || typeof a.workspace_indexSearch !== 'function') { say('workspace: index search is not available in this build'); return; }
      const generation = ++searchGeneration;
      lastIndexQuery = q;
      clear(out);
      say('workspace: searching…');
      try {
        const res = await a.workspace_indexSearch({ query: q });
        if (generation !== searchGeneration || out.isConnected === false) return;
        const s = v && typeof v.shapeIndexResults === 'function' ? v.shapeIndexResults(res) : null;
        clear(out);
        if (!s || !s.ok) { say('workspace: index search refused (' + ((res && res.reason) || 'unknown') + ')'); return; }
        out.appendChild(line(s.header));
        if (!s.lines.length) out.appendChild(line('no matches in the indexed memory'));
        for (const l of s.lines) out.appendChild(line(l));
        if (s.hidden > 0) out.appendChild(line('and ' + s.hidden + ' more matches not shown'));
        say('workspace: index search done');
      } catch (e) { if (generation === searchGeneration && out.isConnected !== false) say('workspace: unavailable right now'); }
    }
    input.addEventListener('keydown', (e) => { if (e && e.key === 'Enter') { e.preventDefault(); run(); } });
    box.appendChild(input);
    box.appendChild(button('search', 'search the ranked index of your memory', run));
    box.appendChild(out);
    return box;
  }

  function passwordField(placeholder) {
    const i = el('input');
    i.type = 'password';
    i.setAttribute('placeholder', placeholder);
    i.setAttribute('aria-label', placeholder);
    i.setAttribute('autocomplete', 'off');
    return i;
  }

  function button(label, ariaLabel, onClick) {
    const b = el('button');
    b.type = 'button';
    b.textContent = label;
    if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
    if (!onClick) return b;
    b.addEventListener('click', () => {
      if (b.disabled) return;
      b.disabled = true;
      Promise.resolve()
        .then(onClick)
        .catch(() => say('workspace: unavailable right now'))
        .then(() => { b.disabled = false; });
    });
    return b;
  }

  function mount(opts) {
    const sel = document.getElementById('ws-view');
    const refreshBtn = document.getElementById('ws-refresh');
    statusEl = document.getElementById('ws-status');
    const rowsEl = document.getElementById('ws-rows');
    const connEl = document.getElementById('ws-connectors');
    if (!sel || !refreshBtn || !statusEl || !rowsEl || !connEl) return null;
    // Every status, refusal and confirmation line renders through say() into
    // this region; the element itself lives in index.html, so the panel owns
    // declaring it live for screen readers (same pattern as the memory and
    // schedules panels).
    statusEl.setAttribute('aria-live', 'polite');
    const explicitApi = opts && opts.api !== undefined ? opts.api : undefined;
    const v = shaper();

    const catalog = v && typeof v.catalog === 'function' ? v.catalog() : null;
    if (!Array.isArray(catalog) || catalog.length === 0) {
      say('workspace: unavailable right now');
      return { refresh: () => {} };
    }
    clear(sel);
    for (const entry of catalog) {
      const o = el('option');
      o.value = entry.name;
      o.textContent = entry.label;
      sel.appendChild(o);
    }
    const wanted = opts && opts.initialView ? opts.initialView : catalog[0].name;
    sel.value = catalog.some((c) => c.name === wanted) ? wanted : catalog[0].name;

    let busy = false;

    const connFilter = { q: '', cat: 'all' };
    async function renderConnectors(a) {
      clear(connEl);
      let list;
      try {
        list = await a.workspace_connectors();
      } catch {
        connEl.appendChild(line('workspace: connector catalog unavailable'));
        return;
      }
      if (!Array.isArray(list) || list.length === 0) {
        connEl.appendChild(line('workspace: no connectors in the catalog'));
        return;
      }
      const connectedCount = list.filter((e) => e && e.state === 'connected').length;
      const title = el('h2');
      title.textContent = 'Connectors';
      connEl.appendChild(title);
      connEl.appendChild(line(list.length + ' listed · ' + connectedCount + ' connected. You choose which services to connect.'));
      // Gate 2 AI-access connector flow (27 Nov 2026): the AI's connect
      // requests render here. Approving is an explicit user click and it
      // runs the SAME connect gate as the user's own pick; dismissing just
      // resolves the request. The optional methods degrade gracefully: a
      // bridge without them still renders the catalog.
      const canRequests = typeof a.workspace_connectorRequests === 'function' && typeof a.workspace_connectorRequestResolve === 'function';
      if (canRequests) {
        let reqs;
        try {
          reqs = await a.workspace_connectorRequests();
        } catch {
          reqs = [];
        }
        const open = (Array.isArray(reqs) ? reqs : []).filter((r) => r && (r.status === 'pending' || r.status === 'approved'));
        if (open.length) {
          connEl.appendChild(line('AI connect requests: ' + open.length + ' open; approving is your explicit click and it runs the same connect gate as your own pick'));
          for (const r of open) {
            const entry = list.find((e) => e && e.id === r.connectorId);
            const name = (entry && entry.name) || r.connectorId;
            connEl.appendChild(line('AI request for ' + name + ' - ' + (r.reason || '') + ' - status: ' + r.status));
            if (r.status === 'pending') {
              connEl.appendChild(button('Approve request for ' + name, 'Approve request for ' + name, async () => {
                const res = await a.workspace_connectorRequestResolve(r.id, 'approved');
                if (res && res.ok) {
                  const scopes = ((entry && Array.isArray(entry.scopes) ? entry.scopes : []) || []).map((s) => s.name);
                  const cr = await a.workspace_connector_connect(r.connectorId, scopes);
                  say(cr && cr.ok ? 'workspace: connector connected (AI request approved)' : 'workspace: connect refused: ' + ((cr && cr.reason) || 'unknown'));
                } else {
                  say('workspace: approval refused: ' + ((res && res.reason) || 'unknown'));
                }
                await renderConnectors(a);
              }));
              connEl.appendChild(button('Dismiss request for ' + name, 'Dismiss request for ' + name, async () => {
                const res = await a.workspace_connectorRequestResolve(r.id, 'dismissed');
                say(res && res.ok ? 'workspace: request dismissed' : 'workspace: dismiss refused: ' + ((res && res.reason) || 'unknown'));
                await renderConnectors(a);
              }));
            }
          }
        }
      }
      // Catalog search + category filter (27 Nov 2026 marketplace slice):
      // purely client-side. Filters hide rows; they never change a
      // connector's state and they never activate anything.

      const searchInput = el('input');
      searchInput.type = 'search';
      searchInput.value = connFilter.q;
      searchInput.setAttribute('placeholder', 'Search connectors…');
      searchInput.setAttribute('aria-label', 'search connectors');
      connEl.appendChild(searchInput);
      const catSel = el('select');
      catSel.setAttribute('aria-label', 'filter connectors by category');
      const allOpt = el('option');
      allOpt.value = 'all';
      allOpt.textContent = 'All categories';
      catSel.appendChild(allOpt);
      for (const c of Array.from(new Set(list.map((x) => x && x.category).filter(Boolean))).sort()) {
        const o = el('option');
        o.value = c;
        o.textContent = c;
        catSel.appendChild(o);
      }
      if (!list.some(e => e && e.category === connFilter.cat)) connFilter.cat = 'all';
      catSel.value = connFilter.cat;
      connEl.appendChild(catSel);
      const matches = line('');
      matches.className = 'catalog-match';
      matches.setAttribute('role','status');
      connEl.appendChild(matches);
      const rowWrappers = [];
      function applyConnFilter() {
        const q = connFilter.q.trim().toLowerCase();
        let count = 0;
        for (const w of rowWrappers) {
          w.rowEl.hidden = Boolean((q && w.hay.indexOf(q) === -1) || (connFilter.cat !== 'all' && w.category !== connFilter.cat));
          if (!w.rowEl.hidden) count++;
        }
        matches.textContent = count === 0 ? 'No matches. Try another name or category.' :
          (count === rowWrappers.length ? '' : count + ' of ' + rowWrappers.length + ' connectors');
      }
      // Local-only filter: debounce expensive DOM updates, not explicit
      // sensitive-memory searches or any connector activation.
      let filterTimer = null;
      const updateFilter = () => {
        clearTimeout(filterTimer);
        connFilter.q = searchInput.value;
        filterTimer = setTimeout(() => {
          if (searchInput.isConnected !== false) applyConnFilter();
        }, 150);
      };
      searchInput.addEventListener('input', (e) => { if (!e || !e.isComposing) updateFilter(); });
      searchInput.addEventListener('compositionend', updateFilter);
      catSel.addEventListener('change', () => {
        clearTimeout(filterTimer);
        connFilter.q = searchInput.value;
        connFilter.cat = catSel.value;
        applyConnFilter();
      });
      for (const e of list) {
        if (!e || typeof e !== 'object') continue;
        const rowEl = el('details');
        rowEl.className = 'connector';
        const summary = el('summary');
        const name = e.name || e.id;
        const mark = el('span');
        mark.className = 'monogram';
        mark.textContent = name.slice(0,1).toUpperCase();
        mark.setAttribute('aria-hidden','true');
        const label = el('span');
        label.textContent = name;
        const category = el('small');
        category.textContent = (e.category || '').replaceAll('_', ' ');
        const badge = el('span');
        badge.className = e.state === 'connected' ? 'linked' : 'link-state';
        badge.textContent = e.state || 'discovered';
        for (const field of [mark,label,category,badge]) summary.appendChild(field);
        rowEl.appendChild(summary);
        connEl.appendChild(rowEl);
        rowWrappers.push({ rowEl, category: e.category, hay: ((e.name || '') + ' ' + (e.id || '') + ' ' + (e.category || '')).toLowerCase() });
        rowEl.appendChild(line((e.name || e.id) + ' - ' + (e.state || 'discovered') + ' - ' + (e.costNote || '') + ' - ' + (e.limits || '')));
        if (Array.isArray(e.scopes) && e.scopes.length) {
          rowEl.appendChild(line('scopes: ' + e.scopes.map((s) => s.name + ' (' + s.class + ')').join(', ')));
        }
        // Custom connectors (27 Nov 2026 marketplace slice): the honest
        // readiness label travels with every custom row. No custom
        // connector ever claims a working integration.
        if (e.custom) {
          rowEl.appendChild(line('custom connector: ' + (e.readinessNote || 'integration not implemented in this build')));
        } else if (e.readinessNote) {
          // Honest labels travel with every row the same way they do for
          // customs. Implemented-adapter entries (27 Nov 2026 batch) carry
          // their own 'adapter implemented: ...' note and say what setup
          // is still the user's; definition-only entries keep the
          // not-implemented label until a real adapter exists.
          if (e.readinessNote.indexOf('adapter implemented:') === 0) {
            rowEl.appendChild(line(e.readinessNote));
          } else {
            rowEl.appendChild(line('integration not implemented: ' + e.readinessNote));
          }
        }
        // OAuth token state (batch 2): a LABEL only. The credential never
        // leaves the main process; expiry is refreshed automatically at
        // the next action, and the row just says where things stand.
        if (e.tokenState === 'expired') rowEl.appendChild(line('token expired: the next action refreshes it automatically'));
        else if (e.tokenState === 'expiring') rowEl.appendChild(line('token expiring soon: the next action refreshes it automatically'));
        else if (e.tokenState === 'unreadable') rowEl.appendChild(line('stored credential unreadable: disconnect and reconnect to fix this'));
        const state = e.state || 'discovered';
        const scopeNames = (Array.isArray(e.scopes) ? e.scopes : []).map((s) => s.name);
        if (state === 'discovered') {
          // Gate 2 credential step: a connect needs a stored credential.
          // Without one, this row shows a password field; the typed value
          // goes straight to main's OS credential vault and is never
          // rendered, logged or kept here. A row that already has one
          // connects with the plain button, no repeated prompt.
          if (e.hasCredential !== true) {
            const credInput = passwordField('credential for ' + (e.name || e.id));
            rowEl.appendChild(credInput);
            rowEl.appendChild(button('Connect ' + e.name, 'Connect ' + e.name, async () => {
              const secret = credInput.value;
              credInput.value = '';
              if (!secret) {
                say('workspace: enter a credential for ' + (e.name || e.id) + ' to connect');
                return;
              }
              const sr = typeof a.workspace_connectorCredentialSet === 'function'
                ? await a.workspace_connectorCredentialSet(e.id, secret)
                : null;
              if (sr && sr.ok !== true) {
                say('workspace: credential not saved: ' + ((sr && sr.reason) || 'unknown'));
                return;
              }
              const r = await a.workspace_connector_connect(e.id, scopeNames);
              say(r && r.ok ? 'workspace: connect requested for ' + e.name : 'workspace: connect refused: ' + ((r && r.reason) || 'unknown'));
              await renderConnectors(a);
            }));
          } else {
            rowEl.appendChild(button('Connect ' + e.name, 'Connect ' + e.name, async () => {
              const r = await a.workspace_connector_connect(e.id, scopeNames);
              say(r && r.ok ? 'workspace: connect requested for ' + e.name : 'workspace: connect refused: ' + ((r && r.reason) || 'unknown'));
              await renderConnectors(a);
            }));
          }
        } else if (state === 'connected') {
          rowEl.appendChild(button('Disconnect ' + e.name, 'Disconnect ' + e.name, async () => {
            const r = await a.workspace_connector_disconnect(e.id);
            say(r && r.ok ? 'workspace: connector disconnected' : 'workspace: disconnect refused: ' + ((r && r.reason) || 'unknown'));
            await renderConnectors(a);
          }));
          rowEl.appendChild(button('Revoke ' + e.name, 'Revoke ' + e.name, async () => {
            const r = await a.workspace_connector_revoke(e.id);
            say(r && r.ok ? 'workspace: connector revoked' : 'workspace: revoke refused: ' + ((r && r.reason) || 'unknown'));
            await renderConnectors(a);
          }));
          // In-place key update (28 Nov 2026): a connected connector's
          // stored credential can be replaced without disconnecting. Two
          // explicit clicks: the first reveals the field and calls
          // nothing, the second saves the new key straight into main's OS
          // credential vault. The secret is never rendered, logged or
          // kept here, and a refusal surfaces verbatim.
          if (e.hasCredential === true && typeof a.workspace_connectorCredentialSet === 'function') {
            const updWrap = el('div');
            const updInput = passwordField('new credential for ' + (e.name || e.id));
            updWrap.appendChild(updInput);
            updWrap.appendChild(button('Save key for ' + e.name, 'Save new credential for ' + (e.name || e.id), async () => {
              const secret = updInput.value;
              updInput.value = '';
              if (!secret) { say('workspace: enter the new credential for ' + (e.name || e.id) + ' first'); return; }
              let sr = null;
              try { sr = await a.workspace_connectorCredentialSet(e.id, secret); } catch (err) { sr = null; }
              updWrap.hidden = true;
              say(sr && sr.ok ? 'workspace: credential updated for ' + (e.name || e.id) : 'workspace: credential not saved: ' + ((sr && sr.reason) || 'unavailable'));
              await renderConnectors(a);
            }));
            updWrap.hidden = true;
            rowEl.appendChild(button('Update key for ' + e.name, 'Update the stored credential for ' + (e.name || e.id), () => {
              updWrap.hidden = !updWrap.hidden;
              if (!updWrap.hidden) say('workspace: enter the new credential, then Save key');
            }));
            rowEl.appendChild(updWrap);
          }
          // Authorize/re-lock controls (interview Q4, 29 Nov 2026): a
          // connected connector with a stored credential carries a grant
          // picker (a session grant held until re-lock, or a bounded
          // trusted period) and an immediate re-lock button. Refusals
          // surface verbatim; a build without the channels renders
          // neither control, and the secret itself never reaches here.
          if (e.hasCredential === true && typeof a.workspace_connectorCredentialAuthorize === 'function') {
            const authWrap = el('div');
            authWrap.className = 'ws-cred-auth';
            const DURATIONS = { '15m': 900000, '1h': 3600000, '1d': 86400000, '7d': 604800000, '30d': 2592000000 };
            const grantSel = el('select');
            grantSel.setAttribute('aria-label', 'authorization period for ' + (e.name || e.id));
            const GRANTS = [['session', 'Session: until I re-lock'], ['1h', 'Trusted for 1 hour'], ['1d', 'Trusted for 1 day'], ['7d', 'Trusted for 7 days'], ['30d', 'Trusted for 30 days']];
            for (const grantPair of GRANTS) {
              const opt = el('option');
              opt.setAttribute('value', grantPair[0]);
              opt.textContent = grantPair[1];
              grantSel.appendChild(opt);
            }
            grantSel.value = GRANTS[0][0];
            authWrap.appendChild(grantSel);
            authWrap.appendChild(button('Authorize ' + e.name, 'Authorize credential use for ' + (e.name || e.id), async () => {
              const gv = grantSel.value;
              const spec = gv === 'session' ? { kind: 'session' } : { kind: 'period', durationMs: DURATIONS[gv] };
              let r = null;
              try { r = await a.workspace_connectorCredentialAuthorize(e.id, spec); } catch (err) { r = null; }
              say(r && r.ok
                ? 'workspace: credential authorized for ' + (e.name || e.id) + (gv === 'session' ? ': session grant, re-locks only when you ask' : ': trusted period, expires automatically')
                : 'workspace: authorize refused: ' + ((r && r.reason) || 'unavailable'));
            }));
            if (typeof a.workspace_connectorCredentialRelock === 'function') {
              authWrap.appendChild(button('Re-lock ' + e.name, 'Re-lock the credential for ' + (e.name || e.id), async () => {
                let r = null;
                try { r = await a.workspace_connectorCredentialRelock(e.id); } catch (err) { r = null; }
                say(r && r.ok
                  ? 'workspace: credential re-locked for ' + (e.name || e.id) + ' (actions need a new authorization)'
                  : 'workspace: re-lock refused: ' + ((r && r.reason) || 'unavailable'));
              }));
            }
            rowEl.appendChild(authWrap);
          }
          // Batch 2 action surfaces (27 Nov 2026): every action the
          // implemented adapter exposes, run ONLY from an explicit click.
          // Read-only actions with no required parameters run with one
          // click; anything with parameters or a send/write kind opens a
          // small form, and sends/writes need a second explicit Confirm
          // click (main mints the single-use per-action approval from it).
          // Every refusal surfaces verbatim; results show a bounded
          // preview, never a raw dump, and the credential never appears.
          if (Array.isArray(e.actions) && e.actions.length) {
            const resultLine = line('');
            resultLine.hidden = true;
            const showResult = (text) => { resultLine.textContent = text; resultLine.hidden = false; };
            const runAction = async (act, params) => {
              if (typeof a.workspace_connectorAction !== 'function') { showResult('workspace: action runner unavailable in this build'); return; }
              const r = await a.workspace_connectorAction(e.id, act.id, params, { userInitiated: true, confirmWrite: act.kind !== 'read_only' });
              if (r && r.ok) {
                let preview = '';
                try { preview = JSON.stringify(r.data); } catch (err) { preview = ''; }
                if (preview.length > 300) preview = preview.slice(0, 300) + '...';
                showResult('action ok (status ' + r.status + '): ' + preview);
              } else if (r && r.reason === 'reauth_required') {
                showResult('action refused: reauth_required - the saved sign-in could not be refreshed, so the connector was disconnected; connect again to re-authenticate');
              } else {
                showResult('action refused: ' + ((r && r.reason) || 'unknown'));
              }
            };
            for (const act of e.actions) {
              if (!act || typeof act.id !== 'string') continue;
              const required = Array.isArray(act.params) ? act.params.filter((p) => p && p.required) : [];
              const needsForm = act.kind !== 'read_only' || required.length > 0;
              if (!needsForm) {
                rowEl.appendChild(button('Run: ' + act.label, act.kind + ' (' + act.scope + ') on ' + (e.name || e.id), async () => {
                  await runAction(act, {});
                }));
                continue;
              }
              const formEl = el('div');
              formEl.hidden = true;
              const inputs = [];
              for (const p of required) {
                const inp = el('input');
                inp.setAttribute('placeholder', p.name);
                inp.setAttribute('aria-label', act.id + ' ' + p.name);
                formEl.appendChild(inp);
                inputs.push(inp);
              }
              const goLabel = act.kind === 'read_only' ? 'Run' : 'Confirm run';
              formEl.appendChild(button(goLabel, goLabel + ' ' + act.label + ' (' + act.scope + ')', async () => {
                const params = {};
                for (let i = 0; i < required.length; i++) params[required[i].name] = inputs[i].value;
                await runAction(act, params);
              }));
              formEl.appendChild(button('Cancel', 'Cancel ' + act.label, () => { formEl.hidden = true; }));
              if (act.kind !== 'read_only') {
                formEl.appendChild(line('this ' + act.kind + ' action runs with your explicit per-action approval (scope ' + act.scope + ')'));
              }
              rowEl.appendChild(button('Run: ' + act.label, act.kind + ' (' + act.scope + ') on ' + (e.name || e.id), () => { formEl.hidden = !formEl.hidden; }));
              rowEl.appendChild(formEl);
            }
            rowEl.appendChild(resultLine);
          }
        } else {
          rowEl.appendChild(button('Readmit ' + e.name, 'Readmit ' + e.name, async () => {
            const r = await a.workspace_connector_readmit(e.id);
            say(r && r.ok ? 'workspace: connector readmitted' : 'workspace: readmit refused: ' + ((r && r.reason) || 'unknown'));
            await renderConnectors(a);
          }));
        }
        if (e.custom && state !== 'connected') {
          rowEl.appendChild(button('Remove ' + (e.name || e.id), 'Remove custom connector ' + (e.name || e.id), async () => {
            if (typeof a.workspace_connectorCustomRemove !== 'function') { say('workspace: custom connectors unavailable in this build'); return; }
            const r = await a.workspace_connectorCustomRemove(e.id);
            say(r && r.ok ? 'workspace: custom connector removed' : 'workspace: remove refused: ' + ((r && r.reason) || 'unknown'));
            await renderConnectors(a);
          }));
        }
      }
      applyConnFilter();
      // Custom connector form (27 Nov 2026 marketplace slice): add a
      // connector for an app/website that is not in the built-in catalog.
      // Every field is explicit, the policy core validates and refuses
      // anything unsafe, and every refusal surfaces verbatim. Scopes use
      // the exact "name:class" form so a permission class is never guessed.
      connEl.appendChild(line('add a custom connector: the definition (and, for key/token types, the credential) is stored, but no integration actions are implemented for custom connectors in this build'));
      const fName = el('input');
      fName.setAttribute('placeholder', 'name, e.g. My Service');
      fName.setAttribute('aria-label', 'custom connector name');
      connEl.appendChild(fName);
      const fCat = el('input');
      fCat.setAttribute('placeholder', 'category (optional)');
      fCat.setAttribute('aria-label', 'custom connector category');
      connEl.appendChild(fCat);
      const fAuth = el('select');
      fAuth.setAttribute('aria-label', 'custom connector auth type');
      for (const t of ['api_key', 'access_token', 'oauth2', 'webhook', 'website']) {
        const o = el('option');
        o.value = t;
        o.textContent = t;
        fAuth.appendChild(o);
      }
      connEl.appendChild(fAuth);
      const fUrl = el('input');
      fUrl.setAttribute('placeholder', 'https:// URL (required for oauth2/webhook/website; http only for localhost)');
      fUrl.setAttribute('aria-label', 'custom connector URL');
      connEl.appendChild(fUrl);
      const fScopes = el('input');
      fScopes.setAttribute('placeholder', 'scopes as name:class, e.g. events.read:read_only, events.write:write');
      fScopes.setAttribute('aria-label', 'custom connector scopes');
      connEl.appendChild(fScopes);
      connEl.appendChild(button('Add custom connector', 'Add custom connector', async () => {
        if (typeof a.workspace_connectorCustomAdd !== 'function') { say('workspace: custom connectors unavailable in this build'); return; }
        const name = fName.value.trim();
        if (!name) { say('workspace: name your custom connector first'); return; }
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (!slug) { say('workspace: name your custom connector first'); return; }
        const id = /^[a-z]/.test(slug) ? slug : 'c-' + slug;
        const scopeList = fScopes.value.split(',').map((s) => s.trim()).filter(Boolean);
        const r = await a.workspace_connectorCustomAdd({ id: id, name: name, category: fCat.value.trim() || undefined, authType: fAuth.value, url: fUrl.value.trim() || undefined, scopes: scopeList });
        if (r && r.ok) {
          say('workspace: custom connector added (definition only; no integration actions are implemented in this build)');
          fName.value = '';
          fCat.value = '';
          fUrl.value = '';
          fScopes.value = '';
        } else {
          say('workspace: custom connector refused: ' + ((r && r.reason) || 'unknown'));
        }
        await renderConnectors(a);
      }));
      // Agent file output root (28 Nov 2026): the config surface for the
      // file-write gate's folder. Text-only rendering, explicit buttons,
      // honest degradation when the bridge lacks the channel. The model
      // can never set this: only this panel, on an explicit click.
      let foState = null;
      try { foState = await a.workspace_fileOutputRoot(); } catch (e) { foState = { ok: false, reason: 'unavailable' }; }
      const foStatus = el('div');
      foStatus.textContent = !foState || !foState.ok
        ? 'agent file output root: unavailable right now'
        : (foState.configured ? 'agent file output root: ' + foState.root : 'agent file output root: not configured (agent file writes are refused)');
      connEl.appendChild(foStatus);
      const foInput = el('input');
      foInput.setAttribute('aria-label', 'file output root folder path');
      const foSet = button('set root', 'set the agent file output root folder', null);
      const foClear = button('clear root', 'clear the agent file output root folder', null);
      foSet.addEventListener('click', async () => {
        if (foSet.disabled) return;
        const val = foInput.value;
        if (!val || !val.trim()) { say('file output root: enter a folder path first'); return; }
        foSet.disabled = true; foClear.disabled = true;
        try {
          const r = await a.workspace_fileOutputRootSet({ root: val });
          if (r && r.ok) { foInput.value = ''; say('file output root set: ' + (r.root || '(cleared)')); }
          else { say('file output root refused: ' + ((r && r.reason) || 'unknown')); }
        } catch (e) { say('file output root: unavailable right now'); }
        foSet.disabled = false; foClear.disabled = false;
        await renderConnectors(a);
      });
      foClear.addEventListener('click', async () => {
        if (foClear.disabled) return;
        foSet.disabled = true; foClear.disabled = true;
        try {
          const r = await a.workspace_fileOutputRootSet({ root: '' });
          if (r && r.ok) { foInput.value = ''; say('file output root set: (cleared)'); }
          else { say('file output root refused: ' + ((r && r.reason) || 'unknown')); }
        } catch (e) { say('file output root: unavailable right now'); }
        foSet.disabled = false; foClear.disabled = false;
        await renderConnectors(a);
      });
      connEl.appendChild(foInput);
      connEl.appendChild(foSet);
      connEl.appendChild(foClear);
    }

    // Lane 67ak (interview Q2): the memory dashboard's pause/clear
    // controls, rendered only on the memory view. Optional bridge
    // methods, so a build without the channels degrades to an honest
    // line; the pause toggle sends the exact spec and announces the
    // outcome; clear is a two-step confirm because it cannot be undone.
    // No memory content is touched here: booleans, counts and status
    // lines only.
    async function buildMemoryControls(a, rerender) {
      const wrap = el('div');
      wrap.className = 'ws-mem-controls';
      if (typeof a.memoryPaused !== 'function') {
        wrap.appendChild(line('memory capture controls are not available in this build'));
        return wrap;
      }
      let st = null;
      try { st = await a.memoryPaused(); } catch (err) { st = null; }
      if (!st || st.ok !== true) {
        wrap.appendChild(line('memory capture state unreadable: capture is on'));
        return wrap;
      }
      wrap.appendChild(line(st.paused ? 'memory capture paused' + (st.reason ? ': ' + st.reason : '') : 'memory capture on'));
      if (typeof a.memoryPause === 'function') {
        wrap.appendChild(button(st.paused ? 'Resume memory' : 'Pause memory', st.paused ? 'Resume memory capture' : 'Pause automatic memory capture', async () => {
          const want = !st.paused;
          let r = null;
          try { r = await a.memoryPause({ paused: want, reason: null }); } catch (err) { r = null; }
          // Re-render first, then announce: the refresh's own status line
          // would otherwise overwrite the outcome a moment later.
          await rerender();
          say(r && r.ok ? (r.paused ? 'workspace: memory capture paused' : 'workspace: memory capture resumed') : 'workspace: pause refused: ' + ((r && r.reason) || 'unknown'));
        }));
      }
      if (typeof a.memoryClear === 'function') {
        let armed = false;
        wrap.appendChild(button('Clear memory', 'Clear every remembered bullet', async () => {
          if (!armed) {
            armed = true;
            say('workspace: click Clear memory again to remove every bullet; this cannot be undone');
            return;
          }
          let r = null;
          try { r = await a.memoryClear(); } catch (err) { r = null; }
          await rerender();
          say(r && r.ok ? 'workspace: memory cleared, ' + r.removed + ' bullets removed' : 'workspace: clear refused: ' + ((r && r.reason) || 'unknown'));
        }));
      }
      // Lane 67al (interview Q2): the per-bullet edit form. Rows without a
      // sensitivity flag are still offered; the session refuses sensitive
      // entries and the refusal surfaces verbatim. Cancel never sends.
      if (typeof a.memoryEdit === 'function') {
        let rows = null;
        try { rows = await readRows(a, 'memory'); } catch (err) { rows = null; }
        const known = Array.isArray(rows);
        const editable = known ? rows.filter((r) => r && typeof r.id === 'string' && !r.sensitive) : [];
        const sensitiveCount = known ? rows.filter((r) => r && typeof r.id === 'string' && r.sensitive).length : 0;
        if (!known) {
          wrap.appendChild(line('memory editing is not available right now'));
        } else if (!editable.length) {
          wrap.appendChild(line(sensitiveCount ? sensitiveCount + ' sensitive entries are not editable by design' : 'no bullets to edit yet'));
        } else {
          const sel = el('select');
          sel.setAttribute('aria-label', 'Choose the memory entry to edit');
          for (const r of editable) {
            const opt = el('option');
            opt.value = r.id;
            opt.textContent = (r.section ? r.section + ': ' : '') + String(r.text || '').slice(0, 60);
            sel.appendChild(opt);
          }
          const ta = el('textarea');
          ta.setAttribute('aria-label', 'Edited memory text');
          ta.setAttribute('maxlength', '200');
          ta.value = String(editable[0].text || '');
          sel.addEventListener('change', () => {
            const pick = editable.find((r) => r.id === sel.value);
            ta.value = pick ? String(pick.text || '') : '';
          });
          wrap.appendChild(sel);
          wrap.appendChild(ta);
          wrap.appendChild(button('Save edit', 'Save memory edit', async () => {
            let r = null;
            try { r = await a.memoryEdit({ id: sel.value, text: ta.value }); } catch (err) { r = null; }
            await rerender();
            say(r && r.ok ? 'workspace: memory updated' : 'workspace: edit refused: ' + ((r && r.error) || 'unknown'));
          }));
          wrap.appendChild(button('Cancel', 'Cancel memory edit', () => {
            ta.value = String(editable[0].text || '');
          }));
          if (sensitiveCount) wrap.appendChild(line(sensitiveCount + ' sensitive entries are not editable by design'));
        }
      }
      return wrap;
    }

    async function refresh() {
      if (busy) return;
      const a = api(explicitApi);
      if (!a || !v) {
        say('workspace: unavailable right now');
        clear(rowsEl);
        return;
      }
      busy = true;
      try {
        const name = sel.value;
        const entry = catalog.find((c) => c.name === name);
        clear(rowsEl);
        if (!entry || !entry.wired) {
          say('workspace: ' + (entry ? entry.label : name) + ' is not wired yet in this build');
          await renderConnectors(a);
          return;
        }
        let rows;
        try {
          rows = await readRows(a, name);
        } catch {
          say('workspace: unavailable right now');
          await renderConnectors(a);
          return;
        }
        const sh = v.shape(name, rows);
        if (!sh || !sh.ok) {
          say('workspace: rows refused (' + ((sh && sh.reason) || 'unknown') + ')');
          await renderConnectors(a);
          return;
        }
        for (const l of sh.lines) rowsEl.appendChild(line(l));
        if (sh.total === 0) {
          const empty = line('Nothing here yet. Records appear only after you take an action in the app.');
          empty.className = 'empty';
          rowsEl.appendChild(empty);
        }
        say('Showing ' + sh.shown + ' of ' + sh.total + (sh.skipped ? ', ' + sh.skipped + ' skipped' : ''));
        if (name === 'index') rowsEl.appendChild(buildIndexSearch(a, v));
        if (name === 'memory') rowsEl.appendChild(await buildMemoryControls(a, refresh));
        await renderConnectors(a);
      } catch {
        say('workspace: unavailable right now');
      } finally {
        busy = false;
      }
    }

    sel.addEventListener('change', refresh);
    refreshBtn.addEventListener('click', refresh);

    refresh();
    return { refresh };
  }

  if (typeof window !== 'undefined') {
    window.CompanionWorkspacePanel = { mount };
  }

  if (typeof document !== 'undefined') {
    const boot = () => {
      if (document.getElementById('ws-view')) mount({});
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})();
