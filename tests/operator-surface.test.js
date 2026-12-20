'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOperatorSurface } = require('../src/operator-surface');
const { createRegistry } = require('../src/tool-registry');
const connectors = require('../src/connectors');
const adapters = require('../src/connector-adapters');

test('operator-surface overview reports real catalog counts, hardware profile, and helper state', async () => {
  const catalog = connectors.createConnectorCatalog();
  const surf = createOperatorSurface({
    getConnectorEntries: () => catalog.list(),
    adaptersApi: adapters,
    getAiStatus: async () => ({ ollama: true, model: 'llama3.2:latest', modelLoaded: true }),
    helperTransport: { available: () => false, binaryPath: null, request: async () => ({ ok: false }), dispose() {} },
  });

  const ov = await surf.handlers['operator:overview']();
  assert.equal(ov.ok, true);
  assert.equal(ov.connectors.keepAllVisible, true);
  assert.ok(ov.connectors.counts.total > 50);
  assert.equal(ov.ollama.state, 'ready');
  assert.equal(ov.safety.killed, false);
  surf.dispose();
});

test('operator-surface kill switch, files root/search/preview/apply/undo, approval, shield, and read-only schedule', async () => {
  const reg = createRegistry();
  reg.define({ name: 'calendar_read', description: 'Read calendar', capability: 'read_only', schema: { properties: {} } });
  reg.define({ name: 'gmail_send', description: 'Send email', capability: 'sensitive', schema: { properties: {} } });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-opsurf-'));
  const surf = createOperatorSurface({
    registry: reg,
    helperTransport: {
      available: () => true,
      binaryPath: '/fake/helper',
      request: async (r) => ({ id: r.id, ok: true, apps: [{ name: 'Finder', bundleId: 'com.apple.finder', pid: 1 }] }),
      dispose() {},
    },
  });

  try {
    // Kill switch blocks launch, reset restores
    const apps = await surf.handlers['operator:listApps']();
    assert.equal(apps.ok, true);
    assert.equal(apps.apps[0].name, 'Finder');

    await surf.handlers['operator:killSwitch'](null, { action: 'trigger' });
    const blocked = await surf.handlers['operator:launchApp'](null, { name: 'Notes', bundleId: 'com.apple.Notes' });
    assert.equal(blocked.reason, 'kill_switch_active');
    await surf.handlers['operator:killSwitch'](null, { action: 'reset' });

    // Local files workflow
    const f1 = path.join(dir, 'draft.txt');
    const f2 = path.join(dir, 'sorted', 'draft.txt');
    fs.writeFileSync(f1, 'notes');
    assert.equal((await surf.handlers['operator:filesSetRoot'](null, { root: dir })).ok, true);
    assert.equal((await surf.handlers['operator:filesSearch'](null, { query: 'draft' })).hits.length, 1);
    const prev = await surf.handlers['operator:filesPreview'](null, { operations: [{ from: f1, to: f2 }] });
    assert.equal(prev.ok, true);
    assert.equal(fs.existsSync(f1), true);
    assert.equal((await surf.handlers['operator:filesApply'](null, { operations: [{ from: f1, to: f2 }], confirmed: true })).ok, true);
    assert.equal(fs.existsSync(f2), true);
    assert.equal((await surf.handlers['operator:filesUndo']()).ok, true);
    assert.equal(fs.existsSync(f1), true);

    // Approval center decision via handler
    const req = surf.approvalCenter.requestApproval({ runId: 'r1', stepId: 's1', tool: 'gmail_send', payload: { to: 'a@b.com', body: 'hi' } });
    const dec = await surf.handlers['operator:approvalDecide'](null, { id: req.approval.id, approved: true });
    assert.equal(dec.ok, true);
    assert.equal(dec.status, 'approved');

    // Secret shield redaction
    const shield = await surf.handlers['operator:shieldScan'](null, { text: 'token ghp_1234567890abcdefghijklmnop' });
    assert.equal(shield.redacted, true);
    assert.equal(shield.text.includes('ghp_'), false);

    // Read-only schedule allowed, side-effect refused
    assert.equal((await surf.handlers['operator:scheduleCreate'](null, { id: 'sc1', steps: [{ tool: 'gmail_send' }] })).reason, 'side_effect_forbidden_in_schedule');
    assert.equal((await surf.handlers['operator:scheduleCreate'](null, { id: 'sc2', steps: [{ tool: 'calendar_read' }] })).ok, true);
    assert.equal((await surf.handlers['operator:schedulePause'](null, { id: 'sc2' })).ok, true);
  } finally {
    surf.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('operator-surface talks to real compiled macOS Swift helper when present', async () => {
  const { createSwiftHelperTransport } = require('../src/swift-helper-transport');
  const transport = createSwiftHelperTransport();
  if (process.platform !== 'darwin' || !transport.available()) return;
  const surf = createOperatorSurface({ helperTransport: transport });
  try {
    const res = await surf.handlers['operator:listApps']();
    assert.equal(res.ok, true);
    assert.equal(Array.isArray(res.apps), true);
    assert.ok(res.apps.length > 0, 'expected at least one running macOS app');
  } finally {
    surf.dispose();
  }
});
