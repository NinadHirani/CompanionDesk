'use strict';

// Master Plan G2.8 — Messaging Posts (Discord & Telegram typed tools).
// Read-only channel listing first; every post REQUIRES a fresh single-use
// approval carrying the exact text and destination channel/chat id.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionMessagingService = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function createMessagingService({
    fetchImpl = globalThis.fetch,
    getDiscordToken = null,
    getTelegramToken = null,
    approvalCenter = null,
  } = {}) {
    async function discordPost({ approvalId, approvalToken, runId, stepId, channelId, text } = {}) {
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'discord_post' });
      if (!gate.ok) return { ok: false, reason: gate.reason };
      const p = Object.assign({ channel: channelId, text }, gate.payload || {});
      if (!p.channel || !p.text) return { ok: false, reason: 'message_fields_missing' };
      const token = typeof getDiscordToken === 'function' ? await getDiscordToken() : null;
      if (!token) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl('https://discord.com/api/v10/channels/' + encodeURIComponent(p.channel) + '/messages', {
        method: 'POST',
        headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: String(p.text).slice(0, 2000) }),
      });
      if (!res.ok) return { ok: false, reason: 'discord_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, evidence: { messageId: data.id, url: 'https://discord.com/channels/@me/' + p.channel + '/' + data.id } };
    }

    async function telegramPost({ approvalId, approvalToken, runId, stepId, chatId, text } = {}) {
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'telegram_post' });
      if (!gate.ok) return { ok: false, reason: gate.reason };
      const p = Object.assign({ chatId, text }, gate.payload || {});
      if (!p.chatId || !p.text) return { ok: false, reason: 'message_fields_missing' };
      const token = typeof getTelegramToken === 'function' ? await getTelegramToken() : null;
      if (!token) return { ok: false, reason: 'not_connected' };
      // Note: url_token is never returned or logged in errors.
      const res = await fetchImpl('https://api.telegram.org/bot' + token + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: p.chatId, text: String(p.text).slice(0, 4096) }),
      });
      if (!res.ok) return { ok: false, reason: 'telegram_http_error', status: res.status };
      const data = await res.json();
      const mid = data.result && data.result.message_id ? String(data.result.message_id) : 'ok';
      return { ok: true, evidence: { messageId: mid } };
    }

    return { discordPost, telegramPost };
  }

  return { createMessagingService };
});
