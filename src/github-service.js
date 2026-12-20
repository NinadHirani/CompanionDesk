'use strict';

// Master Plan G2.4 — GitHub Service.
//
// Read: repos, issues, PRs, Actions runs, failed job log analysis.
// Write: branch / commit / PR creation ONLY after approval and strictly inside
// an approved local workspace root.
// HARD INVARIANT: `merge` and `publish` are NEVER implemented or exposed.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionGitHubService = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const GITHUB_API_BASE = 'https://api.github.com';
  const FORBIDDEN_ACTIONS = Object.freeze(['merge', 'merge_pr', 'github_merge', 'publish_release', 'delete_repo']);

  function analyzeCiFailureLog(logText) {
    const lines = String(logText || '').split(/\r?\n/);
    const errors = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/\b(error|failed|assertionerror|typeerror|syntaxerror|exit code [1-9]|fail\s)/i.test(line)) {
        errors.push({ line: i + 1, text: line.trim().slice(0, 240) });
        if (errors.length >= 20) break;
      }
    }
    return {
      totalLines: lines.length,
      errorCount: errors.length,
      highlights: errors,
      summary: errors.length > 0 ? errors[0].text : 'No obvious error line matched in log.',
    };
  }

  function isWithinApprovedRoots(targetPath, approvedRoots = []) {
    if (typeof targetPath !== 'string' || !targetPath) return false;
    const norm = targetPath.replace(/\\/g, '/').replace(/\/+$/, '');
    if (norm.includes('/../') || norm.endsWith('/..')) return false;
    return approvedRoots.some((root) => {
      const r = String(root || '').replace(/\\/g, '/').replace(/\/+$/, '');
      return r.length > 0 && (norm === r || norm.startsWith(r + '/'));
    });
  }

  function createGitHubService({
    fetchImpl = globalThis.fetch,
    getToken = null,
    approvalCenter = null,
    approvedRoots = [],
    apiBase = GITHUB_API_BASE,
  } = {}) {
    async function authHeaders() {
      const token = typeof getToken === 'function' ? await getToken() : null;
      if (!token) return null;
      return {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      };
    }

    async function listRepos() {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/user/repos?per_page=30&sort=updated', { method: 'GET', headers });
      if (!res.ok) return { ok: false, reason: 'github_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, repos: (data || []).map((r) => ({ id: r.id, fullName: r.full_name, private: Boolean(r.private), defaultBranch: r.default_branch })) };
    }

    async function listIssues(repo) {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/repos/' + repo + '/issues?state=open&per_page=30', { method: 'GET', headers });
      if (!res.ok) return { ok: false, reason: 'github_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, issues: (data || []).map((i) => ({ number: i.number, title: i.title, url: i.html_url, isPr: Boolean(i.pull_request) })) };
    }

    async function listWorkflowRuns(repo) {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/repos/' + repo + '/actions/runs?per_page=10', { method: 'GET', headers });
      if (!res.ok) return { ok: false, reason: 'github_http_error', status: res.status };
      const data = await res.json();
      return {
        ok: true,
        runs: (data.workflow_runs || []).map((r) => ({
          id: r.id,
          name: r.name,
          status: r.status,
          conclusion: r.conclusion,
          url: r.html_url,
          headSha: r.head_sha,
        })),
      };
    }

    async function analyzeFailedRunLog(repo, jobId) {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/repos/' + repo + '/actions/jobs/' + encodeURIComponent(jobId) + '/logs', { method: 'GET', headers });
      if (!res.ok) return { ok: false, reason: 'github_http_error', status: res.status };
      const text = await res.text();
      return { ok: true, jobId, analysis: analyzeCiFailureLog(text) };
    }

    async function createPullRequest({ approvalId, approvalToken, runId, stepId, repo, localWorkspacePath, title, head, base = 'main', body = '' } = {}) {
      if (!isWithinApprovedRoots(localWorkspacePath, approvedRoots)) {
        return { ok: false, reason: 'workspace_outside_approved_roots' };
      }
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'github_create_pr' });
      if (!gate.ok) return { ok: false, reason: gate.reason };

      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/repos/' + repo + '/pulls', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title, head, base, body }),
      });
      if (!res.ok) return { ok: false, reason: 'github_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, evidence: { prNumber: data.number, url: data.html_url } };
    }

    // Notice: deliberately NO merge or publish method exists on the returned object.
    return {
      listRepos,
      listIssues,
      listWorkflowRuns,
      analyzeFailedRunLog,
      createPullRequest,
    };
  }

  return {
    GITHUB_API_BASE,
    FORBIDDEN_ACTIONS,
    analyzeCiFailureLog,
    isWithinApprovedRoots,
    createGitHubService,
  };
});
