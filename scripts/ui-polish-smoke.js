'use strict';

// Layout-only browser regression. It uses the exact checked-in shell markup
// and stylesheet, with scripts stripped from the inert synthetic fixture.
// No application data, bridge, cloud, native permissions or AI calls.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function fixture(shell) {
  let html = fs.readFileSync(path.join(root, shell), 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi, '');
  for (const name of ['styles.css', 'character.css']) {
    const stylesheet = fs.readFileSync(path.join(root, 'renderer', name), 'utf8');
    html = html.replace('<link rel="stylesheet" href="' + name + '" />', () => '<style>' + stylesheet + '</style>');
  }
  return html;
}

function checkLayout() {
  const errors = [];
  const check = (ok, message) => { if (!ok) errors.push(message); };
  const $ = (s) => document.querySelector(s);
  const long = 'Local_model_0123456789_'.repeat(16);
  const rect = (el) => el.getBoundingClientRect();
  const visible = (el) => el.getClientRects().length > 0 && !el.closest('[hidden]');
  const withinViewport = (el) => {
    const r = rect(el);
    return r.left >= -1 && r.right <= document.documentElement.clientWidth + 1;
  };
  const scan = (view) => {
    check(document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      view + ' document overflows horizontally: ' + document.documentElement.scrollWidth);
    for (const el of document.querySelectorAll('button, select, input, textarea, pre, .card, .cd-approval-card')) {
      if (visible(el)) check(withinViewport(el), view + ' overflow: ' + (el.id || el.className || el.tagName));
    }
  };
  if (document.body.classList.contains('overlay')) {
    $('#ov-answer').textContent = long;
    $('#ov-hint').textContent = 'Enter to ask. Esc to close.';
    scan('overlay');
    check(rect($('#ov-answer')).height >= 64, 'overlay answer collapsed');
    return errors;
  }
  $('#ai-status').textContent = 'Local AI unavailable: ' + long;
  $('#ai-status').className = 'status warn';
  $('#undo-bar').hidden = false;
  $('#undo-text').textContent = 'Marked done: ' + long;
  $('#due-list').innerHTML = '<li><div class="when"><b>Today</b><span>Monday</span></div><div class="what"><div class="title"></div></div><div class="actions"><button>Mark done</button><button>Edit</button><button>Remove</button></div></li>';
  $('#due-list .title').textContent = long;
  $('#ask-log').innerHTML = '<div class="qa"><p class="who">CompanionDesk</p><div class="answer"></div></div>';
  $('#ask-log .answer').textContent = long;
  $('#health-body').innerHTML = '<div class="health-row"><div class="health-head"><strong>Local AI</strong><span class="badge badge-needed">Needed</span></div><div class="cmd"><code></code><button>Copy</button></div></div>';
  $('#health-body code').textContent = long;
  $('#runtime-events').textContent = long;
  const tabs = [...document.querySelectorAll('#tabs button')];
  const nav = $('#tabs');
  const nameLabel = document.createElement('span');
  nameLabel.className = 'tab-label';
  nameLabel.textContent = 'CustomCompanionName01234567890123456789';
  const askTab = $('#tabs [data-view="ask"]');
  const icon = askTab.querySelector('svg');
  askTab.replaceChildren(...(icon ? [icon, nameLabel] : [nameLabel]));
  for (const view of document.querySelectorAll('main.view')) {
    for (const section of document.querySelectorAll('main.view')) section.hidden = section !== view;
    nav.hidden = view.id === 'view-onboarding';
    document.documentElement.scrollTop = 0;
    scan(view.id);
    if (!nav.hidden && innerWidth <= 820) {
      check(nav.scrollWidth <= nav.clientWidth + 1, 'navigation scrolls sideways');
      for (const b of tabs.filter(visible)) {
        check(rect(b).width >= 44 && rect(b).height >= 44, 'navigation target too small: ' + b.textContent);
        check(parseFloat(getComputedStyle(b).fontSize) >= 13, 'navigation text too small');
        check(b.scrollWidth <= b.clientWidth + 1, 'navigation label clipped: ' + b.textContent);
      }
      if (getComputedStyle(nav).position === 'fixed') {
        document.documentElement.scrollTop = document.documentElement.scrollHeight;
        check(rect(view).bottom <= rect(nav).top + 1, view.id + ' bottom content covered by navigation');
        const toast = document.createElement('div');
        toast.className = 'app-toast app-toast-error';
        toast.textContent = 'Error: Could not complete action.';
        document.body.append(toast);
        check(rect(toast).bottom <= rect(nav).top, 'toast overlaps navigation');
        toast.remove();
      }
    }
  }
  nav.hidden = false;
  // Keyboard focus is exercised by the Electron runner after this layout
  // scan. A hidden BrowserWindow without focus emulation cannot reliably
  // activate Chromium's :focus-visible heuristic with element.focus().
  // Representative long read-only approval payload and action labels.
  const dialog = document.createElement('div');
  dialog.className = 'cd-approval-overlay';
  dialog.innerHTML = '<div class="cd-approval-card"><div class="cd-approval-header"><span class="cd-tier-badge cd-tier-t3">T3 · Approval required</span><h2>Review local action</h2></div><pre class="cd-approval-payload"></pre><div class="cd-approval-actions"><button>Reject (Esc)</button><button class="cd-btn-approve">Approve once</button></div></div>';
  dialog.querySelector('pre').textContent = long;
  document.body.append(dialog);
  scan('approval');
  check(rect(dialog.firstElementChild).height <= innerHeight, 'approval dialog clipped vertically');
  check(dialog.querySelector('pre').scrollWidth <= dialog.querySelector('pre').clientWidth + 1, 'approval payload horizontal overflow');
  dialog.remove();
  return errors;
}

