'use strict';

// Progressive enhancement only: the original HTML and CSS mark render
// immediately, and chat remains available without the optional WebGL bundle.
(function () {
  const host = document.getElementById('presence-visual');
  const stage = document.getElementById('presence-stage');
  const view = document.getElementById('view-ask');
  const toggle = document.getElementById('presence-toggle');
  const status = document.getElementById('ai-status');
  const ask = document.getElementById('ask-btn');
  if (!host || !stage || !view || !toggle || !status || !ask) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 640px)');
  const KEY = 'companiondesk.presentation.3d';
  const open = document.getElementById('presence-open');
  const openStatus = document.getElementById('presence-open-status');
  if (open && openStatus) open.addEventListener('click', async () => {
    open.disabled = true;
    openStatus.hidden = true;
    try {
      const result = await window.companiondesk.overlay_show();
      if (!result || !result.ok) throw new Error('overlay unavailable');
    } catch {
      openStatus.textContent = 'Could not open the quick overlay. Try again.';
      openStatus.hidden = false;
    } finally { open.disabled = false; }
  });
  let enabled = true, visible = false, failed = false, pending = null, scene = null, closed = false;
  try { enabled = localStorage.getItem(KEY) !== 'off'; } catch {}
  toggle.checked = enabled;
  function tone() { return ask.disabled ? 'working' : status.dataset.modelState || 'idle'; }
  function dispose() { if (scene) { scene.dispose(); scene = null; } host.classList.remove('presence-live'); }
  function fallback() {
    failed = true;
    // A React render failure can arrive while React is rendering; unmount
    // asynchronously rather than attempting to unmount inside its render.
    queueMicrotask(dispose);
  }
  function load() {
    if (window.CompanionPresence) return Promise.resolve(window.CompanionPresence);
    if (!pending) pending = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/companion-presence.js';
      script.onload = () => window.CompanionPresence ? resolve(window.CompanionPresence) : reject(new Error('bundle unavailable'));
      script.onerror = () => reject(new Error('bundle unavailable'));
      document.head.appendChild(script);
    });
    return pending;
  }
  function shouldRender() {
    return !host.dataset.cast && !closed && enabled && visible && !failed && !view.hidden && !document.hidden && !reduced.matches && !compact.matches;
  }
  function refresh() {
    host.dataset.tone = tone();
    if (!shouldRender()) { dispose(); return; }
    if (scene) { scene.update(tone()); return; }
    load().then(bundle => {
      if (shouldRender() && !scene) {
        try { scene = bundle.mount(stage, host, tone(), fallback); } catch { fallback(); }
      }
    }, fallback);
  }
  const changes = new MutationObserver(refresh);
  changes.observe(host, { attributes:true, attributeFilter:['data-cast'] });
  changes.observe(view, { attributes: true, attributeFilter: ['hidden'] });
  changes.observe(ask, { attributes: true, attributeFilter: ['disabled'] });
  changes.observe(status, { attributes: true, attributeFilter: ['data-model-state'] });
  const intersection = new IntersectionObserver(entries => {
    visible = entries.some(e => e.isIntersecting);
    refresh();
  }, { threshold: 0 });
  intersection.observe(host);
  toggle.addEventListener('change', () => {
    enabled = toggle.checked;
    try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch {}
    refresh();
  });
  for (const media of [reduced, compact]) media.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pagehide', () => {
    closed = true;
    changes.disconnect(); intersection.disconnect(); dispose();
    for (const media of [reduced, compact]) media.removeEventListener('change', refresh);
    document.removeEventListener('visibilitychange', refresh);
  }, { once: true });
  refresh();
})();
