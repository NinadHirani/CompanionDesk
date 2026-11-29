'use strict';

// Lane 68ar (29 Nov 2026): cross-device architecture, spec section 13.

const test = require('node:test');
const assert = require('node:assert');
const { createCrossDevice } = require('../src/companion-crossdevice');

const encryptor = {
  encrypt: (s) => `ENC[${Buffer.from(s).toString('base64')}]`,
  decrypt: (s) => Buffer.from(s.replace(/^ENC\[/, '').replace(/\]$/, ''), 'base64').toString('utf8'),
};

const CONTINUITY = { tasks: ['t1', 't2'], memoryRefs: ['m1'], session: 'abc' };

test('pairing needs explicit confirmation on the primary device; unconfirmed devices cannot sync', () => {
  const d = createCrossDevice({});
  assert.equal(d.pair('mac', { platform: 'darwin' }).status, 'pending_pair');
  assert.equal(d.sync('mac', CONTINUITY).ok, false);
  assert.equal(d.sync('mac', CONTINUITY).reason, 'not_paired');
  assert.equal(d.confirmPair('mac').status, 'paired');
  assert.equal(d.status().devices.length, 1);
});

test('offline-first: sync is an explicit encrypted handoff, never an implicit network call', () => {
  const noEncryptor = createCrossDevice({});
  noEncryptor.pair('mac', {}); noEncryptor.confirmPair('mac');
  const refused = noEncryptor.sync('mac', CONTINUITY);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'encryption_unavailable');   // nothing leaves unencrypted

  const d = createCrossDevice({ encryptor });
  d.pair('mac', {}); d.confirmPair('mac');
  const blob = d.sync('mac', CONTINUITY).blob;
  assert.match(blob, /^ENC\[/);
  const other = createCrossDevice({ encryptor });
  other.pair('mac', {}); other.confirmPair('mac');
  const imported = other.receive(blob);
  assert.deepEqual(imported, CONTINUITY);
});

test('revocation is immediate: an unpaired device neither sends nor receives', () => {
  const d = createCrossDevice({ encryptor });
  d.pair('mac', {}); d.confirmPair('mac');
  d.unpair('mac');
  assert.equal(d.sync('mac', CONTINUITY).reason, 'revoked');
  assert.equal(d.status().devices.length, 0);
  const blob = `ENC[${Buffer.from(JSON.stringify(CONTINUITY)).toString('base64')}]`;
  assert.equal(d.receive(blob).ok, false);
  assert.equal(d.receive(blob).reason, 'no_paired_device');
});

test('unknown devices cannot receive either', () => {
  const d = createCrossDevice({ encryptor });
  const r = d.receive('anything');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no_paired_device');
});
