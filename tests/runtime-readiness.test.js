'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Settings = require('../src/settings');
const { createRuntimeDiagnostics, createRecoveryMonitor, canRecoverOllama, stagingProfile } = require('../src/runtime-readiness');
const { createViewLoader } = require('../renderer/readiness-ui');

test('local flags are typed, default off, and cannot be inherited or invented', () => {
  for (const name of Object.keys(Settings.FEATURE_FLAGS)) {
    assert.equal(Settings.featureEnabled(Settings.DEFAULTS, name), false);
  }
  assert.equal(Settings.featureEnabled({ diagnostics_enabled: 'true' }, 'diagnostics'), false);
  assert.equal(Settings.featureEnabled(Object.create({ diagnostics_enabled: true }), 'diagnostics'), false);
  assert.equal(Settings.featureEnabled({ diagnostics_enabled: true }, 'constructor'), false);
  const patch = Settings.validatePatch({ diagnostics_enabled: true, ollama_auto_recover: true });
  assert.ok(patch.ok);
  assert.equal(Settings.featureEnabled(Settings.normalizeSettings(patch.clean), 'diagnostics'), true);
  assert.equal(Settings.featureEnabled(Settings.normalizeSettings(patch.clean), 'ollamaRecovery'), true);
  assert.equal(Settings.validatePatch({ diagnostics_enabled: 'true' }).ok, false);
});

