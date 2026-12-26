'use strict';

// Regression tests for the About view bugs visible in the desktop screenshot:
//   1. memory_items() does not return proposals, which threw inside
//      renderProposals(undefined) and aborted refresh() before fillSettings()
//      and fillProviderStatus() could run (leaving wake threshold blank and
//      Provider status empty).
//   2. Saving with a blank wake threshold sent Number("") === 0 and failed with
//      a generic "Some of those settings were not valid." message.
//   3. Wake status joined a period-terminated friendlyError() with "; " and
//      appended another ".", producing "..".
//   4. app.js applyIdentity() replaced tab.textContent, wiping the Ask SVG icon.
//   5. dom.js views omitted "operator", making the Operator tab blank.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ABOUT = path.join(__dirname, '..', 'renderer', 'about.js');
const APP = path.join(__dirname, '..', 'renderer', 'app.js');
const DOM = path.join(__dirname, '..', 'renderer', 'dom.js');
const HTML = path.join(__dirname, '..', 'renderer', 'index.html');
const CSS = path.join(__dirname, '..', 'renderer', 'styles.css');

async function flush() {
  for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
}

const IDS = [
  'about-file', 'about-items', 'about-version', 'activity-clear', 'app-version',
  'cloud-key', 'cloud-remove', 'cloud-save', 'cloud-status', 'cloud-test',
  'doc-privacy', 'doc-terms', 'health-body', 'health-refresh', 'health-summary',
  'mem-controls', 'mem-pause-line', 'mem-pause-btn', 'mem-clear-btn',
  'mem-show-sensitive-row', 'mem-show-sensitive',
  'hw-note', 'mem-add', 'mem-msg', 'mem-section', 'mem-text', 'models-note',
  'ov-hotkey', 'ov-msg', 'ov-open', 'ov-save', 'patterns-text', 'provider-list',
  'provider-msg', 'provider-refresh', 's-aimodel', 's-assistant', 's-brevity',
  's-cloud', 's-hwprofile', 's-language', 's-learn', 's-proactive',
  's-proactive-deadline', 's-proactive-quiet', 's-proactive-rem', 's-quiet-end',
  's-quiet-start', 's-screen-consent', 's-screen-mode', 's-student', 's-suggest',
  's-tone', 's-user', 's-visionmodel', 's-voice', 's-voice-output', 's-wake',
  's-wake-threshold', 'screen-mode-note', 'settings-msg', 'settings-save',
  'view-about', 'wake-pause', 'wake-resume', 'wake-start', 'wake-status',
  'wake-stop', 'ask-proposals', 'about-proposals',
];

