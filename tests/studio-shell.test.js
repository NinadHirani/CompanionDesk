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
