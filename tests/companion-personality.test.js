'use strict';

// Lane 68ah (29 Nov 2026): personality/behavior module, spec section 5.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionPersonality, CORE_TRAITS } = require('../src/companion-personality');

test('core traits encode the spec and are locked', () => {
  const p = createCompanionPersonality();
  assert.deepEqual(p.describe(), CORE_TRAITS);
  assert.equal(CORE_TRAITS.genuine, true);
  assert.equal(CORE_TRAITS.respectfullyDisagrees, true);
  assert.equal(CORE_TRAITS.notExcessivelyFlattering, true);
  assert.equal(CORE_TRAITS.noForcedGreetings, true);
  assert.throws(() => createCompanionPersonality({ overrides: {} }), /personality_locked/);
  assert.equal(p.isModelIndependent(), true);   // personality survives a model swap
});

test('classifyContext and adaptive tone follow the spec', () => {
  const p = createCompanionPersonality();
  assert.equal(p.classifyContext({ kind: 'career' }), 'work');
  assert.equal(p.classifyContext({ domain: 'technical' }), 'technical');
  assert.equal(p.classifyContext({ stakes: 'high' }), 'serious');   // serious outranks
  assert.equal(p.classifyContext({}), 'everyday');
  const serious = p.toneFor('serious');
  assert.equal(serious.humor, 'none');                              // humor only when appropriate
  assert.equal(serious.register, 'calm-direct');
  assert.equal(p.toneFor('work').register, 'professional');
  assert.equal(p.toneFor('technical').precision, 'highest');
  assert.equal(p.toneFor('everyday').register, 'relaxed-friendly');
  for (const c of p.contexts()) assert.equal(p.toneFor(c).flattery, 'none');
});

test('no forced greetings and no blind agreement', () => {
  const p = createCompanionPersonality();
  assert.equal(p.greetingGate([]), 'allow');                        // first contact may greet
  assert.equal(p.greetingGate(['user: hi']), 'skip');               // never again mid-session
  assert.equal(p.agreeJudgment({ supports: true }), 'concede');
  assert.equal(p.agreeJudgment({ supports: false }), 'pushback');   // willing to disagree
  assert.equal(p.agreeJudgment({}), 'verify');                      // honest, not fake agreement
});