function makeEl(tag) {
  const e = {
    tag, children: [], handlers: {}, className: '', hidden: false,
    value: '', id: '', attrs: {}, options: null,
    style: {}, checked: false, disabled: false, parentElement: null,
    append(...kids) { this.children.push(...kids); },
    closest() { return { hidden: false, style: {} }; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    fire(type, ev = {}) { return Promise.all((this.handlers[type] || []).map((fn) => fn(ev))); },
    click() { return this.fire('click'); },
    focus() { global.document.activeElement = this; },
    replaceChildren(...kids) { this.children = kids; if (this.options) this.options = kids; },
    appendChild(c) { this.children.push(c); if (this.options) this.options.push(c); },
    classList: { toggle() {} },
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
  for (const id of IDS) {
    byId[id] = makeEl('div');
    byId[id].id = id;
  }
  byId['mem-section'].options = [];
  byId['view-about'].hidden = false;
  for (const id of ['s-screen-consent', 's-screen-mode', 'screen-mode-note']) {
    byId[id].parentElement = makeEl('div');
  }
  global.document = {
    activeElement: null,
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => makeEl(tag),
  };
  global.Option = function Option(text, value) { return { text, value }; };
  global.window = {
    friendlyError: (e) => {
      if (e === 'wake_engine_missing') return 'The wake listening runtime is not installed on this build yet.';
      return `FRIENDLY:${e}`;
    },
  };
  return byId;
}

async function loadAbout(overrides = {}) {
  const calls = [];
  const base = {
    ok: true,
    file: '/about-me.md',
    sections: ['Facts', 'Goals'],
    items: [],
    proposals: [],
    summary: '',
    samples: 0,
    learning: false,
    settings: {
      user_name: 'Ninad',
      assistant_name: 'CompanionDesk',
      student_module: 'auto',
      tone: 'direct',
      brevity: 'normal',
      language: 'English',
      learn_from_activity: true,
      suggest_memories: true,
      cloud_personal: false,
      ai_model_local: '',
      ai_model_vision: '',
      hardware_profile: 'auto',
      wake_enabled: true,
      wake_threshold: 0.5,
      screen_mode: 'session',
      screen_background_consent: false,
    },
    appVersion: '0.1.0',
    channel: 'stable',
    hotkey: 'Ctrl+Space',
    registered: true,
    privacy: 'p',
    terms: 't',
    version: '0.1.0',
    enabled: false,
    phrase: 'Hey CompanionDesk',
    modelReady: false,
    modelReason: 'wake_engine_missing',
    running: 'off',
    micOpen: false,
    ollama: { reachable: true },
    chat: { installed: true, model: 'llama3.2:latest' },
    vision: { model: 'llava', capability: 'unsuitable' },
    defaults: { chat: 'llama3.2:latest', vision: 'llava' },
    cloud: { state: 'off' },
    credentialStorage: { available: true },
  };
  const api = new Proxy({}, {
    get(_t, prop) {
      const name = String(prop);
      if (overrides[name]) return overrides[name];
      return async (payload) => { calls.push({ name, payload }); return { ...base }; };
    },
  });
  global.UI = {
    api,
    el: (tag, text, cls) => { const e = makeEl(tag); e._text = text == null ? '' : String(text); e.className = cls || ''; return e; },
    plural: (n, w) => (n === 1 ? w : `${w}s`),
    friendlyError: global.window.friendlyError,
    show: () => {},
    onShow: () => {},
    today: { refreshStatus: async () => {}, refresh: async () => {} },
  };
  delete require.cache[require.resolve(ABOUT)];
  require(ABOUT);
  await flush();
  return calls;
}

test('refresh fills wake threshold, proposals, and provider status even when memory_items omits proposals', async () => {
  const byId = buildDom();
  await loadAbout({
    // Real main-process itemsMemory() shape: NO proposals field.
    memory_items: async () => ({ ok: true, file: '/about-me.md', sections: ['Facts'], items: [{ id: '1', section: 'Facts', text: 'Likes coffee', persisted: true }] }),
    memory_list: async () => ({ ok: true, file: '/about-me.md', sections: ['Facts'], items: [], proposals: [{ id: 1, section: 'Facts', text: 'Prefers concise answers' }] }),
  });
  await UI.about.refresh();
  await flush();
  assert.equal(byId['s-wake-threshold'].value, '0.5', 'wake threshold is populated instead of blank');
  assert.equal(byId['s-wake'].checked, true, 'wake checkbox reflects stored setting');
  assert.equal(byId['s-screen-mode'].value, 'session', 'screen mode reflects stored setting');
  assert.ok(byId['provider-list'].children.length >= 4, 'provider status rows render');
  assert.equal(byId['about-proposals'].children.length, 1, 'pending proposal cards render from memory_list');
  assert.equal(byId['wake-status'].textContent, 'Wake listening is disabled; phrase "Hey CompanionDesk"; the wake listening runtime is not installed on this build yet.');
  assert.ok(!byId['wake-status'].textContent.includes('..'), 'no double period in wake status');
});

test('settings save omits blank wake_threshold instead of sending 0 and surfaces field details on refusal', async () => {
  const byId = buildDom();
  const savedPayloads = [];
  let saveResult = { ok: true, settings: { wake_threshold: 0.5, wake_enabled: true, screen_mode: 'session' } };
  await loadAbout({
    settings_save: async (payload) => { savedPayloads.push(payload); return saveResult; },
  });
  byId['s-wake'].checked = true;
  byId['s-wake-threshold'].value = '';
  byId['s-screen-mode'].value = 'session';
  await byId['settings-save'].click();
  await flush();
  assert.equal(Object.prototype.hasOwnProperty.call(savedPayloads[0], 'wake_threshold'), false, 'blank input does not send wake_threshold: 0');
  assert.equal(byId['settings-msg'].textContent, 'Saved.');
  assert.equal(byId['s-wake-threshold'].value, '0.5', 'stored threshold is restored after save');

  // Out-of-range value is sent and surfaces a field-specific message.
  byId['s-wake-threshold'].value = '0.05';
  saveResult = { ok: false, error: 'invalid_settings', details: ['invalid_value:wake_threshold'] };
  await byId['settings-save'].click();
  await flush();
  assert.equal(savedPayloads[1].wake_threshold, 0.05);
  assert.match(byId['settings-msg'].textContent, /Wake sensitivity threshold/i);
  assert.match(byId['settings-msg'].className, /error/);
});

test('applyIdentity preserves the Ask tab SVG icon', () => {
  const src = fs.readFileSync(APP, 'utf8');
  assert.ok(src.includes("tab.querySelector('svg')"), 'applyIdentity queries existing svg icon');
  assert.ok(src.includes('tab.replaceChildren(svg, text)'), 'svg icon is preserved alongside label');
  assert.ok(src.includes("el('span', label, 'tab-label')"), 'custom name has its own bounded visual box');
});

test('dom.js includes operator in views list', () => {
  const src = fs.readFileSync(DOM, 'utf8');
  assert.match(src, /views = \[[^\]]*'operator'[^\]]*\]/, 'operator view is registered in dom.js');
});

test('about view wake buttons use .actions and card sub-headings have top separation', () => {
  const html = fs.readFileSync(HTML, 'utf8');
  assert.match(html, /<div class="actions">\s*<button id="wake-start">/, 'wake buttons grouped in .actions');
  const css = fs.readFileSync(CSS, 'utf8');
  assert.match(css, /\.card h2:not\(:first-child\)/, 'card sub-headings have separation rule');
});
