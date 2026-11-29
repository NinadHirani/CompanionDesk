'use strict';
// Red-first (29 Nov 2026, lane 67cj): selectMemories is the layer the app
// actually uses to choose prompt memories, and its sensitive filter was
// `.filter((m) => !m.sensitive)`: one corrupt row in the memories array
// (null, undefined, a non-object entry) threw inside the filter and took
// down the whole prompt build, so a single bad store row could kill every
// chat turn. The filter exists to be defensive; it must also skip
// non-object entries and keep serving the valid rows.
const test = require('node:test');
const assert = require('node:assert');
const { selectMemories, buildPersona } = require('../src/persona.js');

test('a corrupt memory row cannot crash memory selection', () => {
  const memories = [
    null,
    undefined,
    42,
    'not an object',
    { section: 'Preferences', text: 'prefers quiet mornings' },
  ];
  const out = selectMemories(memories, 'what do I prefer?', { task: 'chat' });
  assert.ok(Array.isArray(out), 'selection still returns an array');
  assert.equal(out.length, 1, 'the corrupt rows are skipped, the valid one stays');
  assert.equal(out[0].text, 'prefers quiet mornings');
});

test('a corrupt memory row cannot crash the whole prompt build', () => {
  const result = buildPersona({
    settings: { tone: 'direct', brevity: 'short', language: 'English', assistant_name: 'Desk' },
    memories: [null, { section: 'Goals', text: 'ship CompanionDesk' }],
    contextPack: 'Context pack (today: Sun Nov 29, 2026)',
    question: 'what is my goal?',
  });
  assert.equal(typeof result.system, 'string');
  assert.ok(result.prompt.includes('ship CompanionDesk'), 'the valid memory still reaches the prompt');
});
