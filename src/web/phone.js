'use strict';

// Keep the native boundary narrow. User-provided strings cannot create ChatML roles.
(function (root) {
  const name = 'Qwen 2.5 · 0.5B';
  function promptFor({system, history, prompt}, pack) {
    const clean = text => String(text || '').replaceAll('<|', '< |').replaceAll('|>', '| >');
    const turn = (role, text) => '<|im_start|>' + role + '\n' + clean(text) + '<|im_end|>\n';
    const style = pack === 'kai' ? 'You are Kai. Be candid, calm and concise.'
      : pack === 'rin' ? 'You are Rin. Be curious, playful and precise.' : 'You are Pip. Be warm and practical.';
    const recent = (history || []).slice(-4).map(row =>
      turn(row.role === 'assistant' ? 'assistant' : 'user', String(row.content).slice(-350))).join('');
    return turn('system', style + ' ' + (system || '') + ' Never claim actions you did not perform.')
      + recent + turn('user', prompt) + '<|im_start|>assistant\n';
  }

  function adapter(native, selected, signal) {
    const listeners = new Set();
    const tokenReady = native.addListener('token', data => {
      for (const cb of listeners) cb(data);
    });
    function on(channel, cb) {
      if (channel === 'ai:token') listeners.add(cb);
      return () => listeners.delete(cb);
    }
    async function status() {
      const s = await native.status();
      return {phone:true, supported:s.supported, model:name, modelLoaded:s.ready, ollama:false};
    }
    async function complete(options) {
      const id = options.requestId || 'local-' + Date.now();
      const stop = () => native.cancel({id}).catch(() => {});
      const abort = options.signal;
      signal('thinking');
      try {
        await tokenReady;
        const state = await status();
        if (abort?.aborted) throw new DOMException('Cancelled', 'AbortError');
        if (!state.supported) throw Error('phone_unsupported');
        if (!state.modelLoaded) throw Error('phone_setup');
        abort?.addEventListener('abort', stop, {once:true});
        const {answer} = await native.ask({id, prompt:promptFor(options, selected())});
        if (abort?.aborted) throw new DOMException('Cancelled', 'AbortError');
        signal('idle', options.requestId ? answer : null);
        return answer;
      } catch (error) {
        signal('idle');
        if (abort?.aborted) throw new DOMException('Cancelled', 'AbortError');
        if (error.message?.startsWith('Context too long')) throw Error('phone_context');
        if (['phone_setup','phone_unsupported'].includes(error.message)) throw error;
        throw Error('phone_failed');
      } finally { abort?.removeEventListener('abort', stop); }
    }
    return { on, status, complete, completeRouted:complete, localModel:name,
      listModels:async () => (await status()).modelLoaded ? [{name}] : [] };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {adapter, promptFor};
  if (root?.Capacitor?.getPlatform?.() !== 'android') return;
  const {PhoneAI, PhoneControls} = root.Capacitor.Plugins;
  if (!PhoneAI || !PhoneControls) return;
  const selected = () => localStorage.getItem('companiondesk.appearance') || 'pip';
  const signal = (state, answer) => root.dispatchEvent(new CustomEvent('phone-turn', {detail:{state,answer}}));
  root.Phone = {ai:adapter(PhoneAI, selected, signal), model:PhoneAI, controls:PhoneControls, selected};
})(typeof window === 'undefined' ? null : window);
