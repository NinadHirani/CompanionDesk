'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function harness({ reduced = false, compact = false, enabled = true, withoutBundle = false } = {}) {
  const els = {};
  const make = () => ({
    dataset: {}, hidden: false, disabled: false, checked: true, events: {},
    addEventListener(name, f) { this.events[name] = f; },
    removeEventListener(name) { delete this.events[name]; },
    classList: { remove() {} },
  });
  for (const name of ['presence-visual', 'presence-stage', 'view-ask', 'presence-toggle', 'ai-status', 'ask-btn', 'presence-open', 'presence-open-status']) els[name] = make();
  let observed, changes, scripts = 0, mounted = 0, disposed = 0, tone, lose;
  const media = [make(), make()];
  media[0].matches = reduced; media[1].matches = compact;
  const bundle = { mount(_stage, _host, t, fail) {
    mounted++; tone = t; lose = fail;
    return { update(t) { tone = t; }, dispose() { disposed++; } };
  } };
  const win = { ...make(), CompanionPresence: withoutBundle ? undefined : bundle,
    companiondesk: { overlay_show: async () => ({ ok: true }) } };
  const doc = { ...make(), getElementById: id => els[id], createElement: () => ({}),
    head: { appendChild(script) { scripts++; assert.equal(script.src, 'vendor/companion-presence.js'); script.onerror(); } } };
  let stored;
  vm.runInNewContext(read('renderer/premium-presence.js'), {
    window: win, document: doc,
    matchMedia(q) { return q.includes('reduced-motion') ? media[0] : media[1]; },
    localStorage: { getItem: () => enabled ? 'on' : 'off', setItem: (_k, v) => { stored = v; } },
    MutationObserver: class { constructor(f) { changes = f; } observe() {} disconnect() {} },
    IntersectionObserver: class { constructor(f) { observed = f; } observe() {} disconnect() {} },
    queueMicrotask,
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {
    els, media, win, doc, changes: () => changes(), visible: on => observed([{ isIntersecting: on }]),
    status: () => ({ mounted, disposed, scripts, tone, stored }), fail: () => lose(), settle,
  };
}

test('visible 3D scene reacts only to actual presentation state and releases resources off-screen', async () => {
  const h = harness();
  assert.equal(h.status().mounted, 0);
  h.els['ai-status'].dataset.modelState = 'ready';
  h.visible(true); await h.settle();
  assert.equal(h.status().mounted, 1); assert.equal(h.status().tone, 'ready');
  h.els['ask-btn'].disabled = true; h.changes();
  assert.equal(h.status().tone, 'working');
  h.visible(false); assert.equal(h.status().disposed, 1);
  h.visible(true); await h.settle();
  assert.equal(h.status().mounted, 2);
  h.els['view-ask'].hidden = true; h.changes();
  assert.equal(h.status().disposed, 2);
});
test('reduced motion, compact view and user opt-out skip 3D entirely', async () => {
  for (const opts of [{ reduced:true }, { compact:true }, { enabled:false }]) {
    const h = harness(opts);
    h.visible(true); await h.settle();
    assert.equal(h.status().mounted, 0); assert.equal(h.status().scripts, 0);
  }
  const h = harness();
  h.visible(true); await h.settle();
  h.els['presence-toggle'].checked = false;
  h.els['presence-toggle'].events.change();
  assert.equal(h.status().disposed, 1); assert.equal(h.status().stored, 'off');
});
test('missing bundle or WebGL loss fails closed to the HTML mark, without retry loops', async () => {
  const h = harness({ withoutBundle:true });
  h.visible(true); await h.settle(); h.changes(); await h.settle();
  assert.equal(h.status().scripts, 1); assert.equal(h.status().mounted, 0);
  const good = harness();
  good.visible(true); await good.settle();
  good.fail(); await good.settle();
  assert.equal(good.status().disposed, 1);
  good.changes(); await good.settle();
  assert.equal(good.status().mounted, 1);
});
test('quick overlay action calls the existing bridge only and surfaces failure', async () => {
  const h = harness();
  await h.els['presence-open'].events.click();
  assert.equal(h.els['presence-open-status'].hidden, true);
  h.win.companiondesk.overlay_show = async () => ({ ok: false });
  await h.els['presence-open'].events.click();
  assert.equal(h.els['presence-open-status'].hidden, false);
  assert.equal(h.els['presence-open'].disabled, false);
});
test('desktop build uses the pinned open-source library; web remains static and CSP unchanged', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.match(pkg.devDependencies['@react-three/fiber'], /^9\./);
  assert.match(pkg.devDependencies.react, /^19\./);
  assert.equal(lock.packages['node_modules/@react-three/fiber'].version, pkg.devDependencies['@react-three/fiber']);
  assert.equal(pkg.build.beforePack, 'scripts/build-presence.js');
  assert.match(read('ui/companion-presence.jsx'), /from '@react-three\/fiber'/);
  assert.match(read('ui/companion-presence.jsx'), /frameloop="demand"/);
  const desktop = read('renderer/index.html');
  const web = read('web/index.html');
  assert.match(desktop, /connect-src 'none'/);
  assert.doesNotMatch(desktop, /'unsafe-inline'|'unsafe-eval'/);
  assert.match(desktop, /premium-presence\.js/);
  assert.doesNotMatch(web, /premium-presence\.js|companion-presence\.js/);
  assert.match(web, /presence-fallback/);
  assert.match(read('scripts/build-web.sh'), /cp build\/icon\.png web\/vendor\/companion-icon\.png/);
});
