'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'renderer', 'planner-panel.js');
const src = fs.readFileSync(FILE, 'utf8');
const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

test('source guards: textContent only, three channels, labelled controls, live status', () => {
  assert.equal(code.includes('innerHTML'), false);
  assert.equal(code.includes('outerHTML'), false);
  assert.equal(code.includes('insertAdjacentHTML'), false);
  assert.equal(code.includes('eval('), false);
  const channels = Array.from(new Set((code.match(/a\.planner_[A-Za-z]+/g) || [])));
  assert.deepEqual(channels.sort(), ['a.planner_propose', 'a.planner_requestRun', 'a.planner_status']);
  assert.match(src, /panel\.setAttribute\('aria-label', 'Command bar'\)/);
  assert.match(src, /input\.setAttribute\('aria-label', 'What should I do\?'\)/);
  assert.match(src, /status\.setAttribute\('aria-live', 'polite'\)/);
  assert.match(src, /status\.setAttribute\('role', 'status'\)/);
  // The page may send only a request string or a proposal id.
  assert.match(code, /planner_propose\(\{ request \}\)/);
  assert.match(code, /planner_requestRun\(\{ proposalId: currentId \}\)/);
  assert.match(code, /planner_status\(\{ runId \}\)/);
  assert.match(src, /output\.setAttribute\('aria-label', 'Result'\)/);
});

test('index.html loads the panel after the schedules panel', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(html.indexOf('planner-panel.js') > html.indexOf('schedules-panel.js'));
});