test('opt-in diagnostics persist only fixed event kinds and components; clear and off remove them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-runtime-'));
  const file = path.join(dir, 'diagnostics.json');
  try {
    let tick = Date.parse('2026-12-25T00:00:00Z');
    const now = () => new Date(tick).toISOString();
    let d = createRuntimeDiagnostics({ file, now });
    assert.equal(d.record('crash', 'main'), false);
    assert.equal(fs.existsSync(file), false);
    assert.equal(d.setEnabled(true), true);
    assert.equal(d.record('error', 'secret@host.test'), false);
    assert.equal(d.record('secret', 'renderer'), false);
    assert.equal(d.record('error', 'renderer'), true);
    assert.equal(d.record('error', 'renderer'), false);
    tick += 1001;
    assert.equal(d.record('crash', 'main'), true);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /secret|stack|prompt/);
    d = createRuntimeDiagnostics({ file, enabled: true, now });
    assert.equal(d.read().events.length, 2);
    assert.deepEqual(d.read().events[1], { kind: 'crash', at: now(), detail: { component: 'main' } });
    assert.equal(d.clear().events.length, 0);
    d.record('error', 'storage');
    assert.ok(d.setEnabled(false));
    assert.equal(fs.existsSync(file), false);
    assert.equal(d.read().events.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('diagnostics discard arbitrary stored records and bound history', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-runtime-'));
  const file = path.join(dir, 'diagnostics.json');
  try {
    fs.writeFileSync(file, JSON.stringify([
      { kind: 'error', at: '2026-12-25T00:00:00.000Z', detail: { component: 'main', secret: 'must not leak' } },
      { kind: 'error', at: 'user-private', detail: { component: 'main' } },
      { kind: 'error', at: '2026-12-25T00:00:00.000Z', detail: { component: 'user-private' } },
    ]));
    let n = Date.parse('2026-12-25T00:00:01Z');
    const d = createRuntimeDiagnostics({ file, enabled: true, now: () => new Date(n += 1001).toISOString() });
    assert.equal(d.read().events.length, 1);
    assert.doesNotMatch(JSON.stringify(d.read()), /secret|private/);
    for (let i = 0; i < 110; i++) d.record('error', 'renderer');
    assert.equal(d.read().events.length, 100);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const flush = () => new Promise(resolve => setImmediate(resolve));
test('recovery is opt-in, verifies two failures, throttles launches, and waits for proof of health', async () => {
  let up = false, tries = 0, checks = 0, clock = 0;
  const m = createRecoveryMonitor({
    supported: () => true, probe: async () => { checks++; return up; },
    start: async () => { tries++; }, now: () => clock,
    intervalMs: 999999, cooldownMs: 300000,
  });
  try {
    await m.check();
    assert.equal(checks, 0);
    m.setEnabled(true);
    await flush();
    assert.equal(tries, 0);
    assert.equal(m.status().state, 'unavailable');
    await m.check();
    assert.equal(tries, 1);
    assert.equal(m.status().state, 'recovering');
    await m.check();
    assert.equal(tries, 1);
    assert.equal(m.status().state, 'cooldown');
    clock = 300000;
    await m.check();
    assert.equal(tries, 2);
    up = true;
    await m.check();
    assert.equal(m.status().state, 'healthy');
  } finally { m.stop(); }
});

test('disabling during an awaited probe prevents a launch; unsupported platforms never probe', async () => {
  let resolve, started = 0, checks = 0;
  const m = createRecoveryMonitor({
    supported: () => true, probe: () => { checks++; return new Promise(r => { resolve = r; }); },
    start: async () => { started++; }, intervalMs: 999999,
  });
  m.setEnabled(true);
  resolve(false);
  await flush();
  const pending = m.check();
  m.stop();
  resolve(false);
  await pending;
  assert.equal(started, 0);
  assert.equal(checks, 2);
  const blocked = createRecoveryMonitor({ supported: () => false, probe: async () => { checks++; }, start: async () => { started++; } });
  blocked.setEnabled(true);
  await blocked.check();
  assert.equal(blocked.status().state, 'unsupported');
  assert.equal(checks, 2);
  blocked.stop();
});

test('recovery targets only an installed Mac loopback Ollama, staging has separate profile', () => {
  const facts = { platform: 'darwin', url: 'http://127.0.0.1:11434', installed: true };
  assert.ok(canRecoverOllama(facts));
  assert.ok(canRecoverOllama({ ...facts, url: 'http://localhost:11434/' }));
  for (const bad of [
    { url: 'https://remote.invalid:11434' }, { url: 'http://127.0.0.1:1234' }, { url: 'http://127.0.0.1:11434@remote.invalid' },
    { platform: 'linux' }, { installed: false },
  ]) assert.equal(canRecoverOllama({ ...facts, ...bad }), false);
  assert.equal(stagingProfile('/profiles'), path.join('/profiles', 'CompanionDesk-Staging'));
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.ok(main.indexOf("app.setPath('userData', isolated)") < main.indexOf('async function init()'));
  assert.match(main, /isPackaged: app\.isPackaged && !STAGING/);
});

test('view chunks load only on demand, deduplicate concurrent loads and retry a failed script', async () => {
  const loads = [];
  let fail = true;
  const loader = createViewLoader(async src => {
    loads.push(src);
    if (src === 'workspace-panel.js' && fail) { fail = false; throw new Error('load failed'); }
  });
  assert.equal(loader.load('ask'), null);
  assert.equal(loader.load('__proto__'), null);
  assert.deepEqual(loads, []);
  const first = loader.load('workspace');
  assert.equal(first, loader.load('workspace'));
  await assert.rejects(first);
  await loader.load('workspace');
  assert.deepEqual(loads, ['../src/workspace-views.js', 'workspace-panel.js', 'workspace-panel.js']);
  assert.equal(loader.load('workspace'), null);
  await loader.load('grades');
  assert.equal(loads.at(-1), 'grades.js');
  const web = createViewLoader(async src => loads.push(src), true);
  assert.equal(web.load('operator'), null);
  assert.equal(web.load('workspace'), null);
  await web.load('grades');
});

test('staging job and dependency review never publish a release; every lazy script exists', () => {
  const root = path.join(__dirname, '..');
  const staging = fs.readFileSync(path.join(root, '.github/workflows/staging.yml'), 'utf8');
  assert.match(staging, /--publish never/);
  assert.match(staging, /companiondeskStaging=true/);
  assert.match(staging, /contents: read/);
  assert.match(staging, /upload-artifact@v4/);
  assert.match(staging, /assembleStaging/);
  const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  assert.match(gradle, /applicationIdSuffix "\.staging"/);
  assert.match(gradle, /CompanionDesk Staging/);
  const dependabot = fs.readFileSync(path.join(root, '.github/dependabot.yml'), 'utf8');
  assert.match(dependabot, /package-ecosystem: npm/);
  assert.match(dependabot, /package-ecosystem: github-actions/);
  for (const file of ['renderer/grades.js', 'renderer/workspace-panel.js', 'renderer/operator-panel.js', 'src/workspace-views.js']) {
    assert.ok(fs.existsSync(path.join(root, file)), file);
  }
  for (const file of ['renderer/index.html', 'web/index.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(html, /<script src="grades\.js"/);
    assert.match(html, /<script src="readiness-ui\.js"/);
  }
});
