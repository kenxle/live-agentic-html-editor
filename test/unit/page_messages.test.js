// read-when: Changing when a page says Lahe is not answering or does not know its address (src/layer/sync.js), or when one of these tests fails.

// When a page says it cannot reach Lahe, and which reason it gives.
//
// The spec is docs/features/20261222.01_false_alarms/02_spec_page_messages.md.
// The sync client runs here on a mocked clock against a fake helper, with a
// real rail holding the chips, so what each test reads is what the reviewer
// would see. The same behavior against a real helper in a real browser is in
// test/browser/page_messages.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const failuresModule = require("../../src/shared/failures.js");
const overlay = require("../../src/layer/overlay.js");
const record = require("../../src/shared/record.js");
const storeModule = require("../../src/layer/store.js");
const syncModule = require("../../src/layer/sync.js");

const REVIEW = "review-1";
const HELPER = "http://127.0.0.1:7817";
const PAGE = "http://127.0.0.1:4000";

function memoryStorage() {
  const values = Object.create(null);
  return {
    getItem: (k) => (k in values ? values[k] : null),
    setItem: (k, v) => {
      values[k] = String(v);
    },
    removeItem: (k) => {
      delete values[k];
    },
    key: (i) => Object.keys(values)[i] || null,
    get length() {
      return Object.keys(values).length;
    }
  };
}

function eventTarget() {
  const handlers = Object.create(null);
  return {
    addEventListener: (name, fn) => {
      (handlers[name] = handlers[name] || []).push(fn);
    },
    removeEventListener: (name, fn) => {
      handlers[name] = (handlers[name] || []).filter((each) => each !== fn);
    },
    fire: (name, event) => (handlers[name] || []).slice().forEach((fn) => fn(Object.assign({ type: name }, event)))
  };
}

/**
 * A running page over a fake helper.
 *
 * `helper.mode` is how the helper behaves right now:
 *   up       answers everything
 *   down     nothing listens on the port: every request fails at once
 *   stalled  takes the connection and never answers
 *   refusing answers health, and turns every other request away at once, which
 *            is what a refused preflight looks like to a page
 * `helper.known` is what health says about the page's address; undefined is a
 * helper from before it said anything.
 */
