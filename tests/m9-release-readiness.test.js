'use strict';

// M9 release-readiness prep (28 Nov 2026, standing authorization,
// checklist-only lane). Pins the parts of the release posture that the
// existing suites do not yet cover: the packaged-app smoke checklist
// exists as the owner's physical-run document, and the release brief
// keeps the spend/signing/distribution decisions owner-gated. Nothing
// here builds a distribution artifact, signs anything, publishes
// anything or claims a device test ran.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('the packaged-app smoke checklist exists and covers the real surfaces', () => {
  const doc = fs.readFileSync(path.join(root, 'docs', 'M9_SMOKE_CHECKLIST.md'), 'utf8');
  for (const section of ['models dir', 'secure storage', 'notification', 'settings', 'first-run privacy defaults']) {
    assert.ok(doc.toLowerCase().includes(section.toLowerCase()), `smoke checklist missing: ${section}`);
  }
  // every item is phrased as something the owner runs, never a claim
  assert.ok(!/\b(verified|tested) (on|this) (device|macbook|oneplus)/i.test(doc), 'no device-tested claim may appear');
  assert.ok(/owner|Ninad|you run|run each/i.test(doc), 'the checklist names who runs it');
});

test('the release brief keeps spend, signing and distribution owner-gated', () => {
  const doc = fs.readFileSync(path.join(root, 'docs', 'M9_RELEASE_BRIEF.md'), 'utf8');
  assert.match(doc, /Ninad's explicit approval|owner-gated|Ninad decides/);
  assert.match(doc, /no signing, no distribution/i);
});

test('the release-notes rule stays honest: no performance claim without measured numbers', () => {
  const raw = fs.readFileSync(path.join(root, 'docs', 'M9_RELEASE_BRIEF.md'), 'utf8');
  const doc = raw.replace(/\s+/g, ' ');  // the brief is hard-wrapped; match across line breaks
  assert.match(doc, /No performance claim appears in any release note without measured numbers/);
  assert.match(doc, /No performance claim may appear in a release note without measured numbers from the Gate 1 device pass/);
});

test('the consolidated release checklist exists and keeps every spend decision owner-gated', () => {
  const doc = fs.readFileSync(path.join(root, 'docs', 'M9_RELEASE_CHECKLIST.md'), 'utf8');
  for (const item of ['signing', 'notarization', 'public distribution', 'tagged release candidate', 'physical smoke']) {
    assert.ok(doc.toLowerCase().includes(item.toLowerCase()), `checklist missing owner-gated item: ${item}`);
  }
  assert.match(doc, /clean clone/i, 'the clean-clone build criterion must appear');
  assert.match(doc, /draft/i, 'the draft-gated publish step must appear');
  assert.match(doc, /no performance claim/i, 'the honesty rule must appear');
  assert.ok(!/\b(verified|tested) (on|this) (device|macbook|oneplus)/i.test(doc), 'no device-tested claim may appear');
  assert.ok(/owner|Ninad|you run/i.test(doc), 'the checklist names who runs it');
});

test('the version has one source: package.json, which every release path derives from', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json version must be plain semver');
  const buildDist = fs.readFileSync(path.join(root, 'scripts', 'build-dist.js'), 'utf8');
  assert.match(buildDist, /STABLE_TAG .+ does not match package\.json version/, 'the stable tag must be checked against package.json');
  for (const dir of ['src', 'scripts', 'renderer']) {
    const dirPath = path.join(root, dir);
    for (const name of fs.readdirSync(dirPath)) {
      if (!name.endsWith('.js')) continue;
      const text = fs.readFileSync(path.join(dirPath, name), 'utf8');
      assert.ok(!/["']0\.1\.0["']/.test(text), `${dir}/${name} must not hardcode the version`);
    }
  }
});

test('tracked release surfaces carry no credential-shaped literals', () => {
  const patterns = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /ghp_[A-Za-z0-9]{20,}/,
    /github_pat_[A-Za-z0-9_]{20,}/,
    /AKIA[0-9A-Z]{16}/,
    /AIza[0-9A-Za-z_-]{35}/,
  ];
  for (const dir of ['src', 'scripts', 'renderer', 'docs']) {
    const dirPath = path.join(root, dir);
    for (const name of fs.readdirSync(dirPath)) {
      if (!/\.(js|md)$/.test(name)) continue;
      const text = fs.readFileSync(path.join(dirPath, name), 'utf8');
      for (const re of patterns) {
        assert.ok(!re.test(text), `${dir}/${name} matches a credential pattern; remove it before any release`);
      }
    }
  }
});