const cases = [
  ['renderer/index.html', 1280, 800],
  ['renderer/index.html', 900, 600],
  ['renderer/index.html', 601, 720],
  ['renderer/index.html', 320, 640],
  ['renderer/index.html', 390, 844],
  ['web/index.html', 320, 640],
  ['web/index.html', 390, 844],
  ['web/index.html', 667, 375],
  ['renderer/overlay.html', 320, 300],
  ['renderer/overlay.html', 640, 420],
];

module.exports = { fixture, checkLayout, cases };

// Electron loads its entrypoint through a bootstrap module, so do not depend
// on Node's require.main identity for starting the smoke.
if (process.versions.electron && process.type === 'browser') {
  const { app, BrowserWindow, nativeTheme } = require('electron');
  const os = require('node:os');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'companiondesk-ui-smoke-'));
  app.setPath('userData', profile);
  app.on('quit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* temporary OS profile */ } });
  const watchdog = setTimeout(() => { console.error('UI layout smoke timed out'); app.exit(1); }, 90_000);
  app.whenReady().then(async () => {
    const allFailures = [];
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      for (const [shell, width, height] of cases) {
        const win = new BrowserWindow({
          width, height, useContentSize: true, show: false,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
        });
        try {
          await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(fixture(shell)));
          const failures = await win.webContents.executeJavaScript('(' + checkLayout.toString() + ')()');
          // Emulate a focused page and dispatch a real Tab key to Chromium.
          // This exercises :focus-visible without a physical window manager.
          const cdp = win.webContents.debugger;
          cdp.attach('1.3');
          try {
            await cdp.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
            await win.webContents.executeJavaScript('document.activeElement.blur()');
            await cdp.sendCommand('Input.dispatchKeyEvent', {
              type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
            });
            await cdp.sendCommand('Input.dispatchKeyEvent', {
              type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
            });
            const focus = await win.webContents.executeJavaScript(
              '({ tag: document.activeElement.tagName, visible: document.activeElement.matches(":focus-visible"), outline: getComputedStyle(document.activeElement).outlineStyle })');
            if (focus.tag === 'BODY' || !focus.visible || focus.outline === 'none') {
              failures.push('keyboard focus ring missing: ' + JSON.stringify(focus));
            }
          } finally { cdp.detach(); }
          const label = theme + ' ' + shell + ' ' + width + 'x' + height;
          if (failures.length) {
            allFailures.push(label + ': ' + failures.join('; '));
            console.error('ui-polish-fail', allFailures[allFailures.length - 1]);
          } else console.log('ui-polish-ok', label);
        } finally { win.destroy(); }
      }
    }
    clearTimeout(watchdog);
    app.exit(allFailures.length ? 1 : 0);
  }).catch(err => { clearTimeout(watchdog); console.error(err); app.exit(1); });
  app.on('window-all-closed', () => {});
}
