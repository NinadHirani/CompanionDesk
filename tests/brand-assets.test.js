'use strict';

// Regression guard: product identity is independent of per-user assistant name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name));
const text = (name) => read(name).toString('utf8');
const res = 'android/app/src/main/res/';
const dimensions = (name) => {
  const png = read(name);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', name + ' must be a PNG');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

test('renderer and mobile use the exact existing product icon and shared styles', () => {
  assert.deepEqual(read('renderer/brand-icon.png'), read('build/icon.png'));
  for (const shell of ['renderer/index.html', 'web/index.html']) {
    assert.match(text(shell), /<link rel="stylesheet" href="branding\.css" \/>/);
    assert.match(text(shell), /<link rel="icon" type="image\/png" href="brand-icon.png" \/>/);
    assert.match(text(shell), /<h1 id="app-title">CompanionDesk<\/h1>/);
  }
  const css = text('renderer/branding.css');
  assert.match(css, /#app-title::before\s*\{[^}]*background: url\("brand-icon\.png"\)/s);
  assert.match(text('scripts/build-web.sh'), /renderer\/branding\.css renderer\/brand-icon\.png web\//);
});

test('all Android legacy and adaptive icons retain the expected native density dimensions', () => {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [density, scale] of Object.entries(densities)) {
    for (const icon of ['ic_launcher.png', 'ic_launcher_round.png']) {
      assert.deepEqual(dimensions(res + 'mipmap-' + density + '/' + icon), Array(2).fill(48 * scale));
    }
    assert.deepEqual(dimensions(res + 'mipmap-' + density + '/ic_launcher_foreground.png'), Array(2).fill(108 * scale));
  }
  for (const icon of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const adaptive = text(res + 'mipmap-anydpi-v26/' + icon);
    assert.match(adaptive, /@color\/ic_launcher_background/);
    assert.match(adaptive, /@mipmap\/ic_launcher_foreground/);
  }
  const colors = text(res + 'values/ic_launcher_background.xml');
  assert.match(colors, /name="ic_launcher_background">#1F5F5B</);
  assert.match(colors, /name="companion_splash_background">#F1E6E5</);
  assert.match(text('android/app/src/main/AndroidManifest.xml'), /android:icon="@mipmap\/ic_launcher"/);
  assert.match(text(res + 'values/styles.xml'), /name="windowSplashScreenAnimatedIcon">@mipmap\/ic_launcher</);
});

test('all native splash resources preserve their original density and orientation dimensions', () => {
  const expected = {
    drawable: [480, 320],
    'drawable-land-mdpi': [480, 320], 'drawable-port-mdpi': [320, 480],
    'drawable-land-hdpi': [800, 480], 'drawable-port-hdpi': [480, 800],
    'drawable-land-xhdpi': [1280, 720], 'drawable-port-xhdpi': [720, 1280],
    'drawable-land-xxhdpi': [1600, 960], 'drawable-port-xxhdpi': [960, 1600],
    'drawable-land-xxxhdpi': [1920, 1280], 'drawable-port-xxxhdpi': [1280, 1920],
  };
  for (const [bucket, size] of Object.entries(expected)) {
    assert.deepEqual(dimensions(res + bucket + '/splash.png'), size);
  }
});