function rig(t, options) {
  const o = options || {};
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1000000 });
  const helper = { mode: o.mode || "up", known: "known" in o ? o.known : true, appendStatus: 200, stored: [] };
  const healthUrls = [];
  let focused = true;
  const doc = Object.assign(eventTarget(), { hidden: false, location: { pathname: "/plan" }, hasFocus: () => focused });
  const win = Object.assign(eventTarget(), { location: { pathname: "/plan", origin: PAGE, href: PAGE + "/plan" } });
  const answer = (status, body) => ({ ok: status < 300, status, json: async () => body });

  const fetchImpl = (url, config) => {
    const isHealth = String(url).indexOf("/health") !== -1;
    if (isHealth) healthUrls.push(String(url));
    if (helper.mode === "stalled") {
      return new Promise((resolve, reject) => {
        const signal = config && config.signal;
        if (!signal) return;
        signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }
    if (helper.mode === "down") return Promise.reject(new TypeError("Failed to fetch"));
    if (isHealth) {
      const body = { ok: true };
      if (helper.known !== undefined) body.address_known = helper.known;
      return Promise.resolve(answer(200, body));
    }
    if (helper.mode === "refusing") return Promise.reject(new TypeError("Failed to fetch"));
    if (String(url).indexOf("/events") !== -1) {
      if (helper.appendStatus !== 200) return Promise.resolve(answer(helper.appendStatus, { error: { code: "X", message: "no" } }));
      const events = JSON.parse(config.body).events;
      events.forEach((e) => helper.stored.push(e.record && e.record.note));
      return Promise.resolve(answer(200, { accepted: events.map((e) => e.event_id), seq: 1 }));
    }
    if (String(url).indexOf("/window") !== -1) {
      return Promise.resolve(answer(200, { granted: true, session_secret: "s", heartbeat_seconds: 10, quiet_heartbeat_seconds: 300 }));
    }
    return Promise.resolve(answer(200, { events: [], seq: 1 }));
  };

  const store = storeModule.createStore({ locks: null, backing: o.backing || memoryStorage() });
  const rail = overlay.createRail({ document: null, store, reviewId: REVIEW });
  rail.mount();
  const statuses = [];
  const seen = [];
  const sync = syncModule.createSync({
    review: REVIEW,
    token: "t",
    helperOrigin: HELPER,
    store,
    document: doc,
    window: win,
    fetch: fetchImpl,
    onStatus: (state) => statuses.push(state),
    onFailure: (failure) => {
      rail.failures.add(failure);
      seen.push(failure.code);
    },
    onRecovered: (code) => rail.failures.clear(code)
  });
  t.after(() => {
    sync.stop();
    t.mock.timers.reset();
  });
  const drain = async () => {
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
  };
  return {
    helper,
    healthUrls,
    store,
    rail,
    sync,
    doc,
    statuses,
    seen,
    chips: () => rail.failures.list().map((c) => c.code),
    detail: () => (rail.failures.list()[0] || {}).detail,
    async start() {
      sync.start();
      await drain();
    },
    async advance(ms) {
      for (let done = 0; done < ms; done += 100) {
        t.mock.timers.tick(100);
        await drain();
      }
    },
    blur() {
      focused = false;
      win.fire("blur");
    },
    write(note) {
      const item = record.newItem({
        kind: record.KIND.COMMENT,
        state: record.STATE.READY,
        note,
        page_origin: PAGE,
        page_path: "/plan"
      });
      store.write(REVIEW, item);
      sync.recordItem(item, { immediate: "ready" });
    }
  };
}

const DOWN = "HELPER_UNREACHABLE";
const ADDRESS = "SYNC_ORIGIN_NOT_ALLOWED";
const TOKEN = "SYNC_UNAUTHORIZED";

// ---------------------------------------------------------------------------
// A short gap is quiet
// ---------------------------------------------------------------------------

for (const mode of ["stalled", "down"]) {
  test("a new page whose first requests meet a helper that is " + mode + " for 8 seconds shows nothing, and recovers", async (t) => {
    const r = rig(t, { mode });
    await r.start();
    await r.advance(8000);
    assert.deepEqual(r.chips(), []);
    assert.ok(!r.statuses.includes(overlay.STATUS.KEPT_LOCALLY), "the status dot says nothing either");
    r.helper.mode = "up";
    await r.advance(4000);
    assert.deepEqual(r.seen, [], "no chip was ever raised");
    assert.equal(r.sync.status().status, overlay.STATUS.STORED);
  });

  test("a working page shows nothing while its helper is " + mode + " for 8 seconds", async (t) => {
    const r = rig(t);
    await r.start();
    await r.advance(3000);
    assert.equal(r.sync.status().status, overlay.STATUS.STORED);
    r.helper.mode = mode;
    await r.advance(8000);
    r.helper.mode = "up";
    await r.advance(4000);
    assert.deepEqual(r.seen, []);
    assert.ok(!r.statuses.includes(overlay.STATUS.KEPT_LOCALLY));
  });

  test("a helper that is " + mode + " past the grace gets the one chip, with the status line, and both clear on recovery", async (t) => {
    const r = rig(t);
    await r.start();
    await r.advance(3000);
    r.helper.mode = mode;
    await r.advance(9000);
    assert.deepEqual(r.chips(), []);
    await r.advance(5000);
    assert.deepEqual(r.chips(), [DOWN]);
    assert.equal(r.sync.status().status, overlay.STATUS.KEPT_LOCALLY, "the dot changes at the same moment as the chip");
    await r.advance(20000);
    assert.deepEqual(r.seen, [DOWN], "raised once, however long it lasts");
    r.helper.mode = "up";
    await r.advance(4000);
    assert.deepEqual(r.chips(), []);
    assert.equal(r.sync.status().status, overlay.STATUS.STORED);
  });
}

test("several short gaps in a row never add up to a chip", async (t) => {
  const r = rig(t);
  await r.start();
  for (let i = 0; i < 5; i += 1) {
    r.helper.mode = "down";
    await r.advance(6000);
    r.helper.mode = "up";
    await r.advance(3000);
  }
  assert.deepEqual(r.seen, []);
});

test("a page nobody is looking at asks again before it says anything, and says it at the same moment", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.blur();
  r.helper.mode = "down";
  // Unfocused, the page polls every 30 seconds, so one unlucky poll is all it
  // has to go on until the grace runs out.
  await r.advance(33000);
  r.helper.mode = "up";
  await r.advance(5000);
  assert.deepEqual(r.seen, [], "one missed poll is not an outage");
  r.helper.mode = "down";
  await r.advance(45000);
  assert.deepEqual(r.chips(), [DOWN]);
});

test("words typed during a gap reach the helper within two seconds of it coming back", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "down";
  await r.advance(1000);
  r.write("typed while it was away");
  // Long enough for the retry backoff to have grown to its 30 second cap.
  await r.advance(60000);
  assert.equal(r.store.pendingCount(REVIEW), 1, "kept in this browser meanwhile");
  r.helper.mode = "up";
  await r.advance(2000);
  assert.deepEqual(r.helper.stored, ["typed while it was away"], "and stored exactly once");
  assert.equal(r.store.pendingCount(REVIEW), 0);
});

test("a helper that answers polls but will not take the reviewer's words is not a quiet gap", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.appendStatus = 500;
  r.write("never taken");
  await r.advance(60000);
  assert.deepEqual(r.chips(), [DOWN], "the chip stands; the healthy polls in between do not blink it away");
  assert.equal(r.sync.status().status, overlay.STATUS.KEPT_LOCALLY, "and it never claims the words are stored");
  assert.deepEqual(r.seen, [DOWN]);
  r.helper.appendStatus = 200;
  await r.advance(31000);
  assert.deepEqual(r.helper.stored, ["never taken"]);
  assert.deepEqual(r.chips(), []);
});

