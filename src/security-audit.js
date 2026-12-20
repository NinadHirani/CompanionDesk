'use strict';

// Master Plan G5.6 — Automated Electron Security Configuration Audit.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionSecurityAudit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function auditElectronConfig({ mainSource = '', htmlSource = '' } = {}) {
    const checks = [
      { id: 'context_isolation', ok: /contextIsolation\s*:\s*true/.test(mainSource), label: 'contextIsolation enabled' },
      { id: 'sandbox_enabled', ok: /sandbox\s*:\s*true/.test(mainSource), label: 'sandbox enabled' },
      { id: 'no_node_integration', ok: !/nodeIntegration\s*:\s*true/.test(mainSource), label: 'nodeIntegration disabled' },
      { id: 'csp_present', ok: /Content-Security-Policy/i.test(htmlSource), label: 'CSP meta tag present' },
    ];
    const failed = checks.filter((c) => !c.ok);
    return { ok: failed.length === 0, checks, failed };
  }

  return { auditElectronConfig };
});
