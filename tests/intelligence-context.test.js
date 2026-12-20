'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createContextObserver } = require('../src/context-observer');
const { createRecallIndex } = require('../src/cross-conversation-recall');
const { classifyIntent } = require('../src/intent-classifier');
const { createSuggestionEngine, jaccardSimilarity } = require('../src/context-suggestions');
const { createOperatorSurface } = require('../src/operator-surface');

test('Decision 1: context-observer tracks active apps/tabs continuously and filters sensitive apps', async () => {
  let step = 0;
  const obs = createContextObserver({
    sampleActiveApp: async () => {
      step += 1;
      if (step === 1) return { name: '1Password 8', bundleId: 'com.1password.1password' };
      return { name: 'Google Chrome', bundleId: 'com.google.Chrome', windowTitle: 'Docs' };
    },
    sampleActiveTab: async () => ({ title: 'Swift 6 Guide', url: 'https://swift.org' }),
    sampleDevice: async () => ({ totalRamGb: 8, online: true }),
  });

  const s1 = await obs.sampleOnce();
  assert.equal(s1.filtered, true);
  assert.equal(s1.snapshot.excludedCount, 1);
  assert.equal(s1.snapshot.current.activeApp, null);

  const s2 = await obs.sampleOnce();
  assert.equal(s2.filtered, false);
  assert.equal(s2.snapshot.current.activeApp.name, 'Google Chrome');
  assert.equal(s2.snapshot.recentApps.length, 1);

  obs.pause();
  assert.equal((await obs.sampleOnce()).reason, 'observer_paused');
  obs.resume();
  assert.equal((await obs.sampleOnce()).ok, true);
  obs.stop();
});

test('Decision 2: cross-conversation-recall searches across all chats/tasks and skips sensitive entries', () => {
  const idx = createRecallIndex();
  assert.equal(idx.add({ id: 'm1', sourceType: 'conversation', sourceId: 'c1', title: 'Exam prep', text: 'Study distributed systems raft consensus algorithm' }).ok, true);
  assert.equal(idx.add({ id: 'm2', sourceType: 'task', sourceId: 't1', title: 'Backend PR', text: 'Fix OAuth loopback PKCE refresh test failure' }).ok, true);
  assert.equal(idx.add({ id: 'm3', sensitive: true, text: 'secret password 123' }).reason, 'sensitive_excluded');

  const hits = idx.search('raft consensus');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].sourceId, 'c1');

  const hits2 = idx.search('oauth refresh');
  assert.equal(hits2.length, 1);
  assert.equal(hits2[0].sourceType, 'task');

  assert.equal(idx.search('password').length, 0);
  idx.removeBySource('c1');
  assert.equal(idx.search('raft').length, 0);
});

test('Decision 3: intent-classifier clarifies implicit actions and recognizes explicit commands', () => {
  const exp = classifyIntent('search the web for Ollama models');
  assert.equal(exp.mode, 'explicit_command');
  assert.equal(exp.tool, 'web_search');

  const implicit = classifyIntent('I have a meeting with Raj tomorrow at 4pm');
  assert.equal(implicit.mode, 'clarify');
  assert.match(implicit.clarify, /calendar|reminder/i);

  const tabImplicit = classifyIntent('this tab is really confusing');
  assert.equal(tabImplicit.mode, 'clarify');
  assert.match(tabImplicit.clarify, /browser tab|summarize/i);

  const q = classifyIntent('How does PKCE protect OAuth flows?');
  assert.equal(q.mode, 'question');
});

test('Decision 4: context-suggestions dedupes, honors cooldown/dismiss, and gates OS notifications', () => {
  let clock = new Date('2026-12-20T09:00:00Z').getTime();
  const osNotifications = [];
  const engine = createSuggestionEngine({
    now: () => clock,
    cooldownMs: 30 * 60 * 1000,
    proactivePolicy: { decide: () => ({ deliver: true }) },
    onOsNotify: (n) => osNotifications.push(n),
  });

  const snap = {
    current: {
      sensitiveFiltered: false,
      activeApp: { name: 'VS Code' },
      activeTab: { title: 'Release Notes', url: 'https://example.com/rn' },
      env: { timeOfDay: 'morning' },
    },
  };

  const first = engine.generate({ snapshot: snap, notifyOs: true });
  assert.equal(first.ok, true);
  assert.ok(first.suggestions.length > 0 && first.suggestions.length <= 3);
  assert.equal(first.osNotified, true);
  assert.equal(osNotifications.length, 1);

  // Immediately repeating returns 0 due to cooldown / anti-repetition
  const second = engine.generate({ snapshot: snap, notifyOs: true });
  assert.equal(second.suggestions.length, 0);

  // Dismiss blocks even after cooldown expires
  const firstId = first.suggestions[0].id;
  engine.dismiss(firstId);
  clock += 31 * 60 * 1000;
  const third = engine.generate({ snapshot: snap });
  assert.equal(third.suggestions.some((s) => s.id === firstId), false);
  assert.ok(jaccardSimilarity('summarize release notes', 'summarize release notes') === 1);
});

test('operator-surface exposes context:* IPCs end-to-end', async () => {
  const surf = createOperatorSurface({
    helperTransport: { available: () => false, binaryPath: null, request: async () => ({ ok: false }), dispose() {} },
  });
  surf.recallIndex.add({ id: 'x1', sourceType: 'conversation', sourceId: 'c9', title: 'Trip', text: 'Book flights to Bangalore next month' });
  const rec = await surf.handlers['context:recall'](null, { query: 'Bangalore flights' });
  assert.equal(rec.ok, true);
  assert.equal(rec.results.length, 1);

  const intent = await surf.handlers['context:classifyIntent'](null, { text: 'I have a call tomorrow at 3pm' });
  assert.equal(intent.mode, 'clarify');

  const tog = await surf.handlers['context:toggle'](null, { action: 'pause' });
  assert.equal(tog.paused, true);
  surf.dispose();
});
