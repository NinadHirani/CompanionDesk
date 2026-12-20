# CompanionDesk Stateless OAuth Relay (Cloudflare Worker)

Deploys once on Cloudflare's free tier so **end users never create their own OAuth clients or API keys**.

## Privacy Guarantee
- Stateless: no KV, no D1, no logs (`observability.enabled = false`).
- Tokens are returned directly to the user's device and stored in the OS vault.

## One-time deploy (publisher only)
```bash
cd cloudflare/oauth-relay
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put NOTION_CLIENT_ID
npx wrangler secret put NOTION_CLIENT_SECRET
npx wrangler deploy
```
