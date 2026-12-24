// read-when: Changing when a page says Lahe is not answering or does not know its address, or what it does while Lahe is slow (src/layer/sync.js), or when one of these tests fails.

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

const failuresModule = require("../../src/contract/failures.ts");
const overlay = Object.assign({}, require("../../src/browser/review-layer/rail/rail.ts"), require("../../src/browser/review-layer/rail/rail-names.ts"));
const protocol = Object.assign({}, require("../../src/contract/service-contract.ts"), require("../../src/contract/routes.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");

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
 *   stalled  takes the connection and says nothing until it is up again, when
 *            it answers what it was holding, as a paused process does
 *   refusing answers health, and turns every other request away at once, which
 *            is what a refused preflight looks like to a page
 * `helper.known` is what health says about the page's address; undefined is a
 * helper from before it said anything. `helper.delayMs` is how long it takes
 * over every answer. It does the work even when the page has given up waiting,
 * as a real one does, so `helper.working` counts what the page has piled on it.
 */
function rig(t, options) {
  const o = options || {};
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1000000 });
  const helper = {
    mode: o.mode || "up",
    known: "known" in o ? o.known : true,
    delayMs: o.delayMs || 0,
    stalledRoute: null,
    appendStatus: 200,
    appendCode: "X",
    blank: false,
    pollStatus: 200,
    recordsStatus: 200,
    records: [],
    replies: [],
    stored: [],
    received: [],
    seq: 1,
    refuse: null,
    polledSince: [],
    released: 0,
    ended: 0,
    asked: Object.create(null),
    working: Object.create(null),
    mostAtOnce: 1
  };
  const healthUrls = [];
  let focused = true;
  const doc = Object.assign(eventTarget(), { hidden: false, location: { pathname: "/plan" }, hasFocus: () => focused });
  const win = Object.assign(eventTarget(), { location: { pathname: "/plan", origin: PAGE, href: PAGE + "/plan" } });
  const answer = (status, body) => ({ ok: status < 300, status, json: async () => body });

  const kindOf = (url) => ["/health", "/events", "/window", "/records", "/replies", "/end"].find((k) => url.includes(k)) || url;

  /** What the helper does with one request, and says to it. */
  function serve(url, config) {
    const kind = kindOf(url);
    if (kind === "/health") {
      const body = { ok: true };
      if (helper.known !== undefined) body.address_known = helper.known;
      if (helper.retired) body.review_retired = true;
      if (helper.contract) body.service_contract = helper.contract;
      return answer(200, body);
    }
    if (kind === "/events") {
      if (helper.appendStatus !== 200) return answer(helper.appendStatus, { error: { code: helper.appendCode, message: "no" } });
      if (helper.blank) return answer(200, {});
      const events = JSON.parse(config.body).events;
      events.forEach((e) => {
        helper.received.push(e.event_id);
        helper.stored.push(e.record && e.record.note);
      });
      if (helper.refuse) {
        return answer(200, {
          accepted: [],
          rejected: events.map((e) => Object.assign({ event_id: e.event_id }, helper.refuse)),
          seq: helper.seq
        });
      }
      return answer(200, { accepted: events.map((e) => e.event_id), seq: helper.seq });
    }
    if (url.includes(protocol.route("window.release").path)) {
      helper.released += 1;
      return answer(200, { released: true });
    }
    if (kind === "/window") {
      // One holder, known by the secret its first claim was answered with.
      const secret = JSON.parse(config.body).session_secret;
      if (helper.secret && secret !== helper.secret) return answer(409, { granted: false, reason: "open in another window" });
      helper.secret = "s";
      return answer(200, { granted: true, session_secret: "s", heartbeat_seconds: 10, quiet_heartbeat_seconds: 300 });
    }
    if (kind === "/records") return answer(helper.recordsStatus, { records: helper.records, others: [], seq: 1 });
    if (kind === "/end") {
      helper.ended += 1;
      return answer(200, { ended_at: "now", outstanding_kept: 0 });
    }
    helper.polledSince.push(new URL(url).searchParams.get("since"));
    if (helper.pollStatus !== 200) return answer(helper.pollStatus, { error: { code: "X", message: "no" } });
    return answer(200, { events: helper.replies.splice(0), seq: helper.seq });
  }

  let held = [];
  const isStalled = (job) => helper.mode === "stalled" || helper.stalledRoute === job.kind;
  function work() {
    const now = Date.now();
    const ready = held.filter((job) => helper.mode === "down" || (!isStalled(job) && now >= job.doneAt));
    held = held.filter((job) => !ready.includes(job));
    ready.forEach((job) => {
      helper.working[job.kind] -= 1;
      if (helper.mode === "down" || (helper.mode === "refusing" && job.kind !== "/health")) {
        job.reject(new TypeError("Failed to fetch"));
      } else {
        job.resolve(serve(job.url, job.config));
      }
    });
  }

  const fetchImpl = (target, config) => {
    const url = String(target);
    const kind = kindOf(url);
    if (kind === "/health") healthUrls.push(url);
    helper.asked[kind] = (helper.asked[kind] || 0) + 1;
    helper.working[kind] = (helper.working[kind] || 0) + 1;
    helper.mostAtOnce = Math.max(helper.mostAtOnce, helper.working[kind]);
    return new Promise((resolve, reject) => {
      held.push({ url, kind, config, doneAt: Date.now() + helper.delayMs, resolve, reject });
      const signal = config && config.signal;
      if (signal) signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      work();
    });
  };

  const store = storeModule.createStore({ locks: null, backing: o.backing || memoryStorage() });
  const rail = overlay.createRail({ document: null, store, reviewId: REVIEW });
  rail.mount();
  const statuses = [];
  const seen = [];
  const replies = [];
  const sync = syncModule.createSync({
    review: REVIEW,
    token: "t",
    serverOrigin: HELPER,
    store,
    document: doc,
    window: win,
    fetch: fetchImpl,
    onStatus: (state) => statuses.push(state),
    onFailure: (failure) => {
      rail.failures.add(failure);
      seen.push(failure.code);
    },
    onRecovered: (code) => rail.failures.clear(code),
    onReplies: (events) => replies.push(...events)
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
    win,
    statuses,
    seen,
    replies,
    chips: () => rail.failures.list().map((c) => c.code),
    detail: () => (rail.failures.list()[0] || {}).detail,
    async start() {
      sync.start();
      await drain();
    },
    async advance(ms) {
      for (let done = 0; done < ms; done += 100) {
        t.mock.timers.tick(100);
        work();
        await drain();
      }
    },
    /** The computer sleeps: the clock jumps, and every timer due meanwhile fires late, at once. */
    async clockJumps(ms) {
      t.mock.timers.tick(ms);
      await drain();
    },
    leave() {
      win.fire("beforeunload");
      win.fire("pagehide");
    },
    blur() {
      focused = false;
      win.fire("blur");
    },
    hide(hidden) {
      doc.hidden = hidden;
      doc.fire("visibilitychange");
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
const NOT_STORED = "SYNC_NOT_STORED";
const RETIRED = "PROTO_REVIEW_RETIRED";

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
  assert.deepEqual(r.chips(), [NOT_STORED], "the chip stands; the healthy polls in between do not blink it away");
  assert.equal(r.sync.status().status, overlay.STATUS.KEPT_LOCALLY, "and it never claims the words are stored");
  assert.deepEqual(r.seen, [NOT_STORED]);
  r.helper.appendStatus = 200;
  await r.advance(31000);
  assert.deepEqual(r.helper.stored, ["never taken"]);
  assert.deepEqual(r.chips(), []);
});

// ---------------------------------------------------------------------------
// A slow helper is not an absent one
// ---------------------------------------------------------------------------

/** Every request the helper has been sent, health included. */
const askedInAll = (r) => Object.values(r.helper.asked).reduce((sum, n) => sum + n, 0);

for (const delayMs of [4000, 8000]) {
  test("a helper that takes " + delayMs / 1000 + " seconds over every answer: no chip, replies arrive, each word is posted once", async (t) => {
    const r = rig(t, { delayMs });
    await r.start();
    await r.advance(20000);
    r.write("one");
    await r.advance(1000);
    r.write("two, while one is on its way");
    r.helper.replies.push({ item: "it_1", text: "done" });
    await r.advance(60000);
    assert.deepEqual(r.seen, [], "no chip, a second window among them");
    assert.ok(!r.statuses.includes(overlay.STATUS.KEPT_LOCALLY));
    assert.equal(r.sync.status().status, overlay.STATUS.STORED);
    assert.equal(r.sync.isReadOnly(), false);
    assert.deepEqual(r.replies, [{ item: "it_1", text: "done" }]);
    assert.deepEqual(r.helper.stored, ["one", "two, while one is on its way"]);
    assert.equal(new Set(r.helper.received).size, r.helper.received.length, "nothing was posted again");
  });
}

test("a first claim answered late still holds the review: no second-window message", async (t) => {
  const r = rig(t, { delayMs: 4000 });
  await r.start();
  // The version check and then the claim, four seconds each.
  await r.advance(8500);
  r.helper.delayMs = 0;
  await r.advance(30000);
  assert.deepEqual(r.seen, []);
  assert.equal(r.sync.isReadOnly(), false);
});

test("leaving the page while a slow post is on its way sends the words it did not carry, and only those", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "stalled";
  r.write("on its way");
  await r.advance(500);
  r.write("typed just before leaving");
  assert.equal(r.helper.asked["/events"], 1);
  r.leave();
  assert.equal(r.helper.asked["/events"], 2, "sent as the page goes, once for both of its goodbyes");
  r.helper.mode = "up";
  await r.advance(1000);
  assert.deepEqual(r.helper.stored, ["on its way", "typed just before leaving"]);
});

