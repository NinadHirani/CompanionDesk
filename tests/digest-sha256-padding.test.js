'use strict';
// Lane 67bv red-first guards: sha256OfBytes must pad exactly per FIPS 180-4.
// The padding length was computed as (((len + 9) >> 6) + 1) << 6, which adds a
// whole extra 64-byte block whenever (len + 9) is itself a multiple of 64
// (input lengths 55, 119, 183, ...). The FIPS length field then sits one block
// later than the standard requires, so the digest disagrees with every
// standard SHA-256 implementation for those inputs, breaking the module's own
// contract ("self-contained FIPS 180-4 SHA-256") and any cross-check of an
// approval/audit digest against an external tool. Classic short vectors
// ('' and 'abc') never hit the edge; these vectors pin it.
const { test } = require('node:test');
const assert = require('node:assert');
const { sha256Hex } = require('../src/digest.js');

test('sha256Hex matches FIPS 180-4 across the padding edge, including len 55 mod 64', () => {
  const vectors = [
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    // len 55: (55 + 9) == 64, the exact edge the old formula over-padded.
    ['a'.repeat(55), '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
    // len 119: (119 + 9) == 128, the same edge one block up.
    ['a'.repeat(119), '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
  ];
  for (const [input, expected] of vectors) {
    assert.equal(sha256Hex(input), expected, `sha256Hex of a ${input.length}-byte input must match FIPS 180-4`);
  }
});
