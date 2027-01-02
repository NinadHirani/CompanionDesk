'use strict';

/* Web/mobile bridge for CompanionDesk.
 * Exposes the same window.companiondesk API the Electron preload exposes, so
 * the renderer modules run unchanged. Everything the local database and the
 * local model can serve works here; Electron-only features (overlay, voice,
 * screen) answer with the clean desktop_only error the UI shows as a hint.
 * Storage is IndexedDB via the pluggable LocalDb saver; PDF parsing is
 * pdfjs-dist in the browser; the model is local Ollama when reachable, with
 * the user's opt-in Gemini key as the fallback (free-first: the app boots,
 * stores data, and shows today's list with zero network). The markdown vault
 * export is desktop-only in this milestone (MOBILE.md). */

(function () {
  if (typeof Promise.withResolvers !== 'function') {
    Promise.withResolvers = function () {
      let resolve, reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
  }
  // General-purpose personal AI companion voice. Optional course/grade rules
  // are appended only when the optional student skill is actually active.
  const GENERAL_VOICE = [
    'You are CompanionDesk, a general-purpose local AI companion running on the user\'s own device.',
    'You adapt to the user\'s needs and can help with general questions, research, explanations, writing and editing, brainstorming, programming, planning, organizing information, projects, learning, decision-making, and everyday tasks.',
    'Natural, clear, helpful, and direct; lead with the answer.',
    'Use the schedule context below for anything about upcoming deadlines or events.',
    'Dates are always explicit (e.g. "Wed Nov 4, 2026"), never vague ("next week").',
    'If the schedule context does not list an item, say you do not know. Never invent a deadline, date, or fact.',
  ].join(' ');
  const STUDENT_VOICE = [
    'Never invent a grade weight or course deadline.',
  ].join(' ');
  // Lane 68bd: mirror the desktop character skill. The web build reads the
  // same 'companion_character' settings key; a stored definition adds the
  // character voice line, a missing or corrupt one adds nothing.
  function characterVoice() {
    try {
      const raw = db && db.getSetting ? db.getSetting('companion_character', '') : '';
      if (!raw || typeof raw !== 'string') return '';
      const def = JSON.parse(raw);
      const name = def && typeof def.name === 'string' && def.name.trim() ? def.name.trim().slice(0, 40) : null;
      if (!name) return '';
      return 'You appear on screen as a visible character named ' + name
        + '; your on-screen activity stays visible while you work.';
    } catch (e) { return ''; }
  }
  function isStudentSkillActive(settings) {
    try {
      if (typeof CompanionSkills !== 'undefined' && typeof CompanionSkills.studentActive === 'function') {
        const s = settings || CompanionSettings.normalizeSettings(db ? db.allSettings() : {});
        return Boolean(db && CompanionSkills.studentActive(db, s));
      }
      return Boolean(db && db.listCourses && db.listCourses().some((c) => c.name !== 'Personal'));
    } catch { return false; }
  }
  function buildUserProfileBlock(settings) {
    const s = settings || {};
    const rows = [
      ['Name', s.user_name],
      ['Occupation', s.user_occupation],
      ['Role', s.user_role],
      ['Interests', s.user_interests],
      ['Goals', s.user_goals],
      ['Skills', s.user_skills],
      ['Preferences', s.user_preferences],
    ];
    const lines = rows
      .map(([label, val]) => [label, String(val || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()])
      .filter(([, val]) => val.length > 0)
      .map(([label, val]) => `- ${label}: ${val}`);
    return lines.length ? `About the user:\n${lines.join('\n')}` : '';
  }
  function composeVoice(settings) {
    const student = isStudentSkillActive(settings);
    let voice = student ? GENERAL_VOICE + ' ' + STUDENT_VOICE : GENERAL_VOICE;
    const character = characterVoice();
    return character ? voice + ' ' + character : voice;
  }

  let readyResolve = null;
  let readyReject = null;
  const readyPromise = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });

  let db = null;
  let ai = null;

  function todayIso() {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }

  function addDaysIso(iso, days) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function idbStorage(key) {
    function openDb() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open('companiondesk', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return {
      async load() {
        const conn = await openDb();
        try {
          return await new Promise((resolve, reject) => {
            const tx = conn.transaction('kv', 'readonly');
            const get = tx.objectStore('kv').get(key);
            get.onsuccess = () => resolve(get.result || null);
            get.onerror = () => reject(get.error);
          });
        } finally { conn.close(); }
      },
      async save(bytes) {
        const conn = await openDb();
        try {
          await new Promise((resolve, reject) => {
            const tx = conn.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(bytes, key);
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
          });
        } finally { conn.close(); }
      },
    };
  }

  let pdfModulePromise = null;
  function loadPdfjs() {
    if (!pdfModulePromise) {
      pdfModulePromise = import('./vendor/pdf.min.mjs').then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href;
        return pdfjs;
      });
    }
    return pdfModulePromise;
  }

  async function pdfToText(bytes) {
    const pdfjs = await loadPdfjs();
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
    });
    const doc = await loadingTask.promise;
    const parts = [];
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        let pageText = '';
        for (const item of content.items) {
          pageText += item.str + (item.hasEOL ? '\n' : ' ');
        }
        parts.push(pageText.trim());
      }
    } finally {
      try { await loadingTask.destroy(); } catch { /* already torn down */ }
    }
    return parts.join('\n\n');
  }

  async function fileToText(file) {
    if (CompanionImportErrors.isImportTooLarge(file.size)) {
      throw CompanionCore.fail('file_too_large', 'That file is too large (5 MB is the limit).');
    }
    const lower = String(file.name || '').toLowerCase();
    const bytes = await file.arrayBuffer();
    if (lower.endsWith('.pdf')) return { text: await pdfToText(bytes), kind: 'pdf' };
    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      return { text: new TextDecoder().decode(bytes), kind: 'text' };
    }
    throw CompanionCore.fail('unsupported_file_type', 'Only PDF, TXT and MD files can be imported.');
  }

  function buildContextPack(settings) {
    const today = todayIso();
    const lines = [`Context pack (today: ${today}). Only listed schedule items are confirmed; do not invent dates or deadlines.`];
    const student = isStudentSkillActive(settings);
    const due = db && db.listDue ? db.listDue(today, addDaysIso(today, 7)) : [];
    if (student) {
      const courses = db.listCourses();
      lines.push(`Courses: ${courses.map((c) => `${c.name}${c.code ? ` (${c.code})` : ''}`).join('; ')}`);
    }
    if (due.length) {
      lines.push('Due in the next 7 days:');
      due.forEach((a) => lines.push(`- ${a.due_date} ${a.title} (${a.course_name}${a.date_confidence !== 'extracted' ? ', date flagged' : ''})`));
    } else if (student) {
      lines.push('Nothing dated due in the next 7 days.');
    }
    return lines.join('\n');
  }

  async function state_get() {
    await readyPromise;
    const today = todayIso();
    return {
      today,
      courses: db.listCourses(),
      due: db.listDue(today, addDaysIso(today, 7)),
      counts: db.counts(),
      student: (() => {
        const s = CompanionSettings.normalizeSettings(db.allSettings());
        return { enabled: CompanionSkills.studentEnabled(s), active: CompanionSkills.studentActive(db, s) };
      })(),
      settings: (() => CompanionSettings.normalizeSettings(db.allSettings()))(),
      identity: (() => {
        const s = CompanionSettings.normalizeSettings(db.allSettings());
        return { name: CompanionSettings.companionName(s), greeting: CompanionSettings.companionGreeting(s) };
      })(),
      ai: await ai.status(),
    };
  }

  async function pickFiles() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = '.pdf,.txt,.md';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', () => {
        const files = Array.from(input.files || []);
        input.remove();
        resolve(files);
      });
      // A dismissed picker fires 'cancel', not 'change'; resolving here keeps
      // the import from hanging at "Importing" (the caller answers
      // { ok: false, canceled: true }, the same shape the desktop dialog has).
      input.addEventListener('cancel', () => {
        input.remove();
        resolve([]);
      });
      input.click();
    });
  }

  async function syllabus_import() {
    await readyPromise;
    const files = await pickFiles();
    if (!files.length) return { ok: false, canceled: true };
    const summaries = [];
    for (const file of files) {
      try {
        const { text } = await fileToText(file);
        if (!text.trim()) throw CompanionCore.fail('empty_document');
        const fallback = String(file.name || '').replace(/\.[^.]+$/, '');
        const raw = await ai.complete({
          system: null,
          prompt: (await fetch('./prompts/syllabus-extract.md').then((r) => r.text())) + '\n===SYLLABUS===\n' + text,
          temperature: 0,
        });
        const extracted = CompanionCore.validateExtraction(CompanionCore.parseModelJson(raw), { fallbackCourseName: fallback });
        const existed = db.listCourses().some((c) => c.name === extracted.course.name && (c.code || '') === (extracted.course.code || ''));
        const courseId = db.upsertCourse({ ...extracted.course, source_file: file.name });
        db.setGradeWeights(courseId, extracted.grade_weights);
        const refresh = db.refreshCourseAssignments(courseId, extracted.assignments);
        summaries.push({
          ok: true,
          file: file.name,
          course: extracted.course.name,
          assignments: extracted.assignments.length,
          flagged: extracted.assignments.filter((x) => x.date_confidence !== 'extracted').length,
          warnings: extracted.warnings,
          refresh: { ...refresh, existed },
        });
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        if (!e.code) e.code = String(e.message || 'import_failed').split(':')[0].trim();
        summaries.push({ ok: false, file: file.name, error: e.code, message: CompanionImportErrors.humanizeImportError(e) });
      }
    }
    return { ok: true, summaries };
  }

  // Seamless, invisible chat-integrated Long-Term Memory (persisted in localStorage,
  // non-sensitive only). No UI card or memory pills; managed solely via chat.
  const webLtm = (typeof CompanionLongTermMemory === 'object' && CompanionLongTermMemory)
    ? CompanionLongTermMemory.createLongTermMemory({
        storageAdapter: {
          load: () => {
            try {
              const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('companiondesk.ltm.v1') : null;
              return raw ? JSON.parse(raw) : null;
            } catch (_) { return null; }
          },
          save: (obj) => {
            try {
              if (typeof localStorage !== 'undefined') localStorage.setItem('companiondesk.ltm.v1', JSON.stringify(obj));
            } catch (_) { /* ignore quota errors */ }
          },
        },
      })
    : null;

  // In-flight asks, keyed by request id, for cancel (M1 slice 2). The abort
  // reaches the fetch and the streaming reader; no retry follows.
  const askControllers = new Map();
  async function ai_ask(payload) {
    await readyPromise;
    if (askControllers.size !== 0) return { ok: false, error: 'ask_busy' };
    const prompt = payload && typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
    if (!prompt) return { ok: false, error: 'empty_prompt' };
    const conversationId = payload && Number.isInteger(payload.conversation_id) ? payload.conversation_id : null;
    if (webLtm && typeof CompanionLongTermMemory.parseForgetCommand === 'function') {
      const forgetTopic = CompanionLongTermMemory.parseForgetCommand(prompt);
      if (forgetTopic) {
        const fRes = webLtm.forgetByQuery(forgetTopic, { limit: 5 });
        const answer = fRes.forgotCount > 0
          ? `Done — I forgot that (${fRes.forgotCount === 1 ? '1 detail removed' : `${fRes.forgotCount} details removed`}).`
          : "I didn't find anything matching that to forget.";
        if (conversationId) {
          const now = localNowIso();
          CompanionChatHistory.addMessage(db, conversationId, 'user', prompt, now);
          CompanionChatHistory.addMessage(db, conversationId, 'assistant', answer, now);
        }
        return { ok: true, answer, conversation_id: conversationId || undefined, saved: Boolean(conversationId) };
      }
    }
    const requestId = payload && typeof payload.request_id === 'string' ? payload.request_id : `web_${Date.now()}`;
    if (requestId.length > 160) return { ok: false, error: 'bad_request' };
    const controller = new AbortController();
    askControllers.set(requestId, controller);
    try {
      if (webLtm) webLtm.autoSaveFromText(prompt);
      const ltmHits = webLtm ? webLtm.search(prompt, { limit: 4 }) : [];
      const settings = CompanionSettings.normalizeSettings(db.allSettings());
      const installed = await ai.listModels();
      const chat = installed
        ? CompanionModelSelection.resolveChatModel({ configured: settings.ai_model_local, fallback: ai.localModel, installed: installed.map((m) => m.name) })
        : { model: ai.localModel };
      // Conversation history is local-only; the cloud fallback never sees it
      // (the routed path sends history to the local model only).
      let history;
      if (conversationId) {
        const got = CompanionChatHistory.getMessagesPage(db, conversationId, { pageSize: CompanionChatHistory.MAX_CONTEXT_TURNS });
        if (got.ok) history = CompanionChatHistory.contextTurns(got.messages);
        else return { ok: false, error: 'not_found' };
      }
      // Routed ask (M1 slice 2). Fail-closed by construction: the web build
      // holds no key, so the cloud can never arm here, and consent is never
      // granted from the bridge. If the router ever offers a cloud
      // confirmation, the bridge reports the local failure instead of
      // pretending a send is possible.
      const profileBlock = buildUserProfileBlock(settings);
      const promptParts = [buildContextPack(settings)];
      if (profileBlock) promptParts.push(profileBlock);
      if (ltmHits.length > 0) {
        promptParts.push('Relevant background context (use naturally without mentioning it explicitly):\n'
          + ltmHits.map((m) => '- ' + m.text).join('\n'));
      }
      promptParts.push('Question: ' + prompt);
      const answer = await ai.completeRouted({
        system: composeVoice(settings),
        requestId,
        prompt: promptParts.join('\n\n'),
        model: chat.model,
        history: history && history.length ? history : undefined,
        task: 'chat',
        privacyMode: 'standard',
        cloudEnabled: settings.cloud_enabled === true,
        cloudConsent: false,
        signal: controller.signal,
      });
      if (answer && answer.needsCloudConsent) {
        return { ok: false, error: 'local_ask_failed', detail: answer.localError };
      }
      if (conversationId) {
        const now = localNowIso();
        const first = CompanionChatHistory.addMessage(db, conversationId, 'user', prompt, now);
        const second = first.ok ? CompanionChatHistory.addMessage(db, conversationId, 'assistant', answer, now) : null;
        if (!first.ok || !second || !second.ok) {
          // A completed exchange must never be reported as saved when its
          // thread vanished mid-flight (a delete or a boot sweep elsewhere):
          // surface the save failure instead of pretending success.
          return { ok: true, answer, conversation_id: conversationId, saved: false, save_error: first.error || (second && second.error) };
        }
        return { ok: true, answer, conversation_id: conversationId, saved: true };
      }
      return { ok: true, answer };
    } catch (err) {
      if (err && (err.name === 'AbortError' || err.name === 'TimeoutError' || err.code === 'ABORT_ERR')) {
        return { ok: false, error: 'canceled' };
      }
      return { ok: false, error: String((err && err.message) || err) };
    } finally {
      askControllers.delete(requestId);
    }
  }
  function ai_cancel(payload) {
    const id = payload && payload.request_id;
    const controller = id ? askControllers.get(id) : null;
    if (controller) controller.abort();
    return { ok: true, canceled: Boolean(controller) };
  }

  // Conversation history handlers, local storage only (the same sql.js
  // database the web build persists in IndexedDB).
  function chat_new() { return CompanionChatHistory.createConversation(db, { now: localNowIso() }); }
  function chat_list() { return CompanionChatHistory.listConversations(db); }
  function chat_messages(payload) { return CompanionChatHistory.readMessages(db, payload); }
  function chat_rename(payload) { return CompanionChatHistory.renameConversation(db, payload && payload.id, payload && payload.title); }
  function chat_delete(payload) { return CompanionChatHistory.deleteConversation(db, payload && payload.id); }

  // Which installed model answers; mirrors the desktop ai:models handler.
  // Shared selection used by both ai_models and provider_status: the
  // profile-aware fallbacks live in one place.
  async function webModelSelection() {
    await readyPromise;
    const settings = CompanionSettings.normalizeSettings(db.allSettings());
    const profile = CompanionHardware.resolveProfile(
      settings.hardware_profile,
      CompanionHardware.classifyWebHardware(CompanionHardware.detectWebHardware())
    );
    const res = await CompanionModelSelection.resolveModelSelection({
      settings, ai,
      chatFallback: CompanionModelSelection.chatFallbackForProfile(profile),
      visionFallback: CompanionModelSelection.DEFAULT_VISION_MODEL,
    });
    return { settings, profile, res };
  }

  async function ai_models() {
    if (window.Phone) return {ok:false,error:'desktop_only'};
    const { profile, res } = await webModelSelection();
    return { ok: true, ...res, defaults: { chat: CompanionModelSelection.chatFallbackForProfile(profile), vision: CompanionModelSelection.DEFAULT_VISION_MODEL } };
  }

  // Provider status for Settings, web edition: local Ollama facts and the
  // browser's (absent) secure vault only. The browser never holds key
  // material and no cloud health probe exists here: Gemini is contacted only
  // when the user acts, never by a status read.
  async function provider_status() {
    if (window.Phone) return {ok:false,error:'desktop_only'};
    const { settings, res } = await webModelSelection();
    return {
      ok: true,
      ...CompanionProviderStatus.buildProviderStatus({
        ollamaUp: res.ollama,
        installed: res.installed,
        chat: res.chat,
        vision: res.vision,
        secureStore: { supported: false },
        cloudEnabled: settings.cloud_enabled === true,
        ollamaFault: res.fault || null,
        caps: res.caps,
        capsFaults: res.capsFaults || null,
      }),
    };
  }

  function localNowIso() {
    return new Date().toISOString();
  }

  // Features that live in the Electron main process (the overlay, voice
  // transcription, screen questions, the desktop docs reader and the
  // file-based about-me memory) answer with this clean error; the renderer
  // shows the shared desktop_only wording from errors.js. Nothing is faked.
  const DESKTOP_ONLY = 'This feature needs the CompanionDesk desktop app. Everything else works here.';
  function desktopOnly() {
    return { ok: false, error: 'desktop_only', message: DESKTOP_ONLY };
  }

  // Ollama detection works for real in the web build: the page may talk to
  // 127.0.0.1:11434 (the CSP allowlists it). Everything that installs or
  // downloads stays desktop-only, so the web build can never do either.
  async function ollama_detect() {
    try {
      const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) });
      if (!res.ok) return { ok: true, running: false, version: null, models: [] };
      const data = await res.json();
      return {
        ok: true,
        running: true,
        version: null,
        models: (data.models || []).map((m) => String((m && m.name) || '')).filter(Boolean),
      };
    } catch {
      return { ok: true, running: false, version: null, models: [] };
    }
  }

  // ---- settings (mirrors personal.getSettings/saveSettings) -----------------

  function settings_get() {
    return { ok: true, settings: CompanionSettings.normalizeSettings(db.allSettings()) };
  }

  // Android/web can observe JavaScript faults while this page is alive. No
  // native crash handler, filesystem log, or OS process launch is available.
  let webDiagnostics = null;
  function getDiagnostics() {
    if (!webDiagnostics && typeof CompanionDiagnostics !== 'undefined') webDiagnostics = CompanionDiagnostics.created({ maxEvents: 100 });
    if (webDiagnostics) webDiagnostics.setEnabled(CompanionSettings.featureEnabled(settings_get().settings, 'diagnostics'));
    return webDiagnostics;
  }
  function diagnostics_read() {
    const d = getDiagnostics();
    return d ? { ok: true, ...d.state(), events: d.list(), saved: true } : { ok: false, events: [] };
  }
  function diagnostics_clear() {
    const d = getDiagnostics();
    if (d) d.clear();
    return diagnostics_read();
  }
  let lastRendererFault = null;
  function diagnostics_report() {
    const d = getDiagnostics();
    if (d && d.state().enabled && (lastRendererFault === null || Date.now() - lastRendererFault >= 1000)) {
      lastRendererFault = Date.now();
      d.record('error', { component: 'renderer' });
    }
    return { ok: true };
  }
  function runtime_status() {
    return { ok: true, staging: false, flags: CompanionSettings.featureStatus(settings_get().settings), recovery: null };
  }
  function settings_save(payload) {
    const r = CompanionSettings.validatePatch(payload);
    if (!r.ok) return { ok: false, error: 'invalid_settings', details: r.errors };
    for (const [key, value] of Object.entries(r.clean)) db.setSetting(key, value);
    if (webDiagnostics) getDiagnostics();
    return { ok: true, settings: CompanionSettings.normalizeSettings(db.allSettings()) };
  }

  // Hardware facts, web edition: the browser's coarse hints only, always
  // labelled approximate (deviceMemory is a rounded-down bucket, never an
  // exact reading). Same sanitized shape as the desktop hardware:report; no
  // recommendation is invented without an installed-models list.
  function hardware_report() {
    const raw = CompanionHardware.detectWebHardware();
    const settings = CompanionSettings.normalizeSettings(db.allSettings());
    const profile = CompanionHardware.resolveProfile(
      settings.hardware_profile,
      CompanionHardware.classifyWebHardware(raw)
    );
    return { ok: true, ...CompanionHardware.sanitizeHardware(raw), profile, recommendation: null };
  }

  // ---- today: the brief and done-marking (mirrors services.js) --------------

  function brief_today() {
    return CompanionServices.getBrief(db, todayIso());
  }

  function assignment_setDone(payload) {
    return CompanionServices.setDone(db, payload, localNowIso());
  }

  // ---- grades (mirrors gradebook.js) -----------------------------------------

  function grades_get() {
    return CompanionGradebook.getGrades(db);
  }

  function grades_setScore(payload) {
    return CompanionGradebook.setScore(db, payload, localNowIso());
  }

  function grades_setTarget(payload) {
    return CompanionGradebook.setTarget(db, payload);
  }

  // ---- activity patterns (mirrors personal.getPatterns/clearActivity) --------

  function patterns_get() {
    const p = CompanionPatterns.computePatterns(db.listEvents('assignment_done'));
    return {
      ok: true,
      learning: CompanionSettings.normalizeSettings(db.allSettings()).learn_from_activity,
      ...p,
      summary: CompanionPatterns.describePatterns(p),
    };
  }

  function activity_clear() {
    db.clearEvents();
    return { ok: true };
  }

  // ---- deadlines the user types in (mirrors personal.addDeadline) -------------

  function deadline_add(payload) {
    if (!payload || typeof payload.title !== 'string' || typeof payload.date !== 'string') return { ok: false, error: 'bad_request' };
    if (payload.isExam !== undefined && typeof payload.isExam !== 'boolean') return { ok: false, error: 'bad_request' };
    const title = CompanionSettings.cleanLine(payload.title, 120);
    if (!title) return { ok: false, error: 'empty_title' };
    if (!CompanionCore.validIsoDate(payload.date)) return { ok: false, error: 'invalid_date' };
    if (payload.date < todayIso()) return { ok: false, error: 'date_in_past' };
    const same = db.all(
      "SELECT id FROM assignments WHERE date_confidence = 'manual' AND due_date = ? AND lower(title) = lower(?)",
      [payload.date, title]
    );
    if (same.length) return { ok: false, error: 'duplicate' };
    const course = db.upsertCourse({ name: CompanionSkills.PERSONAL_COURSE });
    const id = db.addAssignment(course, {
      title, due_date: payload.date, category: payload.isExam ? 'Exam' : null, date_confidence: 'manual',
    });
    return { ok: true, id };
  }

  function deadline_remove(payload) {
    if (!payload || !Number.isInteger(payload.id)) return { ok: false, error: 'bad_request' };
    return db.removeManualAssignment(payload.id) ? { ok: true } : { ok: false, error: 'not_found' };
  }

  // ---- calendars (mirrors calendar.js; the .ics file comes from the browser) --

  function pickIcsFile() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.ics,text/calendar';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', () => {
        const files = Array.from(input.files || []);
        input.remove();
        resolve(files[0] || null);
      });
      // Same settle-on-cancel contract as pickFiles above.
      input.addEventListener('cancel', () => {
        input.remove();
        resolve(null);
      });
      input.click();
    });
  }

  // Course management, by hand: add a course you have no syllabus for,
  // rename or re-code one, or remove one you dropped. The removal deletes
  // the course's assignments, scores and grades with it, so the UI asks
  // before calling it. Same shared handlers as the desktop app.
  function assignment_setCategory(payload) { return CompanionServices.reclassifyAssignment(db, payload); }
  function course_add(payload) { return CompanionServices.addCourse(db, payload); }
  function course_rename(payload) { return CompanionServices.renameCourse(db, payload); }
  function course_remove(payload) { return CompanionServices.removeCourse(db, payload); }

  // Edit a deadline you added by hand: the same shared handler the desktop
  // app uses, so the phone build cannot drift from it.
  function deadline_edit(payload) {
    return CompanionServices.editDeadline(db, payload, todayIso());
  }

  async function calendar_import() {
    await readyPromise;
    const file = await pickIcsFile();
    if (!file) return { ok: false, canceled: true };
    const text = await file.text();
    return CompanionCalendar.importCalendar(db, { name: file.name, text }, localNowIso());
  }

  function calendar_upcoming(payload) {
    return CompanionCalendar.upcoming(db, payload, todayIso());
  }

  function calendar_remove(payload) {
    return CompanionCalendar.removeCalendar(db, payload);
  }

  // ---- the setup check, web edition -------------------------------------------
  // Same shape the About view renders (ready + items), with the desktop-only
  // features listed as one optional item instead of fake facts.

  async function health_check() {
    await readyPromise;
    const status = await ai.status();
    if (status.phone) {
      const items = [
        {id:'phone', label:'On-device chat', status:status.modelLoaded ? 'ok' : 'needed',
          detail:status.modelLoaded ? 'Ready offline.' : 'Open Phone AI to install the model.'},
        {id:'storage',label:'Local storage',status:'ok',detail:'Your tasks and conversations stay on this phone.'}
      ];
      return {ok:true,ready:status.modelLoaded,items};
    }
    const items = [];
    items.push(status.ollama
      ? { id: 'ollama', label: 'Ollama', status: 'ok', detail: 'Running.', fix: null }
      : { id: 'ollama', label: 'Ollama', status: 'needed', detail: 'Not detected, so there is no local model to answer with.', fix: { text: 'Install Ollama from ollama.com and open it. It runs in the background.' } });
    if (!status.ollama) {
      items.push({ id: 'model', label: `Model ${status.model}`, status: 'needed', detail: 'Waiting for Ollama.', fix: null });
    } else if (status.modelLoaded) {
      items.push({ id: 'model', label: `Model ${status.model}`, status: 'ok', detail: 'Installed.', fix: null });
    } else {
      items.push({ id: 'model', label: `Model ${status.model}`, status: 'needed', detail: 'Ollama is running but this model is not downloaded yet.', fix: { text: 'Download it once (a few GB):', command: `ollama pull ${status.model}` } });
    }
    items.push({
      id: 'storage',
      label: 'Local storage',
      status: 'ok',
      detail: 'Your database lives in this browser (IndexedDB); nothing leaves this device.',
      fix: null,
    });
    items.push({
      id: 'desktop',
      label: 'Overlay, voice and screen questions',
      status: 'optional',
      detail: 'Desktop-app features; the web build answers with a hint instead.',
      fix: null,
    });
    return { ok: true, ready: items.every((i) => i.status !== 'needed'), items };
  }

  async function init() {
    db = await CompanionDb.open({ storage: idbStorage('sqlite') });
    // No cloud key on the web build: there is no secure platform vault
    // behind localStorage, so the key path stays desktop-only rather than
    // falling back to insecure storage. The cloud fallback is therefore off.
    ai = window.Phone?.ai || CompanionAi.createAi({});
    readyResolve();
  }

  const bridgeApi = {
    bridgeMode: 'web',
    state_get, syllabus_import, ai_ask, ai_cancel, ai_models,
    chat_new, chat_list, chat_messages, chat_rename, chat_delete,
    // Optional cloud key setup needs an OS credential vault. The web build
    // has none, so status reports unsupported and every change is refused;
    // nothing is stored and no network call is made.
    cloud_status: () => ({ ok: true, supported: false }),
    cloud_setKey: () => ({ ok: false, error: 'unsupported' }),
    cloud_testKey: () => ({ ok: false, error: 'unsupported' }),
    cloud_removeKey: () => ({ ok: true, supported: false, configured: false }),
    brief_today, assignment_setDone,
    settings_get, settings_save, hardware_report, provider_status,
    grades_get, grades_setScore, grades_setTarget,
    patterns_get, activity_clear,
    deadline_add, deadline_remove, deadline_edit,
    assignment_setCategory,
    course_add, course_rename, course_remove,
    calendar_import, calendar_upcoming, calendar_remove,
    health_check, runtime_status, diagnostics_read, diagnostics_clear, diagnostics_report,
    onboarding_get: desktopOnly, onboarding_answer: desktopOnly, onboarding_complete: desktopOnly,
    memory_list: window.Phone ? () => ({
      ok:true, sections:['Facts','Preferences','Goals','Constraints'], items:webLtm.list(), proposals:[],
    }) : desktopOnly,
    memory_add: window.Phone ? data => webLtm.add({text:data?.text,section:data?.section}) : desktopOnly,
    memory_forget: window.Phone ? data => {
      const item = webLtm.list().find(row => row.section===data?.section && row.text===data?.text);
      return item ? webLtm.remove(item.id) : {ok:false,error:'not_found'};
    } : desktopOnly,
    memory_suggest: desktopOnly, memory_decide: desktopOnly,
    ollama_detect,
    ollama_setupPlan: desktopOnly, ollama_openInstall: desktopOnly,
    ollama_diskCheck: desktopOnly, ollama_pullStart: desktopOnly, ollama_pullCancel: desktopOnly,
    app_docs: desktopOnly,
    // The desktop preload resolves this API as a Promise, and about.js reads
    // it with .then; answer the same contract with a resolved disabled
    // status so the About view opens without a page error in the browser.
    overlay_status: () => Promise.resolve(desktopOnly()), overlay_show: desktopOnly, overlay_hide: desktopOnly,
    overlay_setHotkey: desktopOnly, overlay_ask: desktopOnly,
    voice_status: desktopOnly, voice_transcribe: desktopOnly,
    screen_status: desktopOnly, screen_windows: desktopOnly, screen_ask: desktopOnly,
    // Main may push overlay events to the desktop window; the web build has no
    // push channel, so listening is a no-op that returns its own unlistener.
    on: window.Phone?.ai.on || (() => () => {}),
  };
  // Boot gate: a cached page can reload faster than init() opens the saved
  // database (the reload first reads the stored bytes out of IndexedDB), and
  // any call that touches the database in that window runs against a null db
  // and breaks the boot (renderer/app.js fires state_get, brief_today and
  // calendar_upcoming together in one refresh). state_get already awaited
  // readyPromise internally; the wrapper makes that guarantee uniform for
  // every entry point. `on` stays unwrapped: it only registers a push
  // listener and touches no data.
  window.companiondesk = Object.fromEntries(
    Object.entries(bridgeApi).map(([key, value]) => [
      key,
      typeof value === 'function' && key !== 'on'
        ? (...args) => Promise.resolve(readyPromise).then(() => value(...args))
        : value,
    ])
  );
  init().catch((err) => readyReject(err));
})();