test("the slower the helper, the less it is asked, and never two of a kind at once", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(5000);
  const before = askedInAll(r);
  await r.advance(60000);
  const healthy = askedInAll(r) - before;
  r.helper.delayMs = 4000;
  r.write("typed meanwhile");
  const slowFrom = askedInAll(r);
  await r.advance(60000);
  const slow = askedInAll(r) - slowFrom;
  assert.ok(healthy >= 60, "the count sees the ordinary poll: " + healthy);
  assert.ok(slow <= 20, "a poll every five seconds, a beat every fourteen, one post: " + slow);
  assert.equal(r.helper.mostAtOnce, 1);
});

test("a helper that stops answering is asked nothing twice while the page waits", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "stalled";
  r.write("typed into the silence");
  const from = askedInAll(r);
  await r.advance(29000);
  assert.ok(askedInAll(r) - from <= 4, "a poll, a post, a beat and the question: " + (askedInAll(r) - from));
  assert.equal(r.helper.mostAtOnce, 1);
  r.helper.mode = "up";
  await r.advance(2000);
  assert.deepEqual(r.helper.stored, ["typed into the silence"], "the post that waited is the one that lands");
  assert.equal(r.store.pendingCount(REVIEW), 0);
});

test("the outage chip comes ten seconds after the unanswered request was sent, and that request's late answer clears it", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "stalled";
  const from = r.sync.status().counters.polls;
  await r.advance(1000);
  assert.equal(r.sync.status().counters.polls, from + 1, "one poll went into the silence");
  await r.advance(8900);
  assert.deepEqual(r.chips(), []);
  await r.advance(1200);
  assert.deepEqual(r.chips(), [DOWN]);
  assert.equal(r.sync.status().counters.timeouts, 0, "nothing was given up on to find that out");
  r.helper.mode = "up";
  await r.advance(200);
  assert.equal(r.sync.status().counters.polls, from + 1);
  assert.deepEqual(r.chips(), []);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
});

