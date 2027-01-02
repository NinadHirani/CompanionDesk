// Resolve the local preference before the first paint, also in the overlay.
(() => {
  const key = 'companiondesk.appearance';
  const media = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const valid = mode => ['light', 'dark'].includes(mode) ? mode : 'system';
  function apply(value) {
    const mode = valid(value);
    root.dataset.theme = mode;
    root.dataset.color = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
  }
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  apply(saved);
  media.addEventListener('change', () => apply(root.dataset.theme));
  window.addEventListener('storage', e => {
    if (e.key === key || e.key === null) apply(e.newValue);
  });
  document.addEventListener('click', e => {
    const mode = e.target.closest('button[data-theme-mode]')?.dataset.themeMode;
    if (!mode) return;
    apply(mode);
    try { localStorage.setItem(key, valid(mode)); } catch {}
  });
})();
