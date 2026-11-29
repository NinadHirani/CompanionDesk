'use strict';

// Lane 67aw (29 Nov 2026): companion view switches announce themselves.
// renderer/dom.js show() hides every section, flips tab aria-current and
// recovers stranded focus, but the switch itself is silent: a screen
// reader user has no way to tell which view is now showing. Red-first
// behavioral test against the real dom.js behind a minimal DOM stub.

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const DOM = path.join(__dirname, '..', 'renderer', 'dom.js');

function makeEl(tag) {
  const e = {
    tag, children: [], handlers: {}, className: '',
    hidden: false, tabIndex: -1, value: '', id: '', attrs: {}, dataset: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    fire(type, ev = {}) { for (const fn of this.handlers[type] || []) fn(ev); },
    click() { this.fire('click'); },
    focus() { this._focused = true; global.document.activeElement = this; },
    replaceChildren(...kids) { this.children = kids; },
    appendChild(c) { this.children.push(c); },
    contains() { return false; },
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, f) { if (f === undefined ? !this._s.has(c) : f) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
  };
  Object.defineProperty(e, 'textContent', {
    get() { return this._text ?? ''; },
    set(v) { this._text = String(v); },
    configurable: true,
  });
  return e;
}

function buildDom() {
  const byId = {};
  for (const v of ['today', 'ask', 'grades', 'about', 'workspace', 'onboarding']) {
    byId['view-' + v] = makeEl('section');
    byId['view-' + v].id = 'view-' + v;
  }
  byId.tabs = makeEl('div');
  byId.tabs.id = 'tabs';
  const tabs = [];
  for (const v of ['today', 'ask', 'grades', 'about', 'workspace']) {
    const b = makeEl('button');
    b.dataset.view = v;
    b._text = v.charAt(0).toUpperCase() + v.slice(1);
    tabs.push(b);
  }
  const body = makeEl('body');
  global.document = {
    activeElement: null,
    body,
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => makeEl(tag),
    querySelectorAll: (sel) => (sel === '#tabs button' ? tabs : []),
  };
  return { byId, tabs, body };
}

function loadDom() {
  global.window = { companiondesk: { invoke: async () => ({ ok: true }) } };
  const p = require.resolve(DOM);
  delete require.cache[p];
  require(p);
}

test('red first: every view switch announces the view now showing, politely', () => {
  const { tabs } = buildDom();
  loadDom();
  global.window.UI.show('ask');
  const announcer = global.document.body.children.find((c) => c.id === 'view-announcer') || null;
  assert.ok(announcer, 'show() must mount a persistent view-announcer live region');
  assert.equal(announcer.getAttribute('aria-live'), 'polite', 'view changes must be announced politely');
  assert.match(announcer.textContent, /ask/i, 'the announcement must name the view now showing');
  // Second switch updates the same element in place (no duplicate regions).
  global.window.UI.show('workspace');
  const again = global.document.body.children.find((c) => c.id === 'view-announcer');
  assert.equal(again, announcer, 'the announcer is created once and reused');
  assert.match(again.textContent, /workspace/i);
  assert.equal(global.document.body.children.filter((c) => c.id === 'view-announcer').length, 1, 'no duplicate live regions');
  assert.equal(tabs.find((b) => b.dataset.view === 'workspace').getAttribute('aria-current'), 'true');
});
