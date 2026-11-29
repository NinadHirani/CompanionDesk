'use strict';
// Red-first (29 Nov 2026, lane 67ci): the google-calendar and
// microsoft-calendar create_event builds validated start/end with only
// /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, which accepts impossible datetimes
// (month 13, February 30, February 29 outside leap years, hour 24+,
// minute 60+). Those strings reached the provider's live API in a WRITE
// action: the user's single-use approval was spent on a guaranteed API
// failure. The module's own contract is strict param validation, so the
// gate belongs here, refused locally before the request is built. The
// dead isoOrDaysAhead helper (a loose validator with no call sites) is
// replaced by the strict one.
const test = require('node:test');
const assert = require('node:assert');
const adapters = require('../src/connector-adapters.js');

const CRED = JSON.stringify({ client_id: 'cid', client_secret: 'secret', access_token: 'tok', refresh_token: 'r', expires_at: 0 });

test('impossible datetimes are refused before any calendar write request is built', () => {
  const bad = [
    '0000-00-00T00:00', // month 00, day 00
    '2026-13-01T09:00', // month 13
    '2026-02-30T09:00', // February 30
    '2027-02-29T09:00', // February 29 outside a leap year
    '2026-12-01T24:00', // hour 24
    '2026-12-01T09:60', // minute 60
    '2026-12-01T09:00:60', // second 60
    '2026-12-01T09:00+25:00', // offset hour 25
  ];
  for (const t of bad) {
    const g = adapters.buildRequest('google-calendar', 'create_event', { summary: 's', start: t, end: '2026-12-02T10:00' }, CRED);
    assert.equal(g.ok, false, 'google-calendar must refuse ' + t);
    assert.equal(g.reason, 'param_invalid');
    const m = adapters.buildRequest('microsoft-calendar', 'create_event', { subject: 's', start: t, end: '2026-12-02T10:00' }, CRED);
    assert.equal(m.ok, false, 'microsoft-calendar must refuse ' + t);
    assert.equal(m.reason, 'param_invalid');
  }
});

test('plausible datetimes still build, including leap days, seconds and offsets', () => {
  const good = [
    '2026-12-01T10:00',
    '2026-12-01T10:00:30',
    '2026-12-01T10:00:30Z',
    '2026-12-01T10:00:30.500Z',
    '2026-12-01T10:00+05:30',
    '2026-12-01T10:00-0800',
    '2028-02-29T09:00', // leap year
  ];
  for (const t of good) {
    const g = adapters.buildRequest('google-calendar', 'create_event', { summary: 's', start: t, end: '2026-12-02T10:00' }, CRED);
    assert.equal(g.ok, true, 'google-calendar must accept ' + t + ' (' + (g && g.reason) + ')');
    const m = adapters.buildRequest('microsoft-calendar', 'create_event', { subject: 's', start: t, end: '2026-12-02T10:00' }, CRED);
    assert.equal(m.ok, true, 'microsoft-calendar must accept ' + t + ' (' + (m && m.reason) + ')');
  }
});
