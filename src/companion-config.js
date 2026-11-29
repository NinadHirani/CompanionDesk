'use strict';

// Lane 68ag (29 Nov 2026): the companion settings/configuration architecture.
//
// Encodes Ninad's 29 Nov companion product spec (docs/COMPANION_REQUIREMENTS.md)
// as one pure, validated configuration module. Every decision the spec marked
// final is baked in as a default or a validation rule:
//   - identity.name defaults to null: no forced name, user-defined in Settings,
//     changeable anytime.
//   - appearance starts at the minimal floating orb and is extensible to
//     themes/mascots.
//   - visibility: floating companion, hotkey summon/dismiss, system tray.
//   - startup is configurable (off by default).
//   - voice: text must ALWAYS remain available; voice is optional and off.
//   - wake word is hard-gated: enabled:false is the only shipped default; the
//     engine (src/wake-word-engine.js) independently refuses to run without a
//     verified compliant model, so a config flag alone can never wake it.
//   - proactivity defaults to low frequency with quiet hours and DND controls,
//     category-level controls, and explain-why required.
//   - device awareness is on (permitted capabilities only); app, screen and
//     activity awareness are optional and OFF by default, with exclusions.
//   - memory: the spec's seven segments, user-controlled pause, retention.
//   - privacy: audit trail, visible indicators, least privilege.
//   - emergency: stop and pause-all switches.
//
// Unknown keys and bad values are REFUSED, never silently dropped or coerced:
// a mis-typed setting must fail loudly at load, not drift at runtime.
// Pure: no fs, no network, no timers, no Electron.

const MEMORY_SEGMENTS = Object.freeze([
  'profile', 'episodic', 'project', 'task', 'knowledge', 'device', 'decision',
]);

const PROACTIVITY_CATEGORIES = Object.freeze([
  'task_reminders', 'deadlines', 'daily_briefing', 'completions', 'failures',
  'suggestions', 'blockers', 'commitments', 'prioritization', 'nudges',
]);

const FREQUENCIES = Object.freeze(['silent', 'low', 'normal', 'high']);

const APPEARANCE_THEMES = Object.freeze(['orb-minimal']);

