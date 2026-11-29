'use strict';

// Lane 67bl (29 Nov 2026), red-first. Decision D3 (docs/M4_MEMORY_DECISIONS.md,
// resolved 24 Nov 2026) says ANY screen-derived ask retrieves ZERO memory by
// default: "derivedFrom: 'screen' forces the vision budget (0) whatever the
// task, so an ask whose content came from a captured screen can never pull
// memory by default." The retrieval core enforces that in selectForTask, but
// the WIRED product path is persona.selectMemories, which until this lane
// looked only at the task budget: a screen-derived ask routed through the
// chat path (task 'chat') would have retrieved memory, relying entirely on
// every caller remembering to hardcode task 'vision'. This lane moves the
// forcing INTO the product selection layer so the contract holds at the
// layer the app actually uses, not just at a call site.

const test = require('node:test');
const assert = require('node:assert');
const { renderContextPack, selectMemories, buildPersona } = require('../src/persona');

const pack = renderContextPack({
  today: '2026-11-29',
  courses: [{ name: 'Quantum Computing', code: 'CS402' }],
  due: [],
});

const MEM = [
  { section: 'Goals', text: 'Aim for a 9 in every course' },
  { section: 'Preferences', text: 'Never schedule anything before 10am' },
  { section: 'Constraints', text: 'No studying on Sundays' },
  { section: 'Routines', text: 'I study best late at night' },
  { section: 'Facts', text: 'I am applying to a quantum computing masters abroad' },
];

test('RED first, then the contract: derivedFrom screen forces the zero budget at the product layer whatever the task', () => {
  // chat budget is 12 and the question matches always-on sections, so without
  // the forcing this selects memories.
  assert.deepEqual(
    selectMemories(MEM, 'what are my preferences and goals', { task: 'chat', derivedFrom: 'screen' }),
    [],
    'screen-derived chat ask must retrieve zero memory'
  );
  // A nonzero non-chat budget is forced to zero too.
  assert.deepEqual(
    selectMemories(MEM, 'what are my goals', { task: 'goal', derivedFrom: 'screen' }),
    [],
    'screen-derived goal ask must retrieve zero memory'
  );
  // The default task must be covered as well: no task given, screen-derived.
  assert.deepEqual(
    selectMemories(MEM, 'anything about my preferences', { derivedFrom: 'screen' }),
    [],
    'screen-derived default-task ask must retrieve zero memory'
  );
});

test('a non-screen ask keeps its budget: the forcing fires on derivedFrom screen only', () => {
  const got = selectMemories(MEM, 'what are my preferences and goals', { task: 'chat' });
  assert.ok(got.length > 0, 'a plain chat ask still selects memory');
  assert.ok(
    got.some((m) => m.text === 'Never schedule anything before 10am'),
    'always-on preferences still surface for a plain chat ask'
  );
});

test('buildPersona honors derivedFrom screen: no memory lines reach the local prompt, cloud fallback unchanged', () => {
  const p = buildPersona({
    settings: { assistant_name: '', user_name: 'Ninad', tone: 'warm', brevity: 'short', language: 'English', cloud_personal: false, learn_from_activity: false },
    skills: [],
    task: 'chat',
    derivedFrom: 'screen',
    memories: MEM,
    contextPack: pack,
    question: 'What is on this screen?',
  });
  assert.ok(!p.prompt.includes('Aim for a 9'), 'no goals in a screen-derived chat ask');
  assert.ok(!p.prompt.includes('Never schedule'), 'no preferences in a screen-derived chat ask');
  assert.ok(!p.prompt.includes('No studying'), 'no constraints in a screen-derived chat ask');
  assert.ok(!p.prompt.includes('late at night'), 'no routines in a screen-derived chat ask');
  assert.ok(!p.prompt.includes('quantum computing masters'), 'no facts in a screen-derived chat ask');
  // The settings-sourced name line is NOT memory: D3 governs retrieval, and
  // the existing vision guardrail (tests/persona.test.js) keeps the name too.
  // The cloud fallback stays minimized and still excludes everything personal.
  assert.ok(p.cloud, 'cloud fallback exists when cloud_personal is off');
  assert.ok(!p.cloud.prompt.includes('Aim for a 9'), 'no goals in the minimized cloud prompt');
  assert.ok(!p.cloud.prompt.includes('Name: Ninad'), 'no name in the minimized cloud prompt');
});

test('buildPersona without derivedFrom is byte-for-byte unchanged in behaviour', () => {
  const p = buildPersona({
    settings: { assistant_name: '', user_name: 'Ninad', tone: 'warm', brevity: 'short', language: 'English', cloud_personal: true, learn_from_activity: false },
    skills: [],
    task: 'chat',
    memories: MEM,
    contextPack: pack,
    question: 'What are my preferences?',
  });
  assert.ok(p.prompt.includes('Never schedule'), 'a plain chat ask still carries preferences');
  assert.equal(p.cloud, null, 'cloud_personal on keeps the cloud in the full prompt');
});
