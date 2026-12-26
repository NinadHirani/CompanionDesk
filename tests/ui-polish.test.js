'use strict';

// Palette regression: all normal text pairs meet 4.5:1, control outlines
// and focus indicators meet 3:1 against the surfaces they sit on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'renderer/styles.css'), 'utf8');
const themes = [...css.matchAll(/:root\s*\{([^}]+)\}/g)].map(([, body]) =>
  Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map(([, key, value]) => [key, value])));
const luminance = (hex) => hex.slice(1).match(/../g).map(s => parseInt(s, 16) / 255)
  .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
  .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}

test('both themes meet contrast targets for text, controls and semantic status colors', () => {
  assert.equal(themes.length, 2);
  const surfaces = ['bg', 'surface', 'surface-muted', 'blush', 'blue-soft', 'warn-bg'];
  for (const theme of themes) {
    const check = (foreground, background, threshold) => {
      assert.ok(theme[foreground] && theme[background], 'missing palette token');
      const ratio = contrast(theme[foreground], theme[background]);
      assert.ok(ratio >= threshold, foreground + ' on ' + background + ': ' + ratio.toFixed(2));
    };
    for (const bg of surfaces) {
      for (const fg of ['ink', 'muted', 'muted-soft', 'bad']) check(fg, bg, 4.5);
      for (const fg of ['focus', 'control-line']) check(fg, bg, 3);
    }
    check('accent-ink', 'accent', 4.5);
    check('accent-ink', 'accent-hover', 4.5);
    check('bad-ink', 'bad', 4.5);
  }
});

test('all three shells preserve zoom and initialize current navigation', () => {
  for (const file of ['renderer/index.html', 'web/index.html', 'renderer/overlay.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
    assert.doesNotMatch(html, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i);
    if (!file.endsWith('overlay.html')) assert.match(html, /data-view="today" class="active" aria-current="true"/);
  }
});

test('character activity text uses a theme token, not the user-customizable avatar color', () => {
  const character = fs.readFileSync(path.join(root, 'renderer/character.css'), 'utf8');
  assert.match(character, /\.cd-activity\s*\{[^}]*color:\s*var\(--muted\)/);
  assert.doesNotMatch(character, /\.cd-state-paused\s+\.cd-activity[^}]*opacity/);
  assert.match(character, /@media\s*\(prefers-reduced-motion: reduce\)\s*\{\s*\.cd-character \*\s*\{[^}]*animation: none !important;[^}]*transition: none !important/);
});
