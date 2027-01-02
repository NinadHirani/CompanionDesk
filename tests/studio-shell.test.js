'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

test('shared studio controls resolve in both shells, with no duplicate IDs', () => {
  const studio = read('ui/studio.js');
  const desktopOnly = new Set(['planner-panel', 'plan-toggle', 'planner-request']);
  for (const surface of ['renderer', 'web']) {
    const html = read(surface + '/index.html');
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const [, id] of studio.matchAll(/byId\('([^']+)'\)/g)) {
      if (!desktopOnly.has(id)) assert.ok(ids.includes(id), surface + ': ' + id);
    }
    assert.match(html, /font-src 'self'/);
    assert.ok(html.indexOf('vendor/studio.js') > html.indexOf('src="ask.js"'));
    assert.ok(html.indexOf('vendor/studio.js') < html.indexOf('src="boot.js"'));
    assert.equal(ids.includes('plan-toggle'), surface === 'renderer');
    assert.equal(ids.includes('presence-open'), surface === 'renderer');
  }
});

test('studio search and suggestions do not add external calls or executable content', () => {
  for (const file of ['ui/studio.js', 'ui/landscape.js']) {
    assert.doesNotMatch(read(file), /\.innerHTML|\.insertAdjacentHTML|\bfetch\(|XMLHttpRequest|window\.companiondesk\b/);
  }
  assert.match(read('ui/studio.js'), /prefers-reduced-motion: reduce/);
});

test('hardware recommendations use memory tiers without claiming a processor', () => {
  const {evaluateSetupRequirements} = require('../src/first-run-gate');
  for (const platform of ['linux','win32','darwin']) {
    const state = evaluateSetupRequirements({platform,totalRamBytes:8 * 1024 ** 3});
    assert.doesNotMatch(JSON.stringify(state), /Apple Silicon/);
    assert.equal(state.recommendedModel, 'llama3.2:latest');
  }
});

test('Pip blinks and waves within bounds and returns to a sleeping render loop', async () => {
  const {gesture} = await import('../ui/pip-motion.mjs');
  assert.equal(gesture(84,Infinity).eyes.toFixed(2), '0.08');
  assert.equal(gesture(168,Infinity).active, false);
  assert.ok(gesture(Infinity,400).arm > 1);
  for (let t = 0; t < 1400; t++) {
    const pose = gesture(t,t);
    assert.ok(pose.eyes > 0 && pose.eyes <= 1);
    assert.ok(pose.arm >= 0 && pose.arm < 1.87);
    assert.ok(pose.hop >= 0 && pose.hop < .09);
  }
  assert.deepEqual(gesture(Infinity,Infinity), {eyes:1, arm:0, hop:0, tilt:0, active:false});
});

test('appearance follows the OS unless overridden and syncs the overlay without storage access', () => {
  const vm = require('node:vm');
  for (const denied of [true,false]) {
    const events = {};
    const listen = (name,f) => { events[name]=f; };
    const dataset = {};
    let stored;
    const media = {matches:true, addEventListener:listen};
    const localStorage = {
      getItem() { if (denied) throw Error('disabled'); return 'unexpected'; },
      setItem(k,v) { if (denied) throw Error('disabled'); stored=[k,v]; }
    };
    vm.runInNewContext(read('renderer/theme.js'),{
      document:{documentElement:{dataset},addEventListener:listen},
      window:{addEventListener:listen},matchMedia:()=>media,localStorage
    });
    assert.deepEqual(dataset, {theme:'system',color:'dark'});
    events.click({target:{closest:()=>({dataset:{themeMode:'light'}})}});
    events.change();
    assert.equal(dataset.color,'light');
    if (!denied) assert.deepEqual(stored,['companiondesk.appearance','light']);
    events.storage({key:'unrelated',newValue:'dark'});
    assert.equal(dataset.color,'light');
    events.storage({key:'companiondesk.appearance',newValue:'dark'});
    assert.equal(dataset.color,'dark');
    media.matches=false;
    events.storage({key:null,newValue:null});
    assert.deepEqual(dataset,{theme:'system',color:'light'});
  }
});

test('appearance loads before styles in every shell, including the web build', () => {
  for (const file of ['renderer/index.html','web/index.html','renderer/overlay.html']) {
    assert.match(read(file), /<script src="theme.js"><\/script>\s*<link rel="stylesheet"/);
  }
  assert.match(read('scripts/build-web.sh'), /cp renderer\/theme.js/);
});
