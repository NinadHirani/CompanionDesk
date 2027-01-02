'use strict';
(function () {
  if (!window.Phone) return;
  const { controls, model, selected } = window.Phone;
  const get = id => document.getElementById(id);
  const pack = get('cast-gallery');
  const panel = get('phone-settings');
  panel.hidden = false;
  pack.before(panel);
  document.body.classList.add('phone');
  get('ov-hotkey').closest('section').hidden = true;
  get('provider-list').closest('section').hidden = true;
  get('local-reliability').hidden = true;
  const start = get('s-aimodel').closest('.field');
  for (let node = start; node && node.id !== 'settings-save'; node = node.nextElementSibling) node.hidden = true;

  const scroll = target => target.scrollIntoView({block:'start'});
  const jumps = [...get('settings-nav').children];
  for (const button of jumps) {
    if (/Voice|Privacy|Providers/.test(button.textContent)) button.remove();
  }
  const shortcut = document.createElement('button');
  shortcut.textContent = 'Phone AI';
  shortcut.onclick = () => scroll(panel);
  get('settings-nav').prepend(shortcut);
  get('ai-status').addEventListener('click', () => requestAnimationFrame(() => scroll(panel)));
  const speak = get('phone-speak'), mic = get('phone-dictate'), float = get('phone-float');
  const setup = get('phone-install'), action = get('phone-message');
  const clock = get('phone-time'), cancel = get('phone-stop');
  let current = {}, voice = 0, busy = false;
  const notice = message => { action.textContent = message; };
  function handle(fn) {
    return async () => {
      try { notice(''); await fn(); }
      catch (e) { notice(e.message || 'Android could not complete this action.'); }
    };
  }
  async function refresh() {
    const [ai, state] = await Promise.all([model.status(), controls.state()]);
    current = state;
    setup.disabled = !ai.supported || (ai.busy && !ai.installing);
    setup.textContent = ai.installing ? 'Cancel download' : ai.ready ? 'Remove model' : 'Download · 491 MB';
    setup.classList.toggle('primary', !ai.ready && !ai.installing);
    get('phone-status').textContent = !ai.supported ? 'A compatible 64-bit device is required.'
      : ai.ready ? 'Ready offline · Qwen 2.5 0.5B'
      : ai.installing ? 'Keep CompanionDesk open while the model downloads.'
      : 'Download Qwen 2.5 0.5B from Hugging Face once. Chat runs on this phone. A small model can make mistakes.';
    float.disabled = !state.supported;
    float.textContent = state.floating ? 'Stop floating' : state.overlay ? 'Start floating' : 'Allow display over apps';
    mic.hidden = !state.recognition;
    get('phone-dictation-note').textContent = state.recognition
      ? 'Tap Dictate in chat. Review the words before sending.'
      : 'Offline dictation needs an on-device recognition service and a language pack.';
    if (document.activeElement !== clock) clock.value = state.reminder || '09:00';
    get('phone-off').hidden = !state.reminder;
    get('phone-daily').textContent = state.reminder ? 'Update time' : 'Enable reminder';
  }
  model.addListener('progress', ({mb}) => notice('Downloading · ' + mb + ' MB'));
  setup.onclick = handle(async () => {
    const state = await model.status();
    if (state.installing) { await model.cancel({id:'install'}); notice('Cancelling…'); return; }
    if (state.ready) {
      if (!confirm('Remove offline AI? Your saved conversations and tasks will stay.')) return;
      await model.remove();
    } else {
      const download = model.install();
      setup.textContent = 'Cancel download';
      notice('Connecting…');
      try { await download; notice('Verified. Ready for offline chat.'); }
      finally { await refresh(); }
    }
    await refresh();
    await UI.today.refresh();
    get('health-refresh').click();
  });
  float.onclick = handle(async () => {
    if (!current.floating && !current.overlay) { await controls.permission(); return; }
    const enabled = !current.floating;
    await controls.floating({enabled,pack:selected()});
    await new Promise(r => setTimeout(r, 400));
    await refresh();
    notice(current.floating ? 'Go to your home screen to see your companion.'
      : enabled ? 'Android did not start the overlay. Check special access.' : 'Floating stopped.');
  });
  window.addEventListener('phone-pack', handle(async () => {
    stopVoice();
    if ((await controls.state()).floating) await controls.floating({enabled:true,pack:selected()});
  }));
  controls.addListener('openAsk', () => UI.show('ask'));
  get('phone-daily').onclick = handle(async () => {
    if (!clock.value) return notice('Choose a time first.');
    await controls.reminder({time:clock.value}); await refresh();
    notice('Daily reminder enabled around ' + clock.value + '.');
  });
  get('phone-off').onclick = handle(async () => {
    await controls.reminder({time:''}); await refresh(); notice('Daily reminder off.');
  });

  function pose(state) { window.dispatchEvent(new CustomEvent('phone-turn', {detail:{state}})); }
  function stopVoice() {
    voice++;
    busy = false;
    cancel.hidden = true;
    controls.stop().catch(() => {});
    pose('idle');
  }
  cancel.onclick = stopVoice;
  speak.checked = localStorage.getItem('phone.read') === 'yes';
  speak.onchange = () => {
    localStorage.setItem('phone.read', speak.checked ? 'yes' : 'no');
    if (!speak.checked) stopVoice();
  };
  controls.addListener('speaking', () => { if (busy) pose('speaking'); });
  async function withVoice(fn) {
    stopVoice();
    const id = voice;
    busy = true;
    cancel.hidden = false;
    try { await fn(id); }
    catch (error) { if (id === voice) UI.toast?.(error.message, true); }
    finally { if (id === voice) { busy = false; cancel.hidden = true; pose('idle'); } }
  }
  mic.onclick = () => withVoice(async id => {
    pose('listening');
    const {text} = await controls.listen();
    if (id !== voice || !text) return;
    const field = get('ask-input');
    field.value = (field.value.trim() + ' ' + text).trim().slice(0, field.maxLength);
    field.dispatchEvent(new Event('input', {bubbles:true}));
    field.focus();
  });
  window.addEventListener('phone-turn', ({detail}) => {
    if (detail.state === 'thinking' && busy) stopVoice();
    if (detail.answer && speak.checked && !document.hidden && !get('view-ask').hidden)
      withVoice(() => controls.speak({text:detail.answer.slice(0,3900), pack:selected()}));
  });
  new MutationObserver(() => { if (get('view-ask').hidden && busy) stopVoice(); })
    .observe(get('view-ask'), {attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (busy) stopVoice(); }
    else handle(refresh)();
  });
  handle(refresh)();
})();
