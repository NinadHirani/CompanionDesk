'use strict';

// Master Plan G2.3 — Google Calendar Service (list, free/busy, create, update, cancel).
// All write operations require a single-use approval from `approvalCenter` and
// return evidence `{ eventId, url }`. Includes TZ-aware conflict detection and
// daily/weekly briefings.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCalendarService = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CAL_API_BASE = 'https://www.googleapis.com/calendar/v3';

  function toMs(iso) {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
  }

  function detectConflicts(events = []) {
    const normalized = events
      .map((e) => ({
        id: e.id,
        title: e.summary || e.title || 'Untitled',
        startMs: toMs(e.start && (e.start.dateTime || e.start.date) || e.start),
        endMs: toMs(e.end && (e.end.dateTime || e.end.date) || e.end),
      }))
      .filter((e) => e.startMs !== null && e.endMs !== null && e.endMs > e.startMs)
      .sort((a, b) => a.startMs - b.startMs);

    const conflicts = [];
    for (let i = 0; i < normalized.length; i++) {
      for (let j = i + 1; j < normalized.length; j++) {
        if (normalized[j].startMs < normalized[i].endMs) {
          conflicts.push({ a: normalized[i].id, b: normalized[j].id, aTitle: normalized[i].title, bTitle: normalized[j].title });
        } else {
          break;
        }
      }
    }
    return conflicts;
  }

  function buildBriefing(events = [], { label = 'Daily briefing' } = {}) {
    const sorted = events
      .map((e) => ({
        id: e.id,
        title: e.summary || e.title || 'Untitled',
        start: (e.start && (e.start.dateTime || e.start.date)) || e.start,
        end: (e.end && (e.end.dateTime || e.end.date)) || e.end,
        timeZone: (e.start && e.start.timeZone) || e.timeZone || 'UTC',
      }))
      .sort((a, b) => (toMs(a.start) || 0) - (toMs(b.start) || 0));
    return {
      label,
      count: sorted.length,
      events: sorted,
      conflicts: detectConflicts(sorted),
    };
  }

  function createCalendarService({
    fetchImpl = globalThis.fetch,
    getAccessToken = null,
    approvalCenter = null,
    apiBase = CAL_API_BASE,
  } = {}) {
    async function authHeaders() {
      const token = typeof getAccessToken === 'function' ? await getAccessToken() : null;
      if (!token) return null;
      return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    }

    async function listEvents({ calendarId = 'primary', timeMin, timeMax, maxResults = 25 } = {}) {
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const qs = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: String(Math.min(100, Math.max(1, maxResults))) });
      if (timeMin) qs.set('timeMin', timeMin);
      if (timeMax) qs.set('timeMax', timeMax);
      const res = await fetchImpl(apiBase + '/calendars/' + encodeURIComponent(calendarId) + '/events?' + qs.toString(), { method: 'GET', headers });
      if (!res.ok) return { ok: false, reason: 'calendar_http_error', status: res.status };
      const data = await res.json();
      const events = data.items || [];
      return { ok: true, events, conflicts: detectConflicts(events) };
    }

    async function freeBusy({ timeMin, timeMax, calendarId = 'primary' } = {}) {
      if (!timeMin || !timeMax) return { ok: false, reason: 'range_required' };
      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/freeBusy', {
        method: 'POST',
        headers,
        body: JSON.stringify({ timeMin, timeMax, items: [{ id: calendarId }] }),
      });
      if (!res.ok) return { ok: false, reason: 'calendar_http_error', status: res.status };
      const data = await res.json();
      const busy = (data.calendars && data.calendars[calendarId] && data.calendars[calendarId].busy) || [];
      return { ok: true, busy };
    }

    async function createEvent({ approvalId, approvalToken, runId, stepId, calendarId = 'primary', title, start, end, timeZone = 'UTC', location = '', description = '' } = {}) {
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'calendar_create' });
      if (!gate.ok) return { ok: false, reason: gate.reason };

      const p = Object.assign({ title, start, end, timeZone, location, description }, gate.payload || {});
      if (!p.title || !p.start || !p.end) return { ok: false, reason: 'event_fields_missing' };
      const sMs = toMs(p.start);
      const eMs = toMs(p.end);
      if (sMs === null || eMs === null || eMs <= sMs) return { ok: false, reason: 'invalid_time_range' };

      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/calendars/' + encodeURIComponent(calendarId) + '/events', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          summary: p.title,
          location: p.location || undefined,
          description: p.description || undefined,
          start: { dateTime: p.start, timeZone: p.timeZone || 'UTC' },
          end: { dateTime: p.end, timeZone: p.timeZone || 'UTC' },
        }),
      });
      if (!res.ok) return { ok: false, reason: 'calendar_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, evidence: { eventId: data.id, url: data.htmlLink || ('https://calendar.google.com/calendar/event?eid=' + encodeURIComponent(data.id)) } };
    }

    async function updateEvent({ approvalId, approvalToken, runId, stepId, calendarId = 'primary', eventId, patch = {} } = {}) {
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'calendar_update' });
      if (!gate.ok) return { ok: false, reason: gate.reason };
      if (!eventId) return { ok: false, reason: 'event_id_missing' };

      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const merged = Object.assign({}, patch, gate.payload || {});
      const body = {};
      if (merged.title) body.summary = merged.title;
      if (merged.location !== undefined) body.location = merged.location;
      if (merged.description !== undefined) body.description = merged.description;
      if (merged.start) body.start = { dateTime: merged.start, timeZone: merged.timeZone || 'UTC' };
      if (merged.end) body.end = { dateTime: merged.end, timeZone: merged.timeZone || 'UTC' };

      const res = await fetchImpl(apiBase + '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId), {
        method: 'PATCH',
        headers,
        body: JSON.stringify(body),
      });
      if (!res.ok) return { ok: false, reason: 'calendar_http_error', status: res.status };
      const data = await res.json();
      return { ok: true, evidence: { eventId: data.id || eventId, url: data.htmlLink || null } };
    }

    async function cancelEvent({ approvalId, approvalToken, runId, stepId, calendarId = 'primary', eventId } = {}) {
      if (!approvalCenter) return { ok: false, reason: 'approval_center_missing' };
      const gate = approvalCenter.consume({ id: approvalId, token: approvalToken, runId, stepId, tool: 'calendar_cancel' });
      if (!gate.ok) return { ok: false, reason: gate.reason };
      if (!eventId) return { ok: false, reason: 'event_id_missing' };

      const headers = await authHeaders();
      if (!headers) return { ok: false, reason: 'not_connected' };
      const res = await fetchImpl(apiBase + '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId), {
        method: 'DELETE',
        headers,
      });
      if (!res.ok) return { ok: false, reason: 'calendar_http_error', status: res.status };
      return { ok: true, cancelled: true, evidence: { eventId } };
    }

    return { listEvents, freeBusy, createEvent, updateEvent, cancelEvent };
  }

  return { CAL_API_BASE, detectConflicts, buildBriefing, createCalendarService };
});
