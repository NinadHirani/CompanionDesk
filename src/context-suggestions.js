'use strict';

// Intelligence & Context Awareness — Suggestion Engine & Anti-Repetition Guard (Decision 4).
//
// Produces up to 3 relevant inline chips from the live ContextSnapshot + recall
// matches, and strictly enforces:
//   - Deduplication & Jaccard similarity guard (blocks repetitive output)
//   - Per-topic cooldown window (default 30 min)
//   - Dismissed-suggestion suppression for the session
//   - Mandatory plain-English `why` explanation
//   - Proactive OS notification decision gating (quiet hours & DND respected)

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionContextSuggestions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULT_COOLDOWN_MS = 30 * 60 * 1000;
  const MAX_SUGGESTIONS = 3;

  function normWords(text) {
    return new Set(
      String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
    );
  }

  function jaccardSimilarity(a, b) {
    const sa = normWords(a);
    const sb = normWords(b);
    if (sa.size === 0 || sb.size === 0) return 0;
    let inter = 0;
    for (const w of sa) if (sb.has(w)) inter += 1;
    return inter / (sa.size + sb.size - inter);
  }

  function createAntiRepetitionGuard({ now = Date.now, cooldownMs = DEFAULT_COOLDOWN_MS, similarityThreshold = 0.72 } = {}) {
    const recent = []; // { id, text, at }
    const dismissed = new Set();

    function shouldAllow({ id, text } = {}) {
      if (id && dismissed.has(id)) return { allow: false, reason: 'dismissed' };
      const t = now();
      // Prune expired cooldowns
      for (let i = recent.length - 1; i >= 0; i--) {
        if (t - recent[i].at >= cooldownMs) recent.splice(i, 1);
      }
      for (const prev of recent) {
        if (id && prev.id === id) return { allow: false, reason: 'cooldown_active' };
        if (text && jaccardSimilarity(text, prev.text) >= similarityThreshold) {
          return { allow: false, reason: 'too_similar_recent' };
        }
      }
      return { allow: true };
    }

    function record({ id, text } = {}) {
      recent.push({ id: id || null, text: String(text || ''), at: now() });
    }

    function dismiss(id) {
      if (id) dismissed.add(id);
      return { ok: true, id };
    }

    return { shouldAllow, record, dismiss, isDismissed: (id) => dismissed.has(id) };
  }

  function createSuggestionEngine({
    now = Date.now,
    cooldownMs = DEFAULT_COOLDOWN_MS,
    proactivePolicy = null,
    onOsNotify = null,
  } = {}) {
    const guard = createAntiRepetitionGuard({ now, cooldownMs });

    function generate({ snapshot = null, recallMatches = [], notifyOs = false, atIso = null } = {}) {
      const candidates = [];
      const cur = snapshot && snapshot.current;

      if (cur && !cur.sensitiveFiltered && cur.activeTab && cur.activeTab.title) {
        candidates.push({
          id: 'tab:' + (cur.activeTab.url || cur.activeTab.title),
          label: 'Summarize active tab',
          prompt: 'Summarize "' + cur.activeTab.title.slice(0, 80) + '"',
          category: 'context_tab',
          why: 'You are currently viewing "' + cur.activeTab.title.slice(0, 60) + '".',
        });
      }

      if (cur && !cur.sensitiveFiltered && cur.activeApp && /code|xcode|terminal|cursor|antigravity/i.test(cur.activeApp.name || '')) {
        candidates.push({
          id: 'dev:' + cur.activeApp.name.toLowerCase(),
          label: 'Check failing CI or notes',
          prompt: 'Help me review recent errors or tasks for ' + cur.activeApp.name,
          category: 'context_dev',
          why: 'You are working inside ' + cur.activeApp.name + '.',
        });
      }

      if (cur && cur.env && cur.env.timeOfDay === 'morning') {
        candidates.push({
          id: 'brief:morning:' + new Date(now()).toISOString().slice(0, 10),
          label: 'Prepare morning briefing',
          prompt: 'Summarize my unread emails and today\'s calendar events.',
          category: 'daily_brief',
          why: 'It is morning — a quick briefing can help plan your day.',
        });
      }

      if (Array.isArray(recallMatches) && recallMatches.length > 0) {
        const top = recallMatches[0];
        candidates.push({
          id: 'recall:' + top.id,
          label: 'Continue previous thread',
          prompt: 'Pick up where we left off on "' + (top.title || top.snippet.slice(0, 40)) + '"',
          category: 'recall',
          why: 'Matches an earlier conversation: "' + (top.title || top.snippet.slice(0, 40)) + '".',
        });
      }

      const accepted = [];
      for (const c of candidates) {
        if (accepted.length >= MAX_SUGGESTIONS) break;
        const gate = guard.shouldAllow({ id: c.id, text: c.prompt });
        if (!gate.allow) continue;
        accepted.push(c);
        guard.record({ id: c.id, text: c.prompt });
      }

      let osNotified = false;
      let osReason = null;
      if (notifyOs === true && accepted.length > 0 && typeof onOsNotify === 'function') {
        const first = accepted[0];
        const decision = proactivePolicy && typeof proactivePolicy.decide === 'function'
          ? proactivePolicy.decide({ category: first.category, at: atIso || new Date(now()).toISOString(), explainWhy: first.why })
          : { deliver: true };
        if (decision && decision.deliver === true) {
          try {
            onOsNotify({ title: 'CompanionDesk Suggestion', body: first.label + ' — ' + first.why });
            osNotified = true;
          } catch (_) { osReason = 'notify_error'; }
        } else {
          osReason = (decision && decision.reason) || 'suppressed';
        }
      }

      return { ok: true, suggestions: accepted, osNotified, osReason };
    }

    function dismiss(id) { return guard.dismiss(id); }

    return { generate, dismiss, guard };
  }

  return {
    DEFAULT_COOLDOWN_MS,
    MAX_SUGGESTIONS,
    jaccardSimilarity,
    createAntiRepetitionGuard,
    createSuggestionEngine,
  };
});
