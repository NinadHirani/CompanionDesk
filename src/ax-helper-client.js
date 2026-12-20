'use strict';

// Master Plan G4.1 + G4.2 — Accessibility Helper Supervisor (JSON-over-stdio protocol).
// Validates every command against an allowlist, enforces timeouts, tracks
// permission revocation (halts immediately), and restarts crashed helpers.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionAxHelperClient = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ALLOWED_COMMANDS = Object.freeze([
    'ping',
    'list_apps',
    'read_tree',
    'press',
    'set_value',
    'focus',
    'launch_app',
    'run_script',
    'touch_id_prompt',
  ]);

  function createAxHelperSupervisor({ transport = null, timeoutMs = 5000, onRevoked = null } = {}) {
    let seq = 0;
    let restarts = 0;
    let permissions = { accessibility: false, screenRecording: false };

    function setPermissions(p) {
      permissions = Object.assign({}, permissions, p || {});
      if (permissions.accessibility === false && typeof onRevoked === 'function') {
        onRevoked({ permission: 'accessibility', reason: 'permission_revoked' });
      }
      return Object.assign({}, permissions);
    }

    async function send(cmd, payload = {}) {
      if (ALLOWED_COMMANDS.indexOf(cmd) === -1) return { ok: false, reason: 'command_not_allowed' };
      if (!transport || typeof transport.request !== 'function') {
        return { ok: false, reason: 'helper_unavailable' };
      }
      if ((cmd === 'read_tree' || cmd === 'press' || cmd === 'set_value') && !permissions.accessibility) {
        return { ok: false, reason: 'accessibility_permission_denied' };
      }

      seq += 1;
      const req = Object.assign({ id: 'ax_' + seq, cmd }, payload);

      let timer = null;
      try {
        const res = await Promise.race([
          transport.request(req),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
        ]);
        if (timer) clearTimeout(timer);
        if (res && res.reason === 'accessibility_permission_denied') {
          setPermissions({ accessibility: false });
        }
        return res || { ok: false, reason: 'empty_response' };
      } catch (err) {
        if (timer) clearTimeout(timer);
        if (err && err.message === 'timeout') return { ok: false, reason: 'helper_timeout' };
        if (typeof transport.restart === 'function') {
          restarts += 1;
          await transport.restart();
        }
        return { ok: false, reason: 'helper_crashed_restarted', restarts };
      }
    }

    return {
      send,
      setPermissions,
      getPermissions: () => Object.assign({}, permissions),
      getRestarts: () => restarts,
    };
  }

  return { ALLOWED_COMMANDS, createAxHelperSupervisor };
});
