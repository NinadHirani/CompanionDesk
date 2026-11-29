'use strict';

// Section 7 (design-system unification): renderer/styles.css must be
// fully token-driven. Three invariants, all checkable statically:
//   1. Every hex colour literal sits on a token-declaration line (a
//      "--name: value" line inside a :root block). No hardcoded colour
//      may appear in a rule, including as a var() fallback.
//   2. The light and dark :root blocks define exactly the same token
//      names, so a theme can never silently miss a token.
//   3. Every var(--name) reference resolves to a token that is defined.
// A failure here is the whole stylesheet drifting back to hardcodes.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles.css'), 'utf8');

// Split the file into its :root blocks in order: first is the light
// theme, the one inside the dark media query is the dark theme.
function rootBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  let current = null;
  let depth = 0;
  for (const line of lines) {
    if (current === null) {
      const start = line.indexOf(':root');
      if (start !== -1) {
        current = { lines: [], depth: 0, seenBrace: false };
        const after = line.slice(start);
        if (after.includes('{')) { current.seenBrace = true; current.depth = 1; }
      }
      continue;
    }
    for (const ch of line) {
      if (ch === '{') { current.depth += 1; current.seenBrace = true; }
      else if (ch === '}') current.depth -= 1;
    }
    current.lines.push(line);
    if (current.seenBrace && current.depth <= 0) {
      blocks.push(current.lines.join('\n'));
      current = null;
    }
  }
  return blocks;
}

function tokenNames(block) {
  const names = new Set();
  for (const line of block.split('\n')) {
    const m = line.match(/^\s*(--[a-z][a-z0-9-]*)\s*:/);
    if (m) names.add(m[1]);
  }
  return names;
}

const blocks = rootBlocks(css);
assert.strictEqual(blocks.length, 2, 'styles.css defines exactly two :root blocks (light and dark)');
const light = tokenNames(blocks[0]);
const dark = tokenNames(blocks[1]);

test('every hex colour literal lives on a token declaration line', () => {
  const offenders = [];
  for (const line of css.split('\n')) {
    if (!/#[0-9a-fA-F]{3,8}\b/.test(line)) continue;
    if (!/^\s*--[a-z][a-z0-9-]*\s*:/.test(line)) offenders.push(line.trim());
  }
  assert.deepStrictEqual(offenders, [], `hardcoded colours outside the token blocks: ${JSON.stringify(offenders)}`);
});

test('light and dark token sets are identical', () => {
  const onlyLight = [...light].filter((n) => !dark.has(n));
  const onlyDark = [...dark].filter((n) => !light.has(n));
  assert.deepStrictEqual(onlyLight, [], 'tokens defined only in the light block');
  assert.deepStrictEqual(onlyDark, [], 'tokens defined only in the dark block');
});

test('every var() reference resolves to a defined token', () => {
  const undefinedRefs = new Set();
  for (const m of css.matchAll(/var\(\s*(--[a-z][a-z0-9-]*)/g)) {
    if (!light.has(m[1]) && !dark.has(m[1])) undefinedRefs.add(m[1]);
  }
  assert.deepStrictEqual([...undefinedRefs], [], 'var() references to tokens that are never defined');
});
