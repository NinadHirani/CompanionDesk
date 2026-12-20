'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createOAuthClient, scrubTokens } = require('../src/oauth-pkce');
const { createGmailService } = require('../src/gmail-service');
const { createApprovalCenter } = require('../src/approval-center');

const GMAIL_FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/gmail-contract.json'), 'utf8'));

test('G2.1 oauth-pkce completes PKCE flow, refresh, revoke, and hides tokens', async () => {
  let tokenState = 'active';
  let refreshCount = 0;
  let revokedToken = null;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const params = new URLSearchParams(body);
      if (req.url === '/token') {
        const gt = params.get('grant_type');
        if (gt === 'authorization_code') {
          assert.ok(params.get('code_verifier'), 'PKCE verifier required');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: 'tok_initial_secret', refresh_token: 'ref_secret_123', expires_in: 120 }));
          return;
        }
        if (gt === 'refresh_token') {
          refreshCount += 1;
          if (tokenState === 'revoked') {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_grant' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: 'tok_refreshed_secret', expires_in: 3600 }));
          return;
        }
      }
      if (req.url === '/revoke') {
        revokedToken = params.get('token');
        res.writeHead(200);
        res.end('');
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = 'http://127.0.0.1:' + port;
  let clock = 1000;

  try {
    const oauth = createOAuthClient({
      clientConfig: { clientId: 'my-client-id', clientSecret: 'my-client-secret' },
      tokenEndpoint: base + '/token',
      revokeEndpoint: base + '/revoke',
      now: () => clock,
    });

    // Rejects non-loopback redirect
    assert.equal(oauth.startAuth({ redirectUri: 'https://evil.example/cb' }).reason, 'loopback_redirect_required');

    const started = oauth.startAuth({ features: ['gmail_read'], redirectUri: 'http://127.0.0.1:41234/oauth/callback' });
    assert.equal(started.ok, true);
    assert.match(started.url, /code_challenge_method=S256/);

    // State mismatch refused
    assert.equal((await oauth.exchangeCode({ code: 'abc', state: 'wrong' })).reason, 'state_mismatch');

    const started2 = oauth.startAuth({ features: ['gmail_read'], redirectUri: 'http://127.0.0.1:41234/oauth/callback' });
    const exchanged = await oauth.exchangeCode({ code: 'auth_code_1', state: started2.state });
    assert.equal(exchanged.ok, true);
    assert.equal(JSON.stringify(exchanged).includes('tok_initial_secret'), false);

    // Force expiry -> refreshes cleanly
    clock += 100000;
    const ref = await oauth.refreshIfNeeded();
    assert.equal(ref.ok, true);
    assert.equal(ref.refreshed, true);
    assert.equal(refreshCount, 1);

    // Status never leaks tokens
    const st = await oauth.status();
    assert.equal(st.connected, true);
    assert.equal(JSON.stringify(st).includes('tok_refreshed_secret'), false);
    assert.equal(JSON.stringify(st).includes('ref_secret_123'), false);

    // Revoked remote token returns reauth_required and clears stored token
    tokenState = 'revoked';
    clock += 4000000;
    const revokedRef = await oauth.refreshIfNeeded();
    assert.equal(revokedRef.ok, false);
    assert.equal(revokedRef.reason, 'reauth_required');
    assert.equal((await oauth.status()).connected, false);

    // Re-auth and explicit revoke
    const started3 = oauth.startAuth({ features: ['gmail_read'], redirectUri: 'http://127.0.0.1:41234/oauth/callback' });
    await oauth.exchangeCode({ code: 'auth_code_2', state: started3.state });
    const rev = await oauth.revoke();
    assert.equal(rev.ok, true);
    assert.equal(revokedToken, 'ref_secret_123');

    assert.equal(scrubTokens('access_token=abc123&ok=1', ['ref_secret_123']).includes('abc123'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('G2.2 gmail-service wraps emails as untrusted, drafts never send, send requires approval', async () => {
  const sentRequests = [];
  const center = createApprovalCenter();
  const gmail = createGmailService({
    getAccessToken: async () => 'fake_access_token',
    approvalCenter: center,
    summarizer: async ({ system, prompt }) => {
      assert.match(system, /untrusted/i);
      assert.match(prompt, /<untrusted_email/);
      return 'Summary: 1 urgent interview email.';
    },
    fetchImpl: async (url, init = {}) => {
      if (url.includes('/messages?')) return { ok: true, json: async () => GMAIL_FIXTURE.messagesList };
      if (url.includes('/messages/msg_1')) return { ok: true, json: async () => GMAIL_FIXTURE.messages.msg_1 };
      if (url.includes('/messages/msg_2')) return { ok: true, json: async () => GMAIL_FIXTURE.messages.msg_2 };
      if (url.includes('/labels')) return { ok: true, json: async () => GMAIL_FIXTURE.labels };
      if (url.endsWith('/drafts') && init.method === 'POST') return { ok: true, json: async () => ({ id: 'draft_99' }) };
      if (url.endsWith('/messages/send') && init.method === 'POST') {
        sentRequests.push(init.body);
        return { ok: true, json: async () => ({ id: 'sent_77' }) };
      }
      return { ok: false, status: 404 };
    },
  });

  const digest = await gmail.summarizeInbox();
  assert.equal(digest.ok, true);
  assert.equal(digest.count, 2);
  assert.equal(digest.likelyImportant.length, 1);
  assert.equal(digest.likelyImportant[0].id, 'msg_1');

  // Draft never triggers /messages/send
  const draft = await gmail.createDraft({ to: 'recruiter@example.com', subject: 'Re: Interview', body: '11am works!' });
  assert.equal(draft.ok, true);
  assert.equal(draft.sent, false);
  assert.equal(draft.evidence.draftId, 'draft_99');
  assert.equal(sentRequests.length, 0);

  // Send blocked without approval
  const blocked = await gmail.sendEmail({ to: 'recruiter@example.com', subject: 'Re', body: 'Hi' });
  assert.equal(blocked.ok, false);
  assert.equal(sentRequests.length, 0);

  // Send succeeds with single-use approval and returns evidence
  const req = center.requestApproval({ runId: 'r1', stepId: 's1', tool: 'gmail_send', payload: { to: 'recruiter@example.com', subject: 'Re', body: 'Hi' } });
  const dec = center.decide(req.approval.id, { approved: true, userInitiated: true });
  const sent = await gmail.sendEmail({ approvalId: req.approval.id, approvalToken: dec.token, runId: 'r1', stepId: 's1', to: 'recruiter@example.com', subject: 'Re', body: 'Hi' });
  assert.equal(sent.ok, true);
  assert.equal(sent.sent, true);
  assert.equal(sent.evidence.messageId, 'sent_77');
  assert.equal(sentRequests.length, 1);

  // Replay refused
  const replay = await gmail.sendEmail({ approvalId: req.approval.id, approvalToken: dec.token, runId: 'r1', stepId: 's1', to: 'recruiter@example.com', subject: 'Re', body: 'Hi' });
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'approval_replayed');
  assert.equal(sentRequests.length, 1);
});