test("a request nobody ever answers is let go in the end, and the page asks again", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "stalled";
  await r.advance(1000);
  const from = r.sync.status().counters.polls;
  await r.advance(65000);
  assert.ok(r.sync.status().counters.polls > from);
  assert.deepEqual(r.seen, [DOWN]);
});

test("a few seconds away and then slow to answer is still a short gap", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "down";
  await r.advance(7000);
  r.helper.mode = "up";
  r.helper.delayMs = 4000;
  await r.advance(30000);
  assert.deepEqual(r.seen, []);
});

test("a page nobody is looking at gives a slow helper time to answer before it says anything", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.blur();
  r.helper.mode = "down";
  await r.advance(33000);
  r.helper.mode = "up";
  r.helper.delayMs = 4000;
  await r.advance(40000);
  assert.deepEqual(r.seen, []);
});

test("a tab hidden while a request waits asks nothing about it, and says so ten seconds after it is shown again", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.stalledRoute = "/replies";
  await r.advance(2000);
  assert.equal(r.helper.working["/replies"], 1, "a poll is waiting when the tab is hidden");
  r.hide(true);
  const polls = r.helper.asked["/replies"];
  const health = r.healthUrls.length;
  await r.advance(20000);
  assert.equal(r.helper.asked["/replies"], polls, "no poll from a hidden tab");
  assert.equal(r.healthUrls.length, health, "and no other question");
  assert.deepEqual(r.seen, []);

  r.helper.mode = "stalled";
  r.hide(false);
  await r.advance(9000);
  assert.deepEqual(r.seen, [], "the ten seconds start when somebody is looking");
  await r.advance(2000);
  assert.deepEqual(r.chips(), [DOWN]);
});

