'use strict';

// M8 connector catalog + connection settings core. Gate 2 decision by Ninad
// (26 Nov 2026 evening): build the free-first worldwide connector discovery
// catalog and the settings to manage connections, with paid requirements and
// limits made clear BEFORE activation, secure credential handling, explicit
// per-connector permission scopes, the full connection lifecycle
// (connect/disconnect/reconnect/revoke/readmit + authorize/test), and
// approval gates for sensitive/write/send/delete/external actions. There is
// deliberately NO blanket auto-connect and NO automatic permission grant:
// AUTO_CONNECT is a constant false and the only door to a connected state is
// an explicit user action with exact scopes and an opaque credential
// reference. Pure: no fs, no network, no timers, no model, no real
// connectors; secrets never enter this module because it only ever accepts
// opaque keychain/vault references. The catalog is broad but everything in
// it starts 'discovered' and activation always requires the user's choice.
// Extensibility is reviewed registration: a new entry joins the catalog as
// 'discovered' only after strict validation, never connected.
//
// Rules (all fail closed, pinned by tests):
//  1. Discovery is free-first: free/open-source and self-hostable or local
//     entries sort before free-tier cloud, and paid entries sort last with
//     their cost and limits visible in the same record.
//  2. connect() without userInitiated:true, exact declared scopes, and a
//     credential reference shaped like keychain:/vault:/credential-store:
//     is refused. Raw secret material is refused as an invalid reference.
//  3. Grants are exact and never widened: no wildcard scopes, no scope
//     inheritance, and a connected entry cannot gain scopes without an
//     explicit disconnect + reconnect.
//  4. authorizeCall(id, scope) is the only door for a call: allowed only
//     when connected and the exact scope was granted. Every scope class
//     except read_only additionally consumes a single-use per-scope
//     approval bound to that connector, made by an explicit user action.
//  5. Lifecycle: disconnect clears every grant and always works; reconnect
//     re-grants explicitly; revoke blocks reconnection until an explicit
//     readmit returns the entry to discovery (never auto-connecting it).
//  6. Audit entries are appended only for accepted state changes and carry
//     ids, actions and scope lists only; refusals never produce one and
//     credential references never appear in the audit.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionConnectors = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const AUTO_CONNECT = false;
  const ID_RE = /^[a-z][a-z0-9-]{2,63}$/;
  const NAME_MAX = 80;
  const SCOPE_RE = /^[a-z][a-z0-9_.]{2,63}$/;
  const COST_RANK = Object.freeze({ free_open_source: 0, free_tier: 1, paid: 2 });
  const CREDENTIAL_RE = /^(keychain|vault|credential-store):[A-Za-z0-9._-]{1,120}$/;
  const SCOPE_CLASSES = Object.freeze({
    read_only: Object.freeze({ requiresApproval: false }),
    write: Object.freeze({ requiresApproval: true }),
    send: Object.freeze({ requiresApproval: true }),
    delete: Object.freeze({ requiresApproval: true }),
    external: Object.freeze({ requiresApproval: true }),
    sensitive: Object.freeze({ requiresApproval: true }),
  });
  const CLASS_NAMES = Object.freeze(Object.keys(SCOPE_CLASSES));
  const MAX_CONNECTIONS = 200;
  const MAX_AUDIT = 1000;
  const MAX_EXTRA = 400;
  const MAX_CUSTOM = 50;
  const CATEGORY_RE = /^[A-Za-z0-9 _-]{1,40}$/;
  // Custom connectors (27 Nov 2026, Ninad's marketplace instruction): the
  // safe auth-type allowlist for user-added connectors, each with its honest
  // readiness note. Nothing here fakes a working integration: every custom
  // connector is definition + (optional) OS-vault credential, and every
  // authorizeCall on one is refused until a real adapter exists.
  const CUSTOM_AUTH = Object.freeze({
    oauth2: { urlRequired: true, readiness: 'oauth flow not implemented: this build has no provider-backed OAuth flow, so the definition and credential reference are stored but no OAuth handshake runs' },
    api_key: { urlRequired: false, readiness: 'credential stored, integration not implemented: the API key lives in the OS credential vault, but no integration actions are implemented for custom connectors in this build' },
    access_token: { urlRequired: false, readiness: 'credential stored, integration not implemented: the token lives in the OS credential vault, but no integration actions are implemented for custom connectors in this build' },
    webhook: { urlRequired: true, readiness: 'URL stored, integration not implemented: the webhook URL is part of the definition, but this build never sends outbound webhook calls' },
    website: { urlRequired: true, readiness: 'URL stored, integration not implemented: the site URL is part of the definition, but this build performs no site requests' },
  });
  function validCustomUrl(u) {
    if (typeof u !== 'string' || u.length === 0 || u.length > 2048) return false;
    // Refuse userinfo and query strings: a secret must never ride inside a
    // stored URL.
    if (u.indexOf('@') !== -1 || u.indexOf('?') !== -1) return false;
    let parsed = null;
    try { parsed = new URL(u); } catch (e) { return false; }
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      const h = parsed.hostname;
      return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    }
    return false;
  }

  // The shipped catalog. Discovery data only: every entry names what it
  // would cost and how it is limited BEFORE anyone can activate it, and the
  // hosting flags make local-first/self-hostable options easy to prefer.
  // Entries are frozen; the runtime additions list below is for reviewed
  // registration.
  const CATALOG = Object.freeze([
    { id: 'rss', name: 'RSS feeds', provider: 'open standard', category: 'feeds', hosting: 'local', costModel: 'free_open_source', auth: 'none', costNote: 'Free; RSS feeds are open by design', limits: 'Bound by each feed publisher', integrationImplemented: true, readinessNote: 'adapter implemented: one read-only action (read_feed) runs after connect; you paste the public feed URL you want read; no key or account needed; the URL guard allows https public hostnames only (no localhost, no IP literals, no ports, no embedded credentials); the response body is the feed XML as received, capped by the engine response limit; no credentials, no writes', scopes: [{ name: 'feed.read', class: 'read_only' }] },
    { id: 'ollama', name: 'Ollama (local models)', provider: 'Ollama', category: 'ai_local', hosting: 'local', costModel: 'free_open_source', auth: 'local', costNote: 'Free, open-source; runs on your own machine', limits: 'Bound by local hardware and model sizes', integrationImplemented: true, readinessNote: 'local and keyless: point the action at your own Ollama server (default http://127.0.0.1:11434); nothing connects automatically and the URL guard allows loopback http only', scopes: [{ name: 'model.read', class: 'read_only' }, { name: 'model.infer', class: 'read_only' }] },
    { id: 'matrix', name: 'Matrix', provider: 'Matrix.org Foundation', category: 'messaging', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'access_token', costNote: 'Free, open-source; self-host or use free homeservers', limits: 'Homeserver rate limits apply', scopes: [{ name: 'rooms.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'mastodon', name: 'Mastodon', provider: 'Mastodon', category: 'social', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'oauth2', costNote: 'Free, open-source; most instances are free', limits: 'Instance rate limits apply', scopes: [{ name: 'timeline.read', class: 'read_only' }, { name: 'post.write', class: 'write' }] },
    { id: 'nextcloud', name: 'Nextcloud', provider: 'Nextcloud', category: 'files', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'app_password', costNote: 'Free, open-source; self-hosted or free-tier providers', limits: 'Storage quota of the chosen server', scopes: [{ name: 'files.read', class: 'read_only' }, { name: 'files.write', class: 'write' }] },
    { id: 'jellyfin', name: 'Jellyfin', provider: 'Jellyfin', category: 'media', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source media server', limits: 'Bound by your own server', scopes: [{ name: 'library.read', class: 'read_only' }] },
    { id: 'grafana', name: 'Grafana', provider: 'Grafana Labs', category: 'monitoring', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free open-source tier; cloud tiers are paid', limits: 'Self-hosted: your hardware; cloud: plan quotas', scopes: [{ name: 'dashboards.read', class: 'read_only' }, { name: 'dashboards.write', class: 'write' }, { name: 'alerting.delete', class: 'delete' }] },
    { id: 'miniflux', name: 'Miniflux', provider: 'Miniflux', category: 'feeds', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source feed reader', limits: 'Bound by your own server', scopes: [{ name: 'entries.read', class: 'read_only' }] },
    { id: 'joplin', name: 'Joplin', provider: 'Joplin', category: 'notes', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source notes; sync target may cost', limits: 'Sync storage quota', scopes: [{ name: 'notes.read', class: 'read_only' }, { name: 'notes.write', class: 'write' }] },
    { id: 'home-assistant', name: 'Home Assistant', provider: 'Home Assistant', category: 'home', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'access_token', costNote: 'Free, open-source home automation', limits: 'Bound by your own hub', scopes: [{ name: 'state.read', class: 'read_only' }, { name: 'service.call', class: 'write' }] },
    { id: 'gitlab', name: 'GitLab', provider: 'GitLab', category: 'code', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'access_token', costNote: 'Free, open-source; self-host or use the free tier', limits: 'Free tier rate limits per user', integrationImplemented: true, readinessNote: 'adapter implemented: read-only project search, project details and recent-commit reads run after connect; you paste your own GitLab personal access token with the read_api scope, and it is stored only in the app vault, never requested or shown in chat; this build talks to gitlab.com only, not a self-hosted instance; no writes are implemented', scopes: [{ name: 'read_api', class: 'read_only' }] },
    { id: 'wikimedia', name: 'Wikimedia', provider: 'Wikimedia Foundation', category: 'reference', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free; Wikimedia APIs are open', limits: 'Polite-use rate limits; a user agent is required', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (Wikipedia article search and page summary) run after connect; no key or account needed; the descriptive User-Agent this build sends satisfies the Wikimedia policy', scopes: [{ name: 'search.read', class: 'read_only' }] },
    { id: 'internet-archive', name: 'Internet Archive', provider: 'Internet Archive', category: 'reference', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free, non-profit archive', limits: 'Upload throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: keyless public read-only actions (item search with capped results and one item read by identifier) run after connect; requests go only to the pinned archive.org host with a CompanionDesk user agent; the search and metadata APIs are keyless for public items, so the row is honestly keyless (uploading is an authenticated API this build never touches); no writes, no credentials', scopes: [{ name: 'metadata.read', class: 'read_only' }] },
    { id: 'openlibrary', name: 'Open Library', provider: 'Open Library (Internet Archive)', category: 'reference', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free; Open Library is an open project', limits: 'Polite-use rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (book search and ISBN/Open Library id lookup) run after connect; no key or account needed', scopes: [{ name: 'books.read', class: 'read_only' }] },
    { id: 'healthchecks-io', name: 'healthchecks.io', provider: 'healthchecks.io', category: 'monitoring', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free open-source; the hosted tier is free for 20 checks', limits: 'Hosted free tier: 20 checks', scopes: [{ name: 'checks.read', class: 'read_only' }, { name: 'pings.send', class: 'send' }] },
    { id: 'github', name: 'GitHub', provider: 'GitHub (Microsoft)', category: 'code', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free for public repos; paid plans for private features', limits: '5,000 REST requests per hour on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: paste your own personal access token with the matching read scopes', scopes: [{ name: 'repos.read', class: 'read_only' }, { name: 'issues.read', class: 'read_only' }, { name: 'issues.write', class: 'write' }] },
    { id: 'huggingface', name: 'Hugging Face', provider: 'Hugging Face', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free tier; paid compute is optional', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect (whoami and model search); no write actions are implemented yet; setup: create a read access token at huggingface.co/settings/tokens and paste it', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'datasets.upload', class: 'write' }] },
    { id: 'open-meteo', name: 'Open-Meteo', provider: 'Open-Meteo', category: 'weather', hosting: 'cloud', costModel: 'free_tier', auth: 'none', costNote: 'Free for non-commercial use', limits: 'Free tier daily API call quota; 10,000 calls per day on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (current conditions and daily forecast) run after connect; no key or account needed; free for non-commercial use', scopes: [{ name: 'weather.read', class: 'read_only' }] },
    { id: 'openai', name: 'OpenAI', provider: 'OpenAI', category: 'ai_cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per token; the API has no free tier', limits: 'Model-dependent rate and token limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: paste your own API key; the API is paid per token', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'twilio', name: 'Twilio', provider: 'Twilio', category: 'messaging', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per message or minute; trial credit only', limits: 'Per-message and per-minute billing', scopes: [{ name: 'messages.send', class: 'send' }, { name: 'messages.read', class: 'read_only' }], integrationImplemented: true, readinessNote: 'adapter implemented: read-only message listing (PageSize 1-50) after connect with your own Account SID:auth token pasted into the app vault (Basic auth, pinned api.twilio.com/2010-04-01); no sending, calls or writes' },
    { id: 'brave-search', name: 'Brave Search', provider: 'Brave Software', category: 'search', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with a monthly query allowance; paid plans beyond', limits: 'Free tier rate limits and a monthly query allowance apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only web search runs after connect; no writes; setup: create your own API key at brave.com/search/api and paste it; your key is requested only in the app UI, never in chat', scopes: [{ name: 'search.read', class: 'read_only' }] },
    { id: 'tavily', name: 'Tavily', provider: 'Tavily', category: 'search', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier includes a monthly credit allowance; paid plans beyond', limits: 'Free tier: monthly credit allowance and rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only web search runs after connect; no writes; setup: create your own API key at app.tavily.com and paste it; your key is requested only in the app UI, never in chat', scopes: [{ name: 'search.read', class: 'read_only' }] },
    // Curated popular-provider tier (27 Nov 2026, Ninad's clarification:
    // the catalog must visibly offer the mainstream services people expect,
    // not only self-hosted ones). Metadata only: real cost, limits, auth
    // shape and exact scopes. Adapters now exist for a subset (27 Nov 2026
    // batch, Ninad's go-ahead): those entries carry integrationImplemented:
    // true with an honest setup note, and the rest stay definition-only,
    // refused at authorizeCall until a real adapter exists. Nothing here
    // connects or activates by itself.
    { id: 'slack', name: 'Slack', provider: 'Salesforce (Slack)', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free tier with message-history limits; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: create your own Slack app and bot token at api.slack.com/apps', scopes: [{ name: 'channels.read', class: 'read_only' }, { name: 'users.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'discord', name: 'Discord', provider: 'Discord Inc.', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free; the bot API is free with rate limits', limits: 'Per-bot rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: create your own bot application at discord.com/developers/applications and paste its bot token', scopes: [{ name: 'guilds.read', class: 'read_only' }, { name: 'channels.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'notion', name: 'Notion', provider: 'Notion Labs', category: 'notes', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free personal plan; paid plans for teams', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: create an internal integration at notion.so/my-integrations and paste its secret token', scopes: [{ name: 'pages.read', class: 'read_only' }, { name: 'pages.write', class: 'write' }] },
    { id: 'dropbox', name: 'Dropbox', provider: 'Dropbox', category: 'files', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free basic plan with limited storage; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Dropbox in this build', scopes: [{ name: 'files.read', class: 'read_only' }, { name: 'files.write', class: 'write' }] },
    { id: 'google-drive', name: 'Google Drive', provider: 'Google', category: 'files', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free storage with a Google account; paid plans beyond', limits: 'Per-project API quotas apply', integrationImplemented: true, readinessNote: 'adapter implemented: read and write actions run after connect (writes need a per-action approval); setup required: create your own OAuth client in Google Cloud Console and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'files.read', class: 'read_only' }, { name: 'files.write', class: 'write' }] },
    { id: 'gmail', name: 'Gmail', provider: 'Google', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account; Workspace plans are paid', limits: 'Per-user sending quotas apply', integrationImplemented: true, readinessNote: 'adapter implemented: read and send actions run after connect (sends need a per-action approval); setup required: create your own OAuth client in Google Cloud Console and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'mail.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'google-calendar', name: 'Google Calendar', provider: 'Google', category: 'calendar', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read and write actions run after connect (writes need a per-action approval); setup required: create your own OAuth client in Google Cloud Console and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'events.read', class: 'read_only' }, { name: 'events.write', class: 'write' }] },
    { id: 'microsoft-onedrive', name: 'Microsoft OneDrive', provider: 'Microsoft', category: 'files', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free storage with a Microsoft account; Microsoft 365 plans are paid', limits: 'Free tier API throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: read and write actions run after connect (writes need a per-action approval); setup required: register your own app in the Azure portal and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'files.read', class: 'read_only' }, { name: 'files.write', class: 'write' }] },
    { id: 'microsoft-outlook', name: 'Microsoft Outlook', provider: 'Microsoft', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Microsoft account; Microsoft 365 plans are paid', limits: 'Free tier API throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: read and send actions run after connect (sends need a per-action approval); setup required: register your own app in the Azure portal and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'mail.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'microsoft-excel', name: 'Microsoft Excel', provider: 'Microsoft', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Microsoft account; Microsoft 365 paid plans beyond', limits: 'Free tier API throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: read-only workbook range reads run after connect; consent requests only the exact least-privilege Files.Read Microsoft scope; no writes are implemented; setup required: register your own app in the Azure portal (Microsoft Graph) and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'workbook.read', class: 'read_only' }] },
    { id: 'microsoft-word', name: 'Microsoft Word', provider: 'Microsoft', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Microsoft account; Microsoft 365 paid plans beyond', limits: 'Free tier API throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: read-only document metadata reads run after connect; Graph returns Word file content only as binary (.docx), so text extraction is not supported and this adapter reads name/size/last-modified metadata; consent requests only the exact least-privilege Files.Read Microsoft scope; setup required: register your own app in the Azure portal (Microsoft Graph) and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'documents.read', class: 'read_only' }] },
    { id: 'telegram', name: 'Telegram', provider: 'Telegram', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free; the bot API is free with rate limits', limits: 'Per-bot rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: create your own bot with @BotFather and paste its bot token', scopes: [{ name: 'chats.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'youtube', name: 'YouTube', provider: 'Google (YouTube)', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; API quota applies per project', limits: 'Per-project daily API quota', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for YouTube in this build', scopes: [{ name: 'videos.read', class: 'read_only' }, { name: 'videos.write', class: 'write' }] },
    { id: 'spotify', name: 'Spotify', provider: 'Spotify', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free tier; Premium unlocks full features', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Spotify in this build', scopes: [{ name: 'library.read', class: 'read_only' }, { name: 'playback.control', class: 'write' }] },
    { id: 'zoom', name: 'Zoom', provider: 'Zoom', category: 'meetings', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free basic plan with meeting limits; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Zoom in this build', scopes: [{ name: 'meetings.read', class: 'read_only' }, { name: 'meetings.write', class: 'write' }] },
    // Expanded breadth tier (27 Nov 2026, Ninad's request: offer as huge a
    // practical variety of connectors as possible across productivity, email,
    // communication, developer, cloud, AI, CRM/business, finance, analytics,
    // media, education, research, travel, maps, smart home and automation.
    // Same metadata discipline as the curated tier: real cost and limits,
    // exact least-privilege scopes, and every entry honestly marked
    // integrationImplemented: false so the panel labels it and authorizeCall
    // refuses it until a real adapter exists. Nothing here connects or
    // activates by itself, and no credentials are requested anywhere.
    { id: 'google-docs', name: 'Google Docs', provider: 'Google', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account', limits: 'Per-project API quotas apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only document content read runs after connect; the consent flow requests only the exact least-privilege documents.readonly Google scope; no writes are implemented; setup required: create your own OAuth client in Google Cloud Console (Docs API enabled) and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'documents.read', class: 'read_only' }] },
    { id: 'google-sheets', name: 'Google Sheets', provider: 'Google', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account', limits: 'Per-project API quotas apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only cell-value reads run after connect; the consent flow requests only the exact least-privilege spreadsheets.readonly Google scope; no write actions are implemented yet (the write scope stays declared for future work); setup required: create your own OAuth client in Google Cloud Console (Sheets API enabled) and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'spreadsheets.read', class: 'read_only' }, { name: 'spreadsheets.write', class: 'write' }] },
    { id: 'airtable', name: 'Airtable', provider: 'Airtable', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free plan with record limits; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read actions (list bases your token can reach, capped table records) and one create-only write (create a record from a strictly validated fields JSON: object of at most 20 string keys, primitive values only, rebuilt from parsed values so nothing passes through raw) run after connect with your own personal access token pasted into the app vault; the write is single-use approval gated by the policy engine and refused without it; no updates, no deletes, no schema writes', scopes: [{ name: 'records.read', class: 'read_only' }, { name: 'records.write', class: 'write' }] },
    { id: 'coda', name: 'Coda', provider: 'Coda', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free doc maker plan; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read actions (capped doc list, one doc by id) and one create-only write (create a doc with a title) run after connect with your own API token pasted into the app vault; Bearer auth pinned to coda.io/apis/v1; the write is single-use approval gated by the policy engine and refused without it; no edits to existing docs, no deletes, no rows or table writes', scopes: [{ name: 'docs.read', class: 'read_only' }, { name: 'docs.write', class: 'write' }] },
    { id: 'confluence', name: 'Confluence', provider: 'Atlassian', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free cloud plan up to 10 users', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Confluence in this build', scopes: [{ name: 'pages.read', class: 'read_only' }, { name: 'pages.write', class: 'write' }] },
    { id: 'trello', name: 'Trello', provider: 'Atlassian', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free boards with card limits; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read actions (capped board list, one board\'s lists, one list\'s cards) and one create-only write (create a card in a list) run after connect with your own power-up key and token pasted into the app vault as key=...&token=...; the key and token ride the request URL\'s query string under the url_token scheme so the secret never enters a log-safe header; the write is single-use approval gated by the policy engine and refused without it; no updates, no deletes, no moves', scopes: [{ name: 'boards.read', class: 'read_only' }, { name: 'boards.write', class: 'write' }] },
    { id: 'asana', name: 'Asana', provider: 'Asana', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free for individuals and small teams', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Asana in this build', scopes: [{ name: 'tasks.read', class: 'read_only' }, { name: 'tasks.write', class: 'write' }] },
    { id: 'clickup', name: 'ClickUp', provider: 'ClickUp', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free forever plan; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for ClickUp in this build', scopes: [{ name: 'tasks.read', class: 'read_only' }, { name: 'tasks.write', class: 'write' }] },
    { id: 'monday-com', name: 'monday.com', provider: 'monday.com', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free plan for up to 2 seats', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for monday.com in this build', scopes: [{ name: 'boards.read', class: 'read_only' }, { name: 'boards.write', class: 'write' }] },
    { id: 'linear', name: 'Linear', provider: 'Linear', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free for small teams', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read actions (capped recent-issue list, one issue by id) and one create-only write (create an issue with team, title and optional description) run after connect with your own personal API key pasted into the app vault; every GraphQL call sends user input in variables, never interpolated into the query text; the write is single-use approval gated by the policy engine and refused without it; no updates, no deletes, no status changes', scopes: [{ name: 'issues.read', class: 'read_only' }, { name: 'issues.write', class: 'write' }] },
    { id: 'evernote', name: 'Evernote', provider: 'Bending Spoons (Evernote)', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free plan with a monthly upload cap', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Evernote in this build', scopes: [{ name: 'notes.read', class: 'read_only' }, { name: 'notes.write', class: 'write' }] },
    { id: 'todoist', name: 'Todoist', provider: 'Doist', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free plan; Pro is paid', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read actions (list projects, list active tasks with project/filter/limit bounds) and one create-only write (create a task with content, optional project, due string and priority 1-4) run after connect with your own API token pasted into the app vault; the write is single-use approval gated by the policy engine and refused without it; no updates, no deletes, no completion writes', scopes: [{ name: 'tasks.read', class: 'read_only' }, { name: 'tasks.write', class: 'write' }] },
    { id: 'ticktick', name: 'TickTick', provider: 'Appest (TickTick)', category: 'productivity', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free plan; Premium beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for TickTick in this build', scopes: [{ name: 'tasks.read', class: 'read_only' }, { name: 'tasks.write', class: 'write' }] },
    { id: 'zapier', name: 'Zapier', provider: 'Zapier', category: 'automation', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free plan around 100 tasks a month; paid beyond', limits: 'Free tier task and polling limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Zapier in this build', scopes: [{ name: 'zaps.read', class: 'read_only' }, { name: 'zaps.write', class: 'write' }] },
    { id: 'make', name: 'Make', provider: 'Make', category: 'automation', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free plan with operation limits; paid beyond', limits: 'Free tier operation quota', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Make in this build', scopes: [{ name: 'scenarios.read', class: 'read_only' }] },
    { id: 'ifttt', name: 'IFTTT', provider: 'IFTTT', category: 'automation', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free with limited applets; Pro is paid', limits: 'Free tier applet limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for IFTTT in this build', scopes: [{ name: 'applets.read', class: 'read_only' }] },
    { id: 'cal-com', name: 'Cal.com', provider: 'Cal.com', category: 'calendar', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'oauth2', costNote: 'Free, open-source; the hosted tier has a free plan', limits: 'Self-hosted: your hardware; hosted: plan quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Cal.com in this build', scopes: [{ name: 'events.read', class: 'read_only' }, { name: 'events.write', class: 'write' }] },
    { id: 'calendly', name: 'Calendly', provider: 'Calendly', category: 'calendar', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free basic plan; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Calendly in this build', scopes: [{ name: 'events.read', class: 'read_only' }] },
    { id: 'microsoft-teams', name: 'Microsoft Teams', provider: 'Microsoft', category: 'meetings', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Microsoft account; Microsoft 365 paid plans beyond', limits: 'Free tier API throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: read-only chat and message reads run after connect; consent requests only the exact least-privilege Chat.Read Microsoft scope (delegated; no admin consent in most tenants, though a tenant blocking user consent needs its admin to approve the app once); no writes are implemented; setup required: register your own app in the Azure portal (Microsoft Graph) and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'chat.read', class: 'read_only' }] },
    { id: 'google-meet', name: 'Google Meet', provider: 'Google', category: 'meetings', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Meet in this build', scopes: [{ name: 'meetings.read', class: 'read_only' }] },
    { id: 'whatsapp', name: 'WhatsApp', provider: 'Meta', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free personal messaging; the Business API bills per conversation', limits: 'Business API conversation pricing and rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for WhatsApp in this build', scopes: [{ name: 'chats.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'signal', name: 'Signal', provider: 'Signal Foundation', category: 'messaging', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'access_token', costNote: 'Free, open-source messenger', limits: 'Bound by the bot or bridge setup used', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Signal in this build', scopes: [{ name: 'chats.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'google-chat', name: 'Google Chat', provider: 'Google', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account; Workspace plans are paid', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Chat in this build', scopes: [{ name: 'spaces.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'rocket-chat', name: 'Rocket.Chat', provider: 'Rocket.Chat', category: 'messaging', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'access_token', costNote: 'Free, open-source; hosted tiers are paid', limits: 'Self-hosted: your hardware; cloud: plan quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Rocket.Chat in this build', scopes: [{ name: 'channels.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'line', name: 'LINE', provider: 'LY Corporation (LINE)', category: 'messaging', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free; the Messaging API has a free message quota', limits: 'Free message quota per month', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for LINE in this build', scopes: [{ name: 'chats.read', class: 'read_only' }, { name: 'message.send', class: 'send' }] },
    { id: 'sendgrid', name: 'SendGrid', provider: 'Twilio SendGrid', category: 'email', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier around 100 emails a day; paid beyond', limits: 'Daily send quota on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (token scope check, daily-aggregated email statistics for a date range) run after connect with your own read-scope API key pasted into the app vault; Bearer auth pinned to api.sendgrid.com/v3; the mail.send scope is NOT implemented in this build: nothing sends', scopes: [{ name: 'stats.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'mailgun', name: 'Mailgun', provider: 'Sinch Mailgun', category: 'email', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free trial tier; paid per volume', limits: 'Trial tier limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped domain list, one domain by name) run after connect with your own API key pasted into the app vault; Basic auth as user api pinned to api.mailgun.net/v3; the mail.send scope is NOT implemented in this build: nothing sends', scopes: [{ name: 'domains.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'postmark', name: 'Postmark', provider: 'Postmark (ActiveCampaign)', category: 'email', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free developer tier around 100 emails a month', limits: 'Monthly send quota on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped bounce list, one bounce by id) on the server token you paste into the app vault; auth rides the X-Postmark-Server-Token header pinned to api.postmarkapp.com; the mail.send scope is NOT implemented in this build: nothing sends', scopes: [{ name: 'bounces.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'proton-mail', name: 'Proton Mail', provider: 'Proton AG', category: 'email', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free encrypted email; paid plans beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Proton Mail in this build', scopes: [{ name: 'mail.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'fastmail', name: 'Fastmail', provider: 'Fastmail', category: 'email', hosting: 'cloud', costModel: 'paid', auth: 'oauth2', costNote: 'Paid plans with a 30-day trial', limits: 'Per-account API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Fastmail in this build', scopes: [{ name: 'mail.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'zoho-mail', name: 'Zoho Mail', provider: 'Zoho', category: 'email', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free plan for up to 5 users; paid beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Zoho Mail in this build', scopes: [{ name: 'mail.read', class: 'read_only' }, { name: 'mail.send', class: 'send' }] },
    { id: 'bitbucket', name: 'Bitbucket', provider: 'Atlassian', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free for up to 5 users', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Bitbucket in this build', scopes: [{ name: 'repos.read', class: 'read_only' }, { name: 'repos.write', class: 'write' }] },
    { id: 'jira', name: 'Jira', provider: 'Atlassian', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free for up to 10 users', limits: 'Free tier API rate limits apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only issue reads and capped JQL searches run after connect; in the app you enter your Atlassian email, API token and tenant site (https only, *.atlassian.net hosts validated, no ports/paths/credentials); all three are stored only in the app vault, never requested or shown in chat; Atlassian API tokens are account-level (Atlassian offers no per-scope API tokens), so least privilege is enforced as a strictly read-only adapter; no writes are implemented', scopes: [{ name: 'issues.read', class: 'read_only' }] },
    { id: 'azure-devops', name: 'Azure DevOps', provider: 'Microsoft', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free tier for up to 5 users', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Azure DevOps in this build', scopes: [{ name: 'repos.read', class: 'read_only' }, { name: 'builds.read', class: 'read_only' }] },
    { id: 'circleci', name: 'CircleCI', provider: 'CircleCI', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with limited monthly credits', limits: 'Credit and concurrency limits on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (token check, capped project list, one pipeline by id) run after connect with your own personal API token pasted into the app vault; auth rides the Circle-Token header pinned to circleci.com/api/v2; no writes, no triggers, no cancels', scopes: [{ name: 'pipelines.read', class: 'read_only' }] },
    { id: 'jenkins', name: 'Jenkins', provider: 'Jenkins CI', category: 'developer', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source CI server', limits: 'Bound by your own hardware', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Jenkins in this build', scopes: [{ name: 'builds.read', class: 'read_only' }] },
    { id: 'vercel', name: 'Vercel', provider: 'Vercel', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free Hobby plan; Pro beyond', limits: 'Hobby plan limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Vercel in this build', scopes: [{ name: 'deployments.read', class: 'read_only' }] },
    { id: 'netlify', name: 'Netlify', provider: 'Netlify', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free tier; paid plans beyond', limits: 'Free tier build-minute and bandwidth limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Netlify in this build', scopes: [{ name: 'deployments.read', class: 'read_only' }] },
    { id: 'railway', name: 'Railway', provider: 'Railway', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Trial credit; usage-based pricing beyond', limits: 'Usage caps on the trial', integrationImplemented: true, readinessNote: 'adapter implemented: read-only project listing (first 50) after connect with your own API token pasted into the app vault (Bearer, GraphQL query pinned to backboard.railway.app/graphql/v2); no deployments, deletes or writes', scopes: [{ name: 'services.read', class: 'read_only' }] },
    { id: 'render', name: 'Render', provider: 'Render', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free web services that idle when unused', limits: 'Free tier instance limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped service list, one service by id) run after connect with your own read-scope API key pasted into the app vault; Bearer auth pinned to api.render.com/v1; no writes, no deploys, no restarts', scopes: [{ name: 'services.read', class: 'read_only' }] },
    { id: 'fly-io', name: 'Fly.io', provider: 'Fly.io', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free allowances for small machines; paid beyond', limits: 'Free allowance limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Fly.io in this build', scopes: [{ name: 'machines.read', class: 'read_only' }] },
    { id: 'supabase', name: 'Supabase', provider: 'Supabase', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with usage limits; paid beyond', limits: 'Free tier usage caps', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped project list, one project by ref) run after connect with your own management API token pasted into the app vault; Bearer auth pinned to api.supabase.com/v1; no writes, no table reads of your data, no key retrieval', scopes: [{ name: 'tables.read', class: 'read_only' }] },
    { id: 'docker-hub', name: 'Docker Hub', provider: 'Docker', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'none', costNote: 'Free for public images; pull rate limits', limits: 'Pull rate limits on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: keyless public read-only actions (repository search with capped results, one repository read by namespace and name, tag list capped at 20) run after connect; requests go only to the pinned hub.docker.com host with a CompanionDesk user agent; public repository reads are keyless, so the row is honestly keyless (private repositories need authentication this build never requests, and image pulls stay out of scope); no writes, no credentials', scopes: [{ name: 'images.read', class: 'read_only' }] },
    { id: 'npm', name: 'npm', provider: 'npm (GitHub)', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'none', costNote: 'Free for public packages', limits: 'Registry rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: keyless public read-only actions (full registry metadata for one package and capped package search) run after connect; requests go only to the pinned registry.npmjs.org host with a CompanionDesk user agent; public package reads are keyless, so the row is honestly keyless (publishing and private packages need authentication this build never requests); no writes, no credentials', scopes: [{ name: 'packages.read', class: 'read_only' }] },
    { id: 'pypi', name: 'PyPI', provider: 'Python Software Foundation', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'none', costNote: 'Free for open-source packages', limits: 'Polite-use rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: keyless public read-only actions (latest-release package metadata and one release by package plus version) run after connect; requests go only to the pinned pypi.org host with a CompanionDesk user agent; the JSON read API needs no key, so the row is honestly keyless (uploading is an authenticated API this build never touches); no writes, no credentials', scopes: [{ name: 'packages.read', class: 'read_only' }] },
    { id: 'heroku', name: 'Heroku', provider: 'Salesforce (Heroku)', category: 'developer', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid plans; no permanent free tier', limits: 'Dyno and add-on limits by plan', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped app list, one app by name or id, its dyno list) run after connect with your own API token pasted into the app vault; Bearer auth with Heroku API v3 Accept header pinned to api.heroku.com; no writes, no scaling, no restarts, no config changes', scopes: [{ name: 'apps.read', class: 'read_only' }] },
    { id: 'kaggle', name: 'Kaggle', provider: 'Google (Kaggle)', category: 'developer', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free with a Kaggle account', limits: 'Daily API call quota per competition or dataset', integrationImplemented: true, readinessNote: 'adapter implemented: read-only dataset search (capped, paged) after connect with your own username:key credentials pasted into the app vault; Basic auth pinned to www.kaggle.com/api/v1; datasets.read only, the notebooks.write scope is never requested and nothing is uploaded', scopes: [{ name: 'datasets.read', class: 'read_only' }, { name: 'notebooks.write', class: 'write' }] },
    { id: 'sentry', name: 'Sentry', provider: 'Sentry', category: 'monitoring', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free developer tier; paid beyond', limits: 'Free tier event quota', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (recent issues for one organization you name, one issue by id) run after connect with your own auth token pasted into the app vault; Bearer auth pinned to sentry.io/api/0; no writes, no resolving, no muting', scopes: [{ name: 'events.read', class: 'read_only' }] },
    { id: 'pagerduty', name: 'PagerDuty', provider: 'PagerDuty', category: 'monitoring', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier for a single responder', limits: 'Free tier limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (recent incidents capped at 25, one incident by id) run after connect with your own REST API key pasted into the app vault; Token auth with the PagerDuty v2 Accept header pinned to api.pagerduty.com; no writes, no acknowledges, no resolutions', scopes: [{ name: 'incidents.read', class: 'read_only' }] },
    { id: 'datadog', name: 'Datadog', provider: 'Datadog', category: 'monitoring', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per host; a trial exists', limits: 'Plan quotas apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only monitor listing (page_size 1-100) after connect with your own api_key:application_key pair pasted into the app vault (DD-API-KEY + DD-APPLICATION-KEY headers, pinned api.datadoghq.com US site); no monitors are changed or written', scopes: [{ name: 'metrics.read', class: 'read_only' }] },
    { id: 'new-relic', name: 'New Relic', provider: 'New Relic', category: 'monitoring', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with a monthly data allowance', limits: 'Ingest allowance on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped application list, one application by numeric id) run after connect with your own User API key pasted into the app vault; X-Api-Key header auth pinned to api.newrelic.com/v2; no writes, no data-in queries, no config changes', scopes: [{ name: 'metrics.read', class: 'read_only' }] },
    { id: 'uptime-kuma', name: 'Uptime Kuma', provider: 'Uptime Kuma', category: 'monitoring', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source uptime monitor', limits: 'Bound by your own hardware', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Uptime Kuma in this build', scopes: [{ name: 'status.read', class: 'read_only' }] },
    { id: 'better-stack', name: 'Better Stack', provider: 'Better Stack', category: 'monitoring', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free monitoring tier; paid beyond', limits: 'Free tier limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only monitor listing (page 1-100) after connect with your own API token pasted into the app vault (Bearer, pinned api.betterstack.com/api/v1); no pause, delete or writes', scopes: [{ name: 'monitors.read', class: 'read_only' }] },
    { id: 'aws-s3', name: 'AWS S3', provider: 'Amazon Web Services', category: 'cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Pay-as-you-go; a free-tier allowance for new accounts', limits: 'Request and storage pricing per region', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for AWS S3 in this build', scopes: [{ name: 'objects.read', class: 'read_only' }] },
    { id: 'google-cloud-storage', name: 'Google Cloud Storage', provider: 'Google', category: 'cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'A free monthly allowance; paid beyond', limits: 'Free tier operation quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Cloud Storage in this build', scopes: [{ name: 'objects.read', class: 'read_only' }] },
    { id: 'azure-blob', name: 'Azure Blob Storage', provider: 'Microsoft', category: 'cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'A free monthly allowance; paid beyond', limits: 'Free tier limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Azure Blob Storage in this build', scopes: [{ name: 'objects.read', class: 'read_only' }] },
    { id: 'backblaze-b2', name: 'Backblaze B2', provider: 'Backblaze', category: 'cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: '10 GB free storage; paid beyond', limits: 'Free tier transaction limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only bucket listing (max 100) after connect with your own application key token pasted into the app vault (raw-token Authorization, pinned api.backblazeb2.com/b2api/v2); no upload, delete or writes', scopes: [{ name: 'objects.read', class: 'read_only' }] },
    { id: 'wasabi', name: 'Wasabi', provider: 'Wasabi', category: 'cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per terabyte-month; no egress fees', limits: 'Plan quotas apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Wasabi in this build', scopes: [{ name: 'objects.read', class: 'read_only' }] },
    { id: 'cloudflare', name: 'Cloudflare', provider: 'Cloudflare', category: 'cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free plan; R2 storage has a free allowance', limits: 'Free plan API rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (token verify, capped zone list) run after connect with your own API token pasted into the app vault; Bearer auth pinned to api.cloudflare.com/client/v4; no writes, no DNS changes, no purges', scopes: [{ name: 'zones.read', class: 'read_only' }] },
    { id: 'digitalocean', name: 'DigitalOcean', provider: 'DigitalOcean', category: 'cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free trial credit; pay-as-you-go beyond', limits: 'Trial credit limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped droplet list, one droplet by numeric id) run after connect with your own personal access token pasted into the app vault; Bearer auth pinned to api.digitalocean.com/v2; no writes, no rebuilds, no deletes', scopes: [{ name: 'droplets.read', class: 'read_only' }] },
    { id: 'hetzner', name: 'Hetzner Cloud', provider: 'Hetzner', category: 'cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per cloud server', limits: 'Plan quotas apply', integrationImplemented: true, readinessNote: 'adapter implemented: read-only server listing (page 1-100) after connect with your own API token pasted into the app vault (Bearer, pinned api.hetzner.cloud/v1); no create, power or writes', scopes: [{ name: 'servers.read', class: 'read_only' }] },
    { id: 'icloud', name: 'iCloud', provider: 'Apple', category: 'cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free 5 GB with an Apple account; iCloud+ beyond', limits: 'No public developer API; third-party bridges only', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for iCloud in this build', scopes: [{ name: 'files.read', class: 'read_only' }] },
    { id: 'anthropic', name: 'Anthropic', provider: 'Anthropic', category: 'ai_cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per token; no free API tier', limits: 'Model-dependent rate and token limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: paste your own API key from console.anthropic.com; the API is paid per token', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'messages.send', class: 'send' }] },
    { id: 'google-gemini', name: 'Google Gemini', provider: 'Google', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'A free tier with request limits; paid beyond', limits: 'Free tier request-per-minute limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions run after connect; sends and writes need a per-action approval; setup: paste your own API key from aistudio.google.com; the free tier has request limits', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'mistral', name: 'Mistral AI', provider: 'Mistral AI', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'A free experiment tier; paid beyond', limits: 'Free tier rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list after connect with your own API key pasted into the app vault; Bearer auth pinned to api.mistral.ai/v1; the completions.send scope is never requested and nothing is sent to a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'cohere', name: 'Cohere', provider: 'Cohere', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free trial keys with rate limits', limits: 'Trial rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list after connect with your own API key pasted into the app vault; Bearer auth pinned to api.cohere.com/v1; the completions.send scope is never requested and nothing is sent to a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'xai', name: 'xAI', provider: 'xAI', category: 'ai_cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per token', limits: 'Model-dependent rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list after connect with your own API key pasted into the app vault; Bearer auth pinned to api.x.ai/v1; the completions.send scope is never requested and nothing is sent to a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'groq', name: 'Groq', provider: 'Groq', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with rate limits; paid beyond', limits: 'Free tier token-per-minute limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list after connect with your own API key pasted into the app vault; Bearer auth pinned to api.groq.com/openai/v1; the completions.send scope is never requested and nothing is sent to a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'together-ai', name: 'Together AI', provider: 'Together AI', category: 'ai_cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per token', limits: 'Model-dependent rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list after connect with your own API key pasted into the app vault; Bearer auth pinned to api.together.xyz/v1; the completions.send scope is never requested and nothing is sent to a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'openrouter', name: 'OpenRouter', provider: 'OpenRouter', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Pay-per-token; free models exist', limits: 'Per-model provider limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list after connect with your own API key pasted into the app vault; Bearer auth pinned to openrouter.ai/api/v1; the completions.send scope is never requested and nothing is sent to a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'perplexity', name: 'Perplexity', provider: 'Perplexity', category: 'ai_cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per token', limits: 'Model-dependent rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Perplexity in this build', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'completions.send', class: 'send' }] },
    { id: 'replicate', name: 'Replicate', provider: 'Replicate', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free trial credit; paid per run', limits: 'Concurrency limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only model list of your account after connect with your own API token pasted into the app vault; Bearer auth pinned to api.replicate.com/v1; the predictions.send scope is never requested and nothing is run on a model', scopes: [{ name: 'models.read', class: 'read_only' }, { name: 'predictions.send', class: 'send' }] },
    { id: 'elevenlabs', name: 'ElevenLabs', provider: 'ElevenLabs', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with a monthly character quota', limits: 'Character quota on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only voice list after connect with your own API key pasted into the app vault; xi-api-key header auth pinned to api.elevenlabs.io/v1; the speech.send scope is never requested and nothing is synthesized', scopes: [{ name: 'voices.read', class: 'read_only' }, { name: 'speech.send', class: 'send' }] },
    { id: 'stability-ai', name: 'Stability AI', provider: 'Stability AI', category: 'ai_cloud', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per credit', limits: 'Credit and rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only engine list after connect with your own API key pasted into the app vault; Bearer auth pinned to api.stability.ai/v1; the images.generate scope is never requested and nothing is generated', scopes: [{ name: 'account.read', class: 'read_only' }, { name: 'images.generate', class: 'send' }] },
    { id: 'deepgram', name: 'Deepgram', provider: 'Deepgram', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free credits; paid beyond', limits: 'Credit limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only project listing after connect with your own API key pasted into the app vault (Bearer, pinned api.deepgram.com/v1); transcription.send is never implemented in this build', scopes: [{ name: 'usage.read', class: 'read_only' }, { name: 'transcription.send', class: 'send' }] },
    { id: 'assemblyai', name: 'AssemblyAI', provider: 'AssemblyAI', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with audio-hour credit', limits: 'Free tier limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only transcript listing (limit 1-100) after connect with your own API key pasted into the app vault (Bearer, pinned api.assemblyai.com/v2); transcription.send is never implemented in this build', scopes: [{ name: 'transcripts.read', class: 'read_only' }, { name: 'transcription.send', class: 'send' }] },
    { id: 'pinecone', name: 'Pinecone', provider: 'Pinecone', category: 'ai_cloud', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free starter plan; paid beyond', limits: 'Starter plan limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (index list, one index by name) run after connect with your own API key pasted into the app vault; Api-Key header auth with a pinned API version header pinned to api.pinecone.io; no vector reads, no writes, no creates, no deletes', scopes: [{ name: 'vectors.read', class: 'read_only' }] },
    { id: 'qdrant', name: 'Qdrant', provider: 'Qdrant', category: 'ai_cloud', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source vector database; cloud tier is paid', limits: 'Self-hosted: your hardware; cloud: plan quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Qdrant in this build', scopes: [{ name: 'vectors.read', class: 'read_only' }, { name: 'vectors.write', class: 'write' }] },
    { id: 'weaviate', name: 'Weaviate', provider: 'Weaviate', category: 'ai_cloud', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source vector database; cloud tier is paid', limits: 'Self-hosted: your hardware; cloud: plan quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Weaviate in this build', scopes: [{ name: 'vectors.read', class: 'read_only' }] },
    { id: 'lm-studio', name: 'LM Studio', provider: 'LM Studio', category: 'ai_local', hosting: 'local', costModel: 'free_tier', auth: 'local', costNote: 'Free desktop app; runs local models', limits: 'Bound by local hardware and model sizes', integrationImplemented: true, readinessNote: 'local and keyless: point the action at your own LM Studio server (default http://127.0.0.1:1234); nothing connects automatically and the URL guard allows loopback http only', scopes: [{ name: 'model.read', class: 'read_only' }, { name: 'model.infer', class: 'read_only' }] },
    { id: 'hubspot', name: 'HubSpot', provider: 'HubSpot', category: 'business', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free CRM; paid hubs beyond', limits: 'Free tier API rate limits apply', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for HubSpot in this build', scopes: [{ name: 'contacts.read', class: 'read_only' }, { name: 'contacts.write', class: 'write' }] },
    { id: 'salesforce', name: 'Salesforce', provider: 'Salesforce', category: 'business', hosting: 'cloud', costModel: 'paid', auth: 'oauth2', costNote: 'Paid subscriptions; a free trial exists', limits: 'Per-org API request limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Salesforce in this build', scopes: [{ name: 'accounts.read', class: 'read_only' }] },
    { id: 'pipedrive', name: 'Pipedrive', provider: 'Pipedrive', category: 'business', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid plans with a 14-day trial', limits: 'Per-account API rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only deal listing (limit 1-100) after connect with your own API token pasted into the app vault; the token rides the request URL pinned to api.pipedrive.com/v1 and is marked secret-bearing; no deal writes', scopes: [{ name: 'deals.read', class: 'read_only' }] },
    { id: 'zoho-crm', name: 'Zoho CRM', provider: 'Zoho', category: 'business', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free plan for up to 3 users', limits: 'Free tier API call quota', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Zoho CRM in this build', scopes: [{ name: 'accounts.read', class: 'read_only' }] },
    { id: 'intercom', name: 'Intercom', provider: 'Intercom', category: 'business', hosting: 'cloud', costModel: 'paid', auth: 'access_token', costNote: 'Paid per seat; a trial exists', limits: 'Plan rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Intercom in this build', scopes: [{ name: 'conversations.read', class: 'read_only' }] },
    { id: 'freshdesk', name: 'Freshdesk', provider: 'Freshworks', category: 'business', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free plan for up to 2 agents', limits: 'Free tier API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Freshdesk in this build', scopes: [{ name: 'tickets.read', class: 'read_only' }] },
    { id: 'zendesk', name: 'Zendesk', provider: 'Zendesk', category: 'business', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per agent', limits: 'Per-account API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Zendesk in this build', scopes: [{ name: 'tickets.read', class: 'read_only' }] },
    { id: 'mailchimp', name: 'Mailchimp', provider: 'Intuit Mailchimp', category: 'business', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free tier up to 500 contacts; paid beyond', limits: 'Free tier contact limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Mailchimp in this build', scopes: [{ name: 'campaigns.read', class: 'read_only' }] },
    { id: 'shopify', name: 'Shopify', provider: 'Shopify', category: 'business', hosting: 'cloud', costModel: 'paid', auth: 'oauth2', costNote: 'Paid subscriptions; a free trial exists', limits: 'Per-shop API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Shopify in this build', scopes: [{ name: 'products.read', class: 'read_only' }] },
    { id: 'square', name: 'Square', provider: 'Block (Square)', category: 'business', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'No monthly fee; per-transaction fees', limits: 'Per-location API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Square in this build', scopes: [{ name: 'payments.read', class: 'read_only' }] },
    { id: 'woocommerce', name: 'WooCommerce', provider: 'Automattic (WooCommerce)', category: 'business', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source commerce plugin', limits: 'Bound by your own WordPress site', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for WooCommerce in this build', scopes: [{ name: 'orders.read', class: 'read_only' }] },
    { id: 'gumroad', name: 'Gumroad', provider: 'Gumroad', category: 'business', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Per-sale fee; no monthly cost', limits: 'API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Gumroad in this build', scopes: [{ name: 'products.read', class: 'read_only' }] },
    { id: 'stripe', name: 'Stripe', provider: 'Stripe', category: 'finance', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'No monthly fee; per-transaction fees', limits: 'Per-account API rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (capped recent-charge list, one charge by id) run after connect with your own RESTRICTED read key pasted into the app vault; Bearer auth pinned to api.stripe.com/v1; no refunds, no captures, no payouts, no account changes, nothing is written anywhere', scopes: [{ name: 'charges.read', class: 'read_only' }] },
    { id: 'razorpay', name: 'Razorpay', provider: 'Razorpay', category: 'finance', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'No setup fee; per-transaction fees', limits: 'Per-account API rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only payment listing (count 1-100) after connect with your own key_id:key_secret pair pasted into the app vault (Basic auth, pinned api.razorpay.com/v1); no captures, refunds, orders or writes', scopes: [{ name: 'payments.read', class: 'read_only' }] },
    { id: 'xero', name: 'Xero', provider: 'Xero', category: 'finance', hosting: 'cloud', costModel: 'paid', auth: 'oauth2', costNote: 'Paid subscription; a free trial exists', limits: 'Per-org rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Xero in this build', scopes: [{ name: 'invoices.read', class: 'read_only' }] },
    { id: 'quickbooks', name: 'QuickBooks', provider: 'Intuit QuickBooks', category: 'finance', hosting: 'cloud', costModel: 'paid', auth: 'oauth2', costNote: 'Paid plans; a free trial exists', limits: 'Per-company API limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for QuickBooks in this build', scopes: [{ name: 'invoices.read', class: 'read_only' }] },
    { id: 'plaid', name: 'Plaid', provider: 'Plaid', category: 'finance', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Paid per connected account; a free development tier', limits: 'Sandbox and production limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only institution listing (count 1-50) after connect with your own client_id:secret pair pasted into the app vault (credentials ride the request body, pinned production.plaid.com); no accounts, transactions or writes', scopes: [{ name: 'transactions.read', class: 'read_only' }] },
    { id: 'zerodha-kite', name: 'Zerodha Kite', provider: 'Zerodha', category: 'finance', hosting: 'cloud', costModel: 'paid', auth: 'api_key', costNote: 'Kite Connect is subscription-based; standard brokerage applies', limits: 'Per-app tick and order rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only user profile read after connect with your own api_key:access_token pair pasted into the app vault (Token header, pinned api.kite.trade); orders.write is never implemented in this build', scopes: [{ name: 'portfolio.read', class: 'read_only' }, { name: 'orders.write', class: 'write' }] },
    { id: 'upstox', name: 'Upstox', provider: 'Upstox', category: 'finance', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free API with an Upstox account; brokerage applies', limits: 'Per-account API rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only user profile read after connect with your own API access token pasted into the app vault (Bearer, pinned api.upstox.com/v2); no holdings, orders or writes', scopes: [{ name: 'portfolio.read', class: 'read_only' }] },
    { id: 'coinbase', name: 'Coinbase', provider: 'Coinbase', category: 'finance', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; trading fees apply', limits: 'Per-key API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Coinbase in this build', scopes: [{ name: 'accounts.read', class: 'read_only' }] },
    { id: 'splitwise', name: 'Splitwise', provider: 'Splitwise', category: 'finance', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; Pro beyond', limits: 'API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Splitwise in this build', scopes: [{ name: 'expenses.read', class: 'read_only' }] },
    { id: 'google-analytics', name: 'Google Analytics', provider: 'Google', category: 'analytics', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free GA4 property', limits: 'GA4 Data API quotas per property', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Analytics in this build', scopes: [{ name: 'reports.read', class: 'read_only' }] },
    { id: 'posthog', name: 'PostHog', provider: 'PostHog', category: 'analytics', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source; the cloud tier is free up to a monthly event allowance', limits: 'Cloud event quota; self-hosted: your hardware', integrationImplemented: true, readinessNote: 'adapter implemented: read-only current-project read after connect with your own personal API key pasted into the app vault (Bearer, pinned to the US cloud us.posthog.com/api; EU cloud and self-hosted instances use their own URL and are not covered by the pinned host); no event queries or writes in this build', scopes: [{ name: 'events.read', class: 'read_only' }] },
    { id: 'amplitude', name: 'Amplitude', provider: 'Amplitude', category: 'analytics', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with a monthly event cap', limits: 'Event cap on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only project listing after connect with your own Management API token pasted into the app vault (Bearer, pinned api2.amplitude.com/2); no event queries, chart exports or writes in this build', scopes: [{ name: 'events.read', class: 'read_only' }] },
    { id: 'mixpanel', name: 'Mixpanel', provider: 'Mixpanel', category: 'analytics', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier with a monthly event cap', limits: 'Event cap on the free tier', integrationImplemented: true, readinessNote: 'adapter implemented: read-only project listing after connect with your own service-account token pasted into the app vault (Bearer, pinned mixpanel.com/api/app); no event queries or writes in this build', scopes: [{ name: 'events.read', class: 'read_only' }] },
    { id: 'plausible', name: 'Plausible', provider: 'Plausible', category: 'analytics', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source; the hosted tier is paid', limits: 'Self-hosted: your hardware', integrationImplemented: true, readinessNote: 'adapter implemented: read-only site listing after connect with your own API key pasted into the app vault (Bearer, pinned to the hosted API plausible.io/api/v1; self-hosted instances use their own URL and are not covered by the pinned host); no stats queries or writes in this build', scopes: [{ name: 'stats.read', class: 'read_only' }] },
    { id: 'matomo', name: 'Matomo', provider: 'Matomo', category: 'analytics', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source; cloud tiers are paid', limits: 'Self-hosted: your hardware', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Matomo in this build', scopes: [{ name: 'stats.read', class: 'read_only' }] },
    { id: 'metabase', name: 'Metabase', provider: 'Metabase', category: 'analytics', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source BI; paid cloud tiers', limits: 'Self-hosted: your hardware', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Metabase in this build', scopes: [{ name: 'queries.read', class: 'read_only' }] },
    { id: 'google-photos', name: 'Google Photos', provider: 'Google', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account; paid plans beyond', limits: 'Per-project API quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Photos in this build', scopes: [{ name: 'albums.read', class: 'read_only' }] },
    { id: 'vimeo', name: 'Vimeo', provider: 'Vimeo', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free basic plan; paid beyond', limits: 'Free tier API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Vimeo in this build', scopes: [{ name: 'videos.read', class: 'read_only' }] },
    { id: 'twitch', name: 'Twitch', provider: 'Amazon (Twitch)', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; API rate limits apply', limits: 'Per-token rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Twitch in this build', scopes: [{ name: 'streams.read', class: 'read_only' }] },
    { id: 'soundcloud', name: 'SoundCloud', provider: 'SoundCloud', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free tier', limits: 'Free tier API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for SoundCloud in this build', scopes: [{ name: 'tracks.read', class: 'read_only' }] },
    { id: 'deezer', name: 'Deezer', provider: 'Deezer', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free tier; Premium beyond', limits: 'Free tier API rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Deezer in this build', scopes: [{ name: 'library.read', class: 'read_only' }] },
    { id: 'tmdb', name: 'TMDB', provider: 'The Movie Database (TMDB)', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free for non-commercial use', limits: 'Polite-use rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (movie search with page cap, one movie by numeric id) run after connect with your own v3 read access token pasted into the app vault; Bearer auth pinned to api.themoviedb.org/3; no writes anywhere', scopes: [{ name: 'movies.read', class: 'read_only' }] },
    { id: 'trakt', name: 'Trakt', provider: 'Trakt', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier; VIP beyond', limits: 'Free tier API limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only trending-movies listing (limit 1-10) after connect with your own Trakt client id pasted into the app vault (trakt-api-key header, pinned api.trakt.tv); no check-ins, scrobbles or writes', scopes: [{ name: 'history.read', class: 'read_only' }] },
    { id: 'anilist', name: 'AniList', provider: 'AniList', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free account; the GraphQL API is open with rate limits', limits: 'Rate limits per minute', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for AniList in this build', scopes: [{ name: 'media.read', class: 'read_only' }] },
    { id: 'goodreads', name: 'Goodreads', provider: 'Amazon (Goodreads)', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free membership; API access is limited to legacy keys', limits: 'The public API is restricted; limited access', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Goodreads in this build', scopes: [{ name: 'books.read', class: 'read_only' }] },
    { id: 'unsplash', name: 'Unsplash', provider: 'Unsplash', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free for the demo tier; production needs attribution', limits: 'Demo tier hourly limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (photo search with per-page cap, one photo by id) run after connect with your own access key pasted into the app vault; Client-ID header auth pinned to api.unsplash.com; no writes anywhere', scopes: [{ name: 'photos.read', class: 'read_only' }] },
    { id: 'pexels', name: 'Pexels', provider: 'Pexels', category: 'media', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free with attribution', limits: 'Hourly request quota', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (photo search with per-page cap, one photo by numeric id) run after connect with your own API key pasted into the app vault; key-header auth pinned to api.pexels.com/v1; no writes, no uploads anywhere', scopes: [{ name: 'photos.read', class: 'read_only' }] },
    { id: 'musicbrainz', name: 'MusicBrainz', provider: 'MusicBrainz Foundation', category: 'media', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free, open music encyclopedia', limits: 'Rate limit: one request per second', integrationImplemented: true, readinessNote: 'adapter implemented: keyless public read-only actions (artist and recording searches with capped results, one artist lookup by MBID) run after connect; requests go only to the pinned musicbrainz.org host with a CompanionDesk user agent, and the one-request-per-second limit is documented for callers; no writes, no credentials', scopes: [{ name: 'recordings.read', class: 'read_only' }] },
    { id: 'instagram', name: 'Instagram', provider: 'Meta', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; the Graph API covers Business and Creator accounts', limits: 'Per-app rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Instagram in this build', scopes: [{ name: 'posts.read', class: 'read_only' }] },
    { id: 'x-twitter', name: 'X (Twitter)', provider: 'X Corp.', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'A free tier with limited write access; paid tiers beyond', limits: 'Free tier post caps', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for X (Twitter) in this build', scopes: [{ name: 'posts.read', class: 'read_only' }] },
    { id: 'reddit', name: 'Reddit', provider: 'Reddit', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; OAuth rate limits apply', limits: 'Per-OAuth-client rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Reddit in this build', scopes: [{ name: 'posts.read', class: 'read_only' }] },
    { id: 'bluesky', name: 'Bluesky', provider: 'Bluesky PBC', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free; the AT Protocol is open', limits: 'Per-account rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Bluesky in this build', scopes: [{ name: 'timeline.read', class: 'read_only' }, { name: 'post.write', class: 'write' }] },
    { id: 'linkedin', name: 'LinkedIn', provider: 'Microsoft (LinkedIn)', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; API access is limited to approved products', limits: 'Throttled for most apps', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for LinkedIn in this build', scopes: [{ name: 'posts.read', class: 'read_only' }] },
    { id: 'pinterest', name: 'Pinterest', provider: 'Pinterest', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free account; API access is free with limits', limits: 'Per-app rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Pinterest in this build', scopes: [{ name: 'pins.read', class: 'read_only' }] },
    { id: 'tiktok', name: 'TikTok', provider: 'ByteDance (TikTok)', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; API approvals required', limits: 'Per-app rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for TikTok in this build', scopes: [{ name: 'videos.read', class: 'read_only' }] },
    { id: 'threads', name: 'Threads', provider: 'Meta', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; the API covers basic publishing and reads', limits: 'Per-app rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Threads in this build', scopes: [{ name: 'posts.read', class: 'read_only' }] },
    { id: 'flickr', name: 'Flickr', provider: 'SmugMug (Flickr)', category: 'social', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free tier; Pro beyond', limits: 'Free tier limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only public photo search (capped at 10 per call) after connect with your own App Garden key pasted into the app vault; the key rides the request URL pinned to api.flickr.com/services and is marked secret-bearing; no uploads, favorites or writes', scopes: [{ name: 'photos.read', class: 'read_only' }] },
    { id: 'canvas-lms', name: 'Canvas LMS', provider: 'Instructure (Canvas)', category: 'education', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'oauth2', costNote: 'Free, open-source; Instructure cloud is paid', limits: 'Self-hosted: your hardware', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Canvas LMS in this build', scopes: [{ name: 'courses.read', class: 'read_only' }] },
    { id: 'moodle', name: 'Moodle', provider: 'Moodle', category: 'education', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'api_key', costNote: 'Free, open-source LMS', limits: 'Bound by your own server', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Moodle in this build', scopes: [{ name: 'courses.read', class: 'read_only' }] },
    { id: 'google-classroom', name: 'Google Classroom', provider: 'Google', category: 'education', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with Google Workspace for Education', limits: 'Per-project API quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Classroom in this build', scopes: [{ name: 'courses.read', class: 'read_only' }] },
    { id: 'udemy', name: 'Udemy', provider: 'Udemy', category: 'education', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Paid courses; the affiliate API is free', limits: 'Affiliate API rate limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only public course search (capped at 20 per call) after connect with your own affiliate client credentials pasted into the app vault (Basic auth, pinned www.udemy.com/api-2.0); no enrollments or writes', scopes: [{ name: 'courses.read', class: 'read_only' }] },
    { id: 'openalex', name: 'OpenAlex', provider: 'OurResearch (OpenAlex)', category: 'reference', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free, open catalogue of scholarly papers', limits: 'Polite-use rate limits; a mailto contact is requested; 10 requests/second and 100,000/day on the public API', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (work search and lookup) run after connect; no key or account needed; the polite-pool mailto parameter is not sent by this build', scopes: [{ name: 'works.read', class: 'read_only' }] },
    { id: 'arxiv', name: 'arXiv', provider: 'arXiv', category: 'reference', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free open preprint library', limits: 'Rate-limited bulk access; the API asks for about one request every 3 seconds', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (paper search and lookup) run after connect; no key or account needed; the API returns Atom XML', scopes: [{ name: 'papers.read', class: 'read_only' }] },
    { id: 'crossref', name: 'Crossref', provider: 'Crossref', category: 'reference', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free scholarly metadata service', limits: 'Polite pool with a mailto contact', integrationImplemented: true, readinessNote: 'adapter implemented: read-only actions (work search and DOI lookup) run after connect; no key or account needed; the polite-pool mailto parameter is not sent by this build', scopes: [{ name: 'works.read', class: 'read_only' }] },
    { id: 'amadeus', name: 'Amadeus', provider: 'Amadeus', category: 'travel', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'A free self-service test tier; paid production', limits: 'Test tier monthly quota', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Amadeus in this build', scopes: [{ name: 'flights.read', class: 'read_only' }] },
    { id: 'booking-com', name: 'Booking.com', provider: 'Booking.com', category: 'travel', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free; partner API access is approved per partner', limits: 'Partner-tier rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Booking.com in this build', scopes: [{ name: 'hotels.read', class: 'read_only' }] },
    { id: 'tripadvisor', name: 'Tripadvisor', provider: 'Tripadvisor', category: 'travel', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free content API for approved partners', limits: 'Per-key monthly quota', integrationImplemented: true, readinessNote: 'adapter implemented: read-only Terra location search (query up to 500 chars, size 1-20, category RESTAURANT/ATTRACTION/HOTEL) and location details after connect with your own Terra key pasted into the app vault (X-API-Key, pinned terra.tripadvisor.com/api; the legacy Content API is sunset); no writes', scopes: [{ name: 'locations.read', class: 'read_only' }] },
    { id: 'uber', name: 'Uber', provider: 'Uber', category: 'travel', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free; rides are priced per trip', limits: 'Per-app rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Uber in this build', scopes: [{ name: 'rides.read', class: 'read_only' }] },
    { id: 'google-maps', name: 'Google Maps Platform', provider: 'Google', category: 'maps', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'A free monthly credit allowance; paid beyond', limits: 'Per-SKU monthly quota', integrationImplemented: true, readinessNote: 'adapter implemented: read-only geocoding (one address) after connect with your own REST API key pasted into the app vault; key rides the request URL pinned to maps.googleapis.com/maps/api and is marked secret-bearing; no routes, no places searches, no writes', scopes: [{ name: 'places.read', class: 'read_only' }] },
    { id: 'openstreetmap', name: 'OpenStreetMap', provider: 'OpenStreetMap Foundation', category: 'maps', hosting: 'cloud', costModel: 'free_open_source', auth: 'none', costNote: 'Free, open map data', limits: 'Nominatim and Overpass polite-use limits; at most one request per second', integrationImplemented: true, readinessNote: 'adapter implemented: read-only Nominatim actions (place search and reverse geocoding) run after connect; no key or account needed; the usage policy requires the descriptive User-Agent this build sends', scopes: [{ name: 'places.read', class: 'read_only' }] },
    { id: 'mapbox', name: 'Mapbox', provider: 'Mapbox', category: 'maps', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'A free monthly allowance; paid beyond', limits: 'Free tier request limits', integrationImplemented: true, readinessNote: 'adapter implemented: read-only driving route between two lon,lat points after connect with your own access token pasted into the app vault; token rides the request URL pinned to api.mapbox.com/directions and is marked secret-bearing; no writes', scopes: [{ name: 'directions.read', class: 'read_only' }] },
    { id: 'philips-hue', name: 'Philips Hue', provider: 'Signify (Philips Hue)', category: 'home', hosting: 'local', costModel: 'paid', auth: 'access_token', costNote: 'Bridge and bulbs are a purchase; the local API is free', limits: 'Local bridge rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Philips Hue in this build', scopes: [{ name: 'lights.read', class: 'read_only' }, { name: 'lights.write', class: 'write' }] },
    { id: 'tuya', name: 'Tuya', provider: 'Tuya', category: 'home', hosting: 'cloud', costModel: 'free_tier', auth: 'api_key', costNote: 'Free developer tier; device access per plan', limits: 'Free tier API quotas', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Tuya in this build', scopes: [{ name: 'devices.read', class: 'read_only' }] },
    { id: 'smartthings', name: 'SmartThings', provider: 'Samsung', category: 'home', hosting: 'cloud', costModel: 'free_tier', auth: 'access_token', costNote: 'Free with a Samsung account', limits: 'Per-app rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for SmartThings in this build', scopes: [{ name: 'devices.read', class: 'read_only' }] },
    { id: 'nest', name: 'Google Nest', provider: 'Google', category: 'home', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Google account; device purchase required', limits: 'Per-device rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Google Nest in this build', scopes: [{ name: 'devices.read', class: 'read_only' }] },
    { id: 'ring', name: 'Ring', provider: 'Amazon (Ring)', category: 'home', hosting: 'cloud', costModel: 'paid', auth: 'oauth2', costNote: 'Device purchase required; some features need a subscription', limits: 'Per-account rate limits', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for Ring in this build', scopes: [{ name: 'devices.read', class: 'read_only' }] },
    { id: 'esphome', name: 'ESPHome', provider: 'ESPHome (open-source)', category: 'home', hosting: 'self_hostable', costModel: 'free_open_source', auth: 'none', costNote: 'Free, open firmware for DIY devices', limits: 'Bound by your own hardware', integrationImplemented: false, readinessNote: 'definition only: no integration actions are implemented for ESPHome in this build', scopes: [{ name: 'devices.read', class: 'read_only' }] },
      // Implemented-adapter batch (27 Nov 2026): Microsoft Calendar completes
    // the Microsoft Graph trio the go-ahead named. Same consent model as
    // the other implemented entries: exact scopes, explicit connect,
    // per-action approvals for writes.
    { id: 'microsoft-calendar', name: 'Microsoft Calendar', provider: 'Microsoft', category: 'calendar', hosting: 'cloud', costModel: 'free_tier', auth: 'oauth2', costNote: 'Free with a Microsoft account; Microsoft 365 paid plans beyond', limits: 'Free tier API throttling applies', integrationImplemented: true, readinessNote: 'adapter implemented: read and write actions run after connect (writes need a per-action approval); setup required: register your own app in the Azure portal (Microsoft Graph) and complete the in-app sign-in; no shared client exists', scopes: [{ name: 'events.read', class: 'read_only' }, { name: 'events.write', class: 'write' }] },
]);

  function fail(reason) { return { ok: false, reason: reason }; }

  function createConnectorCatalog(opts) {
    const clock = opts && typeof opts.clock === 'function' ? opts.clock : function () { return 0; };
    const states = new Map(); // id -> 'discovered' | 'connected' | 'disconnected' | 'revoked'
    const grants = new Map(); // id -> array of granted scope names
    const approvals = new Map(); // approvalId -> { id, scope, ts }
    const additions = [];
    const customs = []; // user-added connector definitions, never auto-connected
    const auditLog = [];
    let approvalSeq = 0;

    function entry(id) {
      if (CATALOG.some(function (e) { return e.id === id; })) return CATALOG.find(function (e) { return e.id === id; });
      const a = additions.find(function (e) { return e.id === id; });
      if (a) return a;
      return customs.find(function (e) { return e.id === id; }) || null;
    }
    function declaredScope(e, name) {
      return (e.scopes || []).find(function (s) { return s.name === name; }) || null;
    }
    function pushAudit(action, id, scopes) {
      const e = { ts: clock(), action: action, id: id };
      if (scopes) e.scopes = scopes.slice();
      auditLog.push(e);
      if (auditLog.length > MAX_AUDIT) auditLog.splice(0, auditLog.length - MAX_AUDIT);
    }
    function validateCustomDef(m) {
      if (typeof m.id !== 'string' || !ID_RE.test(m.id)) return 'id_invalid';
      if (typeof m.name !== 'string' || m.name.length === 0 || m.name.length > NAME_MAX) return 'name_invalid';
      if (!CUSTOM_AUTH[m.authType]) return 'auth_type_invalid';
      const spec = CUSTOM_AUTH[m.authType];
      const hasUrl = m.url !== undefined && m.url !== null && m.url !== '';
      if (spec.urlRequired && !hasUrl) return 'url_required';
      if (hasUrl && !validCustomUrl(m.url)) return 'url_invalid';
      if (m.costModel !== undefined && m.costModel !== null && !COST_RANK[m.costModel]) return 'cost_model_invalid';
      if (m.category !== undefined && m.category !== null && (typeof m.category !== 'string' || !CATEGORY_RE.test(m.category))) return 'category_invalid';
      if (m.description !== undefined && m.description !== null && (typeof m.description !== 'string' || m.description.length > 200)) return 'description_invalid';
      if (!Array.isArray(m.scopes) || m.scopes.length === 0) return 'requires_explicit_scopes';
      for (const s of m.scopes) {
        if (!s || typeof s.name !== 'string' || !SCOPE_RE.test(s.name) || !SCOPE_CLASSES[s.class]) return 'scope_invalid';
      }
      return null;
    }
    function validateConnectArgs(e, args) {
      if (!args || args.userInitiated !== true) return 'requires_user_action';
      if (!Array.isArray(args.scopes) || args.scopes.length === 0) return 'requires_explicit_scopes';
      for (const s of args.scopes) if (typeof s !== 'string' || !declaredScope(e, s)) return 'scope_not_declared';
      const ref = args.credentialRef;
      // Batch 7 (27 Nov 2026): keyless public APIs (auth 'none') need no
      // vault credential; a passed ref is still validated when given.
      if (e.auth === 'none') {
        if (typeof ref === 'string' && ref.length > 0 && (!CREDENTIAL_RE.test(ref) || ref.length > 140)) return 'credential_ref_invalid';
      } else if (typeof ref !== 'string' || ref.length === 0) {
        return 'credential_ref_required';
      } else if (!CREDENTIAL_RE.test(ref) || ref.length > 140) {
        return 'credential_ref_invalid';
      }
      return null;
    }
    function grantExact(id, e, args) {
      const unique = [];
      for (const s of args.scopes) if (unique.indexOf(s) === -1) unique.push(s);
      grants.set(id, unique);
      states.set(id, 'connected');
      return unique;
    }

    return {
      AUTO_CONNECT_MARKER: AUTO_CONNECT,
      SCOPE_CLASSES: SCOPE_CLASSES,
      connect: function (id, args) {
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        const st = states.get(id) || 'discovered';
        if (st === 'connected') return fail('already_connected');
        if (st === 'disconnected') return fail('use_reconnect');
        if (st === 'revoked') return fail('revoked_requires_readmit');
        const bad = validateConnectArgs(e, args);
        if (bad) return fail(bad);
        if (grants.size >= MAX_CONNECTIONS) return fail('limit_reached');
        const scopes = grantExact(id, e, args);
        pushAudit('connect', id, scopes);
        return { ok: true, state: 'connected' };
      },
      disconnect: function (id, args) {
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        if ((states.get(id) || 'discovered') !== 'connected') return fail('not_connected');
        if (!args || args.userInitiated !== true) return fail('requires_user_action');
        grants.delete(id);
        states.set(id, 'disconnected');
        pushAudit('disconnect', id, null);
        return { ok: true, state: 'disconnected' };
      },
      reconnect: function (id, args) {
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        const st = states.get(id) || 'discovered';
        if (st === 'connected') return fail('already_connected');
        if (st === 'discovered') return fail('use_connect');
        if (st === 'revoked') return fail('revoked_requires_readmit');
        const bad = validateConnectArgs(e, args);
        if (bad) return fail(bad);
        if (grants.size >= MAX_CONNECTIONS) return fail('limit_reached');
        const scopes = grantExact(id, e, args);
        pushAudit('reconnect', id, scopes);
        return { ok: true, state: 'connected' };
      },
      revoke: function (id, args) {
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        const st = states.get(id) || 'discovered';
        if (st !== 'connected' && st !== 'disconnected') return fail('not_connected');
        if (!args || args.userInitiated !== true) return fail('requires_user_action');
        grants.delete(id);
        for (const [aid, a] of Array.from(approvals)) if (a.id === id) approvals.delete(aid);
        states.set(id, 'revoked');
        pushAudit('revoke', id, null);
        return { ok: true, state: 'revoked' };
      },
      readmit: function (id, args) {
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        if ((states.get(id) || 'discovered') !== 'revoked') return fail('not_revoked');
        if (!args || args.userInitiated !== true) return fail('requires_user_action');
        states.set(id, 'discovered');
        pushAudit('readmit', id, null);
        return { ok: true, state: 'discovered' };
      },
      approve: function (id, scopeName, args) {
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        if (!args || args.userInitiated !== true) return fail('requires_user_action');
        const s = declaredScope(e, scopeName);
        if (!s) return fail('scope_not_declared');
        if (!SCOPE_CLASSES[s.class].requiresApproval) return fail('approval_not_needed');
        const st = states.get(id) || 'discovered';
        const granted = grants.get(id) || [];
        if (st !== 'connected' || granted.indexOf(scopeName) === -1) return fail('not_connected');
        approvalSeq += 1;
        const approvalId = 'apr-' + approvalSeq;
        approvals.set(approvalId, { id: id, scope: scopeName, ts: clock() });
        pushAudit('approve', id, [scopeName]);
        return { ok: true, approvalId: approvalId };
      },
      authorizeCall: function (id, scopeName, args) {
        const e = entry(id);
        if (!e) return { allowed: false, reason: 'unknown_connector' };
        if (e.custom || e.integrationImplemented === false) return { allowed: false, reason: 'integration_not_implemented' };
        if ((states.get(id) || 'discovered') !== 'connected') return { allowed: false, reason: 'not_connected' };
        const s = declaredScope(e, scopeName);
        if (!s || !grants.get(id) || grants.get(id).indexOf(scopeName) === -1) return { allowed: false, reason: 'scope_not_granted' };
        if (SCOPE_CLASSES[s.class].requiresApproval) {
          const aid = args && args.approvalId;
          const a = aid ? approvals.get(aid) : null;
          if (!a || a.id !== id || a.scope !== scopeName) return { allowed: false, reason: 'approval_required' };
          approvals.delete(aid); // single-use
        }
        return { allowed: true };
      },
      registerConnector: function (m) {
        if (!m || typeof m.id !== 'string' || !ID_RE.test(m.id)) return fail('id_invalid');
        if (typeof m.name !== 'string' || m.name.length === 0 || m.name.length > NAME_MAX) return fail('name_invalid');
        if (!COST_RANK[m.costModel]) return fail('cost_model_invalid');
        if (!Array.isArray(m.scopes) || m.scopes.length === 0) return fail('requires_explicit_scopes');
        for (const s of m.scopes) {
          if (!s || typeof s.name !== 'string' || !SCOPE_RE.test(s.name) || !SCOPE_CLASSES[s.class]) return fail('scope_invalid');
        }
        if (entry(m.id)) return fail('id_taken');
        if (additions.length >= MAX_EXTRA) return fail('limit_reached');
        const clean = Object.freeze({ id: m.id, name: m.name, category: m.category || 'other', hosting: m.hosting || 'cloud', selfHostable: m.hosting === 'self_hostable', localFirst: m.hosting === 'local', costModel: m.costModel, auth: m.auth || 'oauth2', costNote: m.costNote, limits: m.limits, scopes: Object.freeze(m.scopes.map(function (s) { return Object.freeze({ name: s.name, class: s.class }); })) });
        additions.push(clean);
        states.set(m.id, 'discovered');
        pushAudit('register', m.id, null);
        return { ok: true, state: 'discovered' };
      },
      addCustomConnector: function (m) {
        if (!m || m.userInitiated !== true) return fail('requires_user_action');
        const bad = validateCustomDef(m);
        if (bad) return fail(bad);
        if (entry(m.id)) return fail('id_taken');
        if (customs.length >= MAX_CUSTOM) return fail('limit_reached');
        const spec = CUSTOM_AUTH[m.authType];
        const clean = Object.freeze({
          id: m.id, name: m.name,
          category: m.category || 'custom',
          hosting: m.hosting || 'cloud',
          costModel: m.costModel || 'free_tier',
          auth: m.authType,
          url: (spec.urlRequired || (m.url !== undefined && m.url !== null && m.url !== '')) ? m.url : undefined,
          description: m.description || undefined,
          costNote: m.costNote || undefined,
          limits: m.limits || undefined,
          custom: true,
          scopes: Object.freeze(m.scopes.map(function (s) { return Object.freeze({ name: s.name, class: s.class }); })),
        });
        customs.push(clean);
        states.set(m.id, 'discovered');
        pushAudit('custom_add', m.id, null);
        return { ok: true, state: 'discovered' };
      },
      removeCustomConnector: function (id, args) {
        if (!args || args.userInitiated !== true) return fail('requires_user_action');
        const e = entry(id);
        if (!e) return fail('unknown_connector');
        if (e.custom !== true) return fail('not_custom');
        if ((states.get(id) || 'discovered') === 'connected') return fail('disconnect_first');
        grants.delete(id);
        for (const [aid, a] of Array.from(approvals)) if (a.id === id) approvals.delete(aid);
        states.delete(id);
        const idx = customs.findIndex(function (x) { return x.id === id; });
        if (idx !== -1) customs.splice(idx, 1);
        pushAudit('custom_remove', id, null);
        return { ok: true, state: 'removed' };
      },
      list: function (filter) {
        const f = filter || {};
        let all = CATALOG.concat(additions).concat(customs).map(function (e) {
          return { id: e.id, name: e.name, provider: e.provider || null, category: e.category, hosting: e.hosting, selfHostable: e.hosting === 'self_hostable' || e.selfHostable === true, localFirst: e.hosting === 'local' || e.localFirst === true, costModel: e.costModel, auth: e.auth, costNote: e.costNote, limits: e.limits, scopes: e.scopes.map(function (s) { return { name: s.name, class: s.class }; }), custom: e.custom === true, integrationImplemented: (e.custom === true || e.integrationImplemented === false) ? false : (e.integrationImplemented === true ? true : undefined), url: e.url || null, description: e.description || null, readinessNote: e.readinessNote || (e.custom === true ? CUSTOM_AUTH[e.auth].readiness : null) };
        });
        if (f.hosting) all = all.filter(function (e) { return e.hosting === f.hosting; });
        if (f.selfHostable) all = all.filter(function (e) { return e.selfHostable; });
        if (f.costModel) all = all.filter(function (e) { return e.costModel === f.costModel; });
        all.sort(function (a, b) {
          const r = COST_RANK[a.costModel] - COST_RANK[b.costModel];
          if (r !== 0) return r;
          const la = (a.localFirst || a.selfHostable) ? 0 : 1;
          const lb = (b.localFirst || b.selfHostable) ? 0 : 1;
          if (la !== lb) return la - lb;
          return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
        });
        return all;
      },
      describe: function (id) {
        const e = entry(id);
        if (!e) return null;
        return { id: e.id, name: e.name, provider: e.provider || null, category: e.category, hosting: e.hosting, selfHostable: e.hosting === 'self_hostable' || e.selfHostable === true, localFirst: e.hosting === 'local' || e.localFirst === true, costModel: e.costModel, auth: e.auth, costNote: e.costNote, limits: e.limits, classes: e.scopes.map(function (s) { return s.class; }), scopes: e.scopes.map(function (s) { return { name: s.name, class: s.class }; }), custom: e.custom === true, integrationImplemented: (e.custom === true || e.integrationImplemented === false) ? false : (e.integrationImplemented === true ? true : undefined), url: e.url || null, description: e.description || null, readinessNote: e.readinessNote || (e.custom === true ? CUSTOM_AUTH[e.auth].readiness : null) };
      },
      state: function (id) { return entry(id) ? (states.get(id) || 'discovered') : null; },
      // Persistence (27 Nov 2026 AI-access decision: a connection is
      // one-time and persistent until the user disconnects). snapshot()
      // exports states and exact granted scopes only, never credential
      // references; restore() validates strictly and fails closed: unknown
      // ids, undeclared or duplicate scopes, grants without a connected
      // state and connected states without grants are refused, not repaired.
      snapshot: function () {
        const out = { states: [], grants: [], customs: customs.map(function (e) {
          const c = { id: e.id, name: e.name, category: e.category, hosting: e.hosting, costModel: e.costModel, auth: e.auth, scopes: e.scopes.map(function (s) { return { name: s.name, class: s.class }; }), custom: true };
          if (e.url) c.url = e.url;
          if (e.description) c.description = e.description;
          if (e.costNote) c.costNote = e.costNote;
          if (e.limits) c.limits = e.limits;
          return c;
        }) };
        for (const [id, st] of states) if (st !== 'discovered') out.states.push({ id: id, state: st });
        for (const [id, sc] of grants) out.grants.push({ id: id, scopes: sc.slice() });
        return out;
      },
      restore: function (snap) {
        // All-or-nothing (29 Nov 2026, lane67aj): the whole snapshot is
        // validated before anything mutates. A failed restore leaves the
        // catalog exactly as it was, including no audit entries and no
        // partially restored custom definitions; a valid snapshot restores
        // deterministically (same snapshot in, same catalog out). Duplicate
        // ids inside one snapshot are refused, never last-wins merged, and
        // a grant whose connector the snapshot disconnects is cleared on
        // apply rather than left dangling.
        if (!snap || !Array.isArray(snap.states) || !Array.isArray(snap.grants)) return { ok: false, problems: ['bad_snapshot'] };
        if (snap.states.length > MAX_CONNECTIONS || snap.grants.length > MAX_CONNECTIONS) return { ok: false, problems: ['limit_reached'] };
        const problems = [];
        // Phase 1: validate. Custom definitions are checked against the
        // existing catalog and against each other; states and grants are
        // checked against the catalog plus the customs this snapshot would
        // add, so a snapshot may restore a custom and its connection state
        // together.
        const newCustoms = [];
        const newCustomIds = [];
        if (Array.isArray(snap.customs)) {
          if (customs.length + snap.customs.length > MAX_CUSTOM) return { ok: false, problems: ['limit_reached'] };
          for (const cd of snap.customs) {
            if (!cd || typeof cd !== 'object') { problems.push('bad_custom'); continue; }
            const cand = { id: cd.id, name: cd.name, authType: cd.auth, url: cd.url, category: cd.category, costModel: cd.costModel, description: cd.description, costNote: cd.costNote, limits: cd.limits, scopes: cd.scopes };
            if (validateCustomDef(cand)) { problems.push('bad_custom'); continue; }
            if (entry(cd.id) || newCustomIds.indexOf(cd.id) !== -1) { problems.push('duplicate_custom'); continue; }
            newCustomIds.push(cd.id);
            newCustoms.push(cand);
          }
        }
        const entryWith = function (id) {
          const found = entry(id);
          if (found) return found;
          for (const cand of newCustoms) if (cand.id === id) return { id: id, scopes: cand.scopes };
          return null;
        };
        const pendingStates = new Map();
        for (const s of snap.states) {
          if (!s || typeof s.id !== 'string' || !entryWith(s.id)) { problems.push('unknown_connector'); continue; }
          if (['connected', 'disconnected', 'revoked'].indexOf(s.state) === -1) { problems.push('bad_state'); continue; }
          if (pendingStates.has(s.id)) { problems.push('duplicate_state'); continue; }
          pendingStates.set(s.id, s.state);
        }
        const pendingGrants = new Map();
        for (const g of snap.grants) {
          const e = g && typeof g.id === 'string' ? entryWith(g.id) : null;
          if (!e) { problems.push('unknown_connector'); continue; }
          if (!Array.isArray(g.scopes) || g.scopes.length === 0) { problems.push('bad_scopes'); continue; }
          if (pendingGrants.has(g.id)) { problems.push('duplicate_grant'); continue; }
          const unique = [];
          let bad = false;
          for (const sc of g.scopes) {
            if (typeof sc !== 'string' || !declaredScope(e, sc) || unique.indexOf(sc) !== -1) { bad = true; break; }
            unique.push(sc);
          }
          if (bad) { problems.push('bad_scopes'); continue; }
          const st = pendingStates.has(g.id) ? pendingStates.get(g.id) : (states.get(g.id) || 'discovered');
          if (st !== 'connected') { problems.push('not_connected'); continue; }
          pendingGrants.set(g.id, unique);
        }
        for (const [id, st] of pendingStates) {
          if (st === 'connected' && !pendingGrants.has(id)) { problems.push('connection_without_grants'); continue; }
        }
        // A grant the snapshot leaves unmentioned on an in-memory connected
        // connector stays valid (merge semantics); a grant whose snapshot
        // state is not connected is caught above as not_connected. Refusing
        // here is the atomicity point: nothing below runs on a problem.
        if (problems.length > 0) return { ok: false, problems: problems };
        // Phase 2: apply. Everything is validated; nothing can fail here.
        for (const cand of newCustoms) {
          customs.push(Object.freeze({ id: cand.id, name: cand.name, category: cand.category || 'custom', hosting: cand.hosting || 'cloud', costModel: cand.costModel || 'free_tier', auth: cand.authType, url: cand.url || undefined, description: cand.description || undefined, costNote: cand.costNote || undefined, limits: cand.limits || undefined, custom: true, scopes: Object.freeze(cand.scopes.map(function (s) { return Object.freeze({ name: s.name, class: s.class }); })) }));
        }
        for (const [id, st] of pendingStates) {
          states.set(id, st);
          if (st !== 'connected') grants.delete(id);
        }
        for (const [id, sc] of pendingGrants) grants.set(id, sc);
        for (const [id, st] of pendingStates) {
          if (st !== 'discovered') pushAudit('restore', id, grants.get(id) || null);
        }
        return { ok: true, problems: [] };
      },
      audit: function () { return auditLog.slice(); },
    };
  }

  return { createConnectorCatalog: createConnectorCatalog, AUTO_CONNECT: AUTO_CONNECT, COST_RANK: COST_RANK, SCOPE_CLASSES: SCOPE_CLASSES };
});
