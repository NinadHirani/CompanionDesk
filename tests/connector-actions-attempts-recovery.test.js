'use strict';
// Lane 67ac: the engine's contract pins `attempts` as the observable count of
// ACTION attempts on a run (the audit trail records one entry per attempt).
// The 401 refresh-and-retry path replaced the result with the retry's own
// requestOnce result, which carries no attempts field, so a recovered 401
// returned attempts: undefined while the audit log showed two action calls.
// Red-first: 1 (the recovery result must carry the count), then two pins of
// the already-correct behaviour (a standing 401 keeps its count; the
// transport-retry recovery keeps its count).

const { test } = require('node:test');
const assert = require('node:assert');
const { createConnectorCatalog } = require('../src/connectors.js');
const adapters = require('../src/connector-adapters.js');
const { createActionEngine } = require('../src/connector-actions.js');

function oauthStack(transport, credential) {
  const catalog = createConnectorCatalog({ clock: () => 0 });
  const engine = createActionEngine({
    catalog: catalog,
    adapters: adapters,
    transport: transport,
    credentialReader: () => credential,
    credentialWriter: () => true,
    onReauthRequired: function () {},
    sleep: async () => {},
  });
  return { catalog, engine };
}

test('a 401 recovered by refresh-and-retry reports the action attempt count', async () => {
  let actionCalls = 0;
  const s = oauthStack(async function (req) {
    if (req.url.indexOf('oauth2.googleapis.com/token') !== -1) {
      return { status: 200, body: JSON.stringify({ access_token: 'at-2', expires_in: 3600 }) };
    }
    actionCalls += 1;
    if (actionCalls === 1) return { status: 401, body: JSON.stringify({ error: 'unauthorized' }) };
    return { status: 200, body: JSON.stringify({ files: [] }) };
  }, JSON.stringify({ client_id: 'cid', client_secret: 'csecret', access_token: 'at-1', refresh_token: 'rt-1', expires_at: 9999999999 }));
  s.catalog.connect('google-drive', { userInitiated: true, scopes: ['files.read'], credentialRef: 'vault:g' });
  const r = await s.engine.run('google-drive', 'list_files', {});
  assert.equal(r.ok, true, 'the refreshed retry succeeds');
  assert.equal(r.attempts, 2, 'original + refresh-retry, matching the two audited action calls');
});

test('a standing 401 keeps its attempt count', async () => {
  let actionCalls = 0;
  const s = oauthStack(async function (req) {
    if (req.url.indexOf('oauth2.googleapis.com/token') !== -1) {
      return { status: 400, body: JSON.stringify({ error: 'invalid_grant' }) };
    }
    actionCalls += 1;
    return { status: 401, body: JSON.stringify({ error: 'unauthorized' }) };
  }, JSON.stringify({ client_id: 'cid', client_secret: 'csecret', access_token: 'at-1', refresh_token: 'rt-1', expires_at: 9999999999 }));
  s.catalog.connect('google-drive', { userInitiated: true, scopes: ['files.read'], credentialRef: 'vault:g' });
  const r = await s.engine.run('google-drive', 'list_files', {});
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
  assert.equal(r.attempts, 1);
});

test('a transport-retry recovery keeps its attempt count', async () => {
  let calls = 0;
  const s = oauthStack(async function () {
    calls += 1;
    if (calls < 3) throw new Error('ECONNRESET');
    return { status: 200, body: JSON.stringify({ files: [] }) };
  }, JSON.stringify({ client_id: 'cid', client_secret: 'csecret', access_token: 'at-1', refresh_token: 'rt-1', expires_at: 9999999999 }));
  s.catalog.connect('google-drive', { userInitiated: true, scopes: ['files.read'], credentialRef: 'vault:g' });
  const r = await s.engine.run('google-drive', 'list_files', {});
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 3);
});