test("one post left hanging while polls are answered still gets the chip after ten seconds, until it lands", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.stalledRoute = "/events";
  r.write("held up");
  await r.advance(9500);
  assert.deepEqual(r.chips(), []);
  await r.advance(1000);
  assert.deepEqual(r.chips(), [DOWN]);
  await r.advance(5000);
  assert.deepEqual(r.chips(), [DOWN], "answered polls do not clear it");
  r.helper.stalledRoute = null;
  await r.advance(1000);
  assert.deepEqual(r.helper.stored, ["held up"]);
  assert.deepEqual(r.chips(), []);
});

test("ending a review with a slow helper reports the ending it got", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.delayMs = 4000;
  r.write("last words");
  let result = null;
  r.sync.endReview().then((got) => {
    result = got;
  });
  await r.advance(20000);
  assert.equal(result && result.ok, true);
  assert.equal(result.unsent, 0);
  assert.equal(r.helper.ended, 1);
  assert.deepEqual(r.helper.stored, ["last words"]);
});

test("ending a review nobody answers says so after one wait, and ends nothing", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "stalled";
  r.write("last words");
  let result = null;
  r.sync.endReview().then((got) => {
    result = got;
  });
  await r.advance(31000);
  assert.equal(result && result.ok, false);
  assert.equal(result.unsent, 1);
  assert.equal(r.helper.asked["/end"], undefined);
});

// ---------------------------------------------------------------------------
// The comments the helper holds for this page
// ---------------------------------------------------------------------------

for (const [how, fail, mend] of [
  ["is refused with an error", (h) => { h.recordsStatus = 500; }, (h) => { h.recordsStatus = 200; }],
  ["finds nothing listening", (h) => { h.mode = "down"; }, (h) => { h.mode = "up"; }],
  ["is never answered", (h) => { h.stalledRoute = "/records"; }, (h) => { h.stalledRoute = null; }]
]) {
  test("reading the comments Lahe holds: a read that " + how + " is made again until it works", async (t) => {
    const r = rig(t);
    r.helper.records = [{ id: "it_held" }];
    fail(r.helper);
    await r.start();
    let got = null;
    r.sync.readRecords().then((answer) => {
      got = answer;
    });
    await r.advance(120000);
    assert.equal(got, null, "a failure is never passed off as an empty list");
    assert.ok(r.helper.asked["/records"] <= 11, "it backs off: " + r.helper.asked["/records"]);
    mend(r.helper);
    await r.advance(40000);
    assert.deepEqual(got && got.records, [{ id: "it_held" }]);
    const settled = r.helper.asked["/records"];
    await r.advance(60000);
    assert.equal(r.helper.asked["/records"], settled, "and then it stops asking");
  });
}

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

