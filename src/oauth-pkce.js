'use strict';

// Master Plan G2.1 + Decision 5 — Google OAuth 2.0 PKCE Loopback Client.
//
// Security properties:
//   - Authorization code flow with S256 PKCE code challenge
//   - Loopback-only redirect (`http://127.0.0.1:<port>/oauth/callback`)
//   - Random `state` verified strictly to prevent CSRF
//   - User-supplied client config by default, with a clean hook for a future
//     verified shared client
//   - Minimal scopes requested per feature (no blanket access)
//   - Token refresh & revoke
//   - Tokens NEVER appear in logs, error objects, or returned status snapshots
//
// Node-only (uses `node:crypto` and `node:http` for optional loopback listener).

const crypto = require('node:crypto');

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

const FEATURE_SCOPES = Object.freeze({
  gmail_read: Object.freeze(['https://www.googleapis.com/auth/gmail.readonly']),
  gmail_compose: Object.freeze(['https://www.googleapis.com/auth/gmail.compose']),
  gmail_send: Object.freeze(['https://www.googleapis.com/auth/gmail.send']),
  calendar_read: Object.freeze(['https://www.googleapis.com/auth/calendar.readonly']),
  calendar_write: Object.freeze(['https://www.googleapis.com/auth/calendar.events']),
});

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generatePkcePair() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge, method: 'S256' };
}

function generateState() {
  return base64Url(crypto.randomBytes(24));
}

function scopesForFeatures(features = []) {
  const set = new Set();
  for (const f of features) {
    const list = FEATURE_SCOPES[f];
    if (list) for (const s of list) set.add(s);
  }
  return Array.from(set).sort();
}

function scrubTokens(text, secrets = []) {
  let out = String(text || '');
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  out = out.replace(/(access_token|refresh_token|id_token|client_secret)=([^&\s]+)/gi, '$1=[REDACTED]');
  return out;
}

function buildAuthorizeUrl({
  clientId,
  redirectUri,
  scopes,
  state,
  codeChallenge,
  authEndpoint = GOOGLE_AUTH_ENDPOINT,
} = {}) {
  if (!clientId || typeof clientId !== 'string') return { ok: false, reason: 'client_id_missing' };
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(String(redirectUri || ''))) {
    return { ok: false, reason: 'loopback_redirect_required' };
  }
  if (!Array.isArray(scopes) || scopes.length === 0) return { ok: false, reason: 'scopes_empty' };
  if (!state || !codeChallenge) return { ok: false, reason: 'pkce_params_missing' };

  const u = new URL(authEndpoint);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', scopes.join(' '));
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  return { ok: true, url: u.toString() };
}

