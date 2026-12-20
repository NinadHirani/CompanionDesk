'use strict';

// Master Plan G1.7 — Reviewed Typed Tools Catalog.
// Every approved integration action is exposed as its own typed registry tool
// with explicit capability tier, snake_case schema, and registry-valid bounds.
// `github_merge` and `publish_release` are deliberately ABSENT.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionTypedToolsCatalog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPED_TOOLS = Object.freeze([
    Object.freeze({ name: 'gmail_list', description: 'List Gmail messages', capability: 'read_only', schema: { properties: { query: { type: 'string', maxLength: 200 }, max_results: { type: 'integer' } } } }),
    Object.freeze({ name: 'gmail_summarize', description: 'Summarize unread Gmail messages locally', capability: 'read_only', schema: { properties: { max_results: { type: 'integer' } } } }),
    Object.freeze({ name: 'gmail_create_draft', description: 'Create a Gmail draft (never sends)', capability: 'reversible_write', schema: { properties: { to: { type: 'string', required: true, maxLength: 200 }, subject: { type: 'string', maxLength: 200 }, body: { type: 'string', maxLength: 500 } } } }),
    Object.freeze({ name: 'gmail_send', description: 'Send an email after explicit approval', capability: 'sensitive', critical: true, schema: { properties: { to: { type: 'string', required: true, maxLength: 200 }, subject: { type: 'string', required: true, maxLength: 200 }, body: { type: 'string', required: true, maxLength: 500 } } } }),
    Object.freeze({ name: 'calendar_list', description: 'List calendar events', capability: 'read_only', schema: { properties: { days: { type: 'integer' } } } }),
    Object.freeze({ name: 'calendar_create', description: 'Create a calendar event after approval', capability: 'reversible_write', schema: { properties: { title: { type: 'string', required: true, maxLength: 160 }, start: { type: 'string', required: true, maxLength: 40 }, end: { type: 'string', required: true, maxLength: 40 } } } }),
    Object.freeze({ name: 'calendar_update', description: 'Update a calendar event after approval', capability: 'reversible_write', schema: { properties: { event_id: { type: 'string', required: true, maxLength: 120 }, title: { type: 'string', maxLength: 160 } } } }),
    Object.freeze({ name: 'calendar_cancel', description: 'Cancel a calendar event after approval', capability: 'sensitive', schema: { properties: { event_id: { type: 'string', required: true, maxLength: 120 } } } }),
    Object.freeze({ name: 'github_list_issues', description: 'List open GitHub issues', capability: 'read_only', schema: { properties: { repo: { type: 'string', required: true, maxLength: 140 } } } }),
    Object.freeze({ name: 'github_analyze_ci', description: 'Analyze failed GitHub Actions job logs', capability: 'read_only', schema: { properties: { repo: { type: 'string', required: true, maxLength: 140 }, job_id: { type: 'string', required: true, maxLength: 60 } } } }),
    Object.freeze({ name: 'github_create_pr', description: 'Open a GitHub PR in an approved workspace after approval', capability: 'sensitive', schema: { properties: { repo: { type: 'string', required: true, maxLength: 140 }, title: { type: 'string', required: true, maxLength: 200 }, head: { type: 'string', required: true, maxLength: 120 } } } }),
    Object.freeze({ name: 'notion_search', description: 'Search Notion pages', capability: 'read_only', schema: { properties: { query: { type: 'string', required: true, maxLength: 200 } } } }),
    Object.freeze({ name: 'notion_update_page', description: 'Update a Notion page after approval', capability: 'reversible_write', schema: { properties: { page_id: { type: 'string', required: true, maxLength: 100 } } } }),
    Object.freeze({ name: 'files_search', description: 'Search files within approved roots', capability: 'read_only', schema: { properties: { query: { type: 'string', required: true, maxLength: 160 } } } }),
    Object.freeze({ name: 'files_move_preview', description: 'Preview renaming or moving files inside approved roots', capability: 'read_only', schema: { properties: { root: { type: 'string', required: true, maxLength: 300 } } } }),
    Object.freeze({ name: 'discord_post', description: 'Post a message to Discord after approval', capability: 'sensitive', schema: { properties: { channel: { type: 'string', required: true, maxLength: 80 }, text: { type: 'string', required: true, maxLength: 500 } } } }),
    Object.freeze({ name: 'telegram_post', description: 'Post a message to Telegram after approval', capability: 'sensitive', schema: { properties: { chat_id: { type: 'string', required: true, maxLength: 80 }, text: { type: 'string', required: true, maxLength: 500 } } } }),
    Object.freeze({ name: 'web_search', description: 'Search the live web using zero-key public sources', capability: 'read_only', schema: { properties: { query: { type: 'string', required: true, maxLength: 200 }, max_results: { type: 'integer' } } } }),
    Object.freeze({ name: 'mac_notes_create', description: 'Create a note in Apple Notes on macOS', capability: 'reversible_write', schema: { properties: { title: { type: 'string', required: true, maxLength: 160 }, body: { type: 'string', maxLength: 500 } } } }),
    Object.freeze({ name: 'mac_reminders_create', description: 'Create a reminder in Apple Reminders on macOS', capability: 'reversible_write', schema: { properties: { title: { type: 'string', required: true, maxLength: 160 } } } }),
    Object.freeze({ name: 'mac_safari_tab', description: 'Read title and URL of the active Safari tab', capability: 'read_only', schema: { properties: {} } }),
    Object.freeze({ name: 'mac_chrome_tab', description: 'Read title and URL of the active Chrome tab', capability: 'read_only', schema: { properties: {} } }),
    Object.freeze({ name: 'mac_mail_unread', description: 'Read unread message count from Apple Mail', capability: 'read_only', schema: { properties: {} } }),
  ]);

  function registerTypedTools(registry) {
    const added = [];
    for (const def of TYPED_TOOLS) {
      const res = registry.define(def);
      if (res && res.ok) added.push(def.name);
    }
    return added;
  }

  return { TYPED_TOOLS, registerTypedTools };
});
