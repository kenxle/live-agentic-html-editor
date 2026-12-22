// read-when: Changing how a rendered page finds out that it shows an old version of its document, or when a page reloads again and again.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/layer/store.js");
const syncModule = require("../../src/layer/sync.js");

const SHOWN = "2026-01-01T10:00:00.000Z";
const SAVED = "2026-01-01T10:00:01.000Z";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    key: (i) => [...values.keys()][i] || null,
    get length() { return values.size; }
  };
}

/** One load of a page that says it shows `shown`, while the helper says `current`. */
async function load(t, tab, shown, current) {
  const target = { addEventListener() {}, removeEventListener() {} };
  const document = {
    ...target, hidden: false, hasFocus: () => true, location: { pathname: "/doc.md" },
    querySelector: (selector) => (shown && selector.includes("lahe-drawn-from") ? { getAttribute: () => shown } : null)
  };
  let reloads = 0;
  const location = { pathname: "/doc.md", origin: "http://a.test", href: "http://a.test/doc.md", hash: "", reload: () => { reloads += 1; } };
  const sync = syncModule.createSync({
    review: "review-1", token: "t", helperOrigin: "http://127.0.0.1:7817",
    store: storeModule.createStore({ locks: null, backing: memoryStorage() }),
    document, window: { ...target, document, location, sessionStorage: tab },
    fetch: async (url) => ({
      ok: true, status: 200,
      json: async () => (String(url).includes("/replies") ? { events: [], seq: 1, target_mtime: current } : { granted: true, session_secret: "s", ok: true })
    })
  });
  sync.start();
  for (let i = 0; i < 100; i += 1) {
    t.mock.timers.tick(100);
    for (let j = 0; j < 20; j += 1) await Promise.resolve();
  }
  sync.stop();
  return reloads;
}

test("a page that was already behind when it first asked reloads, and a current one does not", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1000000 });
  assert.equal(await load(t, memoryStorage(), SHOWN, SAVED), 1);
  assert.equal(await load(t, memoryStorage(), SAVED, SAVED), 0);
  assert.equal(await load(t, memoryStorage(), null, SAVED), 0, "a page that does not say starts from the first answer");
});

test("a page that comes back at the version it reloaded from does not reload again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1000000 });
  const tab = memoryStorage();
  assert.equal(await load(t, tab, SHOWN, SAVED), 1);
  assert.equal(await load(t, tab, SHOWN, SAVED), 0);
});
