'use strict';

// Lane 68aw (29 Nov 2026): companion chat integration (spec section 6 wiring):
// the text pipeline composes personality, memory recall and the privacy
// framework. Text always available; voice is optional and stays out of this
// path entirely.

const test = require('node:test');
const assert = require('node:assert');
const { createCompanionChat } = require('../src/companion-chat');
const { createCompanionPersonality } = require('../src/companion-personality');
const { createCompanionPrivacy } = require('../src/companion-privacy');

function rig() {
  const personality = createCompanionPersonality();
  const now = () => Date.parse('2026-11-29T23:12:00+05:30');
  const privacy = createCompanionPrivacy({ config: { permissions: { tools: ['fs.delete'] } }, now });
  const recall = () => [];
  const chat = createCompanionChat({ personality, privacy, recall });
  return { chat, personality, privacy };
}

test('a text message gets tone directives for its context; no forced greeting after the opener', () => {
  const { chat } = rig();
  const first = chat.handle({ text: 'hey, can you look into this?' });
  assert.equal(first.contextClass, 'everyday');
  assert.equal(first.tone.register, 'relaxed-friendly');
  assert.equal(first.greeting, 'allow');               // first message may offer a greeting
  const next = chat.handle({ text: 'and the deploy?', history: [{ role: 'user' }] });
  assert.equal(next.greeting, 'skip');                 // never an opener over an existing exchange
  const work = chat.handle({ text: 'draft my resume', context: { kind: 'work' } });
  assert.equal(work.tone.register, 'professional');
  assert.equal(work.tone.flattery, 'none');
});

test('memory recall is threaded through and assumed facts are never passed as confirmed', () => {
  const { chat, privacy } = rig();
  const entries = [
    { id: 'm1', key: 'graduation', content: 'Graduates 2027', status: 'confirmed', confidence: 0.95 },
    { id: 'm2', key: 'thesis', content: 'Maybe a thesis on QAOA', status: 'assumed', confidence: 0.5 },
  ];
  const chat2 = createCompanionChat({ personality: createCompanionPersonality(), privacy, recall: () => entries });
  const out = chat2.handle({ text: 'what is my status?' });
  assert.equal(out.memoryUsed.length, 2);
  const confirmed = out.memoryUsed.find((e) => e.id === 'm1');
  const assumed = out.memoryUsed.find((e) => e.id === 'm2');
  assert.equal(confirmed.verified, true);
  assert.equal(assumed.verified, false);               // an assumption must not read as a fact
  assert.equal(out.textOnly, true);                    // text path is complete on its own
});

test('an action proposal for a sensitive tool requires approval and never executes', () => {
  const { chat } = rig();
  const out = chat.proposeAction({ tool: 'fs.delete', action: 'delete folder' });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'confirmation_required');
  assert.equal(out.requiresApproval, true);
  const audit = chat.privacy.audit();
  assert.equal(audit[audit.length - 1].decision, 'denied');
});

test('the chat path never depends on voice being enabled', () => {
  const { chat } = rig();
  const out = chat.handle({ text: 'hello' });
  assert.equal(typeof out.reply, 'object');
  assert.equal(out.textOnly, true);
});