// ---- a tiny stand-in DOM, enough for this panel ----
class Node {
  constructor(tag) { this.tagName = tag; this.children = []; this._text = ''; this.attrs = {}; this.listeners = {}; this.hidden = false; this.disabled = false; this.value = ''; this.id = ''; this.className = ''; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; }
  get firstChild() { return this.children[0] || null; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  focus() { Node.focused = this; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  find(pred) { if (pred(this)) return this; for (const c of this.children) { const r = c.find(pred); if (r) return r; } return null; }
  querySelector(sel) { const id = sel.replace('#', ''); return this.find((n) => n.id === id); }
  async fire(type, ev) { for (const f of this.listeners[type] || []) await f(ev || {}); }
}

function mount(fake) {
  const body = new Node('body');
  const ask = new Node('main');
  ask.id = 'view-ask';
  body.appendChild(ask);
  global.document = {
    readyState: 'complete', body,
    createElement: (t) => new Node(t),
    getElementById: (id) => body.find((n) => n.id === id),
    addEventListener() {},
  };
  global.window = { companiondesk: fake };
  delete require.cache[require.resolve('../renderer/errors.js')];
  require('../renderer/errors.js');
  delete require.cache[FILE];
  require(FILE);
  const panel = body.find((n) => n.id === 'planner-panel');
  return { body, panel, input: body.find((n) => n.id === 'planner-request'), plan: body.find((n) => n.id === 'planner-plan'), status: body.find((n) => n.id === 'planner-status'), card: body.find((n) => n.id === 'planner-card') };
}
function unmount() { delete global.document; delete global.window; }

const PLAN = { ok: true, proposalId: 'p-aaaaaaaa', proposal: { kind: 'plan', executable: false, summary: 'Show my week', steps: [
  { id: 's1', tool: 'calendar_upcoming', args: { days: 7 }, why: 'read the calendar', capability: 'read_only', needsApproval: false },
  { id: 's2', tool: 'note_make', args: { title: 'x' }, why: 'save it', capability: 'reversible_write', needsApproval: true },
] } };

test('does nothing when the channels are missing', () => {
  const m = mount({ planner_propose: () => {}, planner_requestRun: () => {} })
  assert.equal(m.panel, null);
  unmount();
  const m2 = mount(undefined);
  assert.equal(m2.panel, null);
  unmount();
});

test('plan flow: sends only { request }, shows steps as text, flags approval steps, offers Run', async () => {
  const sent = [];
  const m = mount({ planner_propose: async (p) => { sent.push(p); return PLAN; }, planner_requestRun: async () => ({ ok: true }) , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  assert.equal(m.panel.attrs['aria-label'], 'Command bar');
  assert.equal(m.panel.parent.id, 'view-ask');
  assert.equal(m.panel.className, 'card planner-panel');
  m.input.value = '  what is on my calendar  ';
  await m.plan.fire('click');
  assert.deepEqual(sent, [{ request: 'what is on my calendar' }]);
  assert.equal(m.card.hidden, false);
  const text = m.card.textContent;
  assert.match(text, /Proposed plan/);
  assert.match(text, /calendar_upcoming/);
  assert.match(text, /read only/);
  assert.match(text, /asks for your approval before it acts/);
  assert.match(text, /Nothing has run/);
  const run = m.body.find((n) => n.id === 'planner-run');
  assert.ok(run, 'Run button is offered');
  assert.equal(m.status.attrs['aria-live'], 'polite');
  unmount();
});

test('run flow: sends only { proposalId }, then clears the card', async () => {
  const sent = [];
  const m = mount({ planner_propose: async () => PLAN, planner_requestRun: async (p) => { sent.push(p); return { ok: true, runId: 'run-1', steps: 2 }; } , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  m.input.value = 'x';
  await m.plan.fire('click');
  await m.body.find((n) => n.id === 'planner-run').fire('click');
  assert.deepEqual(sent, [{ proposalId: 'p-aaaaaaaa' }]);
  assert.match(m.status.textContent, /Started|Finished/);
  assert.equal(m.card.hidden, true);
  unmount();
});

test('cancelled dialog and expired plan use friendly wording', async () => {
  let answer = { ok: false, reason: 'not_confirmed' };
  const m = mount({ planner_propose: async () => PLAN, planner_requestRun: async () => answer , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  m.input.value = 'x';
  await m.plan.fire('click');
  await m.body.find((n) => n.id === 'planner-run').fire('click');
  assert.match(m.status.textContent, /Cancelled\. Nothing ran\./);
  assert.equal(m.card.hidden, false, 'a cancelled run keeps the plan so the user can try again');
  answer = { ok: false, reason: 'proposal_unknown' };
  await m.body.find((n) => n.id === 'planner-run').fire('click');
  assert.match(m.status.textContent, /expired or was already used/);
  assert.equal(m.card.hidden, true);
  unmount();
});

test('refusals and thrown errors never show raw codes', async () => {
  const m = mount({ planner_propose: async () => ({ ok: false, reason: 'model_failed' }), planner_requestRun: async () => ({ ok: true }) , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  m.input.value = 'x';
  await m.plan.fire('click');
  assert.match(m.status.textContent, /Ollama/);
  assert.equal(/model_failed/.test(m.status.textContent), false);
  unmount();
  const m2 = mount({ planner_propose: async () => { throw new Error('boom token=SECRET'); }, planner_requestRun: async () => ({}) , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  m2.input.value = 'x';
  await m2.plan.fire('click');
  assert.equal(/SECRET|boom/.test(m2.status.textContent), false);
  unmount();
});

test('empty input asks for text and sends nothing; clarify shows the question without a Run button', async () => {
  const sent = [];
  const m = mount({ planner_propose: async (p) => { sent.push(p); return { ok: true, proposal: { kind: 'clarify', executable: false, clarify: 'Which day?', steps: [] } }; }, planner_requestRun: async () => ({}) , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  await m.plan.fire('click');
  assert.equal(sent.length, 0);
  assert.match(m.status.textContent, /Type what you want done/);
  m.input.value = 'meeting';
  await m.plan.fire('click');
  assert.match(m.card.textContent, /Which day\?/);
  assert.equal(m.body.find((n) => n.id === 'planner-run'), null);
  unmount();
});

test('only one request at a time; hostile text is rendered as text', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  let calls = 0;
  const evil = { ok: true, proposalId: 'p-aaaaaaaa', proposal: { kind: 'plan', executable: false, summary: '<img src=x onerror=alert(1)>', steps: [{ id: 's1', tool: '<script>x</script>', args: {}, why: '<b>why</b>', needsApproval: false }] } };
  const m = mount({ planner_propose: async () => { calls++; await gate; return evil; }, planner_requestRun: async () => ({}) , planner_status: async () => ({ ok: true, status: { state: 'completed', output: [] } }) })
  m.input.value = 'x';
  const first = m.plan.fire('click');
  await m.plan.fire('click');
  assert.equal(calls, 1);
  assert.equal(m.plan.disabled, true);
  release();
  await first;
  assert.equal(m.plan.disabled, false);
  assert.match(m.card.textContent, /<img src=x onerror=alert\(1\)>/);
  const hasHtmlChild = m.card.find((n) => n.tagName === 'img' || n.tagName === 'script');
  assert.equal(hasHtmlChild, null);
  unmount();
});

// ---- following a run and showing its output ----
const REAL_SET = setTimeout;
const tick = () => new Promise((r) => setImmediate(r));
async function until(fn) { for (let i = 0; i < 500; i++) { if (fn()) return true; await new Promise((r) => REAL_SET(r, 2)); } return false; }

test('follows a run: state text, output as text, stops at the end, sends only { runId }', async () => {
  const realSet = global.setTimeout;
  global.setTimeout = (fn) => realSet(fn, 0);
  try {
    const polls = [];
    const script = [
      { ok: true, status: { state: 'running', output: [] } },
      { ok: true, status: { state: 'awaiting_approval', output: [] } },
      { ok: true, status: { state: 'completed', output: [{ stepId: 'a', tool: 'calendar_upcoming', ok: true, text: '2026-12-12 09:00  Standup\n<b>x</b>' }] } },
    ];
    const m = mount({
      planner_propose: async () => PLAN,
      planner_requestRun: async () => ({ ok: true, runId: 'run-1', steps: 1 }),
      planner_status: async (p) => { polls.push(p); return script[Math.min(polls.length - 1, script.length - 1)]; },
    });
    m.input.value = 'x';
    await m.plan.fire('click');
    await m.body.find((n) => n.id === 'planner-run').fire('click');
    assert.equal(await until(() => /Finished/.test(m.status.textContent)), true);
    assert.deepEqual(polls[0], { runId: 'run-1' });
    const out = m.body.find((n) => n.id === 'planner-output');
    assert.equal(out.hidden, false);
    assert.equal(out.attrs['aria-label'], 'Result');
    assert.match(out.textContent, /2026-12-12 09:00  Standup/);
    assert.match(out.textContent, /<b>x<\/b>/);
    assert.equal(out.find((n) => n.tagName === 'b'), null);
    const after = polls.length;
    await tick(); await tick();
    assert.equal(polls.length, after, 'polling stops once the run is finished');
    assert.equal(polls.length, 3);
  } finally { global.setTimeout = realSet; unmount(); }
});

test('a new plan cancels the old follower; repeated status failures end politely', async () => {
  const realSet = global.setTimeout;
  global.setTimeout = (fn) => realSet(fn, 0);
  try {
    let polls = 0;
    const m = mount({
      planner_propose: async () => PLAN,
      planner_requestRun: async () => ({ ok: true, runId: 'run-1' }),
      planner_status: async () => { polls++; return { ok: false, reason: 'status_failed' }; },
    });
    m.input.value = 'x';
    await m.plan.fire('click');
    await m.body.find((n) => n.id === 'planner-run').fire('click');
    assert.equal(await until(() => /Could not read the progress/.test(m.status.textContent)), true);
    assert.equal(polls, 3);
    assert.equal(/status_failed/.test(m.status.textContent), false);
  } finally { global.setTimeout = realSet; unmount(); }
});

test('drafting a new plan hides the previous result', async () => {
  const realSet = global.setTimeout;
  global.setTimeout = (fn) => realSet(fn, 0);
  try {
    const m = mount({
      planner_propose: async () => PLAN,
      planner_requestRun: async () => ({ ok: true, runId: 'run-1' }),
      planner_status: async () => ({ ok: true, status: { state: 'completed', output: [{ stepId: 'a', tool: 't', ok: true, text: 'old result' }] } }),
    });
    m.input.value = 'x';
    await m.plan.fire('click');
    await m.body.find((n) => n.id === 'planner-run').fire('click');
    assert.equal(await until(() => /Finished/.test(m.status.textContent)), true);
    await m.plan.fire('click');
    assert.equal(m.body.find((n) => n.id === 'planner-output').hidden, true);
  } finally { global.setTimeout = realSet; unmount(); }
});
