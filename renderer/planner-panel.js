'use strict';
// Command bar (operator core, G1.8 first slice). The user types what they
// want. The local model drafts a PLAN, which this panel only displays.
// Running it is a separate, explicit click; even then the real approval is
// a native dialog in the main process that this page cannot click.
//
// Security contract (pinned by tests):
//   - textContent only, never innerHTML.
//   - speaks exactly two channels: planner_propose and planner_requestRun.
//   - sends only { request } and { proposalId }. Steps, tools and arguments
//     never travel from this page to main.
//   - a missing or refused channel keeps the panel quiet.
(function () {
  const METHODS = ['planner_propose', 'planner_requestRun', 'planner_status'];
  const POLL_MS = 1000;
  const MAX_POLLS = 180;
  const STATE_TEXT = {
    running: 'Working\u2026',
    in_flight: 'Working\u2026',
    awaiting_approval: 'Waiting for your approval in the confirmation window.',
    paused_stop: 'Paused by the emergency stop.',
    completed: 'Finished.',
    aborted: 'The run stopped before finishing.',
  };
  const TERMINAL = ['completed', 'aborted', 'paused_stop'];

  function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

  function api() {
    const a = typeof window !== 'undefined' ? window.companiondesk : null;
    if (!a || typeof a !== 'object') return null;
    for (const m of METHODS) {
      if (typeof a[m] !== 'function') return null;
    }
    return a;
  }

  function say(code) {
    if (typeof window !== 'undefined' && typeof window.friendlyError === 'function') return window.friendlyError(code);
    return 'Something went wrong.';
  }

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function panelEl() {
    let panel = document.getElementById('planner-panel');
    if (!panel) {
      const host = document.getElementById('view-ask');
      if (!host) return null;
      panel = document.createElement('section');
      panel.id = 'planner-panel';
      panel.className = 'card planner-panel';
      panel.setAttribute('aria-label', 'Command bar');
      // Keep the planner inside the chat's own responsive layout and
      // hidden with its view. Appending directly to the grid body made
      // the command bar occupy an implicit row above the actual page.
      host.appendChild(panel);
    }
    return panel;
  }

  function init() {
    const a = api();
    if (!a) return;
    const panel = panelEl();
    if (!panel || panel.querySelector('#planner-request')) return;

    const heading = el('h2', 'Command bar');
    panel.appendChild(heading);

    const row = el('div', undefined, 'planner-controls');
    const input = document.createElement('input');
    input.id = 'planner-request';
    input.type = 'text';
    input.maxLength = 2000;
    input.placeholder = 'For example: what is on my calendar this week';
    input.setAttribute('aria-label', 'What should I do?');
    const planBtn = el('button', 'Draft a plan');
    planBtn.id = 'planner-plan';
    planBtn.type = 'button';
    row.appendChild(input);
    row.appendChild(planBtn);
    panel.appendChild(row);

    const status = el('p');
    status.id = 'planner-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    panel.appendChild(status);

    const card = el('div');
    card.id = 'planner-card';
    card.hidden = true;
    panel.appendChild(card);

    const output = el('div');
    output.id = 'planner-output';
    output.setAttribute('role', 'region');
    output.setAttribute('aria-label', 'Result');
    output.hidden = true;
    panel.appendChild(output);

    let busy = false;
    let currentId = null;
    let pollToken = 0;

    function clearOutput() {
      while (output.firstChild) output.removeChild(output.firstChild);
      output.hidden = true;
    }

    function renderOutput(st) {
      while (output.firstChild) output.removeChild(output.firstChild);
      const items = Array.isArray(st.output) ? st.output : [];
      if (items.length === 0) { output.hidden = true; return; }
      output.hidden = false;
      const h = el('h3', 'Result');
      h.tabIndex = -1;
      output.appendChild(h);
      for (const it of items) {
        const block = el('div');
        block.appendChild(el('strong', String(it.tool || '')));
        const pre = document.createElement('pre');
        pre.textContent = String(it.text || '');
        block.appendChild(pre);
        output.appendChild(block);
      }
    }

    // Follow a started run until it ends. Cancels itself when a newer run
    // or plan begins. Read-only: it only asks for status.
    async function follow(runId) {
      const token = ++pollToken;
      let failures = 0;
      for (let i = 0; i < MAX_POLLS; i++) {
        if (token !== pollToken) return;
        let reply = null;
        try { reply = await a.planner_status({ runId }); } catch (e) { reply = null; }
        if (token !== pollToken) return;
        if (!reply || reply.ok !== true || !reply.status) {
          failures += 1;
          if (failures >= 3) { status.textContent = say(reply && reply.reason ? reply.reason : 'status_failed'); return; }
        } else {
          failures = 0;
          const st = reply.status;
          status.textContent = STATE_TEXT[st.state] || 'Working\u2026';
          renderOutput(st);
          if (TERMINAL.indexOf(st.state) !== -1) {
            if (!output.hidden && output.firstChild && typeof output.firstChild.focus === 'function') output.firstChild.focus();
            return;
          }
        }
        await sleep(POLL_MS);
      }
      status.textContent = 'Still working. Check the activity panel for progress.';
    }

    function setBusy(b) {
      busy = b;
      planBtn.disabled = b;
      const run = document.getElementById('planner-run');
      if (run) run.disabled = b;
    }

    function clearCard() {
      while (card.firstChild) card.removeChild(card.firstChild);
      card.hidden = true;
      currentId = null;
    }

    function renderProposal(reply) {
      clearCard();
      const p = reply.proposal;
      card.hidden = false;
      const title = el('h3', p.kind === 'clarify' ? 'A question before I can plan' : 'Proposed plan');
      title.tabIndex = -1;
      card.appendChild(title);
      if (p.kind === 'clarify') {
        card.appendChild(el('p', String(p.clarify || '')));
        title.focus();
        return;
      }
      if (p.summary) card.appendChild(el('p', String(p.summary)));
      const list = document.createElement('ol');
      for (const s of p.steps) {
        const li = document.createElement('li');
        const gated = s.needsApproval === true;
        li.appendChild(el('strong', String(s.tool)));
        li.appendChild(el('span', gated ? '  asks for your approval before it acts' : '  read only'));
        if (s.why) li.appendChild(el('div', String(s.why), 'muted'));
        let argText = '';
        try { argText = JSON.stringify(s.args); } catch (e) { argText = ''; }
        if (argText && argText !== '{}') li.appendChild(el('code', argText.length > 240 ? argText.slice(0, 240) + '\u2026' : argText));
        list.appendChild(li);
      }
      card.appendChild(list);
      card.appendChild(el('p', 'This is only a draft. Nothing has run.', 'muted'));
      if (typeof reply.proposalId === 'string') {
        currentId = reply.proposalId;
        const run = el('button', 'Run this plan\u2026');
        run.id = 'planner-run';
        run.type = 'button';
        run.addEventListener('click', onRun);
        card.appendChild(run);
      }
      title.focus();
    }

    async function onPlan() {
      if (busy) return;
      const request = input.value.trim();
      if (!request) { status.textContent = say('request_empty'); input.focus(); return; }
      setBusy(true);
      pollToken += 1;
      clearOutput();
      clearCard();
      status.textContent = 'Drafting a plan with the local model\u2026';
      try {
        const reply = await a.planner_propose({ request });
        if (!reply || reply.ok !== true || !reply.proposal) {
          status.textContent = say(reply && reply.reason);
        } else {
          status.textContent = reply.proposal.kind === 'clarify' ? '' : 'Plan ready. Read it, then choose whether to run it.';
          renderProposal(reply);
        }
      } catch (e) {
        status.textContent = say('planner_unavailable');
      } finally {
        setBusy(false);
      }
    }

    async function onRun() {
      if (busy || !currentId) return;
      setBusy(true);
      status.textContent = 'Waiting for your answer in the confirmation window\u2026';
      try {
        const reply = await a.planner_requestRun({ proposalId: currentId });
        if (reply && reply.ok === true) {
          status.textContent = 'Started. Waiting for the result\u2026';
          clearCard();
          if (typeof reply.runId === 'string') follow(reply.runId);
        } else {
          status.textContent = say(reply && reply.reason);
          if (reply && reply.reason === 'proposal_unknown') clearCard();
        }
      } catch (e) {
        status.textContent = say('run_failed');
      } finally {
        setBusy(false);
      }
    }

    planBtn.addEventListener('click', onPlan);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); onPlan(); } });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})();
