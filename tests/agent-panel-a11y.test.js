'use strict';

// The agent status panel self-mounts a <section id="agent-status"> into
// every app load (agent-panel.js runs from index.html and appends the
// section to document.body when absent). A landmark section without an
// accessible name is invisible to screen-reader navigation, so the
// created section must carry an aria-label. Source-pin: the panel's
// security contract (textContent only, no new channels) is unchanged.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'agent-panel.js'), 'utf8');

test('the self-mounted agent status section carries an accessible name', () => {
  assert.match(src, /panel\.id = 'agent-status'/, 'the section creation not found');
  assert.match(
    src,
    /panel\.setAttribute\('aria-label',\s*'Agent status'\)/,
    'the created agent-status section must set an aria-label'
  );
});

test('the a11y change stays inside the panel contract: textContent only', () => {
  assert.doesNotMatch(src, /\.innerHTML/, 'the panel must keep rendering with textContent only');
});

// Lane 67at (29 Nov 2026): refresh() rewrites the panel, and the status
// line ("agent: unavailable" on refusal, the stopped/active-run summary
// otherwise) is the one line that changes meaning between refreshes, but
// nothing marked it live, so a screen reader never heard it (the
// workspace, memory and schedules panels already mark theirs). The fix
// renders the status line into a persistent aria-live="polite" element.

function stubElement(tag) {
  const el = { tagName: tag, children: [], attrs: {}, handlers: {}, textContent: '', id: '', value: '', disabled: false };
  el.appendChild = function (child) { el.children.push(child); };
  el.setAttribute = function (k, v) { el.attrs[k] = String(v); };
  el.addEventListener = function (name, fn) { (el.handlers[name] = el.handlers[name] || []).push(fn); };
  return el;
}

function deepChildren(el, out) {
  for (const c of el.children) { out.push(c); deepChildren(c, out); }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('the agent status line renders inside a polite live region', async () => {
  const created = [];
  const doc = {
    readyState: 'complete',
    body: stubElement('body'),
    createElement(tag) { const e = stubElement(tag); created.push(e); return e; },
    getElementById(id) { return id === 'view-operator' ? operator : null; },
    addEventListener() {},
  };
  const operator = stubElement('main');
  operator.id = 'view-operator';
  doc.body.appendChild(operator);
  const bridge = {};
  for (const m of ['status_get', 'runs_get', 'audit_read', 'providers_get', 'notifications_read', 'reminders_read']) {
    bridge[m] = () => Promise.resolve({ ok: false });
  }
  global.document = doc;
  global.window = { document: doc, companiondesk: bridge };
  try {
    const modPath = require.resolve('../renderer/agent-panel.js');
    delete require.cache[modPath];
    require('../renderer/agent-panel.js');
    for (let i = 0; i < 100 && !created.some((e) => e.id === 'agent-status'); i++) await sleep(5);
    const panel = created.find((e) => e.id === 'agent-status');
    assert.ok(panel, 'the panel section self-mounts on refusal');
    assert.ok(operator.children.includes(panel), 'agent status belongs to the Operator view');
    const lines = deepChildren(panel, []).filter((c) => c.textContent === 'agent: unavailable');
    assert.equal(lines.length, 1, 'the unavailable status line renders exactly once');
    assert.equal(lines[0].attrs['aria-live'], 'polite', 'the status line must be a polite live region');
  } finally {
    delete global.document;
    delete global.window;
  }
});

// Lane 67cm (29 Nov 2026): after a successful acknowledgement the button's
// visible text becomes "acknowledged <id>" and it is disabled, but its
// aria-label stayed "Acknowledge notification <id>", so the accessible
// name kept announcing an action the button can no longer perform and
// contradicted the visible state. The fix updates the accessible name
// with the state. The optimistic-disable contract is untouched: the
// disabled state still reflects only the RESPONSE.
test('the acknowledge button accessible name follows its acknowledged state', async () => {
  const created = [];
  const doc = {
    readyState: 'complete',
    body: stubElement('body'),
    createElement(tag) { const e = stubElement(tag); created.push(e); return e; },
    getElementById(id) { return id === 'view-operator' ? operator : null; },
    addEventListener() {},
  };
  const operator = stubElement('main');
  operator.id = 'view-operator';
  doc.body.appendChild(operator);
  const bridge = {};
  for (const m of ['status_get', 'runs_get', 'audit_read', 'providers_get', 'notifications_read', 'reminders_read']) {
    bridge[m] = (q) => {
      if (m === 'status_get') return Promise.resolve({ ok: true, data: {} });
      if (m === 'notifications_read') {
        return Promise.resolve({ ok: true, data: { notifications: [{ id: 'n-9', read: false }] } });
      }
      return Promise.resolve({ ok: true, data: {} });
    };
  }
  bridge.notifications_ack = ({ id }) => Promise.resolve({ ok: true, data: { acknowledged: true, id: id } });
  global.document = doc;
  global.window = { document: doc, companiondesk: bridge };
  try {
    const modPath = require.resolve('../renderer/agent-panel.js');
    delete require.cache[modPath];
    require('../renderer/agent-panel.js');
    for (let i = 0; i < 100 && !created.some((e) => e.tagName === 'button'); i++) await sleep(5);
    const buttons = deepChildren(doc.body, []).filter((c) => c.tagName === 'button');
    assert.equal(buttons.length, 1, 'one acknowledge button renders for the one unread record');
    const btn = buttons[0];
    assert.equal(btn.attrs['aria-label'], 'Acknowledge notification n-9', 'before the click the name announces the action');
    btn.handlers.click[0]();
    await sleep(10);
    assert.equal(btn.disabled, true, 'the disabled state reflects the response');
    assert.equal(btn.textContent, 'acknowledged n-9');
    assert.equal(btn.attrs['aria-label'], 'Notification n-9 acknowledged',
      'after the state change the accessible name must describe the state, not the stale action');
  } finally {
    delete global.document;
    delete global.window;
  }
});