test("a helper from before address_known: repeated refusals are never read as the address", async (t) => {
  const r = rig(t, { mode: "refusing", known: undefined });
  await r.start();
  await r.advance(9000);
  assert.deepEqual(r.chips(), []);
  await r.advance(5000);
  assert.deepEqual(r.seen, [TOKEN]);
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

// ---------------------------------------------------------------------------
// Work, answers and the review itself are not given away
// ---------------------------------------------------------------------------

test("answers that came while the page was closed are asked for, though a post is answered before the first poll", async (t) => {
  const r = rig(t);
  r.helper.seq = 40;
  r.helper.stalledRoute = "/replies";
  await r.start();
  r.write("written before the first poll came back");
  await r.advance(2000);
  assert.equal(r.helper.stored.length, 1, "the post was answered first");
  r.helper.polledSince.length = 0;
  r.helper.stalledRoute = null;
  r.helper.mode = "down";
  await r.advance(200);
  r.helper.mode = "up";
  await r.advance(5000);
  assert.equal(r.helper.polledSince[0], "0", "only a poll's own answer says how far this page has read");
});

test("an event Lahe refuses is posted once, and its card says the agent has not seen it", async (t) => {
  const r = rig(t);
  r.helper.refuse = { reason: "unknown event type" };
  await r.start();
  r.write("refused");
  await r.advance(30000);
  assert.equal(r.helper.received.length, 1, "posted once, not again and again");
  const [item] = r.store.read(REVIEW);
  assert.equal(r.sync.refusalFor(item.id).code, "RUN_EVENT_REFUSED");
  assert.equal(item.note, "refused", "the words stay on the page");
});

test("a click on a mail or download link does not give the review away", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(1000);
  r.win.fire("beforeunload");
  await r.advance(1000);
  assert.equal(r.helper.released, 0);
  const beats = r.helper.asked["/window"];
  await r.advance(12000);
  assert.ok(r.helper.asked["/window"] > beats, "the page still says it is here");
});

test("a page that stayed after all goes back to posting and to saying when Lahe is down", async (t) => {
  const r = rig(t);
  await r.start();
  r.win.fire("beforeunload");
  r.doc.fire("pointermove", { type: "pointermove", isTrusted: true });
  r.helper.mode = "down";
  r.write("after the click");
  await r.advance(14000);
  assert.deepEqual(r.chips(), [DOWN]);
  r.helper.mode = "up";
  await r.advance(31000);
  assert.deepEqual(r.helper.stored, ["after the click"]);
});

test("a page that really leaves gives the review back once", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(1000);
  r.leave();
  await r.advance(500);
  assert.equal(r.helper.released, 1);
});

// ---------------------------------------------------------------------------
// An answer is an answer
// ---------------------------------------------------------------------------

for (const status of [500, 503, 413, 404]) {
  test("posts answered " + status + " for ten seconds say the work was not stored, never that Lahe is silent", async (t) => {
    const r = rig(t);
    await r.start();
    await r.advance(3000);
    r.helper.appendStatus = status;
    r.write("never taken");
    await r.advance(9500);
    assert.deepEqual(r.seen, []);
    await r.advance(1000);
    assert.deepEqual(r.seen, [NOT_STORED]);
    await r.advance(60000);
    assert.deepEqual(r.seen, [NOT_STORED]);
    assert.equal(r.sync.status().queued, 1);
  });
}

test("polls answered with an error status say nothing", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.pollStatus = 500;
  await r.advance(60000);
  assert.deepEqual(r.seen, []);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
});

test("a helper that stops after refusing a post is called silent only after ten silent seconds", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.appendStatus = 500;
  r.write("never taken");
  await r.advance(15000);
  r.helper.mode = "down";
  await r.advance(5000);
  assert.deepEqual(r.seen, [NOT_STORED]);
  await r.advance(20000);
  assert.deepEqual(r.seen, [NOT_STORED, DOWN]);
});

test("a retired review says so at once, keeps the words, and posts no more", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.appendStatus = 410;
  r.helper.appendCode = RETIRED;
  r.write("too late");
  await r.advance(500);
  assert.deepEqual(r.seen, [RETIRED]);
  const posts = r.helper.asked["/events"];
  r.write("later still");
  await r.advance(120000);
  assert.equal(r.helper.asked["/events"], posts);
  assert.deepEqual(r.chips(), [RETIRED], "answered polls and claims do not clear it");
  assert.equal(r.sync.status().queued, 2);
  assert.equal(r.sync.status().status, overlay.STATUS.KEPT_LOCALLY);
});

test("a 410 that is not the server's word on this review is an error like any other", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.pollStatus = 410;
  await r.advance(5000);
  r.helper.appendStatus = 410;
  r.write("taken later");
  await r.advance(3000);
  assert.deepEqual(r.seen, [], "nobody said that the review was retired");
  r.helper.pollStatus = 200;
  r.helper.appendStatus = 200;
  await r.advance(30000);
  assert.equal(r.sync.status().queued, 0, "the words were posted");
});

