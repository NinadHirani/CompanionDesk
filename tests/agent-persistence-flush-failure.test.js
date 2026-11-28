'use strict';
// Batch 62 lane B: save() must stay honest when the FILE flush fails after
// the transaction committed. A flush failure happens AFTER COMMIT: without
// compensation the fresh rows and the advanced anchor live only in the
// database image while the file never received them, and because
// lastPersistedSeq never advances, the next save re-inserts the same seqs
// into a table keyed by seq and fails the same way forever. The fix:
// distinguish the post-commit case, compensate the store (delete the fresh
// rows, restore the anchor that was current before the save), leave
// lastPersistedSeq untouched, and let a later healthy save converge.

const { test } = require('node:test');
const assert = require('node:assert');
const LocalDb = require('../src/db');
const { createRegistry } = require('../src/tool-registry');
const { createPolicyEngine } = require('../src/policy-engine');
const { createApprovalDesk } = require('../src/approval');
const { createAuditLog } = require('../src/audit');
const { createEmergencyStop } = require('../src/emergency-stop');
const { createAgentPersistence } = require('../src/agent-persistence');

async function world() {
  const state = { bytes: null, now: 1_700_000_000_000 };
  const storage = { load: async () => state.bytes, save: async (b) => { state.bytes = b; } };
  const db = await LocalDb.open({ storage });
  const realFlush = db.flush.bind(db);
  const flushCtl = { fail: false };
  db.flush = () => {
    if (flushCtl.fail) throw new Error('persist_failed_write (ENOSPC)');
    realFlush();
  };
  const registry = createRegistry();
  const clock = () => state.now;
  const audit = createAuditLog({ clock });
  const approvals = createApprovalDesk({ clock });
  const stop = createEmergencyStop();
  const engine = createPolicyEngine({ registry, approvals, emergencyStop: stop, clock });
  const p = createAgentPersistence({ db, clock, registry, audit, approvals, engine, emergencyStop: stop });
  const loaded = p.load();
  assert.ok(loaded.ok, 'a fresh world loads clean');
  return { db, p, audit, flushCtl, state };
}

test('a flush failure after commit is compensated and the next save converges', async () => {
  const w = await world();

  const a1 = w.audit.append({ actor: 'agent', action: 'fixture.one', decision: 'allowed' });
  assert.ok(a1.ok, 'the first append lands');
  const s1 = await w.p.save();
  assert.equal(s1.ok, true, 'the first save flushes cleanly');

  const a2 = w.audit.append({ actor: 'agent', action: 'fixture.two', decision: 'allowed' });
  assert.ok(a2.ok);
  w.flushCtl.fail = true;
  const s2 = await w.p.save();
  assert.equal(s2.ok, false, 'the failing save reports failure honestly');
  assert.equal(s2.reason, 'persist_failure');

  // Compensation: the store image matches the stale file exactly again.
  const rows = w.db.all('SELECT seq FROM agent_audit ORDER BY seq').map((r) => r.seq);
  assert.deepEqual(rows, [1], 'only the durably flushed seq survives the failed save');
  const anchor = w.db.all('SELECT last_seq, last_hash FROM agent_audit_anchor WHERE id = 1')[0];
  assert.equal(anchor.last_seq, 1, 'the anchor is restored to the last good save');

  // Recovery: with flush healthy again, the very next save converges.
  w.flushCtl.fail = false;
  const s3 = await w.p.save();
  assert.equal(s3.ok, true, 'the retry after recovery succeeds instead of failing on duplicate seqs');
  const rows2 = w.db.all('SELECT seq FROM agent_audit ORDER BY seq').map((r) => r.seq);
  assert.deepEqual(rows2, [1, 2], 'no duplicate rows, seq 2 lands exactly once');

  // And the recovered bytes round-trip: a fresh load verifies the chain.
  const storage2 = { load: async () => w.state.bytes, save: async () => {} };
  const db2 = await LocalDb.open({ storage: storage2 });
  const p2 = createAgentPersistence({
    db: db2, clock: () => w.state.now, registry: createRegistry(),
    audit: createAuditLog({ clock: () => w.state.now }),
    approvals: createApprovalDesk({ clock: () => w.state.now }),
    emergencyStop: createEmergencyStop(),
  });
  const l2 = p2.load();
  assert.equal(l2.ok, true, 'the recovered file verifies on restart');
});
