'use strict';

// Helpers for the executor map the proposal run entry uses.
//
// lazyExecutor wraps a tool INSTANCE that main may rebuild at any time.
// createOperatorExecutors builds runnable executors for the typed tools
// (zero-key web search, native macOS apps, scoped local files, and
// approval-gated integrations).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionPlannerExecutors = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function lazyExecutor(getTool) {
    if (typeof getTool !== 'function') throw new TypeError('lazyExecutor needs a getter');
    return function build() {
      const tool = getTool();
      if (!tool || typeof tool.execute !== 'function') throw new Error('executor_unavailable');
      return function run(args) { return tool.execute(args); };
    };
  }

  function createOperatorExecutors({
    zeroKeySearch = null,
    nativeApps = null,
    getFilesService = null,
    gmailService = null,
    calendarService = null,
    githubService = null,
    notionService = null,
  } = {}) {
    const map = {};
    if (zeroKeySearch && typeof zeroKeySearch.search === 'function') {
      map.web_search = () => (args) => zeroKeySearch.search(args && args.query, { maxResults: (args && args.max_results) || 5 });
    }
    if (nativeApps && typeof nativeApps.execute === 'function') {
      map.mac_notes_create = () => (args) => nativeApps.execute('notes_create', args);
      map.mac_reminders_create = () => (args) => nativeApps.execute('reminders_create', args);
      map.mac_safari_tab = () => () => nativeApps.execute('safari_active_tab');
      map.mac_chrome_tab = () => () => nativeApps.execute('chrome_active_tab');
      map.mac_mail_unread = () => () => nativeApps.execute('mail_unread_count');
    }
    if (typeof getFilesService === 'function') {
      map.files_search = () => (args) => {
        const svc = getFilesService();
        return svc ? svc.searchFiles(args && args.query) : { ok: false, reason: 'no_roots_configured' };
      };
    }
    if (gmailService) {
      map.gmail_list = () => (args) => gmailService.listMessages(args);
      map.gmail_summarize = () => (args) => gmailService.summarizeInbox(args);
      map.gmail_create_draft = () => (args) => gmailService.createDraft(args);
    }
    if (calendarService) {
      map.calendar_list = () => (args) => calendarService.listEvents(args);
    }
    if (githubService) {
      map.github_list_issues = () => (args) => githubService.listIssues(args && args.repo);
      map.github_analyze_ci = () => (args) => githubService.analyzeFailedRunLog(args && args.repo, args && args.job_id);
    }
    if (notionService) {
      map.notion_search = () => (args) => notionService.searchPages(args && args.query);
    }
    return map;
  }

  return { lazyExecutor, createOperatorExecutors };
});
