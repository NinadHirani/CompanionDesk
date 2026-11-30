'use strict';

// Lane 68ba (M7 wiring, 30 Nov 2026, owner authorization 29 Nov): the bridge
// between the capture engine's synchronous driver contract and the real
// Electron screen source, which is asynchronous. One refresh populates the
// cache; the engine reads synchronously from it. A failed refresh drops the
// whole cache (nothing stale stays readable), and a window that errored at
// capture surfaces its error verbatim when the engine tries to use it.

const test = require('node:test');
const assert = require('node:assert');
const { createCaptureDriver } = require('../src/capture-driver-adapter');

function frames() {
  return [
    { windowId: 'w1', title: 'Docs', image: 'data:image/png;base64,aaa' },
    { windowId: 'w2', title: 'Terminal', image: null, error: 'screen_permission' },
    { windowId: 'w3', title: 'Untitled', image: null },
  ];
}

test('red: refresh caches frames and listWindows maps them to the engine contract', async () => {
  const d = createCaptureDriver({ fetchFrames: async () => frames() });
  const r = await d.refresh();
  assert.deepEqual(r, { ok: true, windows: 3 });
  assert.deepEqual(d.listWindows(), [
    { windowId: 'w1', title: 'Docs' },
    { windowId: 'w2', title: 'Terminal' },
    { windowId: 'w3', title: 'Untitled' },
  ]);
});

test('red: captureWindow reads the cache synchronously and surfaces errors verbatim', async () => {
  const d = createCaptureDriver({ fetchFrames: async () => frames() });
  await d.refresh();
  assert.deepEqual(d.captureWindow('w1'), { windowId: 'w1', title: 'Docs', image: 'data:image/png;base64,aaa' });
  assert.throws(() => d.captureWindow('w2'), /screen_permission/);
  assert.throws(() => d.captureWindow('w3'), /capture_unavailable/);
  assert.throws(() => d.captureWindow('missing'), /window_not_in_cache/);
});

test('red: a failed refresh empties the cache and reports the error', async () => {
  let fail = false;
  const d = createCaptureDriver({ fetchFrames: async () => { if (fail) throw new Error('capture_failed'); return frames(); } });
  await d.refresh();
  assert.equal(d.status().cachedWindows, 3);
  fail = true;
  const r = await d.refresh();
  assert.equal(r.ok, false);
  assert.equal(r.error, 'capture_failed');
  assert.deepEqual(d.listWindows(), []);
  assert.equal(d.status().lastError, 'capture_failed');
  // a later successful refresh restores service
  fail = false;
  await d.refresh();
  assert.equal(d.captureWindow('w1').title, 'Docs');
});

test('red: the adapter refuses to exist without a fetcher', () => {
  assert.throws(() => createCaptureDriver({}), /fetchFrames/);
});
