'use strict';

// Lane 68ak (29 Nov 2026): memory architecture, spec section 4.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionMemory, MEMORY_SEGMENTS } = require('../src/companion-memory');

let t = 0;
const now = () => `2026-11-29T22:${String(50 + (t++ % 10)).padStart(2, '0')}:00+05:30`;

test('seven segments enforced; confirmed needs source + confidence, else stored assumed', () => {
  const m = createCompanionMemory({ now });
  assert.deepEqual(m.segments(), MEMORY_SEGMENTS);
  assert.throws(() => m.record({ segment: 'rumors', key: 'k', content: 'c' }), /invalid_segment/);
  assert.throws(() => m.record({ segment: 'profile', key: '', content: 'c' }), /invalid_entry/);

  const confirmed = m.record({ segment: 'profile', key: 'editor', content: 'uses VS Code', source: 'settings UI', confidence: 0.95, status: 'confirmed' });
  assert.equal(confirmed.status, 'confirmed');
  const claimed = m.record({ segment: 'knowledge', key: 'qaoa-claim', content: 'QAOA beats X', confidence: 0.5, status: 'confirmed' }); // no source, low confidence
  assert.equal(claimed.status, 'assumed');      // never stored as confirmed fact
  const noSource = m.record({ segment: 'decision', key: 'd1', content: 'chose orb', confidence: 0.9, status: 'confirmed' });
  assert.equal(noSource.status, 'assumed');     // no source -> not confirmed
});

test('dedupe updates the same segment+key; revision count and createdAt kept', () => {
  const m = createCompanionMemory({ now });
  const a = m.record({ segment: 'task', key: 'lane68', content: 'started', source: 'chat', confidence: 0.9 });
  const b = m.record({ segment: 'task', key: 'lane68', content: 'finished', source: 'chat', confidence: 0.95 });
  assert.equal(b.id, a.id);
  assert.equal(b.content, 'finished');
  assert.equal(b.createdAt, a.createdAt);       // original creation kept
  assert.equal(b.revisions, 1);
  assert.equal(m.inspect('task').length, 1);
});

test('pause stops all writes; search honors segments, project isolation, and flags assumed', () => {
  const m = createCompanionMemory({ now });
  m.record({ segment: 'project', key: 'cd', content: 'companion desk build plan', projectId: 'companiondesk', source: 'chat', confidence: 0.9 });
  m.record({ segment: 'knowledge', key: 'gtu', content: 'GTU semester calendar', source: 'doc', confidence: 0.9 });
  const hits = m.search('companion desk', { project: 'companiondesk' });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].key, 'cd');
  assert.equal(m.search('companion desk', { project: 'other-project' }).length, 0);   // isolated
  assert.equal(m.search('gtu', { segment: 'knowledge' })[0].segment, 'knowledge');
  const assumed = m.record({ segment: 'episodic', key: 'hunch', content: 'maybe likes tea', confidence: 0.4 });
  const flagged = m.search('tea')[0];
  assert.equal(flagged.status, 'assumed');      // caller sees the flag, never a fake fact

  m.setPaused(true);
  assert.equal(m.isPaused(), true);
  assert.throws(() => m.record({ segment: 'profile', key: 'x', content: 'y' }), /memory_paused/);
});

test('edit keeps a trail; delete removes; retention expires stale entries', () => {
  const m = createCompanionMemory({ now, retentionDays: 7 });
  const e = m.record({ segment: 'episodic', key: 'meet', content: 'met Prof M', source: 'call', confidence: 0.9 });
  m.edit(e.id, 'met Prof M, follow up Friday', 'owner');
  const after = m.inspect('episodic')[0];
  assert.equal(after.revisions, 1);
  assert.equal(m.search('Friday')[0].content, 'met Prof M, follow up Friday');
  m.delete(e.id);
  assert.equal(m.inspect('episodic').length, 0);
  assert.throws(() => m.delete(e.id), /unknown_entry/);

  // Retention: record today, move the injected clock 30 days ahead, expire.
  let clockNow = '2026-11-29T22:50:00+05:30';
  const m2 = createCompanionMemory({ now: () => clockNow, retentionDays: 7 });
  const s = m2.record({ segment: 'task', key: 'stale2', content: 'stale', source: 'chat', confidence: 0.9 });
  clockNow = '2026-12-29T22:50:00+05:30';
  const expired = m2.expire();
  assert.deepEqual(expired, [s.id]);
  assert.equal(m2.inspect('task').length, 0);
});
