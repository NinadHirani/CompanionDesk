'use strict';

// The overlay: one question (typed or spoken), one streaming answer. Escape
// closes it. Voice is recorded here, transcribed locally by the main process.
(function () {
  const api = window.companiondesk;
  const input = document.getElementById('ov-input');
  const answer = document.getElementById('ov-answer');
  const hint = document.getElementById('ov-hint');
  const micBtn = document.getElementById('ov-mic');
  // Only bounded presentation states cross this bridge, never audio or text.
  function characterSignal(state,duration) {
    if (typeof api.character_desktop === 'function') api.character_desktop({ command: 'signal', state,duration }).catch(() => {});
  }
  const desktopBtn = document.getElementById('ov-desktop');
  if (desktopBtn) desktopBtn.addEventListener('click', async () => {
    try {
      const r = await api.character_desktop({ command: 'enable' });
      hint.textContent = r.ok ? 'Desktop character enabled. Use its menu to customize or hide it.' : 'Desktop character unavailable on this display.';
    } catch { hint.textContent = 'Desktop character unavailable.'; }
  });
  // M6 slice 3: OS-native speech output. The engine is this machine's own
  // voice stack through the standard speechSynthesis interface; nothing is
  // downloaded, nothing leaves the computer, and the setting
  // voice_output_enabled (default off) plus an explicit button press are
  // both required before anything is ever spoken.
  const readBtn = document.getElementById('ov-readout');
  const speechApi = window.CompanionSpeechOutput;
  const speechCap = speechApi.detectSpeech(window);
  let outputEnabled = false;
  const READING_HINT = 'Reading aloud. Press Read aloud or Esc to stop.';
  let profile = {};
  const speech = speechApi.createSpeechOutput({
    engine: speechCap.available ? speechApi.localEngine({
      web:speechApi.webSpeechEngine(window,u=>window.CompanionCast?.voice(window,u,profile.pack)),
      invoke:message=>api.character_desktop(message),profile:()=>profile,language:navigator.language
    }) : null,
    enabled: () => outputEnabled,
    onBoundary: duration => characterSignal('boundary',duration),
    onSettled: (st) => {
      characterSignal(st.phase === 'failed' ? 'error' : 'idle');
      readBtn.textContent = 'Read aloud';
      if (st.phase === 'failed') { hint.textContent = window.friendlyError(st.failure); return; }
      // A live ask or recording owns the hint; otherwise return to idle.
      if (!busy && !starting && !recording) hint.textContent = 'Enter to ask again. Esc to close.';
    },
  });
  const keep=document.getElementById('ov-keep');
  const expand=document.getElementById('ov-expand');
  const stop=document.getElementById('ov-stop');
  let turn=0, active=null, thread=null;
  function stopAsk(){
    turn++;
    if(!active)return;
    const request_id=active;
    active=null;busy=false;
    api.ai_cancel({request_id}).catch(()=>{});
    input.disabled=keep.disabled=false;
    stop.hidden=true;
    readBtn.hidden=true;
    hint.textContent='Stopped. You can edit your question.';
    characterSignal('idle');
  }
  stop.addEventListener('click',stopAsk);
  keep.addEventListener('change',()=>{
    thread=null;expand.hidden=true;
    hint.textContent=keep.checked?'Next messages will be saved in a new local chat. Screen questions stay separate.':'New questions will be one-off. Previous chats stay in History.';
  });
  expand.addEventListener('click',async()=>{
    if(!thread||busy)return;
    const res=await api.character_desktop({command:'expand',thread});
    if(!res.ok)hint.textContent='Open CompanionDesk and choose this chat from History.';
  });
  let busy = false;
  let recording = null; // the active recorder, if any
  let processing = false; // a transcription is in flight in the main process
  let starting = false; // a mic start attempt is in flight
  let startCancelled = false; // Escape pressed while a mic start is pending

  const IDLE_HINT = 'Enter to ask. Esc to close.';

  // The overlay carries the companion's name from Settings (the state read
  // returns it); the app name is the fallback. Nothing here blocks on it.
  let companionName = 'CompanionDesk';
  (async () => {
    try {
      const st = await api.state_get();
      const n = st && st.identity && st.identity.name ? String(st.identity.name).trim() : '';
      if (n) companionName = n;
    } catch (e) { /* keep the fallback */ }
  })();

  function cancelRecording() {
    silence();
    characterSignal('idle');
    if (starting) startCancelled = true;
    if (recording) { recording.cancel(); recording = null; }
    if (processing) { api.voice_cancel(); processing = false; }
    if (speech.isSpeaking()) speech.stop();
    readBtn.textContent = 'Read aloud';
    micBtn.textContent = 'Speak';
    // Escape must leave the mic clickable even if a flag above was stuck.
    micBtn.disabled = false;
  }

  function reset() {
    stopAsk();thread=null;keep.checked=false;expand.hidden=true;
    cancelRecording();
    hidePicker();
    hidePreview();
    busy = false;
    input.disabled = false;
    input.value = '';
    if (speech.isSpeaking()) speech.stop();
    readBtn.hidden = true;
    readBtn.textContent = 'Read aloud';
    answer.textContent = '';
    answer.classList.remove('error');
    hint.textContent = IDLE_HINT;
    input.focus();
  }

  function showError(code, detail) {
    characterSignal('error');
    answer.textContent = window.friendlyError(code, detail);
    answer.classList.add('error');
    hint.textContent = 'Esc to close.';
  }

  // Run one question through `call` (typed, or with the screen) and show the result.
  async function runAsk(call, thinking, source='overlay') {
    const prompt = input.value.trim();
    if (!prompt || busy) return;
    hidePicker();
    const sequence=++turn;
    const id=Date.now()+'-'+sequence;
    active=source+'_'+id;
    stop.hidden=false;keep.disabled=true;
    busy = true;
    input.disabled = true;
    // Speech stops inline before asking.
    if (speech.isSpeaking()) speech.stop();
    readBtn.hidden = true;
    answer.textContent = '';
    answer.classList.remove('error');
    characterSignal('thinking');
    hint.textContent = typeof thinking === 'function' ? thinking() : thinking;
    // A bridge or transport crash must not strand the overlay: the ask is
    // reported in place and the input unlocks, like the chat ask path.
    let res;
    try {
      res = await call(prompt,id);
      if(sequence!==turn)return;
    } catch (err) {
      if(sequence!==turn)return;
      active=null;stop.hidden=true;keep.disabled=false;
      busy = false;
      input.disabled = false;
      showError('ask_failed');
      return { ok: false };
    }
    busy = false;
    input.disabled = false;
    active=null;stop.hidden=true;keep.disabled=false;
    if(source==='overlay'&&res.saved&&res.conversation_id&&keep.checked){
      thread=res.conversation_id;expand.hidden=false;
    }
    // The final text replaces whatever streamed, in case a fallback answered.
    if (res.ok) {
      characterSignal('happy');
      answer.textContent = res.answer;
      hint.textContent = res.saved===false?'This reply could not be saved.':thread&&source==='overlay'?'Saved locally. Ask a follow-up here.':'Enter to ask again. Esc to close.';
      // The Read aloud control appears only after the setting and this
      // machine's speech capability have both said yes, this turn.
      try {
        const vs = await api.voice_status();
        if(sequence!==turn)return;
        outputEnabled = !!(vs && vs.outputEnabled === true);
      } catch (e) { if(sequence!==turn)return; outputEnabled = false; }
      readBtn.hidden = !(outputEnabled && speechCap.available);
      readBtn.textContent = 'Read aloud';
    }
    else showError(res.error, res.detail);
    input.select();
    input.focus();
    return res;
  }

  const submit = () => runAsk((prompt,request_id) => api.overlay_ask({ prompt,request_id,keep:keep.checked,conversation_id:thread }), () => `${companionName} is thinking`);

  // ---- screen: the user picks ONE window; the overlay shows what is sent -----------
  const picker = document.getElementById('ov-picker');
  const preview = document.getElementById('ov-preview');

  function hidePicker() { picker.hidden = true; picker.replaceChildren(); }
  function hidePreview() { preview.hidden = true; preview.querySelector('img').removeAttribute('src'); }

  function showPreview(win, text) {
    const img = preview.querySelector('img');
    if (win.thumbnail) img.src = win.thumbnail; else img.removeAttribute('src');
    preview.querySelector('span').textContent = text;
    preview.hidden = false;
  }

  function choose(win) {
    hidePicker();
    if (!input.value.trim()) {
      hint.textContent = 'Type your question first, then click Screen.';
      input.focus();
      return;
    }
    showPreview(win, `Sending only this window to the local model: ${win.name}. Nothing is saved.`);
    runAsk((prompt,request_id) => api.screen_ask({ prompt, request_id, windowId: win.id }), 'Looking at that window','screen').then((res) => {
      if(!res)return;
      // Only a succeeded ask may claim the window was sent: a failure
      // reports its error in place and the preview updates honestly.
      if (res && res.ok) preview.querySelector('span').textContent = `Sent to the local model: ${win.name}. Not saved.`;
      else preview.querySelector('span').textContent = `Not sent: ${win.name}.`;
    });
  }

  document.getElementById('ov-screen').addEventListener('click', async () => {
    // One ask at a time, the same guard the mic button already enforces: a
    // screen ask cannot start while another ask is still running. The
    // refusal is reported in place and the picker never opens, so no
    // window can end up labelled "Sending only this window..." while
    // nothing is sent.
    if (busy || starting) {
      hint.textContent = `${companionName} is still answering. Wait for the answer, then click Screen.`;
      return;
    }
    if (recording || processing) {
      hint.textContent = 'Finish your voice question first, then click Screen.';
      return;
    }
    if (!input.value.trim()) { hint.textContent = 'Type your question first, then click Screen.'; input.focus(); return; }
    hidePreview();
    // A bridge or transport crash must not strand the Screen button: the
    // failure is reported in place, like the ask path.
    let res;
    try {
      res = await api.screen_windows();
    } catch (err) {
      showError('screen_windows_failed');
      return;
    }
    if (!res.ok) { showError(res.error); return; }
    picker.replaceChildren();
    const title = document.createElement('p');
    title.className = 'hint';
    title.textContent = res.windows.length ? 'Pick one window. Only that window is captured.' : 'No other windows are open to look at.';
    picker.appendChild(title);
    for (const w of res.windows) {
      const b = document.createElement('button');
      b.className = 'ov-win';
      b.disabled = w.blocked;
      if (w.thumbnail) { const im = document.createElement('img'); im.alt = ''; im.src = w.thumbnail; b.appendChild(im); }
      const label = document.createElement('span');
      label.textContent = w.blocked ? `${w.name} (looks private, not available)` : w.name;
      b.appendChild(label);
      b.addEventListener('click', () => choose(w));
      picker.appendChild(b);
    }
    const cancel = document.createElement('button');
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', hidePicker);
    picker.appendChild(cancel);
    picker.hidden = false;
  });

  // ---- voice -----------------------------------------------------------------------
  async function stopAndTranscribe() {
    const rec = recording;
    recording = null;
    micBtn.textContent = 'Speak';
    micBtn.disabled = true;
    hint.textContent = 'Transcribing';
    characterSignal('working');
    processing = true;
    // The recorder itself can fail before the transcription call: a
    // crashed stop() must not strand the mic button or the hint either.
    let pcm;
    try {
      pcm = await rec.stop();
    } catch (err) {
      processing = false;
      micBtn.disabled = false;
      showError('transcribe_failed');
      return;
    }
    // A transport crash must not strand the mic button: the failure is
    // reported in place and both flags release.
    let res;
    try {
      res = await api.voice_transcribe({ pcm });
    } catch (err) {
      processing = false;
      micBtn.disabled = false;
      showError('transcribe_failed');
      return;
    }
    processing = false;
    micBtn.disabled = false;
    if (!res.ok) { showError(res.error); return; }
    input.value = res.text;
    // Silence transcribes to nothing: report in place instead of leaving
    // the hint stuck on Transcribing with an empty input.
    if (!res.text.trim()) { showError('transcribe_empty'); return; }
    submit();
  }

  micBtn.addEventListener('click', async () => {
    if (busy || starting) return;
    if (processing) return;
    if (recording) { await stopAndTranscribe(); return; }
    // Prevent a second click while status/recorder awaits are pending.
    starting = true;
    startCancelled = false;
    try {
      let status;
      try {
        status = await api.voice_status();
      } catch (err) {
        showError('voice_status_failed');
        return;
      }
      if (status.enabled === false) { showError('voice_disabled'); return; }
      if (!status.available) {
        answer.textContent = status.reason === 'no_model'
          ? 'Voice needs a whisper model file. See the README for where to put it.'
          : 'Voice needs whisper.cpp installed. See the README.';
        answer.classList.add('error');
        hint.textContent = 'Esc to close.';
        return;
      }
      // Escape pressed while the status check ran: the mic must not open.
      if (startCancelled) return;
      // A reading still playing when the mic opens feeds the speakers
      // straight into the transcription; stop it and retire the read
      // button first, the same cleanup a cancel does.
      if (speech.isSpeaking()) speech.stop();
      readBtn.hidden = true;
      readBtn.textContent = 'Read aloud';
      try {
        recording = await window.CompanionRecorder.startRecording({ onAutoStop: () => { if (recording) stopAndTranscribe(); } });
      } catch (err) {
        showError(err && err.name === 'NotFoundError' ? 'mic_missing' : 'mic_blocked');
        return;
      }
      // Escape pressed while the recorder opened: release its tracks.
      if (startCancelled) { recording.cancel(); recording = null; return; }
      answer.textContent = '';
      answer.classList.remove('error');
      characterSignal('listening');
      micBtn.textContent = 'Stop';
      hint.textContent = 'Listening. Click Stop when you are done.';
    } finally {
      starting = false;
    }
  });

  readBtn.addEventListener('click', () => {
    if (speech.isSpeaking()) {
      speech.stop();
      readBtn.textContent = 'Read aloud';
      hint.textContent = 'Enter to ask again. Esc to close.';
      return;
    }
    const r = speech.start(answer.textContent, { userInitiated: true });
    if (r.ok && speech.isSpeaking()) { characterSignal('speaking'); readBtn.textContent = 'Stop'; hint.textContent = READING_HINT; }
    else hint.textContent = window.friendlyError(r.reason);
  });

  // Social output is a separate, explicit opt-in. It never starts a recorder.
  let cue=null;
  function silence(){
    if(!cue)return;
    cue=null;
    window.speechSynthesis.cancel();
    characterSignal('idle');
  }
  function present(next){
    if(!next?.ok)return;
    if(next.pack!==profile.pack||!next.output||next.focus||next.owner==='none'){
      silence();
      if(speech.isSpeaking())speech.stop();
    }
    if(!next.spoken||(!next.social&&!next.briefPending)||(profile.details&&!next.details)||!next.wanted)silence();
    profile=next;
    outputEnabled=next.output;
    if(!outputEnabled)readBtn.hidden=true;
    const legacy=document.getElementById('cd-character');
    if(legacy)legacy.hidden=next.pack==='rin'||next.pack==='kai';
    if(next.greeting&&!busy&&!recording)hint.textContent=next.greeting;
    if(!next.speak||!next.output||!next.spoken||(!next.social&&!next.briefPending)||next.focus||busy||
       recording||starting||processing||speech.isSpeaking()||!speechCap.available)return;
    const u=new window.SpeechSynthesisUtterance(next.speak);
    window.CompanionCast.voice(window,u,next.pack);
    if(!u.voice?.localService)return;
    cue=u;
    u.onstart=()=>{if(cue===u)characterSignal('speaking');};
    u.onboundary=e=>{if(cue===u)characterSignal('boundary',speechApi.wordDuration(e,u.text,u.rate));};
    u.onend=u.onerror=()=>{if(cue===u){cue=null;characterSignal('idle');}};
    window.speechSynthesis.speak(u);
  }
  if(api.character_desktop&&window.CompanionCast){
    api.on('character:presence',present);
    api.character_desktop({command:'status'}).then(present).catch(()=>{});
    window.addEventListener('pagehide',silence);
    navigator.mediaDevices?.addEventListener?.('devicechange',()=>{silence();cancelRecording();if(speech.isSpeaking())speech.stop();});
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){stopAsk();cancelRecording();}
  });
  api.on('overlay:reset', reset);
  api.on('overlay:token', (event) => { if (busy && active && event?.id===active) answer.textContent += event.piece; });

  function sendTyped() {
    if (busy || starting || recording || processing) return;
    if (!input.value.trim()) { input.focus(); return; }
    submit();
  }
  document.getElementById('ov-send').addEventListener('click', sendTyped);
  for (const button of document.querySelectorAll('.ov-starters button')) {
    button.addEventListener('click', () => {
      if (busy || starting || recording || processing || input.value) return;
      input.value = button.dataset.draft;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendTyped(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { stopAsk(); cancelRecording(); api.overlay_hide(); } });
  document.getElementById('ov-close').addEventListener('click', () => { stopAsk(); cancelRecording(); api.overlay_hide(); });
  reset();
})();
