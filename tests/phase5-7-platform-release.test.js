'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSensitiveMemoryStore } = require('../src/sensitive-memory-policy');
const { selectProfile, checkContextLimit, createOllamaHealthCard } = require('../src/ollama-lifecycle');
const { runMigrations, checkIntegrity, deleteAcrossIndexes } = require('../src/db-safety');
const { createSyncEngine } = require('../src/sync-v1');
const { validateAdapter, createStubAdapter } = require('../src/platform-interfaces');
const { auditElectronConfig } = require('../src/security-audit');

test('G6.6 sensitive-memory-policy defaults session-only, supports opt-in vault encryption, clears cache on forget', () => {
  const store = createSensitiveMemoryStore({
    encryptFn: (s) => 'ENC:' + s,
    decryptFn: (b) => b.replace(/^ENC:/, ''),
  });
  const s1 = store.save({ id: 'm1', text: 'temp note', sensitive: true, persistOptIn: false });
  assert.equal(s1.storage, 'session_only');
  assert.equal(store.exportPersisted().length, 0);

  const s2 = store.save({ id: 'm2', text: 'kept secret', sensitive: true, persistOptIn: true });
  assert.equal(s2.storage, 'vault_encrypted');
  assert.equal(store.exportPersisted().length, 1);
  assert.equal(store.read('m2').value, 'kept secret');

  const del = store.forget('m2');
  assert.equal(del.cacheCleared, true);
  assert.equal(store.hasInDerivedCache('m2'), false);
  assert.equal(store.read('m2').reason, 'not_found');
});

test('G7.2 ollama-lifecycle picks M1 8GB/16GB profiles and flags context overflow', () => {
  const p8 = selectProfile(8 * 1024 * 1024 * 1024);
  const p16 = selectProfile(16 * 1024 * 1024 * 1024);
  assert.equal(p8.defaultChat, 'llama3.2:latest');
  assert.equal(p8.jsonPlanner, 'qwen2.5:3b');
  assert.equal(p16.defaultChat, 'llama3.1:8b');
  assert.equal(checkContextLimit('a'.repeat(20000), 4096).reason, 'context_overflow');
  assert.equal(createOllamaHealthCard({ status: { ollama: false } }).state, 'missing_runtime');
  assert.equal(createOllamaHealthCard({ status: { ollama: true }, models: [] }).state, 'missing_model');
  assert.equal(createOllamaHealthCard({ status: { ollama: true }, models: ['llama3.2:latest'] }).state, 'ready');
});

test('G7.3 db-safety rolls back failed migration and deletes across indexes', () => {
  const ok = runMigrations({ schemaVersion: 0, items: [] }, [
    { version: 1, up: (s) => { s.items.push('a'); } },
  ]);
  assert.equal(ok.ok, true);
  assert.equal(ok.state.schemaVersion, 1);

  const fail = runMigrations({ schemaVersion: 1, items: ['a'] }, [
    { version: 2, up: () => { throw new Error('disk full'); } },
  ]);
  assert.equal(fail.ok, false);
  assert.equal(fail.state.schemaVersion, 1);
  assert.equal(checkIntegrity(fail.state).ok, true);

  const store = { records: { k1: 1 }, searchIndex: { k1: 1 }, embeddings: { k1: 1 }, cache: { k1: 1 } };
  assert.equal(deleteAcrossIndexes(store, 'k1').removedFrom, 4);
});

test('G7.5 sync-v1 encrypts envelopes, resolves LWW conflicts, blocks revoked devices and sensitive data', () => {
  const sync = createSyncEngine();
  assert.equal(sync.pairDevice({ deviceId: 'mac' }).ok, true);
  assert.equal(sync.pairDevice({ deviceId: 'android' }).ok, true);

  assert.equal(sync.buildEnvelope({ fromDeviceId: 'mac', item: { id: 's1', sensitive: true } }).reason, 'sensitive_data_excluded_from_sync');

  const env1 = sync.buildEnvelope({ fromDeviceId: 'mac', item: { id: 'n1', text: 'v1', updatedAt: 100 } });
  const env2 = sync.buildEnvelope({ fromDeviceId: 'android', item: { id: 'n1', text: 'v2', updatedAt: 200 } });
  assert.equal(sync.applyEnvelope({ toDeviceId: 'android', envelope: env1 }).applied, true);
  assert.equal(sync.applyEnvelope({ toDeviceId: 'mac', envelope: env2 }).applied, true);
  assert.equal(sync.listRecords()[0].text, 'v2');

  sync.revokeDevice('android');
  assert.equal(sync.applyEnvelope({ toDeviceId: 'android', envelope: env1 }).reason, 'device_revoked_or_unknown');
});

test('G7.6 platform-interfaces validates macOS and Android stubs', () => {
  assert.equal(validateAdapter(createStubAdapter('darwin')).ok, true);
  assert.equal(validateAdapter(createStubAdapter('android')).ok, true);
  assert.equal(validateAdapter({}).reason, 'ports_missing');
});

test('G5.6 security-audit passes on real src/main.js and renderer/index.html', () => {
  const mainSource = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const htmlSource = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');
  const audit = auditElectronConfig({ mainSource, htmlSource });
  assert.equal(audit.ok, true, 'Failed checks: ' + JSON.stringify(audit.failed));
});
