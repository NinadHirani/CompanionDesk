'use strict';

// Reliability pin for the speech-output machine: engine.speak can throw
// synchronously (the OS synthesizer can refuse an utterance outright).
// start() flips the phase to speaking before calling the engine, so an
// unguarded throw wedged the machine: isSpeaking() stayed true, no settle
// ever fired, and every later start was refused as already_speaking. The
// machine must fail closed instead, the same allowlisted way an engine
// error callback does, and a later start must work again.

const test = require('node:test');
const assert = require('node:assert');
const { createSpeechOutput } = require('../renderer/speech-output');

function boomEngine() {
  return { speak() { throw new Error('engine refused synchronously'); }, cancel() {} };
}

test('a synchronous engine failure fails closed instead of wedging speaking', () => {
  const settledCalls = [];
  const m = createSpeechOutput({
    engine: boomEngine(), enabled: () => true, now: () => 0,
    onSettled: (s) => settledCalls.push(s),
  });
  let res;
  assert.doesNotThrow(() => { res = m.start('hello', { userInitiated: true }); }, 'start must not throw');
  assert.equal(res.ok, false, 'start must fail closed');
  assert.equal(res.reason, 'synthesis_failed', 'the refusal must use the allowlisted failure code');
  assert.equal(m.isSpeaking(), false, 'the machine must not stay in the speaking phase');
  assert.equal(m.state().phase, 'failed');
  assert.equal(m.state().failure, 'synthesis_failed');
  assert.equal(settledCalls.length, 1, 'onSettled fires exactly once');
});

test('a start after a synchronous engine failure works again', () => {
  let throwing = true;
  const engine = { speak(t, h) { if (throwing) throw new Error('boom'); }, cancel() {} };
  const m = createSpeechOutput({ engine, enabled: () => true, now: () => 0 });
  m.start('first', { userInitiated: true });
  throwing = false;
  const res = m.start('second', { userInitiated: true });
  assert.equal(res.ok, true, 'a retry must not be refused as already_speaking');
  assert.equal(m.isSpeaking(), true);
});

// Lane 67bu: the same wedge class on the stop path. stop() flips the phase
// to cancelled, then calls engine.cancel() and only afterwards fires
// onSettled. An engine whose cancel throws synchronously would propagate a
// raw exception to the caller and never settle, wedging the visible
// playback state exactly the way the speak throw once wedged the phase.
test('a synchronous engine cancel failure must not wedge the machine', () => {
  const settledCalls = [];
  let throwing = true;
  const handlers = [];
  const engine = {
    speak(t, h) { handlers.push(h); },
    cancel() { if (throwing) throw new Error('cancel refused synchronously'); },
  };
  const m = createSpeechOutput({
    engine, enabled: () => true, now: () => 0,
    onSettled: (s) => settledCalls.push(s),
  });
  const started = m.start('hello', { userInitiated: true });
  assert.equal(started.ok, true);
  let res;
  assert.doesNotThrow(() => { res = m.stop(); }, 'stop must not propagate an engine.cancel throw');
  assert.equal(m.isSpeaking(), false, 'the machine must not stay in the speaking phase');
  assert.equal(m.state().phase, 'cancelled', "the machine's own terminal decision stands");
  assert.equal(settledCalls.length, 1, 'onSettled fires exactly once despite the engine throw');
  // The machine's terminal decision must not resurrect from the engine.
  handlers[0].onEnd();
  assert.equal(m.state().phase, 'cancelled');
  // A later start must work again: nothing is wedged.
  throwing = false;
  const again = m.start('second', { userInitiated: true });
  assert.equal(again.ok, true, 'a retry must not be refused as already_speaking');
  assert.equal(m.isSpeaking(), true);
});