test("a post whose answer names none of its events was not stored, and is tried again with a pause", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.blank = true;
  r.write("never named");
  const before = r.helper.asked["/events"] || 0;
  await r.advance(12000);
  assert.ok(r.helper.asked["/events"] - before < 20, "posts in 12 seconds: " + (r.helper.asked["/events"] - before));
  assert.deepEqual(r.seen, [NOT_STORED]);
  assert.equal(r.sync.status().status, overlay.STATUS.KEPT_LOCALLY);
  r.helper.blank = false;
  await r.advance(60000);
  assert.deepEqual(r.chips(), []);
  assert.equal(r.sync.status().queued, 0);
});

test("a policy that only reports is not a block", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(1500);
  r.doc.fire("securitypolicyviolation", { effectiveDirective: "connect-src", blockedURI: HELPER, disposition: "report" });
  r.write("still sent");
  await r.advance(3000);
  assert.deepEqual(r.seen, []);
  assert.deepEqual(r.helper.stored, ["still sent"]);
});

test("a helper that needs 31 seconds for every answer is heard in the end", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.delayMs = 31000;
  r.write("slow but stored");
  await r.advance(130000);
  assert.equal(r.sync.status().queued, 0);
  assert.ok(r.helper.asked["/events"] <= 3, "asked " + r.helper.asked["/events"]);
});

test("a beat still answers in the shape its callers read", async (t) => {
  const r = rig(t);
  await r.start();
  let held = null;
  r.sync.heartbeat().then((answer) => {
    held = answer;
  });
  await r.advance(200);
  assert.equal(held.granted, true);
  assert.equal(held.refused, false);
  assert.equal(held.body.session_secret, "s");
  r.helper.mode = "down";
  let missed = null;
  r.sync.heartbeat().then((answer) => {
    missed = answer;
  });
  await r.advance(200);
  assert.deepEqual([missed.granted, missed.refused], [false, false]);
});

// ---------------------------------------------------------------------------
// The whole client: leaving, coming back, sleeping, being replaced
// ---------------------------------------------------------------------------

test("a page back from the browser's cache claims the review again, polls at once and goes on", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(5000);
  r.leave();
  await r.advance(100);
  const claims = r.helper.asked["/window"];
  const polls = r.helper.asked["/replies"];
  await r.advance(60000);
  assert.equal(r.helper.asked["/window"], claims, "a page that has gone says nothing more");
  assert.equal(r.helper.asked["/replies"], polls);
  r.win.fire("pageshow", { persisted: true });
  await r.advance(100);
  assert.equal(r.helper.asked["/replies"], polls + 1);
  assert.equal(r.helper.asked["/window"], claims + 1);
  r.write("typed after coming back");
  await r.advance(12000);
  assert.deepEqual(r.helper.stored, ["typed after coming back"]);
  assert.ok(r.helper.asked["/window"] > claims + 1, "and its beat goes on");
});

test("a computer that slept says nothing when Lahe is there, with a request open or without one", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  await r.clockJumps(3600000);
  await r.advance(20000);
  r.helper.delayMs = 3000;
  await r.advance(1500);
  await r.clockJumps(3600000);
  await r.advance(40000);
  assert.deepEqual(r.seen, []);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
});

test("words a slow helper has had for ten seconds are no longer called stored, and are again when it has them", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.delayMs = 12000;
  r.write("on its way");
  await r.advance(9900);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
  await r.advance(200);
  assert.notEqual(r.sync.status().status, overlay.STATUS.STORED);
  await r.advance(4000);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
});

test("losing the review to another window says nothing about storage", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.secret = "another window's";
  await r.advance(20000);
  assert.equal(r.sync.isReadOnly(), true);
  assert.deepEqual(r.seen, ["SECOND_WINDOW_REFUSED"]);
  const queued = r.sync.status().queued;
  const mine = record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "x", page_origin: PAGE, page_path: "/plan" });
  r.store.markAcknowledged(REVIEW, [mine]);
  r.write("typed in a window that may not write");
  for (const change of [r.sync.deleteItem, r.sync.closeItem, r.sync.markReplySeen]) {
    assert.equal(change(Object.assign({}, r.store.read(REVIEW)[0], { reply: { status: "handled", at: "2026-01-01T00:00:00.000Z" } })), null);
  }
  assert.equal(r.sync.status().queued, queued);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
});

test("a minute with Lahe away costs a claim every ten seconds, not one every second", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.helper.mode = "down";
  const claims = r.helper.asked["/window"];
  await r.advance(60000);
  assert.ok(r.helper.asked["/window"] - claims <= 7, String(r.helper.asked["/window"] - claims));
});

