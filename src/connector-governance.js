'use strict';

// Master Plan G2.7 — Connector Governance & Honest Status Classification.
//
// Decision 6 (locked in docs/MASTER_PLAN_DECISIONS.md): keep ALL catalog
// adapters visible in the default UI with honest status badges:
//   - verified:           has an implemented adapter AND a passing contract
//                         test backed by recorded fixtures.
//   - incomplete:         has request-builder code in connector-adapters.js
//                         but has not yet passed recorded-fixture verification
//                         (or only covers partial actions).
//   - needs_paid_account: catalog cost tier is 'paid' (disclosed before connect).
//   - definition_only:    catalog entry exists with no implemented adapter yet.
//
// Pure, dual-mode (Node + web UMD). Never mutates catalog entries.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionConnectorGovernance = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STATUSES = Object.freeze({
    VERIFIED: 'verified',
    INCOMPLETE: 'incomplete',
    DEFINITION_ONLY: 'definition_only',
    NEEDS_PAID_ACCOUNT: 'needs_paid_account',
  });

  const CORE_CONNECTOR_IDS = Object.freeze([
    'gmail',
    'google-calendar',
    'github',
    'notion',
    'local-files',
    'discord',
  ]);

  const STATUS_LABELS = Object.freeze({
    verified: 'Verified (contract tested)',
    incomplete: 'Incomplete (adapter exists, unverified)',
    definition_only: 'Definition only (no adapter yet)',
    needs_paid_account: 'Needs paid account',
  });

  // Contract verification registry. An adapter may ONLY carry status 'verified'
  // if it is listed here with both a recorded fixture path and a test file.
  const DEFAULT_VERIFIED_CONTRACTS = Object.freeze({
    gmail: Object.freeze({ fixture: 'tests/fixtures/gmail-contract.json', test: 'tests/gmail-service.test.js', level: 'L' }),
    'google-calendar': Object.freeze({ fixture: 'tests/fixtures/calendar-contract.json', test: 'tests/calendar-service.test.js', level: 'L' }),
    github: Object.freeze({ fixture: 'tests/fixtures/github-contract.json', test: 'tests/github-service.test.js', level: 'L' }),
    notion: Object.freeze({ fixture: 'tests/fixtures/notion-contract.json', test: 'tests/notion-service.test.js', level: 'L' }),
  });

  function hasAdapterFor(adaptersApi, id) {
    if (!adaptersApi) return false;
    if (typeof adaptersApi.hasAdapter === 'function') return Boolean(adaptersApi.hasAdapter(id));
    if (typeof adaptersApi.getAdapter === 'function') return Boolean(adaptersApi.getAdapter(id));
    if (adaptersApi.ADAPTERS && typeof adaptersApi.ADAPTERS === 'object') {
      return Object.prototype.hasOwnProperty.call(adaptersApi.ADAPTERS, id);
    }
    return false;
  }

  function classifyEntry(entry, { adaptersApi = null, verifiedContracts = DEFAULT_VERIFIED_CONTRACTS } = {}) {
    if (!entry || typeof entry.id !== 'string') {
      return { id: null, status: STATUSES.DEFINITION_ONLY, label: STATUS_LABELS.definition_only, isCore: false, badgeTone: 'muted', contract: null };
    }
    const id = entry.id;
    const isCore = CORE_CONNECTOR_IDS.indexOf(id) !== -1;
    const contract = verifiedContracts && Object.prototype.hasOwnProperty.call(verifiedContracts, id)
      ? verifiedContracts[id]
      : null;

    if (entry.cost === 'paid') {
      return {
        id,
        name: entry.name || id,
        status: STATUSES.NEEDS_PAID_ACCOUNT,
        label: STATUS_LABELS.needs_paid_account,
        isCore,
        badgeTone: 'warn',
        hasAdapter: hasAdapterFor(adaptersApi, id),
        contract: null,
        visibleInDefaultUi: true,
        experimental: !isCore,
      };
    }

    const adapted = hasAdapterFor(adaptersApi, id) || id === 'local-files';
    if (contract && contract.fixture && contract.test && adapted) {
      return {
        id,
        name: entry.name || id,
        status: STATUSES.VERIFIED,
        label: STATUS_LABELS.verified,
        isCore,
        badgeTone: 'ok',
        hasAdapter: adapted,
        contract,
        visibleInDefaultUi: true,
        experimental: false,
      };
    }

    if (adapted) {
      return {
        id,
        name: entry.name || id,
        status: STATUSES.INCOMPLETE,
        label: STATUS_LABELS.incomplete,
        isCore,
        badgeTone: 'info',
        hasAdapter: true,
        contract: null,
        visibleInDefaultUi: true,
        experimental: !isCore,
      };
    }

    return {
      id,
      name: entry.name || id,
      status: STATUSES.DEFINITION_ONLY,
      label: STATUS_LABELS.definition_only,
      isCore,
      badgeTone: 'muted',
      hasAdapter: false,
      contract: null,
      visibleInDefaultUi: true,
      experimental: true,
    };
  }

  // Classify every entry in the catalog. Keeps ALL entries visible per Decision 6.
  function classifyCatalog(entries, options = {}) {
    const list = Array.isArray(entries) ? entries : [];
    const items = list.map((e) => classifyEntry(e, options));
    const counts = {
      total: items.length,
      verified: 0,
      incomplete: 0,
      definition_only: 0,
      needs_paid_account: 0,
    };
    for (const item of items) {
      if (Object.prototype.hasOwnProperty.call(counts, item.status)) counts[item.status] += 1;
    }
    return {
      keepAllVisible: true,
      counts,
      items,
    };
  }

  // Gate check: refuses promoting an adapter to 'verified' without fixture + test metadata.
  function canPromoteToVerified(id, contract) {
    if (typeof id !== 'string' || !id) return { ok: false, reason: 'invalid_id' };
    if (!contract || typeof contract !== 'object') return { ok: false, reason: 'contract_missing' };
    if (typeof contract.fixture !== 'string' || !contract.fixture.endsWith('.json')) return { ok: false, reason: 'fixture_missing' };
    if (typeof contract.test !== 'string' || !contract.test.endsWith('.test.js')) return { ok: false, reason: 'test_missing' };
    if (['L', 'C', 'H', 'A'].indexOf(contract.level) === -1) return { ok: false, reason: 'level_invalid' };
    return { ok: true, id, contract };
  }

  return {
    STATUSES,
    STATUS_LABELS,
    CORE_CONNECTOR_IDS,
    DEFAULT_VERIFIED_CONTRACTS,
    classifyEntry,
    classifyCatalog,
    canPromoteToVerified,
  };
});