// ---------------------------------------------------------------------------
// The address chip needs evidence
// ---------------------------------------------------------------------------

test("a page whose address Lahe does not know gets the address chip within ten seconds, and never the other one", async (t) => {
  const r = rig(t, { mode: "refusing", known: false });
  await r.start();
  await r.advance(10000);
  assert.deepEqual(r.chips(), [ADDRESS]);
  await r.advance(20000);
  assert.deepEqual(r.seen, [ADDRESS]);
  assert.ok(r.healthUrls.some((u) => u.endsWith("/health?review=" + REVIEW)), "it asked about its own review");
  for (const part of [PAGE + "/plan", "origin " + PAGE, REVIEW]) assert.ok(r.detail().includes(part), part);
});

test("the address is registered: the chip clears by itself", async (t) => {
  const r = rig(t, { mode: "refusing", known: false });
  await r.start();
  await r.advance(12000);
  assert.deepEqual(r.chips(), [ADDRESS]);
  r.helper.mode = "up";
  r.helper.known = true;
  await r.advance(2000);
  assert.deepEqual(r.chips(), []);
});

test("a review the helper reads off disk a few seconds late is not called unknown", async (t) => {
  // The helper looks on disk for a given review at most once every 3 seconds,
  // so a page opened the moment its review was made can hear "no" that long.
  const r = rig(t, { mode: "refusing", known: false });
  await r.start();
  await r.advance(4000);
  r.helper.mode = "up";
  r.helper.known = true;
  await r.advance(12000);
  assert.deepEqual(r.seen, []);
});

test("a timeout is never read as an address problem, even while health answers", async (t) => {
  const r = rig(t, { known: undefined });
  await r.start();
  await r.advance(2000);
  r.helper.mode = "stalled";
  await r.advance(30000);
  assert.deepEqual(r.seen, [DOWN]);
});

test("an address chip gives way to the outage chip only after a real outage", async (t) => {
  const r = rig(t, { mode: "refusing", known: false });
  await r.start();
  await r.advance(12000);
  r.helper.mode = "down";
  await r.advance(8000);
  assert.deepEqual(r.chips(), [ADDRESS], "a restart does not swap the chip");
  await r.advance(6000);
  assert.deepEqual(r.chips(), [DOWN]);
  r.helper.mode = "refusing";
  await r.advance(8000);
  assert.deepEqual(r.chips(), [ADDRESS]);
});

test("Lahe knows the address and still turns every request away: the page's copy is refused, not its address", async (t) => {
  const r = rig(t, { mode: "refusing", known: true });
  await r.start();
  await r.advance(9000);
  assert.deepEqual(r.chips(), []);
  await r.advance(5000);
  assert.deepEqual(r.seen, [TOKEN]);
});

test("a helper from before address_known: repeated refusals with health answering are read as the address", async (t) => {
  const r = rig(t, { mode: "refusing", known: undefined });
  await r.start();
  await r.advance(9000);
  assert.deepEqual(r.chips(), []);
  await r.advance(5000);
  assert.deepEqual(r.seen, [ADDRESS]);
});

// ---------------------------------------------------------------------------
// A content policy, and chips left over from another page load
// ---------------------------------------------------------------------------

test("a blocked connection is named at once, alone, with everything an agent needs", async (t) => {
  const r = rig(t, { mode: "down" });
  await r.start();
  await r.advance(1500);
  r.doc.fire("securitypolicyviolation", { effectiveDirective: "connect-src", blockedURI: HELPER });
  await r.advance(30000);
  assert.deepEqual(r.seen, ["CSP_REFUSED"], "never the outage chip as well, and never a running count");
  for (const part of [PAGE + "/plan", "connect-src", HELPER, REVIEW]) assert.ok(r.detail().includes(part), part);
});

test("a chip about a connection is about this page load: one left in storage is not shown again", async (t) => {
  const backing = memoryStorage();
  const old = overlay.createRail({
    document: null,
    store: storeModule.createStore({ locks: null, backing }),
    reviewId: REVIEW
  });
  for (const code of [DOWN, ADDRESS, TOKEN, "CSP_REFUSED", "SECOND_WINDOW_REFUSED", "COPY_FAILED"]) {
    old.failures.add(failuresModule.failure(code, "old"));
  }
  const r = rig(t, { backing });
  assert.deepEqual(r.chips(), ["COPY_FAILED"], "a failure that happened is kept until dismissed");
  await r.start();
  await r.advance(5000);
  assert.deepEqual(r.chips(), ["COPY_FAILED"]);
});

test("the rail being rebuilt inside one page keeps the chip that is standing", async (t) => {
  const r = rig(t, { mode: "down" });
  await r.start();
  await r.advance(14000);
  assert.deepEqual(r.chips(), [DOWN]);
  r.rail.unmount();
  r.rail.mount();
  await r.advance(3000);
  assert.deepEqual(r.chips(), [DOWN]);
});