function createOAuthClient({
  clientConfig = null,
  sharedClientProvider = null,
  relayUrl = null,
  fetchImpl = globalThis.fetch,
  vault = null,
  now = Date.now,
  tokenEndpoint = GOOGLE_TOKEN_ENDPOINT,
  revokeEndpoint = GOOGLE_REVOKE_ENDPOINT,
  authEndpoint = GOOGLE_AUTH_ENDPOINT,
} = {}) {
  let activePending = null;
  let lastSuccessAt = null;
  let memVault = null;

  function resolveClient() {
    if (clientConfig && clientConfig.clientId) return { source: 'user', clientId: clientConfig.clientId, clientSecret: clientConfig.clientSecret || '' };
    if (typeof sharedClientProvider === 'function') {
      const shared = sharedClientProvider();
      if (shared && shared.clientId) return { source: 'shared', clientId: shared.clientId, clientSecret: shared.clientSecret || '' };
    }
    if (relayUrl && clientConfig && clientConfig.sharedClientId) {
      return { source: 'relay', clientId: clientConfig.sharedClientId, clientSecret: '' };
    }
    return null;
  }

  async function saveTokens(record) {
    if (vault && typeof vault.save === 'function') return vault.save(record);
    memVault = JSON.parse(JSON.stringify(record));
  }

  async function loadTokens() {
    if (vault && typeof vault.load === 'function') return vault.load();
    return memVault ? JSON.parse(JSON.stringify(memVault)) : null;
  }

  async function clearTokens() {
    if (vault && typeof vault.clear === 'function') return vault.clear();
    memVault = null;
  }

  function startAuth({ features = ['gmail_read'], redirectUri } = {}) {
    const client = resolveClient();
    if (!client) return { ok: false, reason: 'oauth_client_missing' };
    const scopes = scopesForFeatures(features);
    if (scopes.length === 0) return { ok: false, reason: 'no_valid_scopes' };
    const pkce = generatePkcePair();
    const state = generateState();
    const built = buildAuthorizeUrl({
      clientId: client.clientId,
      redirectUri,
      scopes,
      state,
      codeChallenge: pkce.challenge,
      authEndpoint,
    });
    if (!built.ok) return built;
    activePending = { state, verifier: pkce.verifier, redirectUri, scopes, createdAt: now() };
    return { ok: true, url: built.url, state, scopes };
  }

  async function exchangeCode({ code, state } = {}) {
    const client = resolveClient();
    if (!client) return { ok: false, reason: 'oauth_client_missing' };
    if (!activePending) return { ok: false, reason: 'no_pending_auth' };
    if (!state || state !== activePending.state) {
      activePending = null;
      return { ok: false, reason: 'state_mismatch' };
    }
    if (!code || typeof code !== 'string') {
      activePending = null;
      return { ok: false, reason: 'code_missing' };
    }
    const pending = activePending;
    activePending = null;

    let res;
    if (relayUrl && client.source === 'relay') {
      res = await fetchImpl(relayUrl.replace(/\/+$/, '') + '/oauth/google/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, redirect_uri: pending.redirectUri, code_verifier: pending.verifier }),
      });
    } else {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: client.clientId,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.verifier,
      });
      if (client.clientSecret) body.set('client_secret', client.clientSecret);

      res = await fetchImpl(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    }
    if (!res.ok) return { ok: false, reason: 'token_exchange_failed', status: res.status };
    const data = await res.json();
    if (!data || typeof data.access_token !== 'string') return { ok: false, reason: 'token_response_invalid' };

    const expiresInSec = Number.isFinite(data.expires_in) ? data.expires_in : 3600;
    await saveTokens({
      access_token: data.access_token,
      refresh_token: data.refresh_token || null,
      expires_at: now() + expiresInSec * 1000,
      scopes: pending.scopes,
    });
    lastSuccessAt = now();
    // Never return token values to caller/IPC.
    return { ok: true, connected: true, scopes: pending.scopes, expiresAt: now() + expiresInSec * 1000 };
  }

  async function refreshIfNeeded({ skewMs = 60000 } = {}) {
    const client = resolveClient();
    if (!client) return { ok: false, reason: 'oauth_client_missing' };
    const stored = await loadTokens();
    if (!stored || !stored.access_token) return { ok: false, reason: 'not_connected' };
    if (stored.expires_at && stored.expires_at - now() > skewMs) {
      return { ok: true, refreshed: false, accessToken: stored.access_token };
    }
    if (!stored.refresh_token) return { ok: false, reason: 'reauth_required' };

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: stored.refresh_token,
      client_id: client.clientId,
    });
    if (client.clientSecret) body.set('client_secret', client.clientSecret);

    const res = await fetchImpl(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (res.status === 400 || res.status === 401) {
      await clearTokens();
      return { ok: false, reason: 'reauth_required', status: res.status };
    }
    if (!res.ok) return { ok: false, reason: 'refresh_failed', status: res.status };
    const data = await res.json();
    if (!data || typeof data.access_token !== 'string') return { ok: false, reason: 'token_response_invalid' };

    const expiresInSec = Number.isFinite(data.expires_in) ? data.expires_in : 3600;
    await saveTokens({
      access_token: data.access_token,
      refresh_token: data.refresh_token || stored.refresh_token,
      expires_at: now() + expiresInSec * 1000,
      scopes: stored.scopes || [],
    });
    lastSuccessAt = now();
    return { ok: true, refreshed: true, accessToken: data.access_token };
  }

  async function revoke() {
    const stored = await loadTokens();
    if (!stored) return { ok: true, revoked: false };
    const tok = stored.refresh_token || stored.access_token;
    let remoteOk = true;
    if (tok) {
      try {
        const res = await fetchImpl(revokeEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: tok }).toString(),
        });
        remoteOk = Boolean(res && res.ok);
      } catch (_) {
        remoteOk = false;
      }
    }
    await clearTokens();
    return { ok: true, revoked: true, remoteRevoked: remoteOk };
  }

  async function status() {
    const stored = await loadTokens();
    const client = resolveClient();
    return {
      configured: Boolean(client),
      clientSource: client ? client.source : null,
      connected: Boolean(stored && stored.access_token),
      hasRefreshToken: Boolean(stored && stored.refresh_token),
      scopes: stored && Array.isArray(stored.scopes) ? Array.from(stored.scopes) : [],
      expiresAt: stored ? stored.expires_at || null : null,
      lastSuccessAt,
    };
  }

  return {
    startAuth,
    exchangeCode,
    refreshIfNeeded,
    revoke,
    status,
  };
}

module.exports = {
  GOOGLE_AUTH_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  GOOGLE_REVOKE_ENDPOINT,
  FEATURE_SCOPES,
  generatePkcePair,
  generateState,
  scopesForFeatures,
  scrubTokens,
  buildAuthorizeUrl,
  createOAuthClient,
};
