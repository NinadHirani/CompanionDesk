'use strict';

// Accessibility pin (28 Nov 2026): every input the workspace panel builds
// carries an aria-label (search, category filter, custom-connector form,
// action forms) except the credential password field, which had only a
// placeholder. A password field without an accessible name is announced
// as an unlabelled field, and it is the one input that takes a secret.
// The accessible name must come from the same string as its placeholder,
// so the label can never drift from what the row asks for.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'workspace-panel.js'), 'utf8');

test('the credential password input carries an accessible name', () => {
  const start = src.indexOf('function passwordField');
  assert.ok(start !== -1, 'passwordField helper not found');
  const end = src.indexOf('\n  }\n', start);
  assert.ok(end > start, 'passwordField body not delimited');
  const body = src.slice(start, end);
  assert.match(body, /setAttribute\('aria-label'/, 'passwordField must set an aria-label');
  assert.match(body, /aria-label', placeholder/, 'the aria-label must reuse the placeholder text');
});

// Lane 67as (29 Nov 2026): the panel writes every status, refusal and
// confirmation line into #ws-status through say(), but never marked that
// region live, so a screen reader announced none of it (the memory and
// schedules panels already mark theirs). The element lives in index.html,
// which is closed; the panel owns the region it renders into, so it
// declares the live attribute itself at mount, on every path that renders.

function stubElement(tag) {
  const el = { tagName: tag, children: [], attrs: {}, handlers: {}, textContent: '', id: '', value: '', disabled: false };
  el.appendChild = function (child) { el.children.push(child); };
  el.setAttribute = function (k, v) { el.attrs[k] = String(v); };
  el.addEventListener = function (name, fn) { (el.handlers[name] = el.handlers[name] || []).push(fn); };
  return el;
}

function installStatusDom() {
  const byId = new Map();
  for (const id of ['ws-view', 'ws-refresh', 'ws-status', 'ws-rows', 'ws-connectors']) {
    const e = stubElement(id === 'ws-view' ? 'select' : 'div');
    e.id = id;
    byId.set(id, e);
  }
  const doc = {
    readyState: 'loading',
    body: stubElement('body'),
    createElement(tag) { return stubElement(tag); },
    getElementById(id) { return byId.get(id) || null; },
    addEventListener() {},
  };
  global.document = doc;
  global.window = { document: doc };
  return byId;
}

test('the workspace status region is announced to screen readers', () => {
  const byId = installStatusDom();
  try {
    const modPath = require.resolve('../renderer/workspace-panel.js');
    delete require.cache[modPath];
    require('../renderer/workspace-panel.js');
    const P = global.window.CompanionWorkspacePanel;
    assert.ok(P, 'panel exposes CompanionWorkspacePanel');
    P.mount({});
    const status = byId.get('ws-status');
    assert.ok(status, 'status element present');
    assert.equal(status.attrs['aria-live'], 'polite', 'the region say() renders into must be a polite live region');
  } finally {
    delete global.document;
    delete global.window;
  }
});
