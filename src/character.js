'use strict';

// Lane 68bd (3 Dec 2026): the companion character core.
//
// Ninad's 3 Dec request: a CompanionDesk character that can move, whose
// current activity stays visible while it works, and whose setup saves as a
// skill so it can be brought back later by name. This is the pure core:
//   - A character definition is validated data: name, body shape, palette,
//     size, movement style, a one-line personality, and whether the current
//     activity is displayed. Unknown keys and bad values are REFUSED, never
//     silently dropped or coerced (the same rule src/companion-config.js
//     encodes for settings).
//   - The companion's eight UI states (src/companion-state.js) map to a
//     deterministic animation contract; the renderer owns pixels, this owns
//     the contract, and the map must cover every state the machine can hold.
//   - Persistence goes through the injected db's settings (getSetting /
//     setSetting) under the key 'companion_character'. Nothing is stored
//     without an explicit save; loading before any save returns null. A
//     corrupted or stale stored definition fails CLOSED to null (the boot
//     reads no character rather than crashing); nothing is auto-repaired.
//   - characterSkill(def) builds the skill-shaped object from
//     docs/SKILLS.md: declarative prompt/context lines only. A skill never
//     changes storage, network, permission, or billing behavior and cannot
//     execute code. The saved character IS the skill: the definition is
//     plain data, loadable again under the same key.
//
// Pure: no fs, no network, no timers, no Electron.

const STORAGE_KEY = 'companion_character';

// The companion's eight UI states, declared here (not imported) so this
// module stays require-free and safe to wrap for the web bundle; the
// contract-sync test asserts this list equals companion-state.js's STATES.
const COMPANION_STATES = Object.freeze([
  'idle', 'listening', 'thinking', 'speaking', 'working', 'paused',
  'awaiting_approval', 'error',
]);

const BODIES = Object.freeze(['blob', 'robot', 'sprite', 'orb']);
const SIZES = Object.freeze(['small', 'medium', 'large']);
const ANIMATIONS = Object.freeze(['gentle', 'bouncy', 'calm']);

