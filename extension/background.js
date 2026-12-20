'use strict';

// CompanionDesk MV3 Browser Bridge (native messaging client).
// Receives allowlisted accessible-DOM commands from the local CompanionDesk host.
const HOST_NAME = 'com.companiondesk.bridge';
const ALLOWED_ACTIONS = new Set(['open_url', 'read_page', 'click', 'fill', 'fill_secret', 'screenshot']);

function connectHost() {
  const port = chrome.runtime.connectNative(HOST_NAME);
  port.onMessage.addListener(async (msg) => {
    if (!msg || !ALLOWED_ACTIONS.has(msg.action)) {
      port.postMessage({ id: msg && msg.id, ok: false, reason: 'action_not_allowed' });
      return;
    }
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (msg.action === 'open_url') {
        const created = await chrome.tabs.create({ url: msg.url });
        port.postMessage({ id: msg.id, ok: true, tabId: created.id });
        return;
      }
      if (!tab) {
        port.postMessage({ id: msg.id, ok: false, reason: 'no_active_tab' });
        return;
      }
      if (msg.action === 'read_page') {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({ title: document.title, url: location.href, text: (document.body && document.body.innerText || '').slice(0, 12000) }),
        });
        port.postMessage({ id: msg.id, ok: true, ...result });
        return;
      }
      port.postMessage({ id: msg.id, ok: false, reason: 'not_implemented_in_scaffold' });
    } catch (_) {
      port.postMessage({ id: msg.id, ok: false, reason: 'extension_error' });
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.connectNative) {
  connectHost();
}
