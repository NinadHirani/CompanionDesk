'use strict';

// Lane 67bz red-first guards: a display-store fault during orphan garbage
// collection is a failure, not a fallback. deliver() wraps append (a throw
// or a lying verdict stops the pass with store_error) and readDesk (a
// throw becomes source_error), but calls store.drop() bare in the orphan
// GC loop: a throwing drop escapes deliver() entirely, and a drop whose
// verdict is unrecognized (undefined, or ok !== true) is silently ignored
// while the pass still reports ok:true with no report of the stuck orphan.
// Both violate the module's own contract: "Store faults are failures, not
// fallbacks" and orphan drops are "explicit and reported, never silent".

const test = require('node:test');
const assert = require('node:assert');
const { createNotificationDesk } = require('../src/agent-notifications');
const { createNotificationsDisplayStore } = require('../src/agent-notifications-display');
const { createDisplayDelivery } = require('../src/agent-display-delivery');

const NOW = 1_700_000_000_000;

function world() {
  const desk = createNotificationDesk({ clock: () => NOW });
  desk.create({ title: 'first', body: 'b' });
  desk.create({ title: 'second', body: 'b' });
  const store = createNotificationsDisplayStore();
  const delivery = createDisplayDelivery({ readDesk: () => desk.list(), store });
  const r = delivery.deliver();
  assert.equal(r.ok, true);
  assert.equal(r.delivered, 2);
  // The first record leaves the desk: its displayed copy is now an orphan
  // the next pass's GC is supposed to drop, explicitly and reported.
  assert.equal(desk.remove('ntf-000001').ok, true);
  return { desk, store, delivery };
}

function hostileStore(store, dropImpl) {
  return {
    append: (rec) => store.append(rec),
    list: (l) => store.list(l),
    size: () => store.size(),
    isClosed: () => store.isClosed(),
    drop: dropImpl,
  };
}

test('a throwing drop during orphan GC stops the pass with store_error, never an escaped exception', () => {
  const w = world();
  const h = createDisplayDelivery({ readDesk: () => w.desk.list(), store: hostileStore(w.store, () => { throw new Error('boom'); }) });
  const r = h.deliver();
  assert.deepEqual({ ok: r.ok, reason: r.reason }, { ok: false, reason: 'store_error' });
  assert.equal(r.delivered, 0);
  assert.equal(w.desk.count(), 1);
  for (const rec of w.desk.list()) assert.equal(rec.read, false);
});

test('an unrecognized drop verdict is a failure, not a silent swallow', () => {
  const w = world();
  const h = createDisplayDelivery({ readDesk: () => w.desk.list(), store: hostileStore(w.store, () => undefined) });
  const r = h.deliver();
  assert.deepEqual({ ok: r.ok, reason: r.reason }, { ok: false, reason: 'store_error' });
  assert.equal(r.droppedOrphans, 0);

  // A verdict that lies about the drop is the same fault class.
  const h2 = createDisplayDelivery({ readDesk: () => w.desk.list(), store: hostileStore(w.store, () => ({ ok: false, reason: 'closed' })) });
  const r2 = h2.deliver();
  assert.deepEqual({ ok: r2.ok, reason: r2.reason }, { ok: false, reason: 'store_error' });
  assert.equal(r2.droppedOrphans, 0);
});
