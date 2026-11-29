'use strict';

// Interview Q25 (docs/REQUIREMENTS_INTERVIEW_25Q.md): minimal
// privacy-preserving diagnostics. This pins the whole contract of the
// diagnostics capability: DEFAULT OFF, strictly local-only by construction
// (no transport exists to send anything with), typed content-free events
// only (never conversations, memories, credentials, screenshots or personal
// files), a bounded buffer, disable-anytime with delete, and an explicit
// inspect-before-export payload. No wiring, no settings surface: the pure
// core is the capability.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

const diagnostics = require('../src/diagnostics');

const TICK = '2026-11-29T06:30:00.000Z';
const clock = () => TICK;

test('diagnostics default OFF: nothing is recorded and the state says so', () => {
  const d = diagnostics.created({ now: clock });
  assert.deepEqual(d.state(), { enabled: false, count: 0 });
  const r = d.record('startup');
  assert.deepEqual(r, { ok: false, error: 'diagnostics_disabled' });
  assert.equal(d.state().count, 0, 'the refused event left nothing behind');
});

test('enable() turns collection on; typed events carry the injected clock', () => {
  const d = diagnostics.created({ now: clock });
  assert.deepEqual(d.setEnabled(true), { ok: true, enabled: true, cleared: 0 });
  const r = d.record('performance', { component: 'memory.search', ms: 12.5 });
  assert.equal(r.ok, true);
  assert.deepEqual(d.list(), [{ kind: 'performance', at: TICK, detail: { component: 'memory.search', ms: 12.5 } }]);
});

test('fail closed on anything untyped or content-bearing', () => {
  const d = diagnostics.created({ now: clock, enabled: true });
  assert.deepEqual(d.record('mood', { text: 'feeling great' }), { ok: false, error: 'bad_event' }, 'unknown kind refuses');
  assert.deepEqual(d.record('error', { message: 'maybe a secret' }), { ok: false, error: 'bad_event' }, 'free-text detail refuses: no conversations, no secrets');
  assert.deepEqual(d.record('error', { component: 'x', extra: 1 }), { ok: false, error: 'bad_event' }, 'unknown detail fields refuse');
  assert.deepEqual(d.record('performance', { ms: 'fast' }), { ok: false, error: 'bad_event' }, 'ms must be a number');
  assert.deepEqual(d.record('performance', { component: 'x'.repeat(41) }), { ok: false, error: 'bad_event' }, 'component is bounded');
  assert.equal(d.state().count, 0, 'every refusal left nothing behind');
});

test('the buffer is bounded and drops the oldest', () => {
  const d = diagnostics.created({ now: clock, enabled: true, maxEvents: 3 });
  for (let i = 0; i < 5; i++) d.record('startup', { component: 'c' + i });
  const seen = d.list();
  assert.equal(seen.length, 3);
  assert.deepEqual(seen.map((e) => e.detail.component), ['c2', 'c3', 'c4']);
});

test('disable() stops collection and deletes what was collected', () => {
  const d = diagnostics.created({ now: clock, enabled: true });
  d.record('crash', { component: 'ui' });
  const r = d.setEnabled(false);
  assert.deepEqual(r, { ok: true, enabled: false, cleared: 1 });
  assert.equal(d.state().count, 0, 'nothing is retained while disabled');
  assert.deepEqual(d.record('startup'), { ok: false, error: 'diagnostics_disabled' });
});

test('clear() deletes everything; list() is always an inspectable copy', () => {
  const d = diagnostics.created({ now: clock, enabled: true });
  d.record('error', { component: 'ai' });
  const snapshot = d.list();
  snapshot.push('tamper');
  assert.equal(d.list().length, 1, 'list() hands out a copy, never the buffer');
  assert.deepEqual(d.clear(), { ok: true, cleared: 1 });
  assert.equal(d.state().count, 0);
});

test('export() is the only way records leave the buffer, and it is inspect-first', () => {
  const d = diagnostics.created({ now: clock, enabled: true });
  d.record('startup', { component: 'app' });
  const out = d.export();
  assert.equal(out.ok, true);
  assert.equal(out.exportedAt, TICK);
  assert.deepEqual(out.events, d.list());
  assert.equal(d.state().count, 1, 'export is a read, never a move');
});

test('strictly local-only by construction: no transport exists', () => {
  const src = fs.readFileSync(require.resolve('../src/diagnostics'), 'utf8');
  for (const banned of ["require('net')", "require('http')", "require('https')", 'fetch(', 'XMLHttpRequest', 'axios', 'https://', 'http://']) {
    assert.equal(src.includes(banned), false, 'the diagnostics core never references transport: ' + banned);
  }
  const d = diagnostics.created({ now: clock });
  for (const key of Object.keys(d)) {
    assert.equal(/send|upload|post|transport|webhook/i.test(key), false, 'no transport-shaped surface: ' + key);
  }
});

test('component is an internal identifier, never free text or PII', () => {
  const d = diagnostics.created({ now: clock, enabled: true });
  const rejected = ['user@example.com', 'http://x/y', 'https://a.b/c', 'two words', 'C:/Users/ninad', 'foo/bar.js', '../secrets', 'a b c', 'nick: "ninad"'];
  for (const s of rejected) {
    assert.deepEqual(d.record('error', { component: s }), { ok: false, error: 'bad_event' }, 'refuses content-like component: ' + s);
  }
  const accepted = ['memory.search', 'ui', 'src-main', 'web:panel', 'c2', 'a1-b2.c3'];
  for (const s of accepted) {
    assert.equal(d.record('startup', { component: s }).ok, true, 'accepts an internal identifier: ' + s);
  }
  assert.equal(d.state().count, accepted.length, 'only the accepted identifiers landed');
});
