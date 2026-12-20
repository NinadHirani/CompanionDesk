'use strict';

// Master Plan G2.6 — Local Files & Finder Service.
//
// Safety invariants:
//   - Strict scoped roots: resolves paths canonically and refuses anything
//     outside configured roots (including `..` traversal).
//   - Dry-run preview BEFORE any rename/move batch.
//   - Full undo log so every applied rename/move batch is reversible.
//   - Never hard deletes: `moveToTrash` delegates to injected OS Trash handler.
//   - Pure JS (uses `node:path` + `node:fs` only when caller uses default fs).

const path = require('node:path');
const fs = require('node:fs');

function isPathInsideRoots(targetPath, roots = []) {
  if (typeof targetPath !== 'string' || !targetPath) return false;
  const resolved = path.resolve(targetPath);
  return roots.some((root) => {
    if (typeof root !== 'string' || !root) return false;
    const r = path.resolve(root);
    return resolved === r || resolved.startsWith(r + path.sep);
  });
}

function createLocalFilesService({
  roots = [],
  trashFn = null,
  fsImpl = fs,
} = {}) {
  const undoLog = [];
  const allowedRoots = roots.map((r) => path.resolve(r));

  function assertAllowed(p) {
    if (allowedRoots.length === 0) return { ok: false, reason: 'no_roots_configured' };
    if (!isPathInsideRoots(p, allowedRoots)) return { ok: false, reason: 'path_outside_roots' };
    return { ok: true, resolved: path.resolve(p) };
  }

  function listDir(dirPath) {
    const gate = assertAllowed(dirPath);
    if (!gate.ok) return gate;
    const entries = fsImpl.readdirSync(gate.resolved, { withFileTypes: true }).map((d) => ({
      name: d.name,
      path: path.join(gate.resolved, d.name),
      isDirectory: d.isDirectory(),
    }));
    return { ok: true, dir: gate.resolved, entries };
  }

  function readTextFile(filePath, { maxBytes = 64000 } = {}) {
    const gate = assertAllowed(filePath);
    if (!gate.ok) return gate;
    const ext = path.extname(gate.resolved).toLowerCase();
    if (['.txt', '.md', '.json', '.csv', '.log'].indexOf(ext) === -1) {
      return { ok: false, reason: 'unsupported_format', ext };
    }
    const buf = fsImpl.readFileSync(gate.resolved);
    const truncated = buf.length > maxBytes;
    const text = buf.slice(0, maxBytes).toString('utf8');
    return { ok: true, path: gate.resolved, text, truncated };
  }

  function searchFiles(query, { maxResults = 50 } = {}) {
    if (allowedRoots.length === 0) return { ok: false, reason: 'no_roots_configured' };
    const needle = String(query || '').toLowerCase().trim();
    if (!needle) return { ok: false, reason: 'query_empty' };
    const hits = [];

    function walk(dir) {
      if (hits.length >= maxResults) return;
      let entries;
      try { entries = fsImpl.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const d of entries) {
        if (hits.length >= maxResults) break;
        const full = path.join(dir, d.name);
        if (d.name.toLowerCase().includes(needle)) {
          hits.push({ path: full, name: d.name, match: 'name' });
        }
        if (d.isDirectory()) walk(full);
      }
    }

    for (const r of allowedRoots) walk(r);
    return { ok: true, hits };
  }

  // Build a dry-run rename/move plan without touching disk.
  function previewOperations(ops = []) {
    const plan = [];
    for (const op of ops) {
      const fromGate = assertAllowed(op.from);
      const toGate = assertAllowed(op.to);
      if (!fromGate.ok) return { ok: false, reason: fromGate.reason, path: op.from };
      if (!toGate.ok) return { ok: false, reason: toGate.reason, path: op.to };
      plan.push({ type: 'move', from: fromGate.resolved, to: toGate.resolved });
    }
    return { ok: true, dryRun: true, count: plan.length, operations: plan };
  }

  function applyOperations(ops = [], { confirmed = false } = {}) {
    if (confirmed !== true) return { ok: false, reason: 'confirmation_required' };
    const preview = previewOperations(ops);
    if (!preview.ok) return preview;
    const applied = [];
    for (const op of preview.operations) {
      fsImpl.mkdirSync(path.dirname(op.to), { recursive: true });
      fsImpl.renameSync(op.from, op.to);
      applied.push(op);
    }
    const batchId = 'fs_' + Date.now().toString(36) + '_' + (undoLog.length + 1);
    undoLog.push({ batchId, operations: applied });
    return { ok: true, batchId, count: applied.length, evidence: { filePath: applied[0] ? applied[0].to : allowedRoots[0] } };
  }

  function undoLastBatch() {
    const batch = undoLog.pop();
    if (!batch) return { ok: false, reason: 'nothing_to_undo' };
    for (let i = batch.operations.length - 1; i >= 0; i--) {
      const op = batch.operations[i];
      fsImpl.renameSync(op.to, op.from);
    }
    return { ok: true, batchId: batch.batchId, reverted: batch.operations.length };
  }

  // Never hard delete: delegate strictly to OS Trash handler.
  async function moveToTrash(targetPath, { confirmed = false } = {}) {
    if (confirmed !== true) return { ok: false, reason: 'confirmation_required' };
    const gate = assertAllowed(targetPath);
    if (!gate.ok) return gate;
    if (typeof trashFn !== 'function') return { ok: false, reason: 'trash_handler_missing' };
    await trashFn(gate.resolved);
    return { ok: true, trashed: true, evidence: { filePath: gate.resolved } };
  }

  return {
    listDir,
    readTextFile,
    searchFiles,
    previewOperations,
    applyOperations,
    undoLastBatch,
    moveToTrash,
  };
}

module.exports = { isPathInsideRoots, createLocalFilesService };
