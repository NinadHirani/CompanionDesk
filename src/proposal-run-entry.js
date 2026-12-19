'use strict';

// Operator-core G1.2 (master plan), recorded owner decision D1-LIFT.
//
// On 11 Dec 2026 Ninad approved model-planned runs ("approved for all") for
// plans HE approves. This module is the second run entry point. It does not
// weaken any other gate:
//
//   - The renderer holds only a proposal ID. It never sends steps, tools or
//     arguments. Proposals live in main, were produced by the planner, and
//     are RE-VALIDATED here against the tool registry before anything runs.
//   - The run starts only after a NATIVE, main-side confirmation dialog the
//     renderer cannot click. The dialog shows the exact steps. The safe
//     default is Cancel. A presenter failure is a cancel.
//   - Audit first: a durable user-intent entry (action run.request, source
//     proposal_dialog) is appended BEFORE driver.run(). If the append fails,
//     nothing starts.
//   - Approval levels follow the policy engine exactly: sensitive or
//     critical tools need a fresh one-time approval per call; everything
//     else runs on the grant the user's confirmation creates.
//   - The driver still enforces everything it enforced: registry existence,
//     capability, args schema, policy, per-step approvals (the Stage C
//     native dialog), emergency stop. Kind is always 'user'.
//   - A step runs only if main supplied an executor for that tool name. A
//     tool with no executor refuses the whole plan (no_executor).
//   - A proposal is single use and expires. While its dialog is open, a
//     second request for it is refused (busy).
//
// Pure module: no requires, no I/O, no timers. Everything is injected.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionProposalRunEntry = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SOURCE = 'proposal_dialog';
  const DEFAULT_TTL_MS = 15 * 60 * 1000;
  const DEFAULT_MAX_STORED = 8;
  const MAX_STEPS = 8;
  const GRANT_TTL_MS = 10 * 60 * 1000;
  const MAX_GOAL = 200;
  const MAX_FIELD = 160;
  const MAX_ARGS_CHARS = 240;
  const TITLE = 'CompanionDesk: run this plan?';
  const BUTTONS = ['Run this plan', 'Cancel'];
  const ID_RE = /^p-[0-9a-f]{8,32}$/;

  function isPlain(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const p = Object.getPrototypeOf(v);
    return p === Object.prototype || p === null;
  }
  function bounded(t, n) {
    const s = String(t === undefined || t === null ? '' : t);
    return s.length > n ? s.slice(0, n) + '\u2026' : s;
  }

  // Pure copy for the native dialog. Bounded so a hostile plan cannot
  // flood it.
  function buildPlanConfirmPrompt({ goal, steps }) {
    const lines = steps.map((s, i) => {
      let a;
      try { a = JSON.stringify(s.args); } catch (e) { a = '(unprintable)'; }
      const note = s.needsApproval ? ', asks again before it acts' : (s.capability === 'read_only' ? ', read only' : ', small reversible change');
      return (i + 1) + '. ' + bounded(s.tool, MAX_FIELD) + ' [' + bounded(s.capability, 40) + note + ']' +
        (a && a !== '{}' ? ' ' + bounded(a, MAX_ARGS_CHARS) : '');
    });
    return {
      title: TITLE,
      message: bounded(goal, MAX_GOAL),
      detail: 'This plan was drafted by the local model. It will run these steps in order:\n\n' + lines.join('\n') +
        '\n\nSteps that change anything ask for your approval again before they act. Cancel runs nothing.',
      buttons: BUTTONS.slice(),
    };
  }

  function createProposalRunEntry({ driver, audit, registry, executors, confirm, now, randomHex, ttlMs, maxStored, grantTool } = {}) {
    if (!driver || typeof driver.run !== 'function') throw new Error('proposal run entry requires a run driver');
    if (!audit || typeof audit.append !== 'function') throw new Error('proposal run entry requires a durable audit');
    if (!registry || typeof registry.get !== 'function' || typeof registry.validateArgs !== 'function') throw new Error('proposal run entry requires a registry');
    if (!isPlain(executors)) throw new Error('proposal run entry requires an executors map');
    if (typeof confirm !== 'function') throw new Error('proposal run entry requires a confirm function');
    if (typeof now !== 'function') throw new Error('proposal run entry requires a clock');
    if (typeof randomHex !== 'function') throw new Error('proposal run entry requires randomHex');
    const ttl = Number.isInteger(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS;
    const cap = Number.isInteger(maxStored) && maxStored > 0 ? maxStored : DEFAULT_MAX_STORED;

    const store = new Map(); // id -> { proposal, at }
    const locked = new Set();

    function evict() {
      const t = now();
      for (const [id, e] of store) if (t - e.at > ttl) store.delete(id);
      while (store.size > cap) store.delete(store.keys().next().value);
    }

    // Keep a proposal the planner produced so the user can run it later.
    function remember(proposal) {
      if (!isPlain(proposal) || proposal.kind !== 'plan' || proposal.executable !== false || !Array.isArray(proposal.steps) || proposal.steps.length === 0) {
        return { ok: false, reason: 'proposal_invalid' };
      }
      evict();
      const id = 'p-' + String(randomHex(8));
      if (!ID_RE.test(id)) return { ok: false, reason: 'id_invalid' };
      store.set(id, { proposal: JSON.parse(JSON.stringify(proposal)), at: now() });
      evict();
      return { ok: true, proposalId: id };
    }

    // Re-check a stored proposal against the registry and executors.
    function build(proposal) {
      const steps = proposal.steps;
      if (!Array.isArray(steps) || steps.length === 0 || steps.length > MAX_STEPS) return { ok: false, reason: 'proposal_invalid' };
      const plan = [];
      const view = [];
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        if (!isPlain(s) || typeof s.id !== 'string' || typeof s.tool !== 'string' || !isPlain(s.args)) return { ok: false, reason: 'proposal_invalid' };
        const def = registry.get(s.tool);
        if (!def || def.capability === 'forbidden') return { ok: false, reason: 'tool_not_allowed' };
        const v = registry.validateArgs(s.tool, s.args);
        if (!v || v.ok !== true) return { ok: false, reason: 'args_rejected' };
        const factory = Object.prototype.hasOwnProperty.call(executors, s.tool) ? executors[s.tool] : null;
        if (typeof factory !== 'function') return { ok: false, reason: 'no_executor' };
        let run;
        try { run = factory(); } catch (e) { return { ok: false, reason: 'executor_failed' }; }
        if (typeof run !== 'function') return { ok: false, reason: 'executor_failed' };
        // Anything above read-only pauses the run for its own native
        // approval dialog before it can act (the orchestrator's existing
        // needsApproval gate). The proposal's own flag is never trusted:
        // this value comes from the registry definition.
        const needsApproval = def.capability === 'sensitive' || def.critical === true;
        plan.push(needsApproval
          ? { id: s.id, tool: s.tool, args: JSON.parse(JSON.stringify(s.args)), run, needsApproval: true }
          : { id: s.id, tool: s.tool, args: JSON.parse(JSON.stringify(s.args)), run });
        view.push({ tool: s.tool, capability: def.capability, needsApproval, args: s.args });
      }
      return { ok: true, plan, view };
    }

    async function requestRun(req) {
      if (!isPlain(req)) return { ok: false, reason: 'args_invalid' };
      const keys = Object.keys(req);
      if (keys.length !== 1 || keys[0] !== 'proposalId') return { ok: false, reason: 'args_invalid' };
      const id = req.proposalId;
      if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: 'args_invalid' };
      if (locked.has(id)) return { ok: false, reason: 'busy' };
      evict();
      const entry = store.get(id);
      if (!entry) return { ok: false, reason: 'proposal_unknown' };
      locked.add(id);
      try {
        const built = build(entry.proposal);
        if (!built.ok) return built;
        const goal = bounded(typeof entry.proposal.summary === 'string' && entry.proposal.summary.length > 0 ? entry.proposal.summary : 'Planned request', MAX_GOAL);

        // The user gesture: a native dialog in main. Any failure is a no.
        let answer = false;
        try { answer = (await confirm(buildPlanConfirmPrompt({ goal, steps: built.view }))) === true; } catch (e) { answer = false; }
        if (!answer) return { ok: false, reason: 'not_confirmed' };

        // Audit first. No intent entry, no run.
        let intent = null;
        try {
          intent = audit.append({
            actor: 'user',
            action: 'run.request',
            decision: 'allowed',
            detail: { proposal_id: id, source: SOURCE, steps: built.plan.length },
          });
        } catch (e) { intent = null; }
        if (!intent || intent.ok !== true) return { ok: false, reason: 'intent_audit_failed' };

        // The user just confirmed exactly these steps. For the tools among
        // them that need no per-call approval (read-only and reversible
        // writes, never sensitive or critical) that confirmation is the
        // short standing grant the policy engine needs. Sensitive or
        // critical tools get no grant here: they pause for their own
        // per-step approval dialog, exactly as before.
        if (typeof grantTool === 'function') {
          const done = new Set();
          for (const v of built.view) {
            if (v.needsApproval || done.has(v.tool)) continue;
            let g = null;
            try { g = grantTool({ tool: v.tool, ttlMs: GRANT_TTL_MS }); } catch (e) { g = null; }
            if (!g || g.ok !== true) return { ok: false, reason: 'grant_failed' };
            done.add(v.tool);
          }
        }

        store.delete(id); // single use from here on
        const res = driver.run({ goal, plan: built.plan, kind: 'user' });
        if (!res || res.ok !== true) return { ok: false, reason: typeof (res && res.reason) === 'string' ? res.reason.slice(0, 40) : 'driver_refused' };
        return { ok: true, runId: typeof res.runId === 'string' ? res.runId : null, steps: built.plan.length };
      } finally {
        locked.delete(id);
      }
    }

    return { remember, requestRun };
  }

  // A read-only view of a registry limited to tools main can actually
  // execute. The planner is built on this view so the model is only ever
  // offered tools that can run, and a plan can never name one that cannot.
  function createRunnableRegistryView(registry, names) {
    if (!registry || typeof registry.list !== 'function' || typeof registry.get !== 'function' || typeof registry.validateArgs !== 'function') {
      throw new Error('runnable view requires a registry');
    }
    const allowed = new Set(Array.isArray(names) ? names.filter((n) => typeof n === 'string') : []);
    return {
      list: () => registry.list().filter((d) => allowed.has(d.name)),
      get: (n) => (typeof n === 'string' && allowed.has(n) ? registry.get(n) : null),
      validateArgs: (n, a) => (typeof n === 'string' && allowed.has(n) ? registry.validateArgs(n, a) : { ok: false, errors: ['tool_not_runnable'] }),
    };
  }

  return { createProposalRunEntry, createRunnableRegistryView, buildPlanConfirmPrompt, SOURCE };
});
