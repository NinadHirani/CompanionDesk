'use strict';

// Shared helpers for every view. DOM is built with textContent only; nothing
// from the database or the model is ever parsed as HTML.
(function () {
  const api = window.companiondesk;

  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
  }

  const views = ['today', 'ask', 'grades', 'about', 'workspace', 'operator', 'onboarding'];
  const hooks = {};

  // View announcer (29 Nov 2026): every view switch was silent. A polite
  // live region is created once, on the first switch, and rewritten to
  // name the view now showing (the active tab's own label, which is the
  // human name on screen), so a screen reader announces the change the
  // way a sighted user sees the section swap. Matches the status-line
  // live-region pattern of the workspace/memory/schedules/agent panels.
  let announcer = null;
  function announce(name) {
    if (!document.body || typeof document.body.appendChild !== 'function') return;
    if (!announcer) {
      announcer = document.createElement('div');
      announcer.id = 'view-announcer';
      announcer.className = 'sr-only';
      announcer.setAttribute('aria-live', 'polite');
      document.body.appendChild(announcer);
    }
    let label = name.charAt(0).toUpperCase() + name.slice(1);
    for (const b of document.querySelectorAll('#tabs button')) {
      if (b.dataset && b.dataset.view === name && b.textContent) { label = b.textContent; break; }
    }
    announcer.textContent = `${label} view`;
  }

  let activeView = null;
  const pendingViews = new Set();
  function show(name) {
    activeView = name;
    for (const v of views) { const sec = document.getElementById(`view-${v}`); if (sec) sec.hidden = v !== name; }
    for (const b of document.querySelectorAll('#tabs button')) {
      b.classList.toggle('active', b.dataset.view === name);
      // The section tabs are buttons, not a tablist: the open section is
      // signalled with aria-current so screen readers announce it.
      if (b.dataset.view === name) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    document.getElementById('tabs').hidden = name === 'onboarding';
      // Focus strand: a switch can hide the section keyboard focus was in
  // (the onboarding handoff is the live path), and a hidden element
  // cannot hold focus. If the focused element was stranded inside a
  // hidden section, land it on the section now shown; otherwise never
  // steal focus (a click on a tab keeps its own focus). Hooks run after
  // and may move focus themselves.
  const shown = document.getElementById(`view-${name}`);
  const active = document.activeElement;
  if (shown && active) {
    let inHidden = false;
    for (const v of views) {
      if (v === name) continue;
      const sec = document.getElementById(`view-${v}`);
      if (sec && sec.hidden && sec.contains(active)) inHidden = true;
    }
    if (inHidden) {
      shown.setAttribute('tabindex', '-1');
      shown.focus();
    }
  }
  announce(name);
  if (shown && typeof shown.querySelectorAll === 'function') {
    for (const old of shown.querySelectorAll('.panel-load-failure')) old.remove();
  }
  const loading = window.UI && typeof window.UI.loadView === 'function' ? window.UI.loadView(name) : null;
  if (!loading) { if (hooks[name]) hooks[name](); return; }
  if (pendingViews.has(name)) return;
  pendingViews.add(name);
  const message = el('p', 'Loading this section…', 'hint');
  message.setAttribute('role', 'status');
  if (shown) shown.appendChild(message);
  loading.then(() => {
    pendingViews.delete(name);
    message.remove();
    if (activeView === name && hooks[name]) hooks[name]();
  }, () => {
    pendingViews.delete(name);
    if (activeView !== name) { message.remove(); return; }
    message.textContent = 'Could not load this section. Select the tab again to retry.';
    if (window.UI.toast) window.UI.toast('Could not load this section.', true);
    // The pending notice is removed when the tab is selected again.
    message.classList.add('panel-load-failure');
  });
  }

  window.UI = { api, el, plural, friendlyError: window.friendlyError, show, onShow: (name, fn) => { hooks[name] = fn; } };
})();
