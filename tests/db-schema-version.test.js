'use strict';
// Red-first durability (lane 67ch, Ninad's go-ahead this run): db.js had NO
// schema-version gate at all. A database written by a NEWER app build opened
// in an older build ran its queries against an unknown schema (missing
// columns surface as runtime SQL errors, writes can corrupt), and nothing
// recorded which schema a store carries. Mirroring agent-persistence's
// fail-closed contract: a version stamp in a dedicated app_meta table
// (agent_schema belongs to the agent persistence layer), a NEWER version on
// disk refuses the open with schema_from_newer_build, a corrupt stamp
// refuses with schema_corrupt_version, a legacy store is stamped
// additively, and a migration hook runs for future bumps. Error text is a
// code only: no paths, no contents.
const test = require('node:test');
const assert = require('node:assert');
const dbMod = require('../src/db.js');

function openWith(initial) {
  const s = {
    saved: 0,
    bytes: null,
    load: async () => initial,
    save: (b) => { s.bytes = b; s.saved += 1; },
  };
  return dbMod.open({ storage: s }).then((db) => ({ db, s }));
}

test('a newer schema version on disk fails the open closed', async () => {
  const fresh = await openWith(null);
  fresh.db.db.exec("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', '999')");
  const hostile = fresh.db.db.export();
  await assert.rejects(() => openWith(hostile), /schema_from_newer_build/);
});

test('a corrupt version stamp fails the open closed', async () => {
  const fresh = await openWith(null);
  fresh.db.db.exec("UPDATE app_meta SET value = 'not-a-number' WHERE key = 'schema_version'");
  const hostile = fresh.db.db.export();
  await assert.rejects(() => openWith(hostile), /schema_corrupt_version/);
});

test('a legacy store with no stamp is stamped additively and keeps its data', async () => {
  const { db } = await openWith(null);
  db.setSetting('k', 'v');
  db.db.exec('DROP TABLE app_meta');
  const legacy = db.db.export();
  const reopened = await openWith(legacy);
  assert.equal(reopened.db.getSetting('k'), 'v');
  const rows = reopened.db.db.exec("SELECT value FROM app_meta WHERE key = 'schema_version'");
  assert.ok(rows.length && String(rows[0].values[0][0]) === String(dbMod.DB_SCHEMA_VERSION));
});

test('structurally corrupt bytes fail the open closed and are never stamped or repaired', async () => {
  const { db } = await openWith(null);
  db.setSetting('k', 'v');
  const good = Buffer.from(db.db.export());
  const corrupt = Buffer.from(good);
  corrupt[corrupt.length - 3] = (corrupt[corrupt.length - 3] ^ 0xff) & 0xff;
  const s = { saved: 0, bytes: null, load: async () => corrupt, save: (b) => { s.bytes = b; s.saved += 1; } };
  await assert.rejects(() => dbMod.open({ storage: s }), /store_integrity_failure/);
  assert.equal(s.saved, 0, 'a corrupt store is never flushed');
});

test('a fresh database is stamped at open and a matching version opens clean', async () => {
  const fresh = await openWith(null);
  const rows = fresh.db.db.exec("SELECT value FROM app_meta WHERE key = 'schema_version'");
  assert.ok(rows.length && Number(rows[0].values[0][0]) === dbMod.DB_SCHEMA_VERSION);
  const again = await openWith(fresh.db.db.export());
  assert.equal(again.db.getSetting('k', null), null);
});
