'use strict';
const test = require('node:test');
const assert = require('node:assert');

// Red-first, lane 67ah (interview Q4): the credential vault gains an
// authorization model. Secrets stay in the existing OS-backed store; this
// layer decides WHEN a stored credential may be read: a session grant, a
// trusted period that expires automatically, an immediate re-lock, and a
// malformed or missing authorization record that fails closed. No secret
// value ever passes through this layer; it sees ids and timestamps only.

const { createCredentialAuthorizations } = require('../src/credential-authorization');

const HOUR = 3600000;
const DAY = 24 * HOUR;

function makeStore(opts) {
  const files = new Map();
  const fs = {
    existsSync: (p) => files.has(p),
    readFileSync: (p) => { if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } return files.get(p); },
    writeFileSync: (p, d) => files.set(p, d),
    unlinkSync: (p) => { files.delete(p); },
  };
  let now = opts && opts.now ? opts.now : 1700000000000;
  const a = createCredentialAuthorizations({ fs, dir: '/vault/auth', clock: () => now, log: () => {} });
  return { a, files, advance: (ms) => { now += ms; } };
}

test('red: a trusted period authorizes reads until it expires', () => {
  const s = makeStore();
  const set = s.a.setAuthorization('conn-github', { kind: 'period', durationMs: HOUR });
  assert.equal(set.ok, true, set.reason || 'set failed');
  assert.equal(s.a.readAuthorized('conn-github').authorized, true);
  s.advance(HOUR + 1);
  const r = s.a.readAuthorized('conn-github');
  assert.equal(r.authorized, false);
  assert.equal(r.reason, 'authorization_expired');
});

test('red: a session grant holds until an explicit re-lock, which is immediate', () => {
  const s = makeStore();
  assert.equal(s.a.setAuthorization('conn-x', { kind: 'session' }).ok, true);
  assert.equal(s.a.readAuthorized('conn-x').authorized, true);
  s.advance(90 * DAY);
  assert.equal(s.a.readAuthorized('conn-x').authorized, true, 'a session grant has no time expiry');
  const re = s.a.relock('conn-x');
  assert.equal(re.ok, true, re.reason || 'relock failed');
  const after = s.a.readAuthorized('conn-x');
  assert.equal(after.authorized, false);
  assert.equal(after.reason, 'relocked');
});

test('red: fail-closed on bad requests and impossible periods', () => {
  const s = makeStore();
  assert.equal(s.a.setAuthorization('conn-x', { kind: 'banana' }).reason, 'bad_request');
  assert.equal(s.a.setAuthorization('conn-x', { kind: 'period', durationMs: 30000 }).reason, 'bad_duration');
  assert.equal(s.a.setAuthorization('conn-x', { kind: 'period', durationMs: 31 * DAY }).reason, 'bad_duration');
  assert.equal(s.a.setAuthorization('', { kind: 'session' }).reason, 'bad_request');
  assert.equal(s.a.relock('conn-never').ok, false, 'relocking something never authorized is refused, not invented');
});

test('red: no record means authorized-by-default, and malformed records fail closed', () => {
  const s = makeStore();
  assert.equal(s.a.readAuthorized('conn-y').authorized, true, 'existing credentials keep working without an authorization record');
  assert.equal(s.a.readAuthorized('conn-y').reason, 'no_authorization_record');
  const other = makeStore();
  other.files.set('/vault/auth/auth-conn-z.json', '{not json');
  const r = other.a.readAuthorized('conn-z');
  assert.equal(r.authorized, false);
  assert.equal(r.reason, 'authorization_invalid');
});

test('red: clearing an authorization goes with removing the credential', () => {
  const s = makeStore();
  s.a.setAuthorization('conn-w', { kind: 'period', durationMs: DAY });
  assert.equal(s.a.clearAuthorization('conn-w').ok, true);
  assert.equal(s.a.readAuthorized('conn-w').authorized, true, 'removal restores the default: no record, authorized');
});
