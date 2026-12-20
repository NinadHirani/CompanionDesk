'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createLongTermMemory,
  extractCandidateFacts,
  isSensitiveText,
  isEphemeralInstruction,
  parseForgetCommand,
} = require('../src/long-term-memory');
const { createSyncEngine } = require('../src/sync-v1');

test('extractCandidateFacts detects preferences/facts/goals and blocks sensitive text', () => {
  const sample = 'I prefer dark mode and concise answers. My password is supersecretvalue. I work on CompanionDesk.';
  const facts = extractCandidateFacts(sample);
  assert.equal(facts.length, 2);
  assert.equal(facts[0].section, 'Preferences');
  assert.equal(facts[1].section, 'Facts');
  assert.equal(isSensitiveText('sk-1234567890abcdefghij'), true);
  assert.equal(isSensitiveText('I prefer tea over coffee'), false);
});

test('persistence round-trip saves non-sensitive memories and excludes sensitive entries from disk', () => {
  let savedBlob = null;
  const adapter = {
    load: () => savedBlob,
    save: (obj) => { savedBlob = JSON.parse(JSON.stringify(obj)); },
  };
  let t = 1000;
  const ltm1 = createLongTermMemory({ storageAdapter: adapter, now: () => (t += 10) });
  const r1 = ltm1.add({ text: 'I prefer dark mode', section: 'Preferences' });
  const r2 = ltm1.add({ text: 'My api_key is sk-1234567890abcdefghij', section: 'Facts' });
  assert.equal(r1.persisted, true);
  assert.equal(r2.persisted, false);
  assert.equal(savedBlob.memories.length, 1);

  const ltm2 = createLongTermMemory({ storageAdapter: adapter, now: () => (t += 10) });
  const list = ltm2.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].text, 'I prefer dark mode');
});

test('save-first dedupe removes exact/near duplicates and logs removals in history for undo', () => {
  let t = 1000;
  const ltm = createLongTermMemory({ now: () => (t += 10) });
  ltm.add({ text: 'I prefer dark mode and concise answers', section: 'Preferences' });
  ltm.add({ text: 'I prefer dark mode and concise answers!', section: 'Preferences' });
  ltm.add({ text: 'I live in Mumbai', section: 'Facts' });
  assert.equal(ltm.list().length, 3); // saved first!

  const d = ltm.dedupeAndClean();
  assert.equal(d.removedCount, 1);
  assert.equal(ltm.list().length, 2);

  const u = ltm.undo(d.removed[0].undoId);
  assert.equal(u.ok, true);
  assert.equal(ltm.list().length, 3);
});

test('autoSaveFromText saves non-sensitive facts, auto-dedupes, and ignores sensitive clauses', () => {
  let t = 1000;
  const ltm = createLongTermMemory({ now: () => (t += 10) });
  const r1 = ltm.autoSaveFromText('I prefer concise bullet replies. My secret token is ghp_1234567890abcdef.');
  assert.equal(r1.savedCount, 1);
  const r2 = ltm.autoSaveFromText('I prefer concise bullet replies.');
  assert.equal(r2.savedCount, 1);
  assert.equal(r2.dedupe.removedCount, 1);
  assert.equal(ltm.list().length, 1);
});

test('edit, delete, and undo work cleanly', () => {
  let t = 1000;
  const ltm = createLongTermMemory({ now: () => (t += 10) });
  const added = ltm.add({ text: 'I like coffee', section: 'Preferences' });
  const edited = ltm.edit(added.memory.id, { text: 'I like espresso' });
  assert.equal(edited.ok, true);
  assert.equal(ltm.list()[0].text, 'I like espresso');

  assert.equal(ltm.undo(edited.undoId).ok, true);
  assert.equal(ltm.list()[0].text, 'I like coffee');

  const del = ltm.remove(added.memory.id);
  assert.equal(del.ok, true);
  assert.equal(ltm.list().length, 0);
  assert.equal(ltm.undo(del.undoId).ok, true);
  assert.equal(ltm.list().length, 1);
});

