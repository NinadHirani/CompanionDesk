'use strict';

// About me: what the assistant knows (a plain markdown file the user can
// edit), suggestions waiting for a yes or no, habits, and settings.
(function () {
  const { api, el, plural } = UI;

  const secSelect = document.getElementById('mem-section');

  // ---- suggestions waiting for a decision (shown on Ask and About me) ----------
  function renderProposals(proposals) {
    const list = Array.isArray(proposals) ? proposals : [];
    for (const id of ['ask-proposals', 'about-proposals']) {
      const box = document.getElementById(id);
      if (!box) continue;
      box.replaceChildren();
      for (const p of list) {
        const card = el('section', null, 'card proposal');
        card.appendChild(el('p', 'Want me to remember this?', 'hint'));
        card.appendChild(el('p', `${p.text}`));
        card.appendChild(el('p', p.section, 'meta'));
        const actions = el('div', null, 'actions');
        const yes = el('button', 'Yes, remember it', 'primary');
        const no = el('button', 'No');
        yes.addEventListener('click', () => decide(p.id, true));
        no.addEventListener('click', () => decide(p.id, false));
        actions.append(yes, no);
        card.appendChild(actions);
        box.appendChild(card);
      }
    }
  }

  async function refreshProposals() {
    const res = await api.memory_list();
    if (res.ok) renderProposals(res.proposals);
  }

  async function decide(id, approve) {
    let res;
    try {
      res = await api.memory_decide({ id, approve });
    } catch {
      res = { ok: false, error: 'bad_request' };
    }
    if (res.ok) renderProposals(res.proposals);
    else {
      // A decision that did not land is never a silent no-op: report it in
      // place on the About view and re-sync the cards in both views, so a
      // stale suggestion cannot sit unanswered.
      if (!document.getElementById('view-about').hidden) {
        const msg = document.getElementById('mem-msg');
        msg.textContent = UI.friendlyError(res.error || 'bad_request');
        msg.className = 'hint error';
      }
      await refreshProposals();
    }
    if (!document.getElementById('view-about').hidden) await refresh();
  }

  // ---- what I know ----------------------------------------------------------------
  // Lane 68ay: the dashboard reads the full item view (ids + sensitivity
  // flags) on the desktop and falls back to the legacy list where that
  // channel does not exist. Filtering happens after settings resolve, so
  // the toggle's stored value always governs what renders.
  async function memoryListForPanel() {
    if (typeof api.memory_items !== 'function') return api.memory_list();
    let res;
    try { res = await api.memory_items(); } catch { return { ok: false, error: 'bad_request' }; }
    if (!res || !res.ok || Array.isArray(res.proposals)) return res;
    // memory_items returns full item provenance without pending proposals; fetch
    // proposals separately so suggestion cards still render and refresh never throws.
    let proposals = [];
    if (typeof api.memory_list === 'function') {
      try {
        const listRes = await api.memory_list();
        if (listRes && listRes.ok && Array.isArray(listRes.proposals)) proposals = listRes.proposals;
      } catch { /* keep empty proposals rather than aborting About refresh */ }
    }
    return { ...res, proposals };
  }

  function renderItems(res) {
    document.getElementById('about-file').textContent = window.Phone ? 'Saved locally on this phone across character switches.' : `Stored in a plain file you can open and edit: ${res.file}`;
    const box = document.getElementById('about-items');
    box.replaceChildren();

    const sections = [...res.sections];
    for (const it of res.items) if (!sections.includes(it.section)) sections.push(it.section);

    let any = false;
    for (const section of sections) {
      const items = res.items.filter((i) => i.section === section);
      if (!items.length) continue;
      any = true;
      box.appendChild(el('h3', section));
      const ul = el('ul', null, 'rows plain-rows');
      for (const it of items) {
        const li = document.createElement('li');
        li.appendChild(el('span', it.text));
        const forget = el('button', 'Forget');
        forget.setAttribute('aria-label', `Forget: ${it.text}`);
        forget.addEventListener('click', async () => {
          const msg = document.getElementById('mem-msg');
          try {
            const res = await api.memory_forget({ section: it.section, text: it.text });
            if (!res.ok) { msg.textContent = UI.friendlyError(res.error || 'bad_request'); msg.className = 'hint error'; }
            else { msg.textContent = ''; msg.className = 'hint'; }
          } catch {
            msg.textContent = UI.friendlyError('bad_request');
            msg.className = 'hint error';
          }
          await refresh();
        });
        li.appendChild(forget);
        ul.appendChild(li);
      }
      box.appendChild(ul);
    }
    if (!any) box.appendChild(el('p', 'Nothing yet. Add something below, or just ask me a question and mention yourself.', 'empty'));
    if ((res.hiddenSensitive || 0) > 0) {
      box.appendChild(el('p', `${plural(res.hiddenSensitive, 'personal entry')} hidden from this dashboard. Turn on the toggle below to see them; they are never saved to disk.`, 'empty'));
    }

    if (!secSelect.options.length) for (const s of res.sections) secSelect.appendChild(new Option(s, s));
  }

  // Lane 68ax (interview Q2): pause/clear for memory capture. One status
  // line shaped by the pure shaper in src/memory-view.js, one toggle button,
  // and one clear button that asks before it deletes. The web build has no
  // pause/clear channels, so it degrades to the status line instead of a
  // dead control.
  const pauseLine = document.getElementById('mem-pause-line');
  const pauseBtn = document.getElementById('mem-pause-btn');
  const clearBtn = document.getElementById('mem-clear-btn');
  const memMsg = document.getElementById('mem-msg');
  let memShowSensitive = false;
  const memControlsReady = typeof api.memory_paused === 'function'
    && typeof api.memory_pause === 'function' && typeof api.memory_clear === 'function';
  function memFail(res) {
    memMsg.textContent = UI.friendlyError(res.error || 'bad_request');
    memMsg.className = 'hint error';
  }
  async function refreshMemoryPause() {
    if (!memControlsReady) {
      pauseLine.textContent = 'Pause and clear controls are available in the desktop app.';
      pauseLine.className = 'hint';
      pauseBtn.hidden = true;
      clearBtn.hidden = true;
      return;
    }
    let res;
    try { res = await api.memory_paused(); } catch { res = { ok: false, error: 'bad_request' }; }
    const shaped = (typeof window !== 'undefined' && window.CompanionMemoryView)
      ? window.CompanionMemoryView.shapePauseControl(res)
      : { ok: false, error: 'bad_input' };
    if (!shaped.ok) { pauseLine.textContent = ''; pauseBtn.hidden = true; clearBtn.hidden = true; return; }
    pauseLine.textContent = shaped.line;
    pauseLine.className = 'hint';
    pauseBtn.dataset.action = shaped.action;
    pauseBtn.textContent = shaped.action === 'resume' ? 'Resume memory' : 'Pause memory';
    pauseBtn.hidden = false;
    clearBtn.hidden = false;
  }
  pauseBtn.addEventListener('click', async () => {
    const next = pauseBtn.dataset.action === 'pause';
    let res;
    try { res = await api.memory_pause({ paused: next }); } catch { res = { ok: false, error: 'bad_request' }; }
    if (!res.ok) memFail(res);
    else {
      memMsg.textContent = next ? 'Memory paused. Nothing new is saved until you resume.' : 'Memory resumed.';
      memMsg.className = 'hint';
    }
    await refreshMemoryPause();
  });
  clearBtn.addEventListener('click', async () => {
    if (!window.confirm('Delete every memory bullet? This cannot be undone.')) return;
    let res;
    try { res = await api.memory_clear(); } catch { res = { ok: false, error: 'bad_request' }; }
    if (!res.ok) memFail(res);
    else { memMsg.textContent = 'Memory cleared.'; memMsg.className = 'hint'; }
    await refresh();
  });
  refreshMemoryPause();

  // Lane 68ay (interview Q3): deeply personal entries stay hidden in the
  // dashboard until shown on purpose. One toggle stored with the other
  // settings, reverting on a refused save; the web build has no memory_items
  // channel, so it hides the toggle instead of a control that does nothing.
  const showSens = document.getElementById('mem-show-sensitive');
  if (showSens && api.bridgeMode === 'web') showSens.closest('label').hidden = true;
  if (showSens) showSens.addEventListener('change', async () => {
    let res;
    try { res = await api.settings_save({ memory_show_sensitive: showSens.checked }); } catch { res = { ok: false, error: 'bad_request' }; }
    if (!res.ok) { showSens.checked = !showSens.checked; memFail(res); return; }
    memMsg.textContent = showSens.checked ? 'Personal entries are visible in the dashboard.' : 'Personal entries hidden.';
    memMsg.className = 'hint';
    await refresh();
  });

  document.getElementById('mem-add').addEventListener('click', async () => {
    const text = document.getElementById('mem-text');
    const msg = document.getElementById('mem-msg');
    let res;
    try {
      res = await api.memory_add({ section: secSelect.value, text: text.value });
    } catch {
      res = { ok: false, error: 'bad_request' };
    }
    if (!res.ok) { msg.textContent = UI.friendlyError(res.error); msg.className = 'hint error'; return; }
    text.value = '';
    msg.textContent = 'Saved.';
    msg.className = 'hint';
    await refresh();
  });

  // ---- habits ---------------------------------------------------------------------
  function renderPatterns(p) {
    const t = document.getElementById('patterns-text');
    if (!p.learning) t.textContent = 'Learning from your activity is switched off.';
    else if (p.summary) t.textContent = p.summary;
    else t.textContent = `Not enough yet. ${plural(p.samples, 'finished item')} so far, and I need three before I say anything.`;
  }

  document.getElementById('activity-clear').addEventListener('click', async () => {
    await api.activity_clear();
    await refresh();
  });

  // ---- settings -------------------------------------------------------------------
  const F = {
    user: document.getElementById('s-user'),
    occupation: document.getElementById('s-occupation'),
    role: document.getElementById('s-role'),
    interests: document.getElementById('s-interests'),
    goals: document.getElementById('s-goals'),
    skills: document.getElementById('s-skills'),
    preferences: document.getElementById('s-preferences'),
    assistant: document.getElementById('s-assistant'),
    student: document.getElementById('s-student'),
    importSyllabus: document.getElementById('settings-import-syllabus'),
    importSyllabusMsg: document.getElementById('settings-import-msg'),
    tone: document.getElementById('s-tone'),
    brevity: document.getElementById('s-brevity'),
    language: document.getElementById('s-language'),
    learn: document.getElementById('s-learn'),
    suggest: document.getElementById('s-suggest'),
    cloud: document.getElementById('s-cloud'),
    aimodel: document.getElementById('s-aimodel'),
    visionmodel: document.getElementById('s-visionmodel'),
    hwprofile: document.getElementById('s-hwprofile'),
    hwnote: document.getElementById('hw-note'),
    proactive: document.getElementById('s-proactive'),
    proactiveRem: document.getElementById('s-proactive-rem'),
    proactiveDeadline: document.getElementById('s-proactive-deadline'),
    proactiveQuiet: document.getElementById('s-proactive-quiet'),
    quietStart: document.getElementById('s-quiet-start'),
    quietEnd: document.getElementById('s-quiet-end'),
    voice: document.getElementById('s-voice'),
    voiceOutput: document.getElementById('s-voice-output'),
    wake: document.getElementById('s-wake'),
    wakeThreshold: document.getElementById('s-wake-threshold'),
    wakeStart: document.getElementById('wake-start'),
    wakePause: document.getElementById('wake-pause'),
    wakeResume: document.getElementById('wake-resume'),
    wakeStop: document.getElementById('wake-stop'),
    wakeStatus: document.getElementById('wake-status'),
    screenMode: document.getElementById('s-screen-mode'),
    screenConsent: document.getElementById('s-screen-consent'),
    screenNote: document.getElementById('screen-mode-note'),
  };

  function fillSettings(s) {
    s = s || {};
    F.user.value = s.user_name ?? '';
    if (F.occupation) F.occupation.value = s.user_occupation ?? '';
    if (F.role) F.role.value = s.user_role ?? '';
    if (F.interests) F.interests.value = s.user_interests ?? '';
    if (F.goals) F.goals.value = s.user_goals ?? '';
    if (F.skills) F.skills.value = s.user_skills ?? '';
    if (F.preferences) F.preferences.value = s.user_preferences ?? '';
    F.assistant.value = s.assistant_name ?? 'CompanionDesk';
    F.student.value = s.student_module || 'auto';
    if (F.importSyllabus) F.importSyllabus.hidden = F.student.value === 'off';
    F.tone.value = s.tone || 'direct';
    F.brevity.value = s.brevity || 'normal';
    F.language.value = s.language || 'English';
    F.learn.checked = s.learn_from_activity !== false;
    F.suggest.checked = s.suggest_memories !== false;
    F.cloud.checked = s.cloud_personal === true;
    F.aimodel.value = s.ai_model_local || '';
    F.visionmodel.value = s.ai_model_vision || '';
    if (F.hwprofile) F.hwprofile.value = s.hardware_profile || 'auto';
    if (F.proactive) F.proactive.checked = s.proactive_enabled === true;
    if (F.proactiveRem) F.proactiveRem.checked = s.proactive_scope_reminder === true;
    if (F.proactiveDeadline) F.proactiveDeadline.checked = s.proactive_scope_deadline === true;
    if (F.proactiveQuiet) F.proactiveQuiet.checked = s.proactive_quiet_enabled !== false;
    if (F.quietStart) F.quietStart.value = s.proactive_quiet_start || '22:00';
    if (F.quietEnd) F.quietEnd.value = s.proactive_quiet_end || '08:00';
    if (F.voice) F.voice.checked = s.voice_enabled === true;
    if (F.voiceOutput) F.voiceOutput.checked = s.voice_output_enabled === true;
    if (F.wake) F.wake.checked = s.wake_enabled === true;
    if (F.wakeThreshold) {
      const th = Number(s.wake_threshold);
      F.wakeThreshold.value = Number.isFinite(th) && th >= 0.1 && th <= 0.9 ? String(th) : '0.5';
    }
    if (F.screenMode) F.screenMode.value = s.screen_mode || 'manual';
    if (F.screenConsent) F.screenConsent.checked = s.screen_background_consent === true;
    syncScreenMode();
  }

  // Background assist needs its own consent box ticked; the picker makes
  // that visible instead of failing silently at save time.
  function syncScreenMode() {
    if (!F.screenMode || !F.screenConsent || !F.screenNote) return;
    const wantsConsent = F.screenMode.value === 'background';
    F.screenConsent.parentElement.style.display = wantsConsent ? '' : 'none';
    F.screenNote.textContent = wantsConsent
      ? 'Background assist is laptop/desktop only. It will not run until you explicitly start it, and it never runs on Android.'
      : '';
  }
  if (F.screenMode) F.screenMode.addEventListener('change', syncScreenMode);

  // Model choices come only from what Ollama already has installed; nothing
  // is pulled from here. A saved model that has disappeared resets to Default.
  async function fillModels(s) {
    const res = await api.ai_models();
    const note = document.getElementById('models-note');
    if (!res.ok || !res.ollama) {
      F.aimodel.innerHTML = '<option value="">Default</option>';
      F.visionmodel.innerHTML = '<option value="">Default</option>';
      if (note) note.textContent = res.ok ? 'Ollama is not running right now; the default models are used.' : '';
      return;
    }
    const addDefault = (sel, label) => {
      sel.innerHTML = '';
      const o = document.createElement('option');
      o.value = '';
      o.textContent = `Default (${label})`;
      sel.appendChild(o);
    };
    addDefault(F.aimodel, res.defaults.chat);
    for (const name of res.installed || []) {
      const o = document.createElement('option');
      o.value = name;
      o.textContent = name;
      F.aimodel.appendChild(o);
    }
    F.aimodel.value = s.ai_model_local || '';
    if (F.aimodel.selectedIndex === -1) F.aimodel.value = '';
    addDefault(F.visionmodel, res.defaults.vision);
    for (const name of res.installed || []) {
      const o = document.createElement('option');
      o.value = name;
      const st = res.caps && res.caps[name];
      o.textContent = name + (Array.isArray(st) ? (st.includes('vision') ? '' : ' (not a vision model)') : ' (vision unverified)');
      F.visionmodel.appendChild(o);
    }
    F.visionmodel.value = s.ai_model_vision || '';
    if (F.visionmodel.selectedIndex === -1) F.visionmodel.value = '';
    if (note) note.textContent = '';
  }

  // Hardware facts come from the main process already sanitized: coarse
  // memory buckets only, never an exact reading. The profile steers only
  // the DEFAULT models; anything picked explicitly always wins.
  async function fillHardware() {
    const note = F.hwnote;
    if (!note) return;
    let res = null;
    try { res = await api.hardware_report(); } catch { res = null; }
    if (!res || !res.ok) { note.textContent = ''; return; }
    const bits = [];
    if (res.memoryLabel && res.memoryLabel !== 'unknown') bits.push(`${res.memoryLabel} memory`);
    if (res.coresTier === 'low') bits.push('a light CPU');
    else if (res.coresTier === 'medium') bits.push('a mid-range CPU');
    else if (res.coresTier === 'high') bits.push('a multicore CPU');
    const rec = res.recommendation || {};
    const recBits = [];
    if (rec.chat) recBits.push(`chat: ${rec.chat}`);
    if (rec.vision) recBits.push(`vision: ${rec.vision}`);
    note.textContent = `This computer: ${bits.join(', ') || 'details unknown'}. Profile: ${res.profile}. `
      + `Suggested defaults for it: ${recBits.join(', ') || 'keep the current ones'}. A model you pick yourself always wins.`;
  }

  const SETTING_LABELS = {
    user_name: 'Your name',
    assistant_name: 'What to call me (cannot be empty)',
    language: 'Language (cannot be empty)',
    wake_threshold: 'Wake sensitivity threshold (must be between 0.1 and 0.9)',
    proactive_quiet_start: 'Quiet from (use HH:MM)',
    proactive_quiet_end: 'Quiet until (use HH:MM)',
    ai_model_local: 'Local chat model',
    ai_model_vision: 'Vision model',
    screen_mode: 'Screen observation mode',
  };

  function formatSettingsError(res) {
    if (res && res.error === 'invalid_settings' && Array.isArray(res.details) && res.details.length) {
      const names = res.details.map((d) => {
        const key = String(d).split(':')[1] || String(d);
        return SETTING_LABELS[key] || key;
      });
      return `Please check: ${names.join(', ')}.`;
    }
    return UI.friendlyError(res && res.error);
  }

  if (F.student && F.importSyllabus) {
    F.student.addEventListener('change', () => {
      F.importSyllabus.hidden = F.student.value === 'off';
    });
    F.importSyllabus.addEventListener('click', async () => {
      if (F.importSyllabusMsg) { F.importSyllabusMsg.textContent = 'Importing…'; F.importSyllabusMsg.className = 'hint'; }
      let res;
      try { res = await api.syllabus_import(); } catch {
        if (F.importSyllabusMsg) { F.importSyllabusMsg.textContent = UI.friendlyError('bad_request'); F.importSyllabusMsg.className = 'hint error'; }
        return;
      }
      if (!res || !res.ok) {
        if (F.importSyllabusMsg) F.importSyllabusMsg.textContent = res && res.canceled ? 'Import cancelled.' : UI.friendlyError(res && res.error);
        return;
      }
      const lines = (res.summaries || []).map((s) => (s.ok ? `${s.file}: ${s.course} (${s.assignments} items)` : `${s.file}: ${s.message || s.error}`));
      if (F.importSyllabusMsg) F.importSyllabusMsg.textContent = lines.join(' · ') || 'Imported.';
      await UI.today.refresh();
    });
  }

  document.getElementById('settings-save').addEventListener('click', async () => {
    const msg = document.getElementById('settings-msg');
    const payload = {
      user_name: F.user.value,
      assistant_name: F.assistant.value,
      student_module: F.student.value,
      tone: F.tone.value,
      brevity: F.brevity.value,
      language: F.language.value,
      learn_from_activity: F.learn.checked,
      suggest_memories: F.suggest.checked,
      cloud_personal: F.cloud.checked,
      ai_model_local: F.aimodel.value,
      ai_model_vision: F.visionmodel.value,
    };
    if (F.occupation) payload.user_occupation = F.occupation.value;
    if (F.role) payload.user_role = F.role.value;
    if (F.interests) payload.user_interests = F.interests.value;
    if (F.goals) payload.user_goals = F.goals.value;
    if (F.skills) payload.user_skills = F.skills.value;
    if (F.preferences) payload.user_preferences = F.preferences.value;
    if (F.hwprofile) payload.hardware_profile = F.hwprofile.value;
    if (F.proactive) payload.proactive_enabled = F.proactive.checked;
    if (F.proactiveRem) payload.proactive_scope_reminder = F.proactiveRem.checked;
    if (F.proactiveDeadline) payload.proactive_scope_deadline = F.proactiveDeadline.checked;
    if (F.proactiveQuiet) payload.proactive_quiet_enabled = F.proactiveQuiet.checked;
    if (F.quietStart) payload.proactive_quiet_start = F.quietStart.value;
    if (F.quietEnd) payload.proactive_quiet_end = F.quietEnd.value;
    if (F.voice) payload.voice_enabled = F.voice.checked;
    if (F.voiceOutput) payload.voice_output_enabled = F.voiceOutput.checked;
    if (F.wake) {
      payload.wake_enabled = F.wake.checked;
      const rawThreshold = F.wakeThreshold ? F.wakeThreshold.value.trim() : '';
      if (rawThreshold !== '') payload.wake_threshold = Number(rawThreshold);
    }
    if (F.screenMode) {
      payload.screen_mode = F.screenMode.value;
      payload.screen_background_consent = F.screenMode.value === 'background' && F.screenConsent.checked;
    }
    const res = await api.settings_save(payload);
    if (res.ok) { if (UI.toast) UI.toast('Settings saved.'); fillSettings(res.settings); msg.textContent = 'Saved.'; msg.className = 'hint'; UI.today.refresh(); if (F.wakeStatus) refreshWakeStatus(); }
    else { msg.textContent = formatSettingsError(res); msg.className = 'hint error'; }
  });

  // M6 slice 4: wake word session controls. The settings checkbox saves the
  // gate; Start/Pause/Resume/Stop drive the session itself and every action
  // reports the honest status back, including exactly which gate is
  // missing. Nothing here starts anything on its own: Start is the explicit
  // user action the engine requires.
  async function refreshWakeStatus() {
    const el = F.wakeStatus;
    if (!el) return;
    // The web/Android shell has no wake IPC: say so plainly instead of a
    // dead "unavailable", and hide the session buttons entirely.
    if (api.bridgeMode === 'web') {
      el.textContent = 'Wake listening runs in the CompanionDesk desktop app only; this web or Android build cannot host it.';
      for (const b of [F.wakeStart, F.wakePause, F.wakeResume, F.wakeStop]) if (b) b.hidden = true;
      if (F.wakeThreshold) F.wakeThreshold.disabled = true;
      return;
    }
    let res = null;
    try { res = await api.wake_status(); } catch { res = null; }
    if (!res || !res.ok) { el.textContent = 'Wake status unavailable.'; return; }
    const parts = [];
    parts.push(res.enabled ? 'Wake listening is enabled' : 'Wake listening is disabled');
    parts.push(res.phrase ? `phrase "${res.phrase}"` : 'no companion name is set');
    if (res.modelReady) parts.push('model ready');
    else {
      const reasonText = String(window.friendlyError(res.modelReason || 'wake_model_missing') || '').replace(/\.+$/, '');
      parts.push(reasonText ? reasonText.charAt(0).toLowerCase() + reasonText.slice(1) : 'model not ready');
    }
    // The mic state is the part a listener must be able to see at a glance.
    if (res.running === 'listening') parts.push(res.micOpen ? 'LISTENING NOW, microphone open' : 'listening, microphone closed');
    else if (res.running === 'paused') parts.push('paused, microphone closed');
    else if (res.running && res.running !== 'off') parts.push(`currently ${res.running}`);
    el.textContent = parts.map((p) => String(p).replace(/\.+$/, '')).join('; ') + '.';
    if (F.wakeStart) F.wakeStart.disabled = !(res.enabled && res.modelReady && res.running === 'off');
    if (F.wakePause) F.wakePause.disabled = res.running !== 'listening';
    if (F.wakeResume) F.wakeResume.disabled = res.running !== 'paused';
    if (F.wakeStop) F.wakeStop.disabled = res.running === 'off';
  }
  const wakeActions = [
    ['wake-start', 'wake_start'], ['wake-pause', 'wake_pause'],
    ['wake-resume', 'wake_resume'], ['wake-stop', 'wake_stop'],
  ];
  for (const [id, channel] of wakeActions) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.addEventListener('click', async () => {
      let res = null;
      try { res = await api[channel](); } catch { res = null; }
      const el = F.wakeStatus;
      if (!res || !res.ok) {
        if (el) {
          const reason = res ? (res.reason || res.error) : 'unavailable';
          el.textContent = reason ? window.friendlyError(reason) : el.textContent;
        }
      }
      await refreshWakeStatus();
    });
  }
  if (F.wakeStatus) refreshWakeStatus();

  // ---- provider status (read on demand; no polling, no cloud probing) ----
  const PS = {
    list: document.getElementById('provider-list'),
    refresh: document.getElementById('provider-refresh'),
    msg: document.getElementById('provider-msg'),
  };
  const CLOUD_LABELS = {
    off: 'Off (no key saved)',
    configured_disabled: 'Key saved, fallback disabled',
    enabled_no_key: 'Enabled in settings, but no key saved',
    armed: 'Armed: enabled with a key saved',
    no_secure_storage: 'Enabled, but no secure storage for the key',
  };
  function providerRow(label, value) {
    const li = document.createElement('li');
    li.textContent = `${label}: ${value}`;
    return li;
  }
  // Typed fault text (slice 6). The shared module provides the wording; a
  // missing module degrades to no suffix, never an error.
  function faultText(f) {
    const F = (typeof self !== 'undefined' && self.CompanionProviderFaults) || null;
    if (!F || !f) return '';
    return F.describeFault(f) || '';
  }
  function withFault(value, fault) {
    const t = faultText(fault);
    return t ? `${value} (${t})` : value;
  }
  async function fillProviderStatus() {
    if (!PS.list || !PS.refresh || !PS.msg) return;
    PS.refresh.disabled = true;
    PS.msg.textContent = 'Checking local providers...';
    PS.msg.className = 'hint';
    PS.list.textContent = '';
    let res = null;
    try { res = await api.provider_status(); } catch { res = null; }
    PS.refresh.disabled = false;
    if (!res || !res.ok) {
      PS.msg.textContent = 'Could not read the provider status. Try Refresh.';
      PS.msg.className = 'hint error';
      return;
    }
    PS.msg.textContent = '';
    PS.list.appendChild(providerRow('Local model server (Ollama)',
      withFault(res.ollama.reachable === true ? 'Reachable' : res.ollama.reachable === false ? 'Not running' : 'Unknown',
        res.ollama.reachable === false ? res.ollama.fault : null)));
    PS.list.appendChild(providerRow('Chat model',
      withFault(res.chat.installed === true ? `${res.chat.model} (installed)`
        : res.chat.installed === false ? `${res.chat.model} (missing)`
        : `${res.chat.model || 'default'} (unknown, server not reachable)`,
        res.chat.fault)));
    PS.list.appendChild(providerRow('Vision model',
      withFault(`${res.vision.model || 'default'} (${res.vision.capability === 'verified' ? 'vision verified'
        : res.vision.capability === 'unsuitable' ? 'not a vision model'
        : res.vision.capability === 'unreachable' ? 'unreachable' : 'capability unknown'})`,
        res.vision.capability === 'unknown' ? res.vision.fault : null)));
    PS.list.appendChild(providerRow('Cloud fallback (Gemini)', CLOUD_LABELS[res.cloud.state] || 'Unknown'));
    PS.list.appendChild(providerRow('Credential storage',
      res.credentialStorage.available === true ? 'OS-encrypted vault'
        : res.credentialStorage.available === false ? 'Unavailable on this platform' : 'Unknown'));
  }
  if (PS.refresh) PS.refresh.addEventListener('click', fillProviderStatus);

  // ---- optional cloud key (desktop: OS-encrypted; web: unsupported) --------------
  const CK = {
    input: document.getElementById('cloud-key'),
    save: document.getElementById('cloud-save'),
    test: document.getElementById('cloud-test'),
    remove: document.getElementById('cloud-remove'),
    msg: document.getElementById('cloud-status'),
  };
  function showCloud(text, bad) {
    if (!CK.msg) return;
    CK.msg.textContent = text;
    CK.msg.className = bad ? 'hint error' : 'hint';
  }
  async function fillCloud() {
    if (!CK.input) return;
    let res;
    try { res = await api.cloud_status(); } catch { res = { supported: false }; }
    if (!res.supported) {
      // No secure vault on this platform: the whole section stays out of the
      // way and nothing is stored.
      CK.input.closest('.field').hidden = true;
      return;
    }
    CK.input.closest('.field').hidden = false;
    CK.save.hidden = false;
    CK.test.hidden = false;
    CK.remove.hidden = false;
    if (!res.encryptionAvailable) {
      showCloud('This computer cannot encrypt the key (no OS credential vault), so nothing is saved and the cloud stays off.', true);
      CK.input.disabled = true;
      CK.save.disabled = true;
      return;
    }
    CK.input.disabled = false;
    CK.save.disabled = false;
    showCloud(res.configured ? 'A key is saved on this computer.' : 'No key saved. The cloud fallback stays off.');
  }
  if (CK.save) CK.save.addEventListener('click', async () => {
    const res = await api.cloud_setKey({ key: CK.input.value });
    // Only a successful save clears the field: a failed one reports its
    // error and keeps the typed key, so a typo costs a fix, not a retype.
    if (res.ok) { CK.input.value = ''; await fillCloud(); showCloud('Key saved and encrypted on this computer.'); }
    else showCloud(window.friendlyError(res.error), true);
  });
  if (CK.test) CK.test.addEventListener('click', async () => {
    showCloud('Checking with Google...');
    const res = await api.cloud_testKey(CK.input.value ? { key: CK.input.value } : {});
    if (res.ok) showCloud('The key works.');
    else showCloud(window.friendlyError(res.reason), true);
  });
  if (CK.remove) CK.remove.addEventListener('click', async () => {
    const res = await api.cloud_removeKey();
    await fillCloud();
    showCloud(res.ok ? 'Key removed. The cloud fallback is off.' : window.friendlyError(res.error), !res.ok);
  });

  // ---- overlay shortcut ----------------------------------------------------------
  const ovInput = document.getElementById('ov-hotkey');
  const ovMsg = document.getElementById('ov-msg');
  document.getElementById('ov-save').addEventListener('click', async () => {
    const res = await api.overlay_setHotkey({ accelerator: ovInput.value });
    if (res.ok) { ovInput.value = res.hotkey; ovMsg.textContent = `Saved. Press ${res.hotkey} to open the overlay.`; ovMsg.className = 'hint'; }
    else { ovMsg.textContent = UI.friendlyError(res.error); ovMsg.className = 'hint error'; }
  });
  // A refused overlay (the web build has none) must say so, not silently
  // do nothing; on the desktop the call succeeds and stays silent.
  document.getElementById('ov-open').addEventListener('click', async () => {
    const res = await api.overlay_show();
    if (!res.ok) { ovMsg.textContent = UI.friendlyError(res.error); ovMsg.className = 'hint error'; }
  });

  // M8 customization: the companion window floats above other windows by
  // default; this is the off switch. Registered at module top level (the
  // m76 lesson), the web/Android build hides it because no companion window
  // exists there, and a refused save reverts the checkbox so the UI never
  // claims a state that is not stored.
  const ovTop = document.getElementById('ov-always-top');
  if (ovTop) {
    if (api.bridgeMode === 'web') {
      ovTop.closest('label').hidden = true;
    } else {
      ovTop.addEventListener('change', async () => {
        const res = await api.settings_save({ companion_always_on_top: ovTop.checked });
        if (res.ok) {
          ovMsg.textContent = ovTop.checked
            ? 'Saved. The companion floats above other windows.'
            : 'Saved. The companion no longer floats above other windows.';
          ovMsg.className = 'hint';
        } else {
          ovTop.checked = !ovTop.checked;
          ovMsg.textContent = UI.friendlyError(res.error);
          ovMsg.className = 'hint error';
        }
      });
    }
  }

  // ---- setup check ---------------------------------------------------------------
  const STATUS_TEXT = { ok: 'Ready', needed: 'Needed', optional: 'Optional' };

  async function loadHealth() {
    const res = await api.health_check();
    const body = document.getElementById('health-body');
    const summary = document.getElementById('health-summary');
    body.replaceChildren();
    UI.today.refreshStatus(); // keep the top-bar chip in step with this check
    if (!res.ok) { summary.textContent = 'The setup check could not run.'; return; }
    summary.textContent = res.ready
      ? 'Ready. Everything needed to answer questions is set up. Optional features are listed below.'
      : 'Not ready yet. Fix the items marked Needed.';
    summary.className = res.ready ? '' : 'error';
    for (const it of res.items) {
      const row = el('div', null, `health-row health-${it.status}`);
      const head = el('div', null, 'health-head');
      head.appendChild(el('span', STATUS_TEXT[it.status], `badge badge-${it.status}`));
      head.appendChild(el('strong', it.label));
      row.appendChild(head);
      row.appendChild(el('p', it.detail, 'hint'));
      if (it.fix) {
        if (it.fix.text) row.appendChild(el('p', it.fix.text));
        if (it.fix.command) {
          const line = el('div', null, 'cmd');
          line.appendChild(el('code', it.fix.command));
          const copy = el('button', 'Copy');
          copy.setAttribute('aria-label', `Copy: ${it.fix.command}`);
          copy.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(it.fix.command); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy it'; }
          });
          line.appendChild(copy);
          row.appendChild(line);
        }
      }
      body.appendChild(row);
    }
  }
  document.getElementById('health-refresh').addEventListener('click', loadHealth);

  // ---- privacy policy and terms, shipped with the app ------------------------------
  let docsLoaded = false;
  async function loadDocs() {
    if (docsLoaded) return;
    const d = await api.app_docs();
    document.getElementById('app-version').textContent = d.version ? `CompanionDesk ${d.version}. Free, local, no accounts.` : 'CompanionDesk. Free, local, no accounts.';
    document.getElementById('doc-privacy').textContent = d.privacy || 'The privacy policy file is missing from this install.';
    document.getElementById('doc-terms').textContent = d.terms || 'The terms file is missing from this install.';
    docsLoaded = true;
  }

  // Version + manual update check, only when an updater exists (desktop).
  async function refreshVersion() {
    if (typeof api.update_status !== 'function') return;
    const st = await api.update_status().catch(() => null);
    if (!st) return;
    const line = document.getElementById('about-version');
    if (!line) return;
    line.textContent = `CompanionDesk ${st.appVersion} · ${st.channel} channel`;
  }

  async function refresh() {
    if (UI.readiness) UI.readiness.refresh();
    refreshVersion();
    loadHealth();
    loadDocs();
    api.overlay_status().then((s) => {
      if (!s.ok) return;
      ovInput.value = s.hotkey;
      if (!s.registered) { ovMsg.textContent = `Another app is using ${s.hotkey}, so the shortcut is off. Pick a different one.`; ovMsg.className = 'hint error'; }
    });
    const safe = (fn) => Promise.resolve().then(fn).catch(() => ({ ok: false }));
    let [mem, pat, set] = await Promise.all([
      safe(() => memoryListForPanel()),
      safe(() => api.patterns_get()),
      safe(() => api.settings_get()),
    ]);
    if (set && set.ok && set.settings && typeof set.settings.memory_show_sensitive === 'boolean') memShowSensitive = set.settings.memory_show_sensitive;
    if (set && set.ok && showSens && api.bridgeMode !== 'web') showSens.checked = memShowSensitive;
    if (mem && mem.ok) {
      if (Array.isArray(mem.items)) {
        const shaped = (typeof window !== 'undefined' && window.CompanionMemoryView) ? window.CompanionMemoryView.filterSensitive(mem.items, memShowSensitive) : null;
        if (shaped && shaped.ok) mem = { ...mem, items: shaped.items, hiddenSensitive: shaped.hidden };
      }
      renderItems(mem);
      renderProposals(mem.proposals);
    }
    if (pat && pat.ok) renderPatterns(pat);
    if (set && set.ok && set.settings) { fillSettings(set.settings); fillModels(set.settings); fillHardware(); }
    if (set && set.ok && set.settings && ovTop && api.bridgeMode !== 'web') ovTop.checked = set.settings.companion_always_on_top !== false;
    refreshWakeStatus();
    fillProviderStatus();
    await fillCloud();
  }

  UI.about = { renderProposals, refreshProposals, refresh };
  UI.onShow('about', () => { refresh(); });
})();
