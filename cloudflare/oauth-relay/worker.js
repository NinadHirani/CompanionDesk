/**
 * CompanionDesk Stateless OAuth Token-Exchange Relay (Cloudflare Worker, free tier).
 *
 * Security invariants:
 *   - ZERO storage, ZERO database, ZERO token logging.
 *   - Only swaps an authorization code or refresh token using the publisher's
 *     encrypted Worker secrets, and returns the provider response straight back
 *     to the user's desktop app (which stores tokens strictly in the OS vault).
 *
 * Secrets to set ONCE via `wrangler secret put`:
 *   - GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
 *   - GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET
 *   - NOTION_CLIENT_ID, NOTION_CLIENT_SECRET
 */

const PROVIDERS = {
  google: {
    tokenUrl: 'https://oauth2.googleapis.com/token',
    idEnv: 'GOOGLE_CLIENT_ID',
    secretEnv: 'GOOGLE_CLIENT_SECRET',
    mode: 'form',
  },
  github: {
    tokenUrl: 'https://github.com/login/oauth/access_token',
    idEnv: 'GITHUB_CLIENT_ID',
    secretEnv: 'GITHUB_CLIENT_SECRET',
    mode: 'json',
  },
  notion: {
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    idEnv: 'NOTION_CLIENT_ID',
    secretEnv: 'NOTION_CLIENT_SECRET',
    mode: 'basic_json',
  },
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true, stateless: true, providers: Object.keys(PROVIDERS) });
    }
    if (request.method !== 'POST' || !url.pathname.startsWith('/oauth/')) {
      return json({ ok: false, reason: 'not_found' }, 404);
    }

    const parts = url.pathname.split('/').filter(Boolean); // ['oauth', provider, action]
    const provider = parts[1];
    const action = parts[2];
    const cfg = PROVIDERS[provider];
    if (!cfg || (action !== 'exchange' && action !== 'refresh')) {
      return json({ ok: false, reason: 'invalid_route' }, 400);
    }

    const clientId = env[cfg.idEnv];
    const clientSecret = env[cfg.secretEnv];
    if (!clientId || !clientSecret) {
      return json({ ok: false, reason: 'provider_not_configured' }, 503);
    }

    let body;
    try { body = await request.json(); } catch (_) { return json({ ok: false, reason: 'invalid_json' }, 400); }

    let upstreamRes;
    if (cfg.mode === 'form') {
      const form = new URLSearchParams({ client_id: clientId, client_secret: clientSecret });
      if (action === 'exchange') {
        if (!body.code || !body.redirect_uri || !body.code_verifier) return json({ ok: false, reason: 'missing_params' }, 400);
        form.set('grant_type', 'authorization_code');
        form.set('code', body.code);
        form.set('redirect_uri', body.redirect_uri);
        form.set('code_verifier', body.code_verifier);
      } else {
        if (!body.refresh_token) return json({ ok: false, reason: 'missing_refresh_token' }, 400);
        form.set('grant_type', 'refresh_token');
        form.set('refresh_token', body.refresh_token);
      }
      upstreamRes = await fetch(cfg.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
    } else if (cfg.mode === 'basic_json') {
      const auth = btoa(clientId + ':' + clientSecret);
      upstreamRes = await fetch(cfg.tokenUrl, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code: body.code,
          redirect_uri: body.redirect_uri,
        }),
      });
    } else {
      upstreamRes = await fetch(cfg.tokenUrl, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code: body.code,
          redirect_uri: body.redirect_uri,
        }),
      });
    }

    const text = await upstreamRes.text();
    return new Response(text, {
      status: upstreamRes.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  },
};