const DEFAULT_QUIET_HOURS = Object.freeze({ start: '22:00', end: '09:00' });

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isHhmm(v) {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

function defaults() {
  return {
    identity: { name: null },
    appearance: {
      theme: 'orb-minimal',
      opacity: 0.9,
      alwaysOnTop: true,
      resizable: true,
      movable: true,
      compact: false,
    },
    visibility: {
      floating: true,
      hotkeySummon: null,        // owner-configurable accelerator string
      tray: true,
      persistPosition: true,
      keyboardAccessible: true,
    },
    startup: { launchAtStartup: false },
    voice: {
      textAlwaysAvailable: true,
      voiceEnabled: false,
      stt: false,
      tts: false,
      pushToTalk: false,
      speed: 1.0,
      wakeWord: { enabled: false },
    },
    proactivity: {
      enabled: true,
      frequency: 'low',
      quietHours: { start: DEFAULT_QUIET_HOURS.start, end: DEFAULT_QUIET_HOURS.end },
      dnd: false,
      categories: PROACTIVITY_CATEGORIES.reduce((acc, c) => { acc[c] = true; return acc; }, {}),
      explainWhy: true,
    },
    memory: {
      enabled: true,
      paused: false,
      segments: MEMORY_SEGMENTS.slice(),
      retentionDays: null,       // null = no expiration policy until owner sets one
      assumptionStorage: 'flagged', // assumptions are stored flagged, never as confirmed
    },
    awareness: {
      device: true,
      hardwareModelSelection: true,
      resources: false,
      app: false,
      screen: false,
      activity: false,
      cloudFallback: false,      // cloud model fallback only when the owner configures it
      exclusions: [],
    },
    privacy: {
      auditTrail: true,
      visibleIndicators: true,
      leastPrivilege: true,
      exportDelete: true,
    },
    emergency: { stop: false, pauseAll: false },
  };
}

// Validates one leaf against the default it replaces. `null` is accepted for
// any nullable default (name, hotkey, retentionDays); booleans stay booleans,
// numbers stay numbers in range, enums stay in their set.
function validateLeaf(path, value, dflt, errors) {
  if (dflt === null) {
    // Nullable leaf: null is always allowed; the typed value must fit its use.
    if (value === null) return;
    if (path === 'memory.retentionDays') {
      if (!Number.isInteger(value) || value < 1) errors.push(`${path}: retentionDays must be a positive integer or null`);
      return;
    }
    if (typeof value !== 'string') errors.push(`${path}: expected string or null`);
    return;
  }
  if (value === null && (dflt === null)) return;
  if (typeof dflt === 'boolean') {
    if (typeof value !== 'boolean') errors.push(`${path}: expected boolean`);
    return;
  }
  if (typeof dflt === 'number') {
    if (typeof value !== 'number' || Number.isNaN(value)) { errors.push(`${path}: expected number`); return; }
    if (path === 'appearance.opacity' && (value < 0.1 || value > 1)) errors.push(`${path}: opacity must be within 0.1..1`);
    if (path === 'voice.speed' && (value < 0.5 || value > 2)) errors.push(`${path}: speed must be within 0.5..2`);
    if (path === 'memory.retentionDays' && value !== null && (!Number.isInteger(value) || value < 1)) {
      errors.push(`${path}: retentionDays must be a positive integer or null`);
    }
    return;
  }
  if (typeof dflt === 'string') {
    if (typeof value !== 'string') { errors.push(`${path}: expected string`); return; }
    if (path === 'appearance.theme' && APPEARANCE_THEMES.indexOf(value) === -1) {
      errors.push(`${path}: unknown theme (known: ${APPEARANCE_THEMES.join(', ')})`);
    }
    return;
  }
  errors.push(`${path}: unsupported default shape`);
}

function validate(raw, dflts, errors, prefix) {
  for (const key of Object.keys(raw)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!Object.prototype.hasOwnProperty.call(dflts, key)) {
      errors.push(`${path}: unknown settings key (refused, not dropped)`);
      continue;
    }
    const dflt = dflts[key];
    const value = raw[key];
    // Whole-value rules come first: these paths are validated as a unit and
    // must not fall through into per-leaf recursion.
    if (path === 'proactivity.quietHours') {
      if (!isPlainObject(value) || !isHhmm(value.start) || !isHhmm(value.end)) {
        errors.push(`${path}: quiet hours need HH:MM start and end`);
      }
      continue;
    }
    if (path === 'proactivity.categories') {
      if (!isPlainObject(value)) { errors.push(`${path}: expected an object of category booleans`); continue; }
      for (const cat of Object.keys(value)) {
        if (PROACTIVITY_CATEGORIES.indexOf(cat) === -1) {
          errors.push(`${path}: unknown category ${cat}`);
        } else if (typeof value[cat] !== 'boolean') {
          errors.push(`${path}.${cat}: expected boolean`);
        }
      }
      continue;
    }
    if (isPlainObject(dflt) && isPlainObject(value)) {
      validate(value, dflt, errors, path);
      continue;
    }
    if (isPlainObject(dflt) && !isPlainObject(value)) {
      errors.push(`${path}: expected an object`);
      continue;
    }
    if (path === 'proactivity.frequency' && FREQUENCIES.indexOf(value) === -1) {
      errors.push(`${path}: frequency must be one of ${FREQUENCIES.join(', ')}`);
      continue;
    }
    if (path === 'memory.segments') {
      if (!Array.isArray(value) || value.some((s) => MEMORY_SEGMENTS.indexOf(s) === -1)) {
        errors.push(`${path}: segments must be a subset of ${MEMORY_SEGMENTS.join(', ')}`);
      }
      continue;
    }
    if (path === 'awareness.exclusions') {
      if (!Array.isArray(value) || value.some((s) => typeof s !== 'string')) {
        errors.push(`${path}: exclusions must be an array of strings`);
      }
      continue;
    }
    validateLeaf(path, value, dflt, errors);
  }
}

function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const key of Object.keys(over)) {
    const b = base[key];
    const v = over[key];
    if (isPlainObject(b) && isPlainObject(v)) out[key] = deepMerge(b, v);
    else if (Array.isArray(b) && Array.isArray(v)) out[key] = v.slice();
    else out[key] = v;
  }
  return out;
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// createCompanionConfig(overrides?) -> frozen, validated config.
// Throws on the first pass's worth of errors with .code 'invalid_config' and
// .errors listing every problem, so a bad settings file fails once, loudly.
function createCompanionConfig(overrides) {
  const dflts = defaults();
  if (overrides === undefined || overrides === null) return deepFreeze(dflts);
  if (!isPlainObject(overrides)) {
    const err = new Error('invalid_config: overrides must be an object');
    err.code = 'invalid_config';
    throw err;
  }
  const errors = [];
  validate(overrides, dflts, errors, '');
  if (errors.length) {
    const err = new Error(`invalid_config: ${errors.length} problem(s): ${errors.join('; ')}`);
    err.code = 'invalid_config';
    err.errors = errors;
    throw err;
  }
  return deepFreeze(deepMerge(dflts, overrides));
}

module.exports = {
  createCompanionConfig,
  DEFAULT_QUIET_HOURS,
  PROACTIVITY_CATEGORIES,
  MEMORY_SEGMENTS,
  FREQUENCIES,
  APPEARANCE_THEMES,
};
