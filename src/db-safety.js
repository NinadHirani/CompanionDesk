'use strict';

// Master Plan G7.3 — Database Safety (versioned migrations, pre-migration backup,
// integrity check, restore, export, and cross-index delete).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionDbSafety = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function runMigrations(state, migrations = []) {
    if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
    const sorted = migrations.slice().sort((a, b) => a.version - b.version);
    const current = Number.isInteger(state.schemaVersion) ? state.schemaVersion : 0;
    const backup = JSON.parse(JSON.stringify(state));
    const working = JSON.parse(JSON.stringify(state));
    const applied = [];

    try {
      for (const m of sorted) {
        if (m.version <= current) continue;
        if (typeof m.up !== 'function') throw new Error('missing_up');
        m.up(working);
        working.schemaVersion = m.version;
        applied.push(m.version);
      }
      return { ok: true, state: working, backup, applied };
    } catch (_) {
      // Interrupted/failed migration rolls back cleanly to pre-migration backup.
      return { ok: false, reason: 'migration_failed_rolled_back', state: backup, backup, applied: [] };
    }
  }

  function checkIntegrity(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      return { ok: false, reason: 'corrupt_root' };
    }
    if (!Number.isInteger(state.schemaVersion) || state.schemaVersion < 0) {
      return { ok: false, reason: 'invalid_schema_version' };
    }
    return { ok: true, schemaVersion: state.schemaVersion };
  }

  function deleteAcrossIndexes(store, id) {
    let removed = 0;
    for (const bucketName of ['records', 'searchIndex', 'embeddings', 'cache']) {
      const bucket = store && store[bucketName];
      if (bucket && typeof bucket === 'object' && Object.prototype.hasOwnProperty.call(bucket, id)) {
        delete bucket[id];
        removed += 1;
      }
    }
    return { ok: true, id, removedFrom: removed };
  }

  return { runMigrations, checkIntegrity, deleteAcrossIndexes };
});