for (const [when, retireAt] of [["when it opens", 0], ["while it is open", 5000]]) {
  test("health says the review is retired " + when + ": the page says so, keeps the words, and posts no more", async (t) => {
    const r = rig(t);
    const retire = () => {
      r.helper.retired = true;
      // The origin check refuses such a page before its request is read.
      r.helper.mode = "refusing";
    };
    if (!retireAt) retire();
    await r.start();
    if (retireAt) {
      await r.advance(retireAt);
      retire();
    }
    await r.advance(2000);
    assert.deepEqual(r.seen, [RETIRED]);
    const posts = r.helper.asked["/events"];
    r.write("too late");
    await r.advance(60000);
    assert.equal(r.helper.asked["/events"], posts);
    assert.deepEqual(r.chips(), [RETIRED]);
    assert.equal(r.sync.status().queued, 1);
  });
}

test("an older helper gets none of what an earlier load left queued, and all of it once it is replaced", async (t) => {
  const backing = memoryStorage();
  const earlier = storeModule.createStore({ locks: null, backing });
  earlier.queueEvent(REVIEW, { event_id: "ev_left", item: "it_left", event: "item.ready", draft: false, record: { note: "left" } });
  const r = rig(t, { backing });
  r.helper.contract = protocol.SERVICE_CONTRACT - 1;
  await r.start();
  await r.advance(30000);
  assert.equal(r.helper.asked["/events"], undefined);
  assert.equal(r.sync.isReadOnly(), true);
  r.helper.contract = protocol.SERVICE_CONTRACT;
  await r.advance(12000);
  assert.deepEqual(r.helper.stored, ["left"]);
  assert.equal(r.sync.isReadOnly(), false);
  assert.deepEqual(r.chips(), []);
});

test("work held by the reviewer is not called stuck, and a press on Hold twice loses nothing", async (t) => {
  const r = rig(t);
  await r.start();
  await r.advance(3000);
  r.store.setHeld(REVIEW, true);
  r.write("held");
  await r.advance(60000);
  assert.deepEqual(r.seen, []);
  assert.equal(r.sync.status().status, overlay.STATUS.STORED);
  r.store.setHeld(REVIEW, false);
  r.sync.flush({ force: true });
  await r.advance(200);
  assert.deepEqual(r.helper.stored, ["held"]);
});

test("a page's own listeners that throw break no post, no poll and no beat", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000000 });
  const store = storeModule.createStore({ locks: null, backing: memoryStorage() });
  const asked = [];
  const fail = () => {
    throw new Error("listener");
  };
  const sync = syncModule.createSync({
    review: REVIEW,
    token: "t",
    serverOrigin: HELPER,
    store,
    document: null,
    window: null,
    fetch: async (url, init) => {
      asked.push(String(url));
      const sent = init.body ? JSON.parse(init.body) : {};
      const body = {
        accepted: (sent.events || []).map((e) => e.event_id),
        granted: true,
        session_secret: "s",
        seq: 1,
        events: [{ event_id: "r1" }],
        agent_liveness: { state: "none" },
        stamp_carriable: true
      };
      return { ok: true, status: 200, json: async () => body };
    },
    onStatus: fail, onAgentLiveness: fail, onStampCarriable: fail, onFailure: fail, onRecovered: fail, onReplies: fail,
    onAcknowledged: fail, onItemRefused: fail, onLimit: fail, onRefused: fail, onHeld: fail, isBusy: fail, onPageChanged: fail
  });
  t.after(() => sync.stop());
  sync.start();
  const item = record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "n", page_origin: PAGE, page_path: "/plan" });
  store.write(REVIEW, item);
  sync.recordItem(item, { immediate: "ready" });
  for (let i = 0; i < 250; i += 1) {
    t.mock.timers.tick(100);
    for (let j = 0; j < 30; j += 1) await Promise.resolve();
  }
  assert.equal(store.pendingCount(REVIEW), 0);
  assert.ok(asked.filter((url) => url.includes("/replies")).length >= 20);
  assert.ok(asked.filter((url) => url.includes("/window")).length >= 3);
  assert.equal(sync.status().cursor, 1, "an answer that always throws is let go after three tries");
});
