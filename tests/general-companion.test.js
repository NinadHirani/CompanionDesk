'use strict';

// Verifies CompanionDesk behaves as a general-purpose, local-first personal AI
// companion with no student-specific assumptions on fresh installs, optional
// user-defined profile context, privacy guardrails, backward compatibility with
// legacy SQLite databases, and clean UI wording across desktop and web/Android.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LocalDb = require('../src/db');
const P = require('../src/personal');
const { DEFAULTS, normalizeSettings, validatePatch, companionGreeting } = require('../src/settings');
const { rules, renderContextPack, profileLines, buildPersona } = require('../src/persona');
const { buildProposalPrompt } = require('../src/proposals');
const { QUESTIONS } = require('../src/onboarding');
const { SCREEN_NOTE } = require('../src/screen');

const ROOT = path.join(__dirname, '..');
const meFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'companiondesk-gen-')), 'me.md');

test('fresh install: default AI personality, greeting, proposals, screen note and onboarding have no student assumptions', () => {
  const sys = rules('CompanionDesk');
  assert.match(sys, /personal AI companion/);
  assert.match(sys, /general questions/);
  assert.match(sys, /programming/);
  assert.match(sys, /everyday tasks/);
  assert.ok(!/\b(student|study assistant|academic|semester|syllabus|course|exam|homework|grade weight)\b/i.test(sys), sys);

  const greet = companionGreeting(DEFAULTS);
  assert.ok(!/\b(student|study|course|courses|syllabus|exam|grade)\b/i.test(greet), greet);

  const namedGreet = companionGreeting({ ...DEFAULTS, user_name: 'Maya', assistant_name: 'Atlas' });
  assert.match(namedGreet, /Hi Maya, Atlas here/);
  assert.ok(!/\b(student|course|courses|syllabus|exam|grade)\b/i.test(namedGreet), namedGreet);

  const prop = buildProposalPrompt('I am a freelance architect working from home in Lisbon');
  assert.ok(!/\bstudent\b/i.test(prop.system + prop.prompt), prop.system + '\n' + prop.prompt);
  assert.match(prop.prompt, /^User message:/);

  assert.ok(!/\bstudent\b/i.test(SCREEN_NOTE), SCREEN_NOTE);
  assert.match(SCREEN_NOTE, /user's screen/);

  for (const q of QUESTIONS) {
    assert.ok(!/\b(outside class|hackathon|grade|exam|syllabus|semester)\b/i.test(q.prompt), `${q.id}: ${q.prompt}`);
  }
});

test('general personality stays consistent across diverse user personas without forcing categories', () => {
  const pack = renderContextPack({ today: '2026-12-20', due: [] });
  assert.ok(!pack.includes('Courses:'));

  const profiles = [
    { user_name: 'Priya', user_occupation: 'Software engineer', user_role: 'Backend lead', user_skills: 'Go, PostgreSQL' },
    { user_name: 'Sam', user_occupation: 'Bakery owner', user_goals: 'Open a second shop in spring' },
    { user_name: 'Lena', user_occupation: 'Freelance writer', user_interests: 'climate science, cooking' },
    { user_name: 'Omar', user_occupation: 'Homemaker', user_preferences: 'Quick checklists and meal plans' },
  ];

  for (const prof of profiles) {
    const p = buildPersona({
      settings: { ...DEFAULTS, ...prof },
      contextPack: pack,
      question: 'Help me organize my week',
    });
    assert.match(p.system, /personal AI companion/);
    assert.match(p.prompt, /About the user:/);
    assert.ok(!/About the student|study assistant|Courses:/i.test(p.system + p.prompt));
    assert.match(p.prompt, new RegExp(prof.user_name));
    assert.match(p.prompt, new RegExp(prof.user_occupation));
    // Minimized cloud prompt excludes personal profile fields by default.
    assert.ok(p.cloud, 'cloud prompt is minimized by default');
    assert.ok(!p.cloud.prompt.includes(prof.user_name), 'cloud omits name');
    assert.ok(!p.cloud.prompt.includes(prof.user_occupation), 'cloud omits occupation');
  }
});

test('optional profile fields: all blank by default, validated, capped, and privacy-scoped', () => {
  const keys = ['user_occupation', 'user_role', 'user_interests', 'user_goals', 'user_skills', 'user_preferences'];
  for (const k of keys) {
    assert.equal(DEFAULTS[k], '', `${k} defaults to empty string`);
    assert.equal(validatePatch({ [k]: '' }).ok, true, `${k} accepts blank`);
    assert.equal(validatePatch({ [k]: 42 }).ok, false, `${k} rejects non-string`);
  }

  const patch = validatePatch({
    user_occupation: '  Researcher  ',
    user_role: 'Principal investigator',
    user_interests: 'Renewable energy, hiking',
    user_goals: 'Publish annual report',
    user_skills: 'Python, statistics',
    user_preferences: 'Concise bullet points',
  });
  assert.equal(patch.ok, true);
  const normalized = normalizeSettings(patch.clean);
  const lines = profileLines(normalized);
  assert.deepEqual(lines, [
    '- Occupation: Researcher',
    '- Role: Principal investigator',
    '- Interests: Renewable energy, hiking',
    '- Goals: Publish annual report',
    '- Skills: Python, statistics',
    '- Preferences: Concise bullet points',
  ]);

  // Length capping prevents oversized prompts.
  const long = validatePatch({ user_occupation: 'a'.repeat(300), user_interests: 'b'.repeat(500) });
  assert.equal(long.clean.user_occupation.length, 80);
  assert.equal(long.clean.user_interests.length, 160);

  // Vision/screen asks exclude profile details by default.
  const pack = renderContextPack({ today: '2026-12-20', due: [] });
  const visionPersona = buildPersona({ settings: normalized, contextPack: pack, task: 'vision', question: 'Describe this window' });
  assert.ok(!visionPersona.prompt.includes('Researcher'));
  assert.ok(!visionPersona.prompt.includes('Renewable energy'));

  // cloud_personal: true allows full personal prompt to cloud.
  const full = buildPersona({ settings: { ...normalized, cloud_personal: true }, contextPack: pack, question: 'Hi' });
  assert.equal(full.cloud, null);
  assert.match(full.prompt, /Occupation: Researcher/);
});

test('backward compatibility: legacy settings and existing course/assignment data load intact', async () => {
  const db = await LocalDb.open();
  // Simulate an older DB row set with no new profile keys.
  db.setSetting('user_name', 'Jordan');
  db.setSetting('assistant_name', 'Desk');
  db.setSetting('tone', 'warm');
  const c = db.upsertCourse({ name: 'Biology 101', code: 'BIO101' });
  db.addAssignment(c, { title: 'Lab report', due_date: '2026-12-22', category: 'Labs' });
  db.setGradeWeights(c, [{ category: 'Labs', weight_pct: 100 }]);

  const bytes = db.db.export();
  const reopened = await LocalDb.open({ storage: { load: async () => bytes, save: () => {} } });
  const settings = P.getSettings(reopened);
  assert.equal(settings.user_name, 'Jordan');
  assert.equal(settings.assistant_name, 'Desk');
  assert.equal(settings.tone, 'warm');
  assert.equal(settings.user_occupation, '');
  assert.equal(settings.user_interests, '');
  assert.equal(settings.student_module, 'auto');
  assert.equal(reopened.listCourses().length, 1);
  assert.equal(reopened.listAssignments(c).length, 1);

  // Cloud disclosure mentions schedule without hardcoding courses on fresh DB.
  const fresh = await LocalDb.open();
  let seen = null;
  const ai = { completeRouted: async (a) => { seen = a; return { needsCloudConsent: true, localError: 'offline', cloud: {} }; } };
  await P.ask({ db: fresh, ai, meFile: meFile() }, { prompt: 'Plan dinner tonight' }, '2026-12-20');
  assert.ok(!seen.cloudDisclosure.receives.join(' ').includes('course'), 'fresh install disclosure omits course wording');
});

test('desktop, web HTML, overlay, and package metadata present CompanionDesk as general-purpose', () => {
  for (const rel of ['renderer/index.html', 'web/index.html']) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(html, /id="import-btn"[^>]*hidden/, `${rel}: Import syllabus starts hidden on fresh installs`);
    assert.match(html, /id="s-occupation"/, `${rel}: optional occupation profile input exists`);
    assert.match(html, /id="s-role"/, `${rel}: optional role profile input exists`);
    assert.match(html, /id="s-interests"/, `${rel}: optional interests profile input exists`);
    assert.match(html, /id="s-goals"/, `${rel}: optional goals profile input exists`);
    assert.match(html, /id="s-skills"/, `${rel}: optional skills profile input exists`);
    assert.match(html, /id="s-preferences"/, `${rel}: optional preferences profile input exists`);
    assert.ok(!/For anything not on a syllabus/i.test(html), `${rel}: no syllabus assumption in Add deadline hint`);
    assert.ok(!/What is due this week\? How should I plan Thursday\?/i.test(html), `${rel}: general Ask placeholder`);
    assert.ok(!/>Student tools</i.test(html), `${rel}: renamed student tools label`);
  }

  const overlayHtml = fs.readFileSync(path.join(ROOT, 'renderer/overlay.html'), 'utf8');
  assert.match(overlayHtml, /placeholder="Ask anything\.\.\."/);

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(!/\bstudent\b/i.test(pkg.description), pkg.description);
  assert.notEqual(pkg.build.linux.category, 'Education');
});

test('web bridge keeps general-purpose voice, ignores Personal deadlines for student mode, and injects profile context', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/web/bridge.js'), 'utf8');
  assert.match(src, /personal AI companion/);
  assert.match(src, /buildUserProfileBlock/);
  assert.match(src, /isStudentSkillActive/);
  assert.ok(!/db\.listCourses\(\)\.length/.test(src), 'web bridge uses skill check instead of raw course count');
});
