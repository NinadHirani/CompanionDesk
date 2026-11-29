'use strict';
// lane67t (persistence re-arm): after a restart whose load() invalidates
// pending approvals, the invalidation audit entry is persisted and flushed,
// but lastPersistedSeq was then overwritten with the stale pre-invalidation
// tail. The next save() computed that entry as "fresh" again and re-inserted
// it against the seq primary key, and every later save failed the same way
// forever: the same never-converges class batch 62 lane B fixed for a failed
// flush, reached through the restart path instead. The contract under test:
// a clean load followed by a save succeeds, each audit seq is persisted
// exactly once, and the bytes still verify on a third load.

const { test } = require('node:test');
const assert = require('node:assert');
const LocalDb = require('../src/db');
const { createRegistry } = require('../src/tool-registry');
const { createPolicyEngine } = require('../src/policy-engine');
const { createApprovalDesk } = require('../src/approval');
const { createAuditLog } = require('../src/audit');
const { createEmergencyStop } = require('../src/emergency-stop');
const { createAgentPersistence } = require('../src/agent-persistence');

const NOW = 1_700_000_000_000;

test('a save after a restart that invalidated pending approvals converges instead of failing forever', async () => {
  const clock = () => NOW;

  // Session 1: one audit entry and one PENDING approval, then a clean save.
  const state = { bytes: null };
  const storage1 = { load: async () => state.bytes, save: async (b) => { state.bytes = b; } };
  const db1 = await LocalDb.open({ storage: storage1 });
  const registry1 = createRegistry();
  const audit1 = createAuditLog({ clock });
  const approvals1 = createApprovalDesk({ clock });
  const stop1 = createEmergencyStop();
  const engine1 = createPolicyEngine({ registry: registry1, approvals: approvals1, emergencyStop: stop1, clock });
  const p1 = createAgentPersistence({ db: db1, clock, registry: registry1, audit: audit1, approvals: approvals1, engine: engine1, emergencyStop: stop1 });
  assert.ok(p1.load().ok, 'the fresh world loads clean');
  assert.ok(audit1.append({ actor: 'agent', action: 'fixture.one', decision: 'allowed' }).ok, 'one audit entry lands');
  const req = approvals1.request({ tool: 'demo.tool', args: { n: 1 } });
  assert.ok(req.ok, 'a pending approval exists at shutdown');
  const s1 = await p1.save();
  assert.equal(s1.ok, true, 'the pre-restart save lands');

  // Session 2: restart on the same bytes. The pending approval does not
  // survive: load() invalidates it, appends one system audit entry for the
  // invalidation, and persists it.
  const storage2 = { load: async () => state.bytes, save: async (b) => { state.bytes = b; } };
  const db2 = await LocalDb.open({ storage: storage2 });
  const registry2 = createRegistry();
  const audit2 = createAuditLog({ clock });
  const approvals2 = createApprovalDesk({ clock });
  const stop2 = createEmergencyStop();
  const engine2 = createPolicyEngine({ registry: registry2, approvals: approvals2, emergencyStop: stop2, clock });
  const p2 = createAgentPersistence({ db: db2, clock, registry: registry2, audit: audit2, approvals: approvals2, engine: engine2, emergencyStop: stop2 });
  const l2 = p2.load();
  assert.equal(l2.ok, true, 'the restarted world verifies');
  assert.equal(l2.invalidatedApprovals, 1, 'the pending approval was invalidated on restart');

  const s2 = await p2.save();
  assert.equal(s2.ok, true, 'the first save after the restart succeeds');
  const seqs = db2.all('SELECT seq FROM agent_audit ORDER BY seq').map((r) => r.seq);
  assert.deepEqual(seqs, [1, 2], 'each audit seq is persisted exactly once');

  // Session 3: the bytes after that save still verify on a fresh load.
  const db3 = await LocalDb.open({ storage: { load: async () => state.bytes, save: async () => {} } });
  const p3 = createAgentPersistence({
    db: db3, clock, registry: createRegistry(),
    audit: createAuditLog({ clock }), approvals: createApprovalDesk({ clock }),
    engine: createPolicyEngine({ registry: createRegistry(), approvals: createApprovalDesk({ clock }), emergencyStop: createEmergencyStop(), clock }),
    emergencyStop: createEmergencyStop(),
  });
  const l3 = p3.load();
  assert.equal(l3.ok, true, 'the saved bytes verify on the next restart');
  assert.equal(l3.invalidatedApprovals, 0, 'nothing is left pending to invalidate');
});
