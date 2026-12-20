'use strict';

// Intelligence & Context Awareness — Local Intent Classifier (Decision 3).
//
// Strict owner policy (Decision 3):
//   - If the user names an explicit tool/command, classify as `explicit_command`.
//   - If the user asks a pure informational question, classify as `question`.
//   - Whenever a user speaks casually or implies an action WITHOUT naming an
//     explicit tool/command (e.g., "I have a meeting with Raj at 4", "this tab
//     is confusing", "deal with my Downloads"), classify as `clarify` and emit
//     a crisp clarifying question instead of guessing or acting automatically.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionIntentClassifier = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const EXPLICIT_PATTERNS = Object.freeze([
    { tool: 'web_search', re: /\b(web_search|search the web for|search google for|look up online)\b/i },
    { tool: 'gmail_summarize', re: /\b(gmail_summarize|summarize my (?:unread )?emails?|check my (?:unread )?emails?)\b/i },
    { tool: 'gmail_create_draft', re: /\b(gmail_create_draft|draft (?:an? )?(?:email|reply))\b/i },
    { tool: 'calendar_list', re: /\b(calendar_list|calendar_upcoming|list my (?:calendar )?events?|what(?:'s| is) on my calendar)\b/i },
    { tool: 'mac_notes_create', re: /\b(mac_notes_create|create a note|make a note)\b/i },
    { tool: 'mac_reminders_create', re: /\b(mac_reminders_create|create a reminder|add a reminder|remind me to)\b/i },
    { tool: 'mac_safari_tab', re: /\b(mac_safari_tab|active safari tab)\b/i },
    { tool: 'mac_chrome_tab', re: /\b(mac_chrome_tab|active chrome tab)\b/i },
    { tool: 'files_search', re: /\b(files_search|find (?:the )?file|search (?:my )?files?)\b/i },
  ]);

  const IMPLICIT_ACTION_HINTS = Object.freeze([
    {
      re: /\b(meeting|call|appointment|interview)\b.*\b(at|tomorrow|today|monday|tuesday|wednesday|thursday|friday|am|pm)\b/i,
      clarify: 'Would you like me to add that to your calendar, create a reminder, or just note it down?',
    },
    {
      re: /\b(this tab|this page|this screen|this window|what am i looking at)\b/i,
      clarify: 'Do you want me to read your active browser tab and summarize it, or extract action items from it?',
    },
    {
      re: /\b(downloads|folder|messy files|organize)\b/i,
      clarify: 'Would you like me to preview organizing a specific folder (no files moved until you confirm)?',
    },
    {
      re: /\b(reply|email|message|ping|tell)\s+[A-Z][a-z]+/i,
      clarify: 'Should I draft a message for you to review first? (I never send anything without your approval.)',
    },
    {
      re: /\b(failing tests?|ci failed|workflow failed|broken build)\b/i,
      clarify: 'Which repository or failed workflow run would you like me to inspect and summarize?',
    },
  ]);

  function classifyIntent(rawText, { knownTools = [] } = {}) {
    const text = String(rawText || '').trim();
    if (!text) {
      return {
        mode: 'clarify',
        intent: 'empty',
        tool: null,
        clarify: 'What would you like help with?',
        confidence: 1,
      };
    }

    // 1. Check explicit tool name mentioned verbatim
    for (const toolName of knownTools) {
      if (toolName && text.toLowerCase().includes(String(toolName).toLowerCase())) {
        return { mode: 'explicit_command', intent: 'run_tool', tool: toolName, clarify: null, confidence: 0.98 };
      }
    }

    // 2. Check explicit command phrases
    for (const p of EXPLICIT_PATTERNS) {
      if (p.re.test(text)) {
        return { mode: 'explicit_command', intent: 'run_tool', tool: p.tool, clarify: null, confidence: 0.92 };
      }
    }

    // 3. Decision 3: implicit action without explicit tool/command -> CLARIFY!
    for (const h of IMPLICIT_ACTION_HINTS) {
      if (h.re.test(text)) {
        return { mode: 'clarify', intent: 'implicit_action', tool: null, clarify: h.clarify, confidence: 0.85 };
      }
    }

    // 4. Pure informational question
    if (text.endsWith('?') || /^(what|why|how|when|where|who|explain|define|compare)\b/i.test(text)) {
      return { mode: 'question', intent: 'answer_question', tool: null, clarify: null, confidence: 0.8 };
    }

    // 5. Fallback for vague statements -> clarify instead of guessing an action
    return {
      mode: 'clarify',
      intent: 'ambiguous',
      tool: null,
      clarify: 'Would you like me to answer this as a question, save it as a note/reminder, or run a specific tool?',
      confidence: 0.5,
    };
  }

  return { classifyIntent };
});