// Every companion state gets exactly one animation contract. A state the
// renderer cannot animate is a bug caught here, at module load.
const STATE_ANIMATIONS = Object.freeze({
  idle: 'breathe',
  listening: 'listen',
  thinking: 'orbit',
  speaking: 'talk',
  working: 'work',
  paused: 'dim',
  awaiting_approval: 'attention',
  error: 'shake',
});
for (const s of COMPANION_STATES) {
  if (!Object.prototype.hasOwnProperty.call(STATE_ANIMATIONS, s)) {
    throw new Error(`character: no animation contract for companion state ${s}`);
  }
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function charError(errors) {
  const err = new Error(`invalid_character: ${errors.length} problem(s): ${errors.join('; ')}`);
  err.code = 'invalid_character';
  err.errors = errors;
  return err;
}

function normalizeHex(v) {
  return typeof v === 'string' ? v.toLowerCase() : v;
}

// validateCharacter(raw) -> a frozen, normalized definition. Throws
// invalid_character listing every problem, so a bad definition fails once,
// loudly, before anything is stored or rendered.
function validateCharacter(raw) {
  const errors = [];
  if (!isPlainObject(raw)) throw charError(['expected an object']);

  const def = {};
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    errors.push('name: a non-empty string is required');
  } else {
    const name = raw.name.trim();
    if (name.length > 40) errors.push('name: at most 40 characters');
    else def.name = name;
  }

  if (BODIES.indexOf(raw.body) === -1) errors.push(`body: must be one of ${BODIES.join(', ')}`);
  else def.body = raw.body;

  if (!isPlainObject(raw.palette)) errors.push('palette: expected an object with primary and accent');
  else {
    const pal = {};
    for (const k of ['primary', 'accent']) {
      const v = raw.palette[k];
      if (typeof v !== 'string' || !HEX.test(v)) errors.push(`palette.${k}: must be a #rrggbb hex color`);
      else pal[k] = normalizeHex(v);
    }
    if (Object.keys(pal).length === 2) def.palette = pal;
  }

  if (SIZES.indexOf(raw.size) === -1) errors.push(`size: must be one of ${SIZES.join(', ')}`);
  else def.size = raw.size;

  if (ANIMATIONS.indexOf(raw.animation) === -1) errors.push(`animation: must be one of ${ANIMATIONS.join(', ')}`);
  else def.animation = raw.animation;

  if (raw.personality === undefined || raw.personality === null) def.personality = '';
  else if (typeof raw.personality !== 'string') errors.push('personality: expected a string or null');
  else {
    const p = raw.personality.trim();
    if (p.length > 160) errors.push('personality: at most 160 characters');
    else def.personality = p;
  }

  if (typeof raw.showActivity !== 'boolean') errors.push('showActivity: expected a boolean');
  else def.showActivity = raw.showActivity;

  for (const key of Object.keys(raw)) {
    if (['name', 'body', 'palette', 'size', 'animation', 'personality', 'showActivity'].indexOf(key) === -1) {
      errors.push(`${key}: unknown character key (refused, not dropped)`);
    }
  }

  if (errors.length) throw charError(errors);
  return deepFreeze(def);
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// Three built-in characters to pick from. Every preset validates by
// construction; a change that breaks that breaks the module's own test.
const PRESETS = Object.freeze({
  pip: validateCharacter({
    name: 'Pip',
    body: 'blob',
    palette: { primary: '#2dd4bf', accent: '#0f766e' },
    size: 'medium',
    animation: 'bouncy',
    personality: 'Cheerful and quick, celebrates small wins.',
    showActivity: true,
  }),
  bolt: validateCharacter({
    name: 'Bolt',
    body: 'robot',
    palette: { primary: '#f59e0b', accent: '#78350f' },
    size: 'medium',
    animation: 'gentle',
    personality: 'Precise and steady, always explains what it is doing.',
    showActivity: true,
  }),
  nova: validateCharacter({
    name: 'Nova',
    body: 'sprite',
    palette: { primary: '#a78bfa', accent: '#4c1d95' },
    size: 'small',
    animation: 'calm',
    personality: 'Quiet and focused, prefers deep work.',
    showActivity: true,
  }),
});

// Persistence through the injected db's settings. The store is plain
// JSON under one key; the db owns where settings live (SQLite on desktop,
// IndexedDB on web) exactly as the shell's appearance persistence does.
function saveCharacter(db, raw) {
  if (!db || typeof db.setSetting !== 'function') {
    throw charError(['saveCharacter: a db with setSetting is required']);
  }
  const def = validateCharacter(raw);
  db.setSetting(STORAGE_KEY, JSON.stringify(def));
  return def;
}

function loadCharacter(db) {
  if (!db || typeof db.getSetting !== 'function') return null;
  let raw = '';
  try {
    raw = db.getSetting(STORAGE_KEY, '');
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'string') return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null; // corrupted store fails closed to no character
  }
  try {
    return validateCharacter(parsed);
  } catch {
    return null; // stale or malformed definition fails closed
  }
}

// The skill-shaped object (docs/SKILLS.md): declarative lines only. The
// character persona reaches the LOCAL system prompt; it never reaches the
// minimized cloud prompt (persona.js owns that boundary and keeps the
// cloud minimal).
function characterSkill(def) {
  const d = validateCharacter(def);
  const lines = [
    `You appear on screen as a visible character named ${d.name} (body: ${d.body}).`,
    d.personality ? `Your visible personality: ${d.personality}` : null,
    'Your on-screen body always reflects what you are doing: the renderer animates one state at a time from the companion state machine.',
    d.showActivity
      ? 'Your current activity label is always visible while you work; keep spoken or written status lines short so the label stays the summary.'
      : null,
    'Never claim to move or appear somewhere the renderer does not show.',
  ].filter(Boolean);
  return deepFreeze({
    id: 'character',
    name: `Character: ${d.name}`,
    description: `The on-screen character ${d.name}: visible body, movement and activity display.`,
    systemPrompt: lines,
    enabled: () => true,
    context: () => [d.showActivity ? `character activity display: on` : 'character activity display: off'],
  });
}

// The prompt lines the local system prompt gets when a character is active
// (the cloud prompt stays minimal and never receives them).
function characterLines(def) {
  return characterSkill(def).systemPrompt.join(' ');
}

module.exports = {
  characterLines,
  COMPANION_STATES,
  STORAGE_KEY,
  BODIES,
  SIZES,
  ANIMATIONS,
  STATE_ANIMATIONS,
  PRESETS,
  validateCharacter,
  saveCharacter,
  loadCharacter,
  characterSkill,
};