test('relevance search returns BM25-ranked results with plain-English why explanations', () => {
  let t = 1000;
  const ltm = createLongTermMemory({ now: () => (t += 10) });
  ltm.add({ text: 'I prefer dark mode in code editors', section: 'Preferences' });
  ltm.add({ text: 'I run marathons on weekends', section: 'Routines' });
  ltm.add({ text: 'My credit card cvv is 123', section: 'Facts' }); // sensitive -> excluded

  const hits = ltm.search('dark mode editors');
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].text, 'I prefer dark mode in code editors');
  assert.ok(hits[0].why.includes('Preferences'));
  assert.ok(hits[0].score > 0);
  assert.ok(hits.every((h) => !h.text.includes('cvv')));
});

test('cross-device continuity syncs non-sensitive memories via encrypted sync-v1 envelopes and skips sensitive', () => {
  const engine = createSyncEngine();
  engine.pairDevice({ deviceId: 'mac-m1', name: 'MacBook Air M1' });
  engine.pairDevice({ deviceId: 'oneplus-12r', name: 'OnePlus 12R' });

  let t = 1000;
  const mac = createLongTermMemory({ syncEngine: engine, now: () => (t += 10) });
  mac.add({ text: 'I prefer concise summaries', section: 'Preferences' });
  mac.add({ text: 'My password is hidden', section: 'Facts' });

  const exported = mac.exportSyncBatch({ fromDeviceId: 'mac-m1' });
  assert.equal(exported.ok, true);
  assert.equal(exported.count, 1);
  assert.equal(exported.skippedSensitive, 1);

  const phone = createLongTermMemory({ syncEngine: engine, now: () => (t += 10) });
  const applied = phone.applySyncBatch({ toDeviceId: 'oneplus-12r', envelopes: exported.envelopes });
  assert.equal(applied.ok, true);
  assert.equal(applied.applied, 1);
  assert.equal(phone.list().length, 1);
  assert.equal(phone.list()[0].text, 'I prefer concise summaries');
});

test('ephemeral chat instructions are ignored while durable personal facts are saved', () => {
  assert.equal(isEphemeralInstruction('Answer in 2 points please'), true);
  assert.equal(isEphemeralInstruction('Keep it short for this chat'), true);
  assert.equal(isEphemeralInstruction('Explain like I am 5'), false); // handled by regex below
  assert.equal(isEphemeralInstruction('Explain like I\'m 5'), true);
  assert.equal(isEphemeralInstruction('Reply in JSON format'), true);
  assert.equal(isEphemeralInstruction('I live in Mumbai'), false);

  const facts = extractCandidateFacts('I live in Mumbai and answer in 2 points. I am building CompanionDesk.');
  assert.equal(facts.length, 2);
  assert.ok(facts.some((f) => f.text.includes('Mumbai')));
  assert.ok(facts.some((f) => f.text.includes('CompanionDesk')));
  assert.ok(facts.every((f) => !/2 points/i.test(f.text)));
});

test('parseForgetCommand and forgetByQuery remove matching memories and log chat_forget', () => {
  assert.equal(parseForgetCommand('forget that I live in Mumbai'), 'Mumbai');
  assert.equal(parseForgetCommand('please forget about dark mode'), 'dark mode');
  assert.equal(parseForgetCommand('stop remembering my morning routine'), 'morning routine');
  assert.equal(parseForgetCommand('what is the weather today?'), null);

  let t = 1000;
  const ltm = createLongTermMemory({ now: () => (t += 10) });
  ltm.add({ text: 'I live in Mumbai', section: 'Facts' });
  ltm.add({ text: 'I prefer dark mode', section: 'Preferences' });

  const topic = parseForgetCommand('forget that I live in Mumbai');
  const res = ltm.forgetByQuery(topic);
  assert.equal(res.ok, true);
  assert.equal(res.forgotCount, 1);
  assert.equal(ltm.list().length, 1);
  assert.equal(ltm.list()[0].text, 'I prefer dark mode');
  assert.equal(ltm.getHistory()[0].action, 'chat_forget');
});
