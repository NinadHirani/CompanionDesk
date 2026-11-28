'use strict';

// Batch 65 lane B: clock and skew hardening in the token lifecycle
// helpers. Two invariants the helpers never stated: applyRefresh must not
// mint an expiry from a broken clock (a non-finite now must be refused,
// fail closed, because a NaN expiry is silently treated by needsRefresh
// as "no known expiry" and the token goes permanently dead), and
// needsRefresh must not let a negative or non-finite skew move the
// refresh window AFTER the real expiry (a caller error there would delay
// every refresh; the documented fallback for an unusable skew is the
// 60-second default).

const { test } = require('node:test');
const assert = require('node:assert');
const tokens = require('../src/connector-tokens.js');

function blob(overrides) {
  return Object.assign({
    client_id: 'cid', client_secret: 'secret', access_token: 'at-1',
    refresh_token: 'rt-1', expires_at: 1000,
  }, overrides || {});
}

test('applyRefresh refuses a non-finite now instead of minting a NaN expiry', () => {
  const nan = tokens.applyRefresh(blob(), { access_token: 'at-2', expires_in: 3600 }, NaN);
  assert.equal(nan.ok, false, 'a NaN clock must not mint expires_at NaN');
  const inf = tokens.applyRefresh(blob(), { access_token: 'at-2', expires_in: 3600 }, Infinity);
  assert.equal(inf.ok, false, 'an infinite clock must not mint an infinite expiry');
});

test('a finite clock still mints a real expiry (no over-tightening)', () => {
  const r = tokens.applyRefresh(blob(), { access_token: 'at-2', expires_in: 3600 }, 5000);
  assert.equal(r.ok, true);
  assert.equal(r.blob.expires_at, 3605000);
});

test('needsRefresh falls back to the default skew for an unusable skew', () => {
  const b = blob({ expires_at: 200000 });
  assert.equal(tokens.needsRefresh(b, 199999, -1), true, 'a negative skew must not delay refresh past expiry');
  assert.equal(tokens.needsRefresh(b, 199999, Infinity), true, 'a non-finite skew falls back to the 60s default');
});
