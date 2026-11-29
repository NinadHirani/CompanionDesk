'use strict';

// Lane 68aj (29 Nov 2026): proactive notification framework, spec section 6.

const test = require('node:test');
const assert = require('node:assert');
const { createProactivePolicy } = require('../src/companion-proactive');
const { createCompanionConfig } = require('../src/companion-config');

function policy(overrides, opts) {
  return createProactivePolicy(Object.assign({ config: createCompanionConfig(overrides) }, opts));
}

const EV = { category: 'task_reminders', at: '2026-11-29T14:00:00+05:30', explanation: 'two tasks idle since morning' };

test('emergency stop, disable, and DND suppress everything, in that order', () => {
  assert.equal(policy({ emergency: { stop: true } }).decide(EV).reason, 'emergency_stop');
  assert.equal(policy({ emergency: { pauseAll: true } }).decide(EV).reason, 'emergency_stop');
  assert.equal(policy({ proactivity: { enabled: false } }).decide(EV).reason, 'disabled');
  assert.equal(policy({ proactivity: { dnd: true } }).decide(EV).reason, 'dnd');
});

test('quiet hours suppress inside the window (overnight wrap) and category switches work', () => {
  assert.equal(policy().decide(Object.assign({}, EV, { at: '2026-11-29T23:00:00+05:30' })).reason, 'quiet_hours');
  assert.equal(policy().decide(Object.assign({}, EV, { at: '2026-11-30T07:30:00+05:30' })).reason, 'quiet_hours');
  assert.equal(policy().decide(EV).deliver, true);                          // 14:00 outside 22:00-09:00
  const off = policy({ proactivity: { categories: { nudges: false } } });
  assert.equal(off.decide({ category: 'nudges', at: EV.at, explanation: 'x' }).reason, 'category_off');
  assert.equal(off.decide(EV).deliver, true);                               // other categories unaffected
});

test('low frequency caps: per category and per day', () => {
  const q = policy();
  for (let i = 0; i < 2; i++) assert.equal(q.decide(EV).deliver, true);     // 2 task_reminders ok
  assert.equal(q.decide(EV).reason, 'rate_limited');                        // 3rd same category capped
  assert.equal(q.decide({ category: 'deadlines', at: EV.at, explanation: 'x' }).deliver, true);
  assert.equal(q.decide({ category: 'blockers', at: EV.at, explanation: 'x' }).reason, 'rate_limited'); // day cap 3
  assert.equal(q.usageFor(EV.at).total, 3);
});

test('explain-why is required; silent frequency delivers nothing', () => {
  const noExp = Object.assign({}, EV, { explanation: undefined });
  const r = policy().decide(noExp);
  assert.equal(r.deliver, false);
  assert.equal(r.reason, 'no_explanation');
  const silent = policy({ proactivity: { frequency: 'silent' } });
  assert.equal(silent.decide(EV).reason, 'rate_limited');
  assert.equal(silent.decide(EV).deliver, false);
});
