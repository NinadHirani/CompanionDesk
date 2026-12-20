'use strict';

// Native macOS AppleScript Bridge (Zero OAuth Needed!).
// Works immediately with Apple Mail, Calendar, Notes, Reminders, Safari, and
// Chrome using safe, allowlisted templates. Escapes all user strings so no
// AppleScript injection is possible.

const { execFile } = require('node:child_process');

function escapeAppleScriptString(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, ' ');
}

function buildScript(action, params = {}) {
  if (action === 'notes_create') {
    const title = escapeAppleScriptString(params.title || 'CompanionDesk Note');
    const body = escapeAppleScriptString(params.body || '');
    return 'tell application "Notes" to make new note at folder "Notes" with properties {name:"' + title + '", body:"' + body + '"}';
  }
  if (action === 'reminders_create') {
    const title = escapeAppleScriptString(params.title || 'Reminder');
    return 'tell application "Reminders" to make new reminder with properties {name:"' + title + '"}';
  }
  if (action === 'mail_unread_count') {
    return 'tell application "Mail" to get unread count of inbox';
  }
  if (action === 'calendar_today') {
    return 'tell application "Calendar" to get summary of (every event of calendar 1 whose start date ≥ (current date) - (1 * days) and start date ≤ (current date) + (1 * days))';
  }
  if (action === 'safari_active_tab') {
    return 'tell application "Safari" to if (count of windows) > 0 then get {name, URL} of current tab of front window';
  }
  if (action === 'chrome_active_tab') {
    return 'tell application "Google Chrome" to if (count of windows) > 0 then get {title, URL} of active tab of front window';
  }
  if (action === 'finder_reveal') {
    const p = escapeAppleScriptString(params.path || '');
    if (!p) return null;
    return 'tell application "Finder" to reveal POSIX file "' + p + '"';
  }
  return null;
}

function createMacNativeApps({ runner = null, platform = process.platform } = {}) {
  function runScript(script) {
    if (platform !== 'darwin') return Promise.resolve({ ok: false, reason: 'macos_required' });
    if (typeof runner === 'function') return runner(script);
    return new Promise((resolve) => {
      execFile('osascript', ['-e', script], { timeout: 8000 }, (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, reason: 'applescript_error', detail: String(stderr || err.message).slice(0, 200) });
          return;
        }
        resolve({ ok: true, output: String(stdout || '').trim() });
      });
    });
  }

  async function execute(action, params = {}) {
    const script = buildScript(action, params);
    if (!script) return { ok: false, reason: 'action_not_allowed' };
    return runScript(script);
  }

  return { execute, buildScript };
}

module.exports = { escapeAppleScriptString, buildScript, createMacNativeApps };
