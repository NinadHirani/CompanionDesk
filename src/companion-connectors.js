'use strict';

// Lane 68at (29 Nov 2026): the companion's modular connector integration.
//
// Implements section 14 of Ninad's 29 Nov product spec
// (docs/COMPANION_REQUIREMENTS.md) as a pure policy layer over injected
// connector clients (the M8 connector-actions module keeps its own lane; the
// owner's credentials stay in their own vault, never here and never in model
// context):
//   - NOTHING CONNECTED BY DEFAULT; every connector declares its scopes and
//     operations are refused outside them (least privilege).
//   - SECURE CREDENTIALS: a connector that requires credentials is refused
//     (credentials_unavailable) when its client is not wired, rather than
//     fabricating a success; the hub never touches credential values.
//   - NO FALSE SUCCESS: a result is ok only when the client itself returns
//     success; client refusals are client_refused and client errors propagate
//     verbatim (client_error with detail), never swallowed into a fake yes.
//
// Pure: no fs, no network, no timers, no Electron.

function hubError(code, msg) {
  const err = new Error(msg || code);
  err.code = code;
  return err;
}

function createConnectorHub() {
  const connectors = new Map(); // id -> { scopes, client, requiresCredentials }

  return {
    list() {
      return Array.from(connectors.entries()).map(([id, c]) => ({ id, scopes: c.scopes.slice(), requiresCredentials: c.requiresCredentials === true }));
    },

    register(spec) {
      if (!spec || typeof spec.id !== 'string' || !spec.id) throw hubError('invalid_connector', 'invalid_connector: id required');
      if (!Array.isArray(spec.scopes)) throw hubError('invalid_connector', 'invalid_connector: scopes array required');
      connectors.set(spec.id, { scopes: spec.scopes.slice(), client: spec.client || null, requiresCredentials: spec.requiresCredentials === true });
      return { id: spec.id, scopes: spec.scopes.slice() };
    },

    invoke(connectorId, operation, args) {
      const c = connectors.get(connectorId);
      if (!c) return { ok: false, connector: connectorId, reason: 'not_connected' };
      if (c.scopes.indexOf(operation) === -1) return { ok: false, connector: connectorId, reason: 'scope_exceeded' };
      if (c.requiresCredentials && (!c.client || typeof c.client.call !== 'function')) {
        return { ok: false, connector: connectorId, reason: 'credentials_unavailable' };
      }
      if (!c.client || typeof c.client.call !== 'function') {
        return { ok: false, connector: connectorId, reason: 'client_missing' };
      }
      try {
        const result = c.client.call(operation, args);
        if (result && result.ok) return { ok: true, connector: connectorId, result };
        return { ok: false, connector: connectorId, reason: 'client_refused', result };
      } catch (err) {
        return { ok: false, connector: connectorId, reason: 'client_error', detail: err && err.message ? err.message : String(err) };
      }
    },
  };
}

module.exports = { createConnectorHub };
