'use strict';

// Master Plan G1.1 + Decision 9 — Provider-Independent Model Calling Layer.
//
// Ollama (local) is ALWAYS tried first. Cloud providers (Gemini,
// OpenAI-compatible, Anthropic) are STRICTLY opt-in: a cloud call only fires
// when `cloudEnabled === true`, the provider is in `allowedCloudProviders`, AND
// a non-empty API key getter returns a key at call time.
//
// Keys are never logged, echoed, or included in error payloads. Uses
// `src/reliability.js` circuit breakers and offline detector when provided.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CompanionCloudProviders = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SUPPORTED_CLOUD = Object.freeze(['gemini', 'openai_compat', 'anthropic']);
  const DEFAULT_TIMEOUT_MS = 30000;

  function refuse(reason, extra) {
    return Object.assign({ ok: false, reason }, extra || {});
  }

  function safeKey(getter) {
    try {
      const k = typeof getter === 'function' ? getter() : getter;
      return typeof k === 'string' && k.trim().length > 0 ? k.trim() : null;
    } catch (_) {
      return null;
    }
  }

  function buildProviderRequest(provider, { system, prompt, model, endpoint, apiKey, temperature = 0, jsonMode = true } = {}) {
    if (provider === 'ollama') {
      const base = (endpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '');
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: prompt });
      const body = { model: model || 'llama3.2:latest', messages, stream: false, options: { temperature } };
      if (jsonMode) body.format = 'json';
      return { ok: true, url: base + '/api/chat', headers: { 'Content-Type': 'application/json' }, body };
    }
    if (provider === 'gemini') {
      const key = safeKey(apiKey);
      if (!key) return refuse('api_key_missing');
      const m = model || 'gemini-2.0-flash';
      const base = (endpoint || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
      const body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: Object.assign({ temperature }, jsonMode ? { responseMimeType: 'application/json' } : {}),
      };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      // Pass key via header so it never rides the URL query string.
      return {
        ok: true,
        url: base + '/models/' + encodeURIComponent(m) + ':generateContent',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
      };
    }
    if (provider === 'openai_compat') {
      const key = safeKey(apiKey);
      if (!key) return refuse('api_key_missing');
      const base = (endpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: prompt });
      const body = { model: model || 'gpt-4o-mini', messages, temperature };
      if (jsonMode) body.response_format = { type: 'json_object' };
      return {
        ok: true,
        url: base + '/chat/completions',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body,
      };
    }
    if (provider === 'anthropic') {
      const key = safeKey(apiKey);
      if (!key) return refuse('api_key_missing');
      const base = (endpoint || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
      const body = {
        model: model || 'claude-3-5-sonnet-latest',
        max_tokens: 2048,
        temperature,
        messages: [{ role: 'user', content: prompt }],
      };
      if (system) body.system = system;
      return {
        ok: true,
        url: base + '/messages',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body,
      };
    }
    return refuse('unknown_provider');
  }

  function extractProviderText(provider, data) {
    if (!data || typeof data !== 'object') return refuse('malformed_response');
    if (provider === 'ollama') {
      const text = data.message && typeof data.message.content === 'string' ? data.message.content : null;
      return text !== null ? { ok: true, text } : refuse('malformed_response');
    }
    if (provider === 'gemini') {
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      const text = Array.isArray(parts) ? parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('') : null;
      return text ? { ok: true, text } : refuse('malformed_response');
    }
    if (provider === 'openai_compat') {
      const text = data.choices && data.choices[0] && data.choices[0].message && typeof data.choices[0].message.content === 'string'
        ? data.choices[0].message.content
        : null;
      return text !== null ? { ok: true, text } : refuse('malformed_response');
    }
    if (provider === 'anthropic') {
      const blocks = data.content;
      const text = Array.isArray(blocks)
        ? blocks.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('')
        : null;
      return text ? { ok: true, text } : refuse('malformed_response');
    }
    return refuse('unknown_provider');
  }

  function createMultiProviderModel({
    fetchImpl = globalThis.fetch,
    ollama = { endpoint: 'http://127.0.0.1:11434', model: 'llama3.2:latest' },
    cloudEnabled = false,
    cloudOrder = ['gemini', 'openai_compat', 'anthropic'],
    cloudConfigs = {},
    resilience = null,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {}) {
    async function callOne(provider, config, args) {
      if (resilience && resilience.offline && !resilience.offline.isOnline() && provider !== 'ollama') {
        return refuse('offline', { provider });
      }
      const breaker = resilience && typeof resilience.breakerFor === 'function' ? resilience.breakerFor(provider) : null;
      if (breaker) {
        const gate = breaker.allow();
        if (!gate.allowed) return refuse(gate.reason, { provider, retryInMs: gate.retryInMs });
      }

      const built = buildProviderRequest(provider, Object.assign({}, args, config));
      if (!built.ok) return refuse(built.reason, { provider });

      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        const res = await fetchImpl(built.url, {
          method: 'POST',
          headers: built.headers,
          body: JSON.stringify(built.body),
          signal: controller ? controller.signal : undefined,
        });
        if (!res || !res.ok) {
          const status = res ? res.status : 0;
          if (breaker && (status === 429 || status >= 500)) breaker.recordFailure('http_' + status);
          return refuse(status === 429 ? 'rate_limited' : 'provider_http_error', { provider, status });
        }
        let json;
        try { json = await res.json(); } catch (_) {
          if (breaker) breaker.recordFailure('malformed');
          return refuse('malformed_response', { provider });
        }
        const extracted = extractProviderText(provider, json);
        if (!extracted.ok) {
          if (breaker) breaker.recordFailure(extracted.reason);
          return refuse(extracted.reason, { provider });
        }
        if (breaker) breaker.recordSuccess();
        if (resilience && resilience.offline && provider !== 'ollama') resilience.offline.reportNetworkSuccess();
        return { ok: true, provider, model: (config && config.model) || args.model || null, text: extracted.text };
      } catch (err) {
        const aborted = Boolean(err && (err.name === 'AbortError' || err.name === 'TimeoutError'));
        if (breaker && !aborted) breaker.recordFailure('transport_error');
        if (resilience && resilience.offline && provider !== 'ollama' && !aborted) {
          resilience.offline.reportNetworkFailure((err && err.code) || 'transport_error');
        }
        return refuse(aborted ? 'timeout' : 'transport_error', { provider });
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    // Ollama is ALWAYS attempted first; cloud only fires when explicitly opted in.
    async function generate({ system, prompt, temperature = 0, jsonMode = true, localOnly = false } = {}) {
      const args = { system, prompt, temperature, jsonMode };
      const localRes = await callOne('ollama', ollama, args);
      if (localRes.ok) return localRes;

      if (localOnly || cloudEnabled !== true) {
        return refuse(localRes.reason, { tried: ['ollama'], localReason: localRes.reason });
      }

      const tried = ['ollama'];
      for (const p of cloudOrder) {
        if (SUPPORTED_CLOUD.indexOf(p) === -1) continue;
        const cfg = cloudConfigs[p];
        if (!cfg || !safeKey(cfg.apiKey)) continue;
        tried.push(p);
        const cloudRes = await callOne(p, cfg, args);
        if (cloudRes.ok) return Object.assign({}, cloudRes, { fallbackFrom: 'ollama', tried });
      }

      return refuse('all_providers_failed', { tried, localReason: localRes.reason });
    }

    return { generate, SUPPORTED_CLOUD };
  }

  return {
    SUPPORTED_CLOUD,
    buildProviderRequest,
    extractProviderText,
    createMultiProviderModel,
  };
});
