'use strict';

// Lane 67av (29 Nov 2026): first-run onboarding a11y. The progress line
// ("Question 1 of 7...") and the message line (skips, friendly errors)
// are rewritten with textContent on every step, but neither announced to
// a screen reader. Red-first behavioral test against the real renderer
// behind the same DOM stub the workflow test uses: after a full start,
// both lines must carry a polite live region.

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', 'renderer', 'onboarding.js');

function makeEl(tag) {
  const e = {
    tag, children: [], handlers: {}, className: '',
    hidden: false, tabIndex: -1, value: '', id: '', attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    fire(type, ev = {}) { for (const fn of this.handlers[type] || []) fn(ev); },
    focus() { this._focused = true; global.document.activeElement = this; },
    replaceChildren(...kids) { this.children = kids; },
    appendChild(c) { this.children.push(c); },
    classList: { toggle() {} },
  };
  Object.defineProperty(e, 'textContent', {
    get() { return this._text ?? ''; },
    set(v) { this._text = String(v); },
    configurable: true,
  });
  return e;
}

const { QUESTIONS } = require('../src/onboarding');

test('red first: onboarding progress and message lines are polite live regions', async () => {
  const byId = {};
  for (const id of ['ob-prompt', 'ob-input', 'ob-progress', 'ob-msg', 'ob-next', 'ob-skip', 'ob-finish']) {
    byId[id] = makeEl('div');
    byId[id].id = id;
  }
  global.document = {
    activeElement: null,
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => makeEl(tag),
  };
  global.UI = {
    el: (tag, text, cls) => { const e = makeEl(tag); e._text = text == null ? '' : String(text); e.className = cls || ''; return e; },
    friendlyError: (e) => e,
    today: { refresh: async () => {} },
    show: (v) => { global.UI._shown = v; },
    api: {
      onboarding_get: async () => ({ ok: true, done: false, questions: QUESTIONS }),
      onboarding_answer: async () => ({ ok: true, skipped: true }),
      onboarding_complete: async () => ({ ok: true }),
    },
  };
  const rp = require.resolve(RENDERER);
  delete require.cache[rp];
  require(rp);
  const started = await global.UI.onboarding.start();
  assert.equal(started, true);
  assert.equal(byId['ob-progress'].getAttribute('aria-live'), 'polite',
    'the question progress line must announce itself');
  assert.equal(byId['ob-msg'].getAttribute('aria-live'), 'polite',
    'skip confirmations and friendly errors must announce themselves');
});
