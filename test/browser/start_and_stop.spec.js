/*
read-when: Changing how Lahe starts on a page, comes back when the page takes its host away, moves with a client-side visit, or goes away.
*/

// Starting, staying on the page, and going away: the joins that a unit test of
// one module cannot see. Each case but those marked "holds" fails on the bundle
// from before the slice that added this file.
//
// The spec serves its own pages, so that a page can change between two loads,
// hold back a stylesheet, or fight Lahe over its host. Where Lahe's server only
// has to answer, a stand-in answers inside the page (answerInPage); the queue
// case runs the real one.

"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { test, expect, pollPage, pollUntil, placeCaret, startService, SERVICE_ENTRY } = require("../helpers");
const { layerBundle } = require("./support/bundles");
const { scriptTagFor, BUNDLE_ROUTE } = require("./support/with_layer");
const protocol = Object.assign({}, require("../../src/contract/routes.ts"), require("../../src/contract/script-tag.ts"));
const { createFixtures } = require("../support/data/record-fixtures.ts");
const stateDirModule = require("../../src/server/store/state-dir.ts");

const NO_SERVER = "http://127.0.0.1:1";
const API = protocol.route("events.append").path.replace(/\/events$/, "");
const PARAGRAPHS = [
  "The third week is where a comeback stops being about willpower.",
  "Easy days should feel easy enough to hold a conversation the whole way round.",
  "A training log is the cheapest coach there is, and the most honest."
];
const RAIL_CHORD = "ControlOrMeta+Shift+Digit1";

let site;
let reviews = 0;

/** A small site of its own: `site.docs[path]` is a body, `site.files[path]` an answer. */
async function startSite() {
  const bundle = await layerBundle();
  const made = { docs: {}, files: {}, origin: null };
  const server = http.createServer((request, response) => {
    const where = new URL(request.url, "http://site").pathname;
    if (where === BUNDLE_ROUTE) {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(bundle);
      return;
    }
    if (made.files[where]) {
      made.files[where](response);
      return;
    }
    const doc = made.docs[where];
    response.writeHead(doc ? 200 : 404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    response.end(doc ? doc() : "nothing here");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  made.origin = "http://127.0.0.1:" + server.address().port;
  made.close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return made;
}

function article(paragraphs) {
  return "<main>" + paragraphs.map((words, at) => '<p id="p' + (at + 1) + '">' + words + "</p>").join("") + "</main>";
}

/** Put a page on the site and say where it is. Lahe's tag is its last element. */
function putDoc(options) {
  reviews += 1;
  const config = Object.assign(
    { review: "start-stop-" + process.pid + "-" + reviews, token: "start-stop-token", helper: NO_SERVER },
    options && options.config
  );
  const where = "/doc-" + reviews + ".html";
  const state = { head: "", body: article(PARAGRAPHS), before: "" };
  Object.assign(state, options && options.page);
  site.docs[where] = () =>
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Start and stop</title>' +
    state.head +
    "</head><body>" +
    state.body +
    state.before +
    scriptTagFor(config) +
    "</body></html>";
  return { config, where, state, url: site.origin + where };
}

function errorsOn(page) {
  const errors = [];
  // A recursion that ran out of stack was seen once in Firefox and never again,
  // and its message alone says nothing. So that one is kept with its stack.
  page.on("pageerror", (error) => errors.push(/recursion|call stack/i.test(error.message) ? String(error.stack || error.message) : error.message));
  return errors;
}

function booted(page, options) {
  return pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, { message: "Lahe to start", ...options });
}

function settled(page, options) {
  return pollPage(page, () => window.__lahe.settled() === true, undefined, { message: "the page to settle", timeoutMs: 20000, ...options });
}

/** For a wait while a stylesheet is pending, when the page may draw no frames. */
const BY_THE_CLOCK = { polling: 100 };

async function open(page, options) {
  const doc = putDoc(options);
  await page.goto(doc.url);
  await booted(page);
  return doc;
}

/**
 * Lahe's server, answered inside the page. `window.__server` holds what it says:
 * `refuse` turns the window's claim away, `deposed` takes the review from a window
 * that has it, `events` go out with the next poll.
 */
function answerInPage(page, said) {
  return page.addInitScript(
    ({ origin, base, said }) => {
      const server = Object.assign({ refuse: false, carriable: null, events: [], seq: 1, posted: [], hold: null }, said);
      window.__server = server;
      const real = window.fetch.bind(window);
      const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      window.fetch = async (input, init) => {
        const url = String(typeof input === "string" ? input : input.url);
        if (!url.startsWith(origin)) return real(input, init);
        const route = url.slice(origin.length).split("?")[0].replace(base, "");
        if (route === "/events") {
          const { events } = JSON.parse(init.body);
          server.posted.push(...events);
          server.seq += events.length;
          return json({ accepted: events.map((event) => event.event_id), rejected: [], seq: server.seq });
        }
        if (route === "/window") {
          if (server.deposed) return json({ granted: false, deposed: true, reason: "another window took it.", heartbeat_seconds: 1 });
          if (server.refuse) return json({ granted: false, reason: "another window has it.", heartbeat_seconds: 1 });
          return json({ granted: true, session_secret: "stand-in", heartbeat_seconds: 1, quiet_heartbeat_seconds: 1 });
        }
        if (route === "/replies") {
          if (server.hold) await server.hold;
          const events = server.events.splice(0);
          return json({ events, seq: server.seq, target_mtime: null, stamp_carriable: server.carriable, agent_liveness: null });
        }
        return json({ ok: true, records: [], others: [] });
      };
    },
    { origin: NO_SERVER, base: API, said: said || {} }
  );
}

/** Puts one record into the browser's storage before Lahe starts on the page. */
async function keepRecord(page, doc, item) {
  await page.goto(site.origin + "/nothing");
  await page.evaluate(
    ({ review, record }) => {
      localStorage.setItem("lahe.item.v2:" + review + ":" + record.id, JSON.stringify(record));
      localStorage.setItem("lahe.index.v2:" + review, JSON.stringify({ ids: [record.id], removed: [] }));
    },
    { review: doc.config.review, record: item }
  );
}

/** The reviewer's own gestures. */
async function comment(page, selector, words) {
  await page.evaluate((sel) => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(sel));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  }, selector);
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, { message: "a comment box to open" });
  await page.keyboard.type(words);
  await page.keyboard.press("ControlOrMeta+Enter");
  return idOf(page, "note", words);
}

/** The id of the ready record whose `field` holds these words, once there is one. */
async function idOf(page, field, words) {
  const find = (asked) => {
    const found = window.__lahe.allItems().find((item) => item.state === "ready" && String(item[asked.field]).includes(asked.words));
    return found ? found.id : null;
  };
  await pollPage(page, find, { field, words }, { message: "a ready record that says " + words });
  return page.evaluate(find, { field, words });
}

async function edit(page, selector, words) {
  await placeCaret(page, { selector, offset: 0 });
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await pollPage(page, () => window.__lahe.isEditing(), undefined, { message: "the block to open" });
  await page.keyboard.type(words);
  await page.keyboard.press("Escape");
  return idOf(page, "after", words.trim());
}

function answered(id, more) {
  return Object.assign(
    {
      event: "reply.folded",
      item: id,
      rev: 1,
      accepted: true,
      state: "handled",
      ts: new Date().toISOString(),
      reply: { status: "handled", agent: "claude", text: "Done.", files: [] }
    },
    more
  );
}

const hosts = (page) => page.evaluate(() => document.querySelectorAll("#" + window.__lahe.rootId).length);
const cards = (page) => page.evaluate(() => window.__lahe.cardIds());
const painted = (page) => page.evaluate(() => window.__lahe.handle.comments.highlights.paintedIds());
const text = (page, selector) => page.evaluate((sel) => document.querySelector(sel).textContent.replace(/\u00a0/g, " "), selector);

/** Notes on the whole page, enough of them to scroll the pane. */
function fillRail(page, count) {
  return page.evaluate((many) => {
    for (let i = 0; i < many; i += 1) window.__lahe.handle.comments.mintReadyNote("Note number " + i, window.__lahe.page());
  }, count);
}

function swapBody(page, body) {
  return page.evaluate((html) => {
    const next = document.createElement("body");
    next.innerHTML = html;
    document.body.replaceWith(next);
  }, body);
}

/**
 * Keeps an account of what is bound and what is waiting on the page, and breaks
 * the browser call Lahe makes at a given place in the row of all of them.
 */
function countAndBreak() {
  const bound = [];
  const waiting = new Map();
  const soon = window.setTimeout.bind(window);
  const { addEventListener, removeEventListener } = EventTarget.prototype;
  const isPages = (target) => target === window || target instanceof Document || target === document.documentElement || target === document.body;
  const same = (one, target, type, run, how) =>
    one.target === target && one.type === type && one.run === run && one.capture === (typeof how === "object" && how ? how.capture === true : how === true);
  EventTarget.prototype.addEventListener = function (type, run, how) {
    const target = this || window;
    if (isPages(target) && !bound.some((one) => same(one, target, type, run, how))) {
      const entry = { target, type, run, capture: typeof how === "object" && how ? how.capture === true : how === true };
      bound.push(entry);
      if (how && how.signal) how.signal.addEventListener("abort", () => bound.splice(bound.indexOf(entry), 1));
    }
    return addEventListener.call(target, type, run, how);
  };
  EventTarget.prototype.removeEventListener = function (type, run, how) {
    const target = this || window;
    const at = bound.findIndex((one) => same(one, target, type, run, how));
    if (at !== -1) bound.splice(at, 1);
    return removeEventListener.call(target, type, run, how);
  };
  for (const [ask, drop, name] of [
    ["setTimeout", "clearTimeout", "timer"],
    ["setInterval", "clearInterval", "interval"],
    ["requestAnimationFrame", "cancelAnimationFrame", "frame"]
  ]) {
    const asked = window[ask].bind(window);
    const dropped = window[drop].bind(window);
    window[ask] = (run, ms, ...rest) => {
      const id = asked((...args) => {
        if (ask !== "setInterval") waiting.delete(name + id);
        run(...args);
      }, ms, ...rest);
      waiting.set(name + id, name + " of " + ((new Error().stack.split("\n").slice(2).find((line) => /at \S*[a-z]\S* \(http/.test(line)) || "").trim().split(" ")[1] || "the page"));
      return id;
    };
    window[drop] = (id) => {
      waiting.delete(name + id);
      dropped(id);
    };
  }

  const breaker = { at: 0, count: 0, stack: null };
  const calls = [
    [Document.prototype, "createElement"], [Document.prototype, "createRange"], [Document.prototype, "createTreeWalker"],
    [Document.prototype, "querySelector"], [Document.prototype, "querySelectorAll"], [Document.prototype, "getElementsByTagName"],
    [Element.prototype, "querySelector"], [Element.prototype, "querySelectorAll"], [Element.prototype, "attachShadow"],
    [Element.prototype, "append"], [Element.prototype, "getBoundingClientRect"], [Node.prototype, "appendChild"],
    [Node.prototype, "getRootNode"], [Storage.prototype, "getItem"], [Storage.prototype, "setItem"],
    [EventTarget.prototype, "addEventListener"], [MutationObserver.prototype, "observe"], [MessagePort.prototype, "postMessage"],
    [LockManager.prototype, "request"], [window, "getComputedStyle"], [window, "matchMedia"], [window, "setTimeout"],
    [window, "setInterval"], [window, "requestAnimationFrame"], [window, "fetch"]
  ];
  for (const [owner, name] of calls) {
    const real = owner[name];
    owner[name] = function (...args) {
      if (breaker.at > 0) {
        breaker.count += 1;
        if (breaker.count === breaker.at) {
          const error = new Error("broke " + name);
          breaker.stack = error.stack;
          throw error;
        }
      }
      return real.apply(this === undefined ? window : this, args);
    };
  }
  window.__breaker = breaker;
  window.__nextTurn = () => new Promise((next) => soon(next, 5));
  window.__left = () => ({
    bound: bound.map(({ target, type }) => (target === window ? "window" : target.nodeName || "document") + " " + type).sort(),
    waiting: [...waiting.values()].sort(),
    markup: document.documentElement.outerHTML,
    lahe: typeof window.__lahe,
    pushState: history.pushState === History.prototype.pushState
  });
}

test.beforeAll(async () => {
  site = await startSite();
});

test.afterAll(async () => {
  await site.close();
});

test.describe("a page that takes the host away", () => {
  test("whoever asks for the surface while the host is off the page gets the first one", async ({ page }) => {
    const errors = errorsOn(page);
    await open(page);
    const id = await comment(page, "#p1", "Name the week.");
    const same = await page.evaluate(() => {
      const { surface } = window.__lahe.handle.comments.highlights;
      const first = surface().host;
      first.remove();
      return surface().host === first;
    });
    expect(same).toBe(true);
    await expect.poll(() => hosts(page)).toBe(1);
    expect(await page.evaluate(() => window.__lahe.handle.comments.highlights.surface().host.isConnected)).toBe(true);
    expect(await cards(page)).toContain(id);
    expect(await page.evaluate(() => window.__lahe.rail.cardNode(window.__lahe.cardIds()[0]).isConnected)).toBe(true);
    expect(errors).toEqual([]);
  });

  test("a swapped body gives back the pane's scroll and the focus in the note", async ({ page }) => {
    await open(page);
    await fillRail(page, 30);
    await page.evaluate(() => {
      window.__lahe.rail.collapse(false);
      window.__lahe.handle.tab().focusNote();
    });
    await page.keyboard.type("Half a thought");
    // Firefox scrolls to the caret some frames after a key, over a position set
    // in between. So it is set until it stays.
    const setScroll = () =>
      page.evaluate(async () => {
        window.__lahe.rail.tabBody("active").scrollTop = 150;
        for (let frames = 0; frames < 2; frames += 1) await new Promise(requestAnimationFrame);
        return window.__lahe.rail.railState().scroll;
      });
    await expect.poll(setScroll).toBe(150);
    const before = await page.evaluate(() => ({ rail: window.__lahe.rail.railState().scroll, box: window.__lahe.rail.activeElementInfo() }));
    expect(before.rail).toBe(150);
    expect(before.box.value).toBe("Half a thought");

    await swapBody(page, article(PARAGRAPHS));

    await expect.poll(() => hosts(page)).toBe(1);
    await expect.poll(() => page.evaluate(() => window.__lahe.rail.railState().scroll)).toBe(150);
    const after = await page.evaluate(() => window.__lahe.rail.activeElementInfo());
    expect(after).toEqual(before.box);
    await page.keyboard.type(", kept");
    expect((await page.evaluate(() => window.__lahe.rail.activeElementInfo())).value).toBe("Half a thought, kept");
  });

  test("a page that took the focus itself keeps it", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.__lahe.rail.collapse(false);
      window.__lahe.handle.tab().focusNote();
      const next = document.createElement("body");
      next.innerHTML = '<input id="mine">';
      document.body.replaceWith(next);
      document.getElementById("mine").focus();
    });
    await expect.poll(() => hosts(page)).toBe(1);
    expect(await page.evaluate(() => document.activeElement.id)).toBe("mine");
  });

  // The page takes the host out at every change. The limit on its rounds is only
  // there so that a Lahe which never steps back fails this test and not the run.
  const FIGHT =
    "<script>window.__rounds = 0; window.__fight = false;" +
    "new MutationObserver(function () {" +
    '  var host = window.__fight && window.__rounds < 4000 && document.getElementById("lahe-surface-root");' +
    "  if (host) { window.__rounds += 1; host.remove(); }" +
    "}).observe(document.documentElement, { childList: true, subtree: true });</script>";

  test("a page that removes the host at every change does not freeze, and has the rail back once it stops", async ({ page }) => {
    await open(page, { page: { before: FIGHT } });
    const rounds = await page.evaluate(
      () =>
        new Promise((done) => {
          const turn = new MessageChannel();
          turn.port1.onmessage = () => done(window.__rounds);
          turn.port2.postMessage(null);
          window.__fight = true;
          document.body.append(document.createElement("i"));
        })
    );
    expect(rounds, "rounds before the page had a turn of its own").toBeLessThanOrEqual(6);
    await pollPage(page, (was) => window.__rounds > was, rounds, { message: "Lahe to try again after its wait" });
    await page.evaluate(() => {
      window.__fight = false;
    });
    await expect.poll(() => hosts(page), { timeout: 10000 }).toBe(1);
  });

  test("the chord that opens the rail puts the host back at once, whatever the wait", async ({ page }) => {
    await open(page, { page: { before: FIGHT } });
    await page.evaluate(() => {
      window.__lahe.rail.collapse(true);
      window.__fight = true;
      document.body.append(document.createElement("i"));
    });
    await pollPage(page, () => window.__rounds >= 7, undefined, { message: "the second wait to begin" });
    const seen = await page.evaluate(() => {
      window.__fight = false;
      const chord = { key: "!", code: "Digit1", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true };
      const absent = document.getElementById(window.__lahe.rootId) === null;
      document.body.dispatchEvent(new KeyboardEvent("keydown", chord));
      return { absent, back: document.getElementById(window.__lahe.rootId) !== null, open: !window.__lahe.rail.isCollapsed() };
    });
    expect(seen).toEqual({ absent: true, back: true, open: true });
  });

  test("an element of the page with Lahe's own id does not stop it", async ({ page }) => {
    const errors = errorsOn(page);
    const doc = putDoc({ page: { body: article(PARAGRAPHS) + '<div id="lahe-surface-root">the page\'s own</div>' } });
    await page.goto(doc.url);
    await booted(page);
    const id = await comment(page, "#p1", "Name the week.");
    expect(await cards(page)).toContain(id);
    expect(await page.evaluate(() => window.__lahe.rail.cardNode(window.__lahe.cardIds()[0]).isConnected)).toBe(true);
    expect(await text(page, "#lahe-surface-root")).toBe("the page's own");
    expect(errors).toEqual([]);
  });
});

test.describe("moving inside an app", () => {
  test("a move leaves no card and no mark of the page that was left, and coming back shows them", async ({ page }) => {
    await answerInPage(page);
    await open(page);
    const done = await comment(page, "#p1", "Name the week.");
    await page.evaluate((event) => window.__server.events.push(event), answered(done));
    await pollPage(page, () => window.__lahe.rail.countFor("done") === 1, undefined, { message: "the answer", timeoutMs: 40000 });
    const open1 = await comment(page, "#p2", "Say who.");
    const edited = await edit(page, "#p3", "Honestly. ");
    await page.evaluate(() => window.__lahe.replayNow());
    const all = [done, open1, edited].sort();
    expect((await cards(page)).sort()).toEqual(all);

    await page.evaluate(() => history.pushState({}, "", "/another-page"));
    expect(await cards(page)).toEqual([]);
    expect(await painted(page)).toEqual([]);
    expect(await page.evaluate(() => ["active", "done"].map((tab) => window.__lahe.rail.countFor(tab)))).toEqual([0, 0]);
    expect(await page.evaluate(() => window.__lahe.allItems().length), "no record is touched").toBe(3);

    await page.evaluate(() => history.back());
    await expect.poll(async () => (await cards(page)).sort()).toEqual(all);
    await expect.poll(() => painted(page)).toEqual([open1]);
    expect(await page.evaluate(() => window.__lahe.handle.doneTab().rowCount())).toBe(1);
  });

  test("holds: a comment and an edit made after a move belong to the page the reader is on", async ({ page }) => {
    await answerInPage(page);
    await open(page);
    const here = () => page.evaluate(() => window.__lahe.items().map((item) => item.id).sort());

    await page.evaluate(() => history.pushState({}, "", "/another-page"));
    const made = [await comment(page, "#p2", "Say who."), await edit(page, "#p3", "Honestly. ")].sort();
    expect(await here(), "on the page they were made on").toEqual(made);

    await page.evaluate(() => history.back());
    await expect.poll(here, "not on the page that was left").toEqual([]);
  });

  test("coming back to a page draws an agent's question below the words it asks about", async ({ page }) => {
    await open(page);
    const asked = await comment(page, "#p1", "Name the week.");
    const words = () => page.evaluate((id) => window.__lahe.rail.cardNode(id).textContent, asked);
    await page.evaluate((event) => {
      window.__lahe.handle.doneTab().applyReplies([event]);
    }, answered(asked, { state: "ready", reply: { status: "question", agent: "claude", text: "Which week?", files: [] } }));
    await page.evaluate(() => {
      const home = location.pathname;
      history.pushState({}, "", "/another-page");
      history.pushState({}, "", home);
    });
    expect(await cards(page)).toEqual([asked]);
    expect((await words()).indexOf("Which week?")).toBeGreaterThan((await words()).indexOf("Name the week."));
  });

  test("a saved edit is back on a swapped body, now and after a later change", async ({ page }) => {
    await open(page);
    const server = article(PARAGRAPHS);
    await edit(page, "#p1", "In short: ");
    await swapBody(page, server);
    await expect.poll(() => text(page, "#p1")).toContain("In short: The third week");
    await page.evaluate((html) => {
      document.querySelector("main").outerHTML = html;
    }, server);
    await expect.poll(() => text(page, "#p1")).toContain("In short: The third week");
  });

  test("a remount on the same page names no card and reads storage a few times", async ({ page }) => {
    await open(page);
    await comment(page, "#p1", "Name the week.");
    const work = await page.evaluate(() => {
      const { store, items } = window.__lahe.handle;
      const [first] = items();
      for (let i = 0; i < 60; i += 1) {
        store.write(window.__lahe.review, Object.assign({}, first, { id: "itm_" + String(i).padStart(24, "0") }));
      }
      window.__lahe.remount("the copies are drawn here");
      const { rail } = window.__lahe;
      const upsert = rail.upsertCard;
      const read = Storage.prototype.getItem;
      const seen = { cards: 0, reads: 0 };
      rail.upsertCard = function () {
        seen.cards += 1;
        return upsert.apply(this, arguments);
      };
      Storage.prototype.getItem = function (key) {
        seen.reads += 1;
        return read.call(this, key);
      };
      window.__lahe.remount("test");
      Storage.prototype.getItem = read;
      rail.upsertCard = upsert;
      return Object.assign(seen, { held: window.__lahe.cardIds().length });
    });
    expect(work.held).toBe(61);
    expect(work.cards, "cards named").toBe(0);
    expect(work.reads, "storage reads").toBeLessThanOrEqual(30);
  });
});

test.describe("what a load says", () => {
  test("a comment that is still lost says so after a reload", async ({ page }) => {
    const doc = await open(page);
    const id = await comment(page, "#p1", "Name the week.");
    doc.state.body = article(["Nothing that was here before.", PARAGRAPHS[1], PARAGRAPHS[2]]);
    const badges = () => page.evaluate((one) => window.__lahe.rail.cardBadges(one).map((badge) => badge.code), id);
    await page.reload();
    await booted(page);
    await settled(page);
    expect(await badges()).toHaveLength(1);
    const first = await badges();
    await page.reload();
    await booted(page);
    await settled(page);
    expect(await badges()).toEqual(first);
  });

  test("with Hold on, a confirmed comment that went lost reads held, not ready", async ({ page }) => {
    await answerInPage(page);
    const doc = await open(page);
    const id = await comment(page, "#p1", "Name the week.");
    await pollPage(page, (one) => window.__lahe.handle.allStore.acknowledgedRev(window.__lahe.review, one) === 1, id, {
      message: "the comment to be stored"
    });
    await page.evaluate(() => window.__lahe.rail.setHeld(true));
    doc.state.body = article(["Nothing that was here before.", PARAGRAPHS[1], PARAGRAPHS[2]]);
    await page.reload();
    await booted(page);
    const told = await page.evaluate(
      (one) =>
        new Promise((done) => {
          const { rail, store } = window.__lahe.handle;
          const upsert = rail.upsertCard;
          rail.upsertCard = function (item) {
            const made = upsert.apply(this, arguments);
            if (item.id === one && item.region.lost) done({ state: rail.getCard(one).state, queued: store.pendingCount(window.__lahe.review) });
            return made;
          };
        }),
      id
    );
    expect(told).toEqual({ state: "held", queued: 1 });
  });

  test("a style that lands late moves the reader once it has landed, and not before", async ({ page }) => {
    const { doc, before, land } = await styledPage(page);
    await page.goto(doc.url, { waitUntil: "commit" });
    await booted(page, BY_THE_CLOCK);
    await settled(page, BY_THE_CLOCK);
    expect(await page.evaluate(() => window.scrollY), "still at the top while the style is on its way").toBe(0);
    land();
    await pollPage(page, () => window.__lahe.style().settled && window.__lahe.style().previewing, undefined, { message: "the style to land" });
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById("s20").getBoundingClientRect().top))).toBe(before);
  });

  test("a reader who scrolled while the style was on its way stays there", async ({ page }) => {
    const { doc, land } = await styledPage(page);
    await page.goto(doc.url, { waitUntil: "commit" });
    await booted(page, BY_THE_CLOCK);
    // A real wheel waits for a frame, and there may be none until the style
    // lands. So the page is told of a wheel and scrolled in the same turn.
    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: 40 }));
      window.scrollTo(0, 40);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(40);
    land();
    await pollPage(page, () => window.__lahe.style().settled && window.__lahe.style().previewing, undefined, { message: "the style to land" });
    expect(await page.evaluate(() => window.scrollY)).toBe(40);
    expect(await page.evaluate(() => sessionStorage.getItem("lahe.viewport.v1")), "and the next load is not moved either").toBe(null);
  });

  test("Lahe that goes away while the style is on its way, or just after it put the reader back, leaves nothing that waits", async ({ page }) => {
    await page.addInitScript(countAndBreak);
    const { doc, land } = await styledPage(page);
    // The browser driver listens on the window too, but not for these.
    const goAway = () =>
      page.evaluate(() => {
        window.__lahe.teardown();
        return window.__left().bound.filter((one) => /^window (scroll|wheel|keydown)$/.test(one));
      });
    await page.goto(doc.url, { waitUntil: "commit" });
    await booted(page);
    expect(await goAway(), "with the style on its way").toEqual([]);
    land();
    await pollPage(page, () => !!document.querySelector("[data-lahe-style-preview]").sheet, undefined, { message: "the style to land" });
    await page.evaluate(() => window.__nextTurn());
    expect(await page.evaluate(() => [window.scrollY, sessionStorage.getItem("lahe.viewport.v1")])).toEqual([0, null]);

    await page.evaluate(
      ({ url, review, where }) => {
        localStorage.removeItem("lahe.style.v1:" + review + ":" + where);
        const mark = { version: 1, exactHref: url, review, x: 0, y: 1500, blockText: "Paragraph number 20 of a long page.", blockOffset: 64 };
        sessionStorage.setItem("lahe.viewport.v1", JSON.stringify(mark));
      },
      { url: doc.url, review: doc.config.review, where: doc.where }
    );
    await page.reload();
    await booted(page);
    expect(await page.evaluate(() => window.__lahe.handle.reload.lastSteady().state().stopped), "the place is being held").toBe(false);
    expect(await goAway(), "just after the reader was put back").toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("style")), "and the page is shown").toBe(null);
  });

  /** A page of thirty paragraphs with a kept style that lands when `land` is called, and a mark that says where the reader was. */
  async function styledPage(page) {
    const words = Array.from({ length: 30 }, (unused, at) => "Paragraph number " + at + " of a long page.");
    const doc = putDoc({
      page: {
        head: '<link rel="stylesheet" href="./.lahe-doc-style.css">',
        body: "<main>" + words.map((one, at) => '<p id="s' + at + '" style="min-height:90px">' + one + "</p>").join("") + "</main>"
      }
    });
    const css = (response, body) => {
      response.writeHead(200, { "Content-Type": "text/css" });
      response.end(body);
    };
    site.files["/.lahe-doc-style.css"] = (response) => css(response, "p { margin: 10px 0; }");
    let answer = null;
    const land = () => css(answer, "p { margin: 30px 0; }");
    site.files["/.lahe-styles/sample/style.css"] = (response) => {
      answer = response;
    };
    site.files["/.lahe-styles/index.json"] = (response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ styles: [{ id: "sample", name: "Sample" }] }));
    };
    const before = 64;
    await page.goto(site.origin + "/.lahe-doc-style.css");
    await page.evaluate(
      ({ url, review, where, block, offset }) => {
        localStorage.setItem("lahe.style.v1:" + review + ":" + where, JSON.stringify({ id: "sample", name: "Sample" }));
        const mark = { version: 1, exactHref: url, review, x: 0, y: 1500, blockText: block, blockOffset: offset };
        sessionStorage.setItem("lahe.viewport.v1", JSON.stringify(mark));
      },
      { url: doc.url, review: doc.config.review, where: doc.where, block: words[20], offset: before }
    );
    return { doc, before, land };
  }

  test("holds: a window that is refused marks no answer as read", async ({ page }) => {
    await answerInPage(page, { refuse: true });
    const doc = putDoc();
    const item = createFixtures({ seed: "start-stop", page: { origin: site.origin, path: doc.where } }).comment({ quote: PARAGRAPHS[0] });
    item.state = "not_handled";
    item.reply = { status: "not_handled", agent: "claude", reason: "No source.", text: null, files: [], at: "2026-09-10T16:30:00.000Z" };
    await keepRecord(page, doc, item);
    await page.goto(doc.url);
    const refused = async () => {
      await booted(page);
      await pollPage(page, () => window.__lahe.handle.sync.isReadOnly(), undefined, { message: "the refusal", timeoutMs: 20000 });
    };
    await refused();
    await page.evaluate(() => window.__lahe.rail.collapse(false));
    await page.reload();
    await refused();
    await settled(page);
    const seen = await page.evaluate(() => ({
      open: !window.__lahe.rail.isCollapsed(),
      read: window.__lahe.handle.allStore.readSeenReplies(window.__lahe.review)
    }));
    expect(seen).toEqual({ open: true, read: {} });
  });

  for (const refuse of [true, false]) {
    test("holds: an edit that a dead page left open is " + (refuse ? "left alone by a window that is refused" : "committed by the window that holds the review"), async ({ page }) => {
      await answerInPage(page, { refuse });
      const doc = putDoc();
      const item = createFixtures({ seed: "start-stop", page: { origin: site.origin, path: doc.where } }).edit({
        state: "draft",
        before: PARAGRAPHS[0],
        after: "Honestly. " + PARAGRAPHS[0]
      });
      await keepRecord(page, doc, item);
      await page.goto(doc.url);
      await booted(page);
      await pollPage(page, (no) => { const { sync } = window.__lahe.handle; return no ? sync.isReadOnly() : sync.lockState().serverGranted; }, refuse, { message: "the answer to the claim", timeoutMs: 20000 });
      await settled(page);
      expect(await page.evaluate((id) => window.__lahe.itemById(id).state, item.id)).toBe(refuse ? "draft" : "ready");
    });
  }

  test("a window that was refused runs the page check when it gets the review", async ({ page }) => {
    const errors = errorsOn(page);
    await answerInPage(page, { refuse: true });
    const doc = putDoc();
    const fixtures = createFixtures({ seed: "start-stop", page: { origin: site.origin, path: doc.where } });
    const item = fixtures.edit({ before: "Something else.", after: PARAGRAPHS[0] });
    item.region = Object.assign({}, item.region, { ref: { stamp: "e-1a2b3c" }, lost: null });
    item.state = "handled";
    item.reply = { status: "handled", agent: "claude", reason: null, text: null, files: [], at: "2026-09-10T16:30:00.000Z" };
    await keepRecord(page, doc, item);
    await page.goto(doc.url);
    await booted(page);
    await pollPage(page, () => window.__lahe.handle.sync.isReadOnly(), undefined, { message: "the refusal", timeoutMs: 20000 });
    await settled(page);
    // The server says only now that the source can hold an id.
    await page.evaluate(() => {
      window.__server.carriable = true;
      return window.__lahe.handle.sync.poll();
    });
    expect(await page.evaluate(() => window.__lahe.handle.sync.stampCarriable())).toBe(true);
    expect(await page.evaluate(() => window.__lahe.counters.revertReopens)).toBe(0);
    await page.evaluate(() => {
      window.__server.refuse = false;
      return window.__lahe.handle.sync.takeover();
    });
    await expect.poll(() => page.evaluate(() => window.__lahe.counters.revertReopens)).toBe(1);
    expect(errors).toEqual([]);
  });

  test("holds: a deleted held comment leaves the count at once, and an edit's card reads held at once", async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.__lahe.rail.setHeld(true));
    const first = await comment(page, "#p1", "Name the week.");
    await comment(page, "#p2", "Say who.");
    expect(await page.evaluate(() => window.__lahe.rail.heldCount())).toBe(2);
    const left = await page.evaluate((id) => {
      window.__lahe.handle.comments.remove(id);
      return window.__lahe.rail.heldCount();
    }, first);
    expect(left).toBe(1);
    const edited = await edit(page, "#p3", "Honestly. ");
    expect(await page.evaluate((id) => window.__lahe.rail.getCard(id).state, edited)).toBe("held");
  });
});

// The real server, on a port and in a state folder of its own, stopped by the
// process that was started here.
test.describe("a change that a full storage kept from the queue", () => {
  const REVIEW = "never-queued-review";
  const SESSION = "s_never_queued";
  let server = null;

  test.beforeEach(async () => {
    server = await startService({
      entry: SERVICE_ENTRY,
      args: ["--port", "0"],
      reviews: [REVIEW],
      reviewSessions: { [REVIEW]: SESSION },
      allowedOrigins: [site.origin]
    });
  });

  test.afterEach(async () => {
    await server.stop();
  });

  const linesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
  const inReview = (name) => path.join(server.stateDir, "reviews", REVIEW, name);
  const readyPosts = (id) => linesOf(inReview("events.jsonl")).filter((event) => event.event === "item.ready" && event.item === id);
  const wakes = (id) => linesOf(stateDirModule.wakeLogPath(server.stateDir, SESSION)).filter((line) => line.item === id);
  const onServer = (id) => {
    if (!fs.existsSync(inReview("review.json"))) return null;
    const { pages } = JSON.parse(fs.readFileSync(inReview("review.json"), "utf8"));
    return pages.flatMap((one) => one.items).find((item) => item.id === id) || null;
  };

  /** The page, with a queue that a test can fill: `window.__full` refuses the next write of it. */
  async function openReal(page) {
    await page.addInitScript(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.__full && String(key).startsWith("lahe.outbox.v1:")) throw new DOMException("full", "QuotaExceededError");
        return write.call(this, key, value);
      };
    });
    await open(page, { config: { review: REVIEW, token: server.tokenFor(REVIEW), helper: server.url } });
    await pollPage(page, () => window.__lahe.status() === "stored", undefined, { message: "the server to answer" });
  }

  const fill = (page, full) =>
    page.evaluate((on) => {
      window.__full = on;
    }, full);
  const chips = (page) => page.evaluate(() => window.__lahe.failures().map((chip) => chip.code));

  test("is sent after the next answer, once", async ({ page }) => {
    const errors = errorsOn(page);
    await openReal(page);
    await fill(page, true);
    const id = await comment(page, "#p1", "Name the week.");
    expect(await chips(page)).toContain("STORAGE_QUOTA");
    expect(onServer(id)).toBe(null);
    await fill(page, false);
    await pollUntil(() => onServer(id), { message: "the comment to reach the server" });
    expect(onServer(id).state).toBe("ready");
    await pollUntil(() => wakes(id).length > 0, { message: "the agent to be woken" });
    expect(readyPosts(id)).toHaveLength(1);
    expect(wakes(id)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test("is sent after a reload", async ({ page }) => {
    await openReal(page);
    await fill(page, true);
    const id = await comment(page, "#p1", "Name the week.");
    await page.reload();
    await booted(page);
    await pollUntil(() => onServer(id), { message: "the comment to reach the server" });
    await pollUntil(() => wakes(id).length > 0, { message: "the agent to be woken" });
    expect(wakes(id)).toHaveLength(1);
  });

  test("records without a mark that the server has them are sent once more, wake nobody again, and reopen nothing", async ({ page }) => {
    await openReal(page);
    const waiting = await comment(page, "#p1", "Name the week.");
    const done = await comment(page, "#p2", "Say who.");
    await pollUntil(() => wakes(waiting).length === 1 && wakes(done).length === 1, { message: "the agent to be woken for both" });
    const answer = { item: done, rev: 1, status: "handled", agent: "claude", text: "Done." };
    fs.appendFileSync(inReview("replies-claude.jsonl"), JSON.stringify(answer) + "\n");
    await pollPage(page, (id) => window.__lahe.itemById(id).state === "handled", done, { message: "the answer", timeoutMs: 40000 });

    // What a page from before the marks left behind, in a browser that never
    // heard the answer.
    await page.evaluate(
      ({ review, id }) => {
        const key = "lahe.item.v2:" + review + ":" + id;
        const item = JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify(Object.assign(item, { state: "ready", reply: null })));
        localStorage.removeItem("lahe.acked.v1:" + review);
      },
      { review: REVIEW, id: done }
    );
    await page.reload();
    await booted(page);
    await pollUntil(() => readyPosts(waiting).length === 2 && readyPosts(done).length === 2, { message: "both to be sent again" });
    await pollPage(page, (id) => window.__lahe.itemById(id).state === "handled", done, {
      message: "the answer to be heard again",
      timeoutMs: 40000
    });
    expect(wakes(waiting)).toHaveLength(1);
    expect(wakes(done)).toHaveLength(1);
    expect(onServer(done).state).toBe("handled");
    expect(onServer(waiting).state).toBe("ready");

    await page.reload();
    await booted(page);
    await page.evaluate(() => window.__lahe.handle.sync.poll());
    expect(readyPosts(waiting), "and never a third time").toHaveLength(2);
  });
});

test.describe("a start that fails", () => {
  const LAHES_SCRIPT = '<script src="' + BUNDLE_ROUTE + '"></script>';
  const quietly = (body) =>
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Start and stop</title></head><body>' + body + LAHES_SCRIPT + "</body></html>";

  // A part that fails leaves what the parts before it made. So every call into the
  // browser is broken once, from the first to the last of a start, which puts a
  // failure into each part's maker and between any two of them. The page is the
  // same one all along: whatever one start leaves, the next check sees.
  for (const [what, prepare] of [
    ["a page without a record", async () => undefined],
    [
      "a page with a comment and an edit to put back",
      async (page) => {
        await comment(page, "#p1", "Name the week.");
        await edit(page, "#p2", "Edited. ");
      }
    ]
  ]) {
    test("whatever call breaks it, a start leaves the page as it was: " + what, async ({ page }) => {
      test.setTimeout(120000);
      const doc = await open(page);
      await prepare(page);
      site.docs[doc.where] = () => quietly(article(PARAGRAPHS));
      await page.addInitScript(countAndBreak);
      await page.goto(doc.url);
      const found = await page.evaluate(async ({ review, token, helper }) => {
        const { boot, booted } = window.LAHE.layer;
        const breaker = window.__breaker;
        let clean = JSON.stringify(window.__left());
        const makers = new Set();
        const found = { failed: 0, whole: false, dirty: [], wrong: [], makers: [], locks: null };
        for (let at = 1; !found.whole; at += 1) {
          Object.assign(breaker, { at, count: 0, stack: null });
          let error = null;
          try {
            boot({ review, token, helper });
          } catch (thrown) {
            error = thrown;
          }
          breaker.at = 0;
          if (error !== null) {
            found.failed += 1;
            // Chromium writes "at maker (", Firefox and WebKit "maker@".
            for (const [, maker] of (breaker.stack || "").matchAll(/(?:at |^)(create\w+|install|start\w*|bind\w+|watchPage)(?: \(|@)/gm)) makers.add(maker);
            if (!String(error.message).startsWith("broke ") || booted() !== null) found.wrong.push(at + ": " + error.message);
          } else {
            found.whole = breaker.stack === null;
            booted().teardown();
          }
          // A request that is given up ends in a turn of its own, and its timer with it.
          for (let turn = 0; turn < 60 && JSON.stringify(window.__left()) !== clean; turn += 1) await window.__nextTurn();
          if (JSON.stringify(window.__left()) !== clean) {
            found.dirty.push({ at, broke: (breaker.stack || "").split("\n").slice(0, 8), left: window.__left() });
            clean = JSON.stringify(window.__left());
            if (found.dirty.length > 9) break;
          }
        }
        found.makers = [...makers];
        for (let turn = 0; turn < 100 && found.locks !== 0; turn += 1) {
          await window.__nextTurn();
          found.locks = (await navigator.locks.query()).held.length;
        }
        return found;
      }, doc.config);
      expect(found.dirty).toEqual([]);
      expect(found.wrong).toEqual([]);
      expect(found.locks, "the lock on the review").toBe(0);
      expect(found.whole, "the last start, with nothing broken").toBe(true);
      expect(found.failed).toBeGreaterThan(300);
      expect(found.makers).toEqual(
        expect.arrayContaining([
          "bindRailChords", "createComments", "createEditing", "createPieces", "createReaderActivity", "createRecordBook",
          "createStyleSwitch", "createSurfaceKeeper", "install", "startSync", "watchPage"
        ])
      );
    });
  }

  test("the page's own start that fails says why once, and a copy that comes later starts", async ({ page }) => {
    const errors = errorsOn(page);
    await page.addInitScript(() => {
      const { observe } = MutationObserver.prototype;
      MutationObserver.prototype.observe = () => {
        throw new Error("no watching today");
      };
      window.__mend = () => {
        MutationObserver.prototype.observe = observe;
      };
    });
    const doc = putDoc();
    await page.goto(doc.url);
    await expect.poll(() => errors).toEqual(["no watching today"]);
    const left = () =>
      page.evaluate((chord) => {
        const event = new KeyboardEvent("keydown", chord);
        document.body.dispatchEvent(event);
        return {
          taken: event.defaultPrevented,
          lahe: typeof window.__lahe,
          booted: window.LAHE.layer.booted(),
          drawn: document.querySelectorAll("[data-lahe], #lahe-surface-root").length
        };
      }, { key: "!", code: "Digit1", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    expect(await left()).toEqual({ taken: false, lahe: "undefined", booted: null, drawn: 0 });

    await page.evaluate(
      ({ src, attrs }) => {
        window.__mend();
        const script = document.createElement("script");
        script.src = src;
        for (const [name, value] of attrs) script.setAttribute(name, value);
        document.body.append(script);
      },
      {
        src: BUNDLE_ROUTE,
        attrs: [
          [protocol.SCRIPT_ATTR.REVIEW, doc.config.review],
          [protocol.SCRIPT_ATTR.TOKEN, doc.config.token],
          [protocol.SCRIPT_ATTR.HELPER, doc.config.helper]
        ]
      }
    );
    await booted(page);
    await comment(page, "#p1", "Name the week.");
    expect(errors).toEqual(["no watching today"]);
  });
});

test.describe("where Lahe starts, and what it shows of itself", () => {
  // The refusal of an address that is not loopback broke a document opened from
  // disk, which is a supported case. This is the guard against its coming back.
  test("holds: a page of another host and a page opened from disk both start", async ({ page }, testInfo) => {
    const doc = putDoc();
    const html = site.docs[doc.where]();
    const bundle = await layerBundle();
    await page.route("http://example.test/**", (route) =>
      route.request().url().endsWith(BUNDLE_ROUTE)
        ? route.fulfill({ contentType: "text/javascript", body: bundle })
        : route.fulfill({ contentType: "text/html", body: html })
    );
    await page.goto("http://example.test/page.html");
    await booted(page);
    await comment(page, "#p1", "Name the week.");

    const dir = testInfo.outputPath("from-disk");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "layer.js"), bundle);
    fs.writeFileSync(path.join(dir, "page.html"), html.replace(BUNDLE_ROUTE, "layer.js"));
    await page.goto(pathToFileURL(path.join(dir, "page.html")).href);
    await booted(page);
    await comment(page, "#p1", "Name the week.");
  });

  test("the review's token is not on the handle", async ({ page }) => {
    const { config } = await open(page, { config: { token: "a-token-nobody-reads" } });
    const seen = await page.evaluate((token) => {
      const { handle } = window.__lahe;
      const holders = [];
      const known = new Set();
      const look = (value, where, depth) => {
        if (value === token) holders.push(where);
        if (typeof value !== "object" || value === null || known.has(value) || value instanceof Node || value instanceof Window || depth > 4) return;
        known.add(value);
        for (const name of Object.keys(value)) look(value[name], where + "." + name, depth + 1);
      };
      look(window.__lahe, "__lahe", 0);
      return { holders, config: Object.keys(handle.config).sort(), review: handle.config.review };
    }, config.token);
    expect(seen.holders).toEqual([]);
    expect(seen.review).toBe(config.review);
    expect(seen.config).toEqual(
      ["aliases", "documentPage", "frames", "from", "helper", "notes", "pathAliases", "review", "spellings", "startsHidden"]
    );
  });
});

test.describe("a page that starts while the reader presents", () => {
  test("holds: it has no open box until the rail is shown, and then its note box", async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.__lahe.present(true));
    await page.reload();
    await booted(page);
    const boxes = () => page.evaluate(() => window.__lahe.handle.comments.openBoxes().length);
    expect(await page.evaluate(() => window.__lahe.present())).toBe(true);
    expect(await boxes()).toBe(0);
    await page.evaluate(() => window.__lahe.present(false));
    expect(await boxes()).toBe(1);
  });
});

test.describe("going away and starting again", () => {
  test("a teardown leaves no listener, and a start after it is a fresh one", async ({ page }) => {
    const errors = errorsOn(page);
    const { config } = await open(page);
    const id = await comment(page, "#p1", "Name the week.");
    const fresh = await page.evaluate(() => {
      window.__groups = window.__lahe.listenerGroups;
      return window.__groups();
    });
    const key = { key: "!", code: "Digit1", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true };
    const gone = await page.evaluate((chord) => {
      window.__lahe.teardown();
      const event = new KeyboardEvent("keydown", chord);
      document.body.dispatchEvent(event);
      return { left: window.__groups(), taken: event.defaultPrevented, lahe: typeof window.__lahe };
    }, key);
    expect(gone).toEqual({ left: {}, taken: false, lahe: "undefined" });

    await expect.poll(() => page.evaluate(() => navigator.locks.query().then(({ held }) => held.length)), "the lock on the review").toBe(0);

    await page.evaluate((again) => {
      window.LAHE.layer.boot({ review: again.review, token: again.token, helper: again.helper });
    }, config);
    expect(await page.evaluate(() => window.__lahe.listenerGroups())).toEqual(fresh);
    expect(await cards(page)).toEqual([id]);
    const collapsed = () => page.evaluate(() => window.__lahe.rail.isCollapsed());
    const was = await collapsed();
    await page.keyboard.press(RAIL_CHORD);
    expect(await collapsed()).toBe(!was);
    expect(errors).toEqual([]);
  });

  test("holds: words that are being typed as Lahe goes away are in their records", async ({ page }) => {
    const { config } = await open(page);
    const typed = (words) => page.evaluate((said) => window.__lahe.allItems().some((item) => String(item.note || item.after).includes(said)), words);
    await page.evaluate(() => window.__lahe.handle.tab().focusNote());
    await page.keyboard.type("A note nobody sent");
    await page.evaluate(() => window.__lahe.teardown());
    const again = () =>
      page.evaluate((one) => {
        window.LAHE.layer.boot({ review: one.review, token: one.token, helper: one.helper });
      }, config);
    await again();
    expect(await typed("A note nobody sent")).toBe(true);

    await placeCaret(page, { selector: "#p2", offset: 0 });
    await page.keyboard.press("ControlOrMeta+Shift+KeyE");
    await pollPage(page, () => window.__lahe.isEditing(), undefined, { message: "the block to open" });
    await page.keyboard.type("Half a sentence ");
    await page.evaluate(() => window.__lahe.teardown());
    await again();
    expect(await typed("Half a sentence")).toBe(true);
    expect(await text(page, "#p2")).toContain("Half a sentence");
  });

  test("an answer that arrives while Lahe goes away throws nothing", async ({ page }) => {
    const errors = errorsOn(page);
    await answerInPage(page);
    await open(page);
    const id = await comment(page, "#p1", "Name the week.");
    await page.evaluate(async (event) => {
      let answer;
      window.__server.hold = new Promise((resolve) => {
        answer = resolve;
      });
      window.__server.events.push(event);
      const polled = window.__lahe.handle.sync.poll();
      window.__lahe.teardown();
      answer();
      await polled;
    }, answered(id));
    expect(await page.evaluate(() => typeof window.__lahe)).toBe("undefined");
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The load in pieces (src/browser/review-layer/boot/loading.ts)
// ---------------------------------------------------------------------------
//
// The browser's next task is a MessageChannel. Here the page's own is swapped for
// one that waits, so that a test runs the pieces one by one and puts something
// between any two of them. Nothing depends on how fast the machine is.

test.describe("a load in pieces", () => {
  const COMMENTS = 40;
  const EDITS = 3;
  const DONE = 24;
  const NEXT_PAGE = 36;
  const BLOCKS = 60;
  const block = (at) => "Paragraph number " + at + " says something that no other paragraph of this page says.";
  const body = "<main>" + Array.from({ length: BLOCKS }, (unused, at) => '<p id="b' + at + '">' + block(at) + "</p>").join("") + "</main>";
  let seeded = null;

  // The site of the last worker is gone, and its address is in every record.
  test.beforeAll(() => {
    seeded = null;
  });

  function holdThePieces() {
    const held = [];
    window.MessageChannel = class {
      constructor() {
        const mine = { onmessage: null, close() {} };
        this.port1 = mine;
        this.port2 = { postMessage: () => held.push(mine) };
      }
    };
    /** The next piece, if there is one. */
    window.__piece = () => {
      const port = held.shift();
      if (port && port.onmessage) port.onmessage({ data: null });
      return !!port;
    };
    window.__toEnd = () => {
      let pieces = 0;
      while (window.__piece()) pieces += 1;
      return pieces;
    };
    /** The pieces up to the end of the first pass, which puts the saved edits back. */
    window.__firstPass = () => {
      while (["page", "edits"].includes(window.__lahe.handle.loading.stage())) window.__piece();
    };
    /** What the tabs say, and what they should: a wrong number at any piece is kept. */
    window.__wrong = [];
    window.__numbers = () => {
      const root = window.__lahe.rail.tabBody("active").getRootNode();
      const [active, done] = [...root.querySelectorAll('[role="tab"] .count')].map((node) => Number(node.textContent));
      const note = window.__lahe.handle.tab().noteBox();
      const here = window.__lahe.items().filter((item) => !(note && item.id === note.id));
      const want = here.filter((item) => item.state !== "handled").length;
      if (active !== want || done !== here.length - want) window.__wrong.push([active, done, want, here.length - want]);
      const tab = window.__lahe.rail.currentTab();
      const says = [...window.__lahe.rail.tabBody(tab).querySelectorAll(".empty, .filterempty, .searchempty")].filter((node) => node.getClientRects().length > 0);
      if (says.length > 0 && (tab === "active" ? want : here.length - want) > 0) window.__wrong.push(says.map((node) => node.textContent));
    };
  }

  /** The review every load starts with: made once by the real gestures, then copied. */
  async function seed(browser) {
    if (seeded) return seeded;
    const context = await browser.newContext();
    const page = await context.newPage();
    await answerInPage(page);
    const doc = await open(page, { page: { body } });
    await page.evaluate((count) => {
      const { comments } = window.__lahe.handle;
      for (let at = 0; at < count; at += 1) {
        const range = document.createRange();
        range.selectNodeContents(document.getElementById("b" + at));
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        const box = comments.commentOnSelection();
        box.type("Comment number " + at + ".");
        box.markReady();
        box.close();
      }
    }, COMMENTS);
    for (let at = 0; at < EDITS; at += 1) await edit(page, "#b" + (COMMENTS + at), "Edited " + at + ". ");
    await pollPage(page, () => window.__lahe.handle.allStore.pendingCount(window.__lahe.review) === 0, undefined, {
      message: "the records to be stored",
      timeoutMs: 40000
    });
    const storage = await page.evaluate(
      ({ done, next }) => {
        const review = window.__lahe.review;
        const items = window.__lahe.allItems();
        window.__lahe.teardown();
        const time = (minute) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
        const clone = (from, id, more) => Object.assign(JSON.parse(JSON.stringify(from)), { id: "itm_" + String(id).padStart(24, "0") }, more);
        // Two and two share a time, which leaves their order to the rail.
        const at = (n) => ({ created_at: time(n >> 1), updated_at: time(n >> 1) });
        const all = items.map((item, n) => Object.assign(item, at(n)));
        const comments = all.filter((item) => item.kind === "comment");
        for (let n = 0; n < done; n += 1) {
          const from = n % 8 === 0 ? all[all.length - 1] : comments[n];
          const reply = { status: "handled", agent: "claude", reason: null, text: "Done, number " + n + ".", files: [], at: time(100 + (n >> 1)) };
          all.push(clone(from, n, Object.assign(at(n), { state: "handled", reply, user_needs: false })));
        }
        const question = { status: "question", agent: "claude", reason: null, text: "Which one?", files: [], at: time(90) };
        Object.assign(comments[3], { reply: question });
        const elsewhere = [];
        for (let n = 0; n < next; n += 1) elsewhere.push(clone(comments[n], 1000 + n, Object.assign(at(n), { page_path: "/next-page.html", reply: null })));
        all.push(...elsewhere);
        // The helper has these already, as it would have in a real review. Left
        // unmarked, a start sends them, and counts them as held when Hold is on
        // before the start has got that far.
        const sent = JSON.parse(localStorage.getItem("lahe.acked.v1:" + review));
        for (const item of elsewhere) sent[item.id] = item.rev;
        localStorage.setItem("lahe.acked.v1:" + review, JSON.stringify(sent));
        for (const item of all) localStorage.setItem("lahe.item.v2:" + review + ":" + item.id, JSON.stringify(item));
        localStorage.setItem("lahe.index.v2:" + review, JSON.stringify({ ids: all.map((item) => item.id), removed: [] }));
        return Object.entries(localStorage);
      },
      { done: DONE, next: NEXT_PAGE }
    );
    await context.close();
    seeded = { doc, storage };
    return seeded;
  }

  async function prepare(page, browser, init) {
    const { doc, storage } = await seed(browser);
    await answerInPage(page);
    await page.addInitScript(holdThePieces);
    await page.addInitScript((entries) => {
      if (location.protocol !== "http:") return;
      localStorage.clear();
      sessionStorage.clear();
      for (const [key, value] of entries) localStorage.setItem(key, value);
    }, storage);
    if (init) await page.addInitScript(init);
    return doc;
  }

  /** Opens the page and runs this many pieces. Says whether the load had that many. */
  async function openAt(page, doc, pieces) {
    await page.goto(doc.url);
    await booted(page);
    return page.evaluate((count) => {
      window.__numbers();
      for (let ran = 0; ran < count; ran += 1) {
        if (!window.__piece()) return false;
        window.__numbers();
      }
      return true;
    }, pieces);
  }

  /** The rest of the load and the end of the settling, and then all there is to see. */
  async function atTheEnd(page) {
    return page.evaluate(async () => {
      const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const run = () => {
        window.__numbers();
        while (window.__piece()) window.__numbers();
      };
      run();
      await frames();
      run();
      window.__lahe.handle.replay.noteSettling(0);
      await frames();
      run();
      const { rail, handle } = window.__lahe;
      const known = new Set(JSON.parse(localStorage.getItem("lahe.index.v2:" + window.__lahe.review)).ids);
      const cardsIn = (tab) =>
        [...rail.tabBody(tab).querySelectorAll("[data-card-id]")].map((card) => {
          const id = card.getAttribute("data-card-id");
          const item = window.__lahe.itemById(id);
          const words = card.textContent.replace(/\s+/g, " ");
          // A record that the test made has another id at every run, and another time once a minute has passed.
          return item && item.created_at > "2026-06" ? ["new", words.replace(/([A-Z][a-z]{2} \d+, )?\d+:\d\d [AP]M/g, "now")] : [id, words];
        });
      const [active, done] = [cardsIn("active"), cardsIn("done")];
      const note = handle.tab().noteBox();
      const here = window.__lahe.items().filter((item) => known.has(item.id) && !(note && item.id === note.id)).map((item) => item.id);
      const drawn = ["active", "done"].flatMap((tab) => [...rail.tabBody(tab).querySelectorAll("[data-card-id]")].map((card) => card.getAttribute("data-card-id")));
      return {
        settled: window.__lahe.settled(),
        stage: handle.loading ? handle.loading.stage() : "in",
        oneCardEach: JSON.stringify([...here].sort()) === JSON.stringify([...drawn].sort()),
        wrong: window.__wrong,
        active,
        done,
        tab: rail.currentTab(),
        folded: rail.collapsedCardIds().length,
        held: rail.heldCount(),
        found: rail.searchFor("done") ? [...rail.tabBody("done").querySelectorAll("[data-card-id]")].filter((card) => card.getClientRects().length > 0).map((card) => card.getAttribute("data-card-id")) : [],
        pill: rail.geometry().pillCount,
        painted: handle.comments.highlights.paintedIds().filter((id) => known.has(id) && window.__lahe.itemById(id).created_at < "2026-06").sort(),
        page: document.body.innerText
      };
    });
  }

  /** Does `act` once the load is over, then between every two pieces, and compares what is there at the end. */
  async function atEveryPiece(page, browser, act, options) {
    const errors = errorsOn(page);
    const doc = await prepare(page, browser, options && options.init);
    // Where the storage lags behind the cards, the numbers and the marks cannot be judged by it.
    const seen = async () => Object.assign(await atTheEnd(page), options && options.lags ? { wrong: [], painted: [] } : {});
    await openAt(page, doc, 1000);
    await act(page);
    const want = await seen();
    expect(want).toMatchObject({ settled: true, stage: "in", oneCardEach: true, wrong: [] });
    let pieces = 0;
    for (; await openAt(page, doc, pieces); pieces += 1) {
      await act(page);
      expect(await seen(), "after piece " + pieces).toEqual(want);
    }
    expect(pieces, "pieces walked").toBeGreaterThan(8);
    expect(errors).toEqual((options && options.errors) || []);
    return want;
  }

  /** The oldest open comment: the last open card to come. */
  const lastOpen = (page) =>
    page.evaluate(() => {
      const open = window.__lahe.items().filter((item) => item.kind === "comment" && item.state === "ready" && !item.reply);
      return open.sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1))[0].id;
    });

  test("nothing but the load: every number is right from the first piece on, and each record has one card", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(page, browser, async () => {});
    expect(end.active).toHaveLength(COMMENTS + EDITS);
    expect(end.done).toHaveLength(DONE);
    expect(end.painted).toHaveLength(COMMENTS);
  });

  test("an answer that arrives", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(page, browser, async () => {
      const id = await lastOpen(page);
      await page.evaluate((event) => {
        window.__server.events.push(event);
        return window.__lahe.handle.sync.poll();
      }, answered(id, { ts: "2026-03-01T00:00:00.000Z" }));
    });
    expect(end.done).toHaveLength(DONE + 1);
  });

  test("the reader sends a comment", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(page, browser, () => comment(page, "#b50", "Typed while it loads."));
    expect(end.active[0][1]).toContain("Typed while it loads.");
  });

  test("the reader deletes a comment", async ({ page, browser }) => {
    test.setTimeout(180000);
    await atEveryPiece(page, browser, async () => {
      const id = await lastOpen(page);
      await page.evaluate((one) => window.__lahe.handle.comments.remove(one), id);
    });
  });

  test("the reader takes an edit back", async ({ page, browser }) => {
    test.setTimeout(180000);
    await atEveryPiece(page, browser, async () => {
      await page.evaluate(() => {
        const item = window.__lahe.items().find((one) => one.kind === "edit" && one.state === "ready");
        return window.__lahe.handle.editing.undo(item.id);
      });
    });
  });

  test("the reader opens Done, folds all of it, and searches", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(page, browser, async () => {
      await page.evaluate(() => {
        const { rail } = window.__lahe;
        rail.collapse(false);
        rail.selectTab("done");
        rail.setCardsCollapsed("done", true);
        rail.setSearch("done", "number 7");
      });
    });
    expect(end.tab).toBe("done");
    expect(end.folded).toBe(DONE);
    expect(end.found).toHaveLength(2);
  });

  test("the reader starts to present, and comes back", async ({ page, browser }) => {
    test.setTimeout(180000);
    await atEveryPiece(page, browser, async () => {
      await page.evaluate(() => {
        window.__lahe.present(true);
        window.__piece();
        window.__lahe.present(false);
      });
    });
  });

  test("the review is lost to another window, and taken back", async ({ page, browser }) => {
    test.setTimeout(180000);
    const errors = errorsOn(page);
    const doc = await prepare(page, browser);
    const readOnly = (wanted) => pollPage(page, (want) => window.__lahe.handle.sync.isReadOnly() === want, wanted, { message: "read-only: " + wanted });
    const chord = async () => {
      await placeCaret(page, { selector: "#b55", offset: 0 });
      await page.keyboard.press("ControlOrMeta+Shift+KeyE");
      return page.evaluate(() => window.__lahe.isEditing());
    };
    await openAt(page, doc, 1000);
    const want = await atTheEnd(page);
    let pieces = 0;
    for (; await openAt(page, doc, pieces); pieces += 1) {
      await page.evaluate(() => {
        window.__server.deposed = true;
      });
      await readOnly(true);
      expect(await chord(), "an edit in a window that lost the review, piece " + pieces).toBe(false);
      await page.evaluate(() => window.__toEnd());
      expect(await chord(), "and after its load, piece " + pieces).toBe(false);
      await page.evaluate(() => {
        window.__server.deposed = false;
        return window.__lahe.handle.sync.takeover();
      });
      await readOnly(false);
      expect(await atTheEnd(page), "after piece " + pieces).toEqual(want);
      expect(await chord(), "with the review again, piece " + pieces).toBe(true);
    }
    expect(pieces).toBeGreaterThan(8);
    expect(errors).toEqual([]);
  });

  test("the page swaps its body, and Turbo says so twice", async ({ page, browser }) => {
    test.setTimeout(180000);
    await atEveryPiece(page, browser, async () => {
      await swapBody(page, body);
      await page.evaluate(() => {
        document.dispatchEvent(new Event("turbo:load"));
        document.dispatchEvent(new Event("turbo:morph"));
      });
    });
  });

  test("the page comes back from the browser's page cache", async ({ page, browser }) => {
    test.setTimeout(180000);
    await atEveryPiece(page, browser, () =>
      page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      })
    );
  });

  test("the page moves to another address: nothing of the page that was left comes in", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(page, browser, () =>
      page.evaluate((html) => {
        const left = new Set(window.__lahe.items().map((item) => item.id));
        history.pushState({}, "", "/next-page.html");
        document.querySelector("main").outerHTML = html;
        const { rail } = window.__lahe;
        const upsert = rail.upsertCard;
        rail.upsertCard = function (item) {
          if (left.has(item.id)) window.__wrong.push("a card of the page that was left: " + item.id);
          return upsert.apply(this, arguments);
        };
      }, body)
    );
    expect(end.active).toHaveLength(NEXT_PAGE);
    expect(end.done).toHaveLength(0);
    expect(end.painted).toHaveLength(NEXT_PAGE);
  });

  test("the page moves away and back", async ({ page, browser }) => {
    test.setTimeout(180000);
    await atEveryPiece(page, browser, () =>
      page.evaluate((html) => {
        const home = location.pathname;
        for (const where of ["/next-page.html", home]) {
          history.pushState({}, "", where);
          document.querySelector("main").outerHTML = html;
          window.__piece();
        }
      }, body)
    );
  });

  test("Lahe goes away: no piece runs after it, and a start after that is whole", async ({ page, browser }) => {
    test.setTimeout(180000);
    const errors = errorsOn(page);
    const doc = await prepare(page, browser);
    await openAt(page, doc, 1000);
    const want = await atTheEnd(page);
    let pieces = 0;
    for (; await openAt(page, doc, pieces); pieces += 1) {
      const gone = await page.evaluate((config) => {
        const groups = window.__lahe.listenerGroups;
        const { loading } = window.__lahe.handle;
        window.__lahe.teardown();
        window.__toEnd();
        const left = { groups: groups(), lahe: typeof window.__lahe, hosts: document.querySelectorAll("#lahe-surface-root").length };
        loading.letIn(["itm_" + "0".repeat(24)]);
        window.LAHE.layer.boot({ review: config.review, token: config.token, helper: config.helper });
        return left;
      }, doc.config);
      expect(gone, "after piece " + pieces).toEqual({ groups: {}, lahe: "undefined", hosts: 0 });
      expect(await atTheEnd(page), "after piece " + pieces).toEqual(want);
    }
    expect(pieces).toBeGreaterThan(8);
    expect(errors).toEqual([]);
  });

  test("holds: a page whose settling ends in the middle of a load is settled when the load is in, not before", async ({ page, browser }) => {
    const doc = await prepare(page, browser);
    await openAt(page, doc, 3);
    const seen = await page.evaluate(async () => {
      const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      window.__lahe.handle.replay.noteSettling(0);
      await frames();
      const before = { settling: window.__lahe.handle.replay.isSettling(), settled: window.__lahe.settled() };
      window.__toEnd();
      await frames();
      window.__toEnd();
      return { before, after: window.__lahe.settled() };
    });
    expect(seen).toEqual({ before: { settling: false, settled: false }, after: true });
  });

  test("holds: Lahe that goes away has stopped talking and loading before it takes its keys off", async ({ page, browser }) => {
    const doc = await prepare(page, browser);
    await openAt(page, doc, 3);
    const then = await page.evaluate(() => {
      const { loading } = window.__lahe.handle;
      const { listenerCount } = window.__lahe;
      const before = loading.stage();
      const keys = listenerCount();
      let seen = null;
      let hearsPageGo = true;
      const { removeEventListener } = EventTarget.prototype;
      EventTarget.prototype.removeEventListener = function (type, ...rest) {
        if (this === window && type === "pagehide") hearsPageGo = false;
        removeEventListener.call(this, type, ...rest);
        if (listenerCount() < keys) seen = seen || { hearsPageGo, isLoading: loading.stage() !== "in" };
      };
      window.__lahe.teardown();
      return { wasLoading: before !== "in", ...seen };
    });
    expect(then).toEqual({ wasLoading: true, hearsPageGo: false, isLoading: false });
  });

  test("keys sent before the saved edits are back open no edit, and after that the block has the saved words", async ({ page, browser }) => {
    test.setTimeout(180000);
    const doc = await prepare(page, browser);
    const chord = async () => {
      await placeCaret(page, { selector: "#b" + COMMENTS, offset: 0 });
      await page.keyboard.press("ControlOrMeta+Shift+KeyE");
      return page.evaluate(() => window.__lahe.isEditing());
    };
    await openAt(page, doc, 0);
    expect(await chord(), "before the page is read").toBe(false);
    await page.evaluate(() => window.__piece());
    expect(await chord(), "before the first pass").toBe(false);
    await page.evaluate(() => window.__firstPass());
    expect(await chord(), "after it").toBe(true);
    await page.keyboard.type("Again. ");
    await page.keyboard.press("Escape");
    const words = await page.evaluate(() => {
      window.__toEnd();
      return window.__lahe.items().filter((item) => item.kind === "edit" && item.state === "ready" && item.after.includes("number 40")).map((item) => item.after);
    });
    expect(words).toHaveLength(1);
    expect(words[0]).toContain("Again. Edited 0. ");
  });

  test("with no saved edit the keys for editing work from the first task", async ({ page }) => {
    await page.addInitScript(holdThePieces);
    await open(page);
    await placeCaret(page, { selector: "#p1", offset: 0 });
    await page.keyboard.press("ControlOrMeta+Shift+KeyE");
    expect(await page.evaluate(() => [window.__lahe.handle.loading.stage(), window.__lahe.isEditing()])).toEqual(["page", true]);
  });

  test("a first pass that fails still gives the keys for editing, and the load goes on", async ({ page, browser }) => {
    const errors = errorsOn(page);
    const doc = await prepare(page, browser, () => {
      window.__breakPass = () => {
        const { counters } = window.__lahe.handle.replay;
        const passes = counters.passes;
        Object.defineProperty(counters, "passes", {
          configurable: true,
          get: () => passes,
          set: () => {
            Object.defineProperty(counters, "passes", { configurable: true, writable: true, enumerable: true, value: passes });
            throw new Error("the pass broke");
          }
        });
      };
    });
    await openAt(page, doc, 0);
    await page.evaluate(() => {
      window.__breakPass();
      window.__firstPass();
    });
    await placeCaret(page, { selector: "#b55", offset: 0 });
    await page.keyboard.press("ControlOrMeta+Shift+KeyE");
    expect(await page.evaluate(() => window.__lahe.isEditing())).toBe(true);
    await page.keyboard.press("Escape");
    expect(await atTheEnd(page)).toMatchObject({ settled: true, stage: "in", oneCardEach: true });
    expect(await text(page, "#b" + COMMENTS)).toContain("Edited 0. ");
    expect(errors).toEqual(["the pass broke"]);
  });

  test("a tab that is hidden and never paints gets its edits, its keys and every card", async ({ page, browser }) => {
    const doc = await prepare(page, browser, () => {
      Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
      Object.defineProperty(document, "hidden", { get: () => true });
      window.requestAnimationFrame = () => 0;
    });
    await openAt(page, doc, 1000);
    expect(await text(page, "#b" + COMMENTS)).toContain("Edited 0. ");
    expect(await page.evaluate(() => [window.__lahe.handle.loading.stage(), window.__lahe.cardIds().length])).toEqual(["in", COMMENTS + EDITS + DONE]);
    await placeCaret(page, { selector: "#b55", offset: 0 });
    await page.keyboard.press("ControlOrMeta+Shift+KeyE");
    expect(await page.evaluate(() => window.__lahe.isEditing())).toBe(true);
  });

  test("the review was never this window's: comment and edit keys stay unbound to the end", async ({ page, browser }) => {
    const { doc, storage } = await seed(browser);
    await answerInPage(page, { refuse: true });
    await page.addInitScript(holdThePieces);
    await page.addInitScript((entries) => {
      for (const [key, value] of entries) localStorage.setItem(key, value);
    }, storage);
    await openAt(page, doc, 0);
    await pollPage(page, () => window.__lahe.handle.sync.isReadOnly(), undefined, { message: "the refusal", timeoutMs: 20000 });
    await page.evaluate(() => window.__toEnd());
    for (const key of ["KeyE", "KeyC"]) {
      await placeCaret(page, { selector: "#b55", offset: 0 });
      await page.keyboard.press("ControlOrMeta+Shift+" + key);
    }
    expect(await page.evaluate(() => [window.__lahe.isEditing(), window.__lahe.focusedBoxQuote()])).toEqual([false, null]);
    expect(await page.evaluate(() => window.__lahe.handle.loading.stage())).toBe("in");
  });

  test.describe("a piece that fails", () => {
    test("a record that cannot be drawn is said once, and every other card comes", async ({ page, browser }) => {
      const errors = errorsOn(page);
      const doc = await prepare(page, browser);
      await page.addInitScript(() => {
        // One open comment and one done, both in the middle of their tabs, with a state no card knows.
        const items = Object.keys(localStorage).filter((key) => key.startsWith("lahe.item.v2:")).map((key) => [key, JSON.parse(localStorage.getItem(key))]).filter(([, item]) => item.page_path !== "/next-page.html");
        const broken = [items.find(([, item]) => String(item.note).includes("number 20") && item.state === "ready"), items.find(([, item]) => item.id.endsWith("000009"))];
        for (const [key, item] of broken) localStorage.setItem(key, JSON.stringify(Object.assign(item, { page_seq: "none", rev: "none" })));
      });
      await openAt(page, doc, 1000);
      const end = await atTheEnd(page);
      expect(end).toMatchObject({ settled: true, stage: "in" });
      expect(end.active.length + end.done.length).toBe(COMMENTS + EDITS + DONE - 2);
      expect(new Set(errors).size, errors.join("\n")).toBe(errors.length);
      expect(errors.length).toBeGreaterThan(0);
    });

    test("a mark that cannot be painted, and a drawing that throws once, leave nothing out", async ({ page, browser }) => {
      const errors = errorsOn(page);
      const doc = await prepare(page, browser);
      await openAt(page, doc, 0);
      await page.evaluate(() => {
        const { comments } = window.__lahe.handle;
        const repaint = comments.repaint;
        const first = window.__lahe.items().find((item) => item.kind === "comment").id;
        comments.repaint = function (id) {
          if (id === first && !window.__mended) throw new Error("this mark broke");
          return repaint.apply(this, arguments);
        };
        // The first cards of a piece, drawn by the tab that comes first: nothing of that piece is drawn.
        const tab = window.__lahe.handle.tab();
        const drawNew = tab.drawNew;
        tab.drawNew = () => {
          tab.drawNew = drawNew;
          throw new Error("this drawing broke");
        };
      });
      await page.evaluate(() => {
        window.__toEnd();
        window.__mended = true;
      });
      const end = await atTheEnd(page);
      expect(end).toMatchObject({ settled: true, stage: "in", oneCardEach: true, wrong: [] });
      expect(end.painted).toHaveLength(COMMENTS);
      expect([...new Set(errors)].sort()).toEqual(["this drawing broke", "this mark broke"]);
      expect(errors).toHaveLength(2);
    });

    test("the pass over every record, the reading of the blocks and the last refresh each fail once: nothing is left out", async ({ page, browser }) => {
      const errors = errorsOn(page);
      const doc = await prepare(page, browser);
      await openAt(page, doc, 1000);
      const want = await atTheEnd(page);
      for (const stage of ["places", "blocks", "refresh"]) {
        await openAt(page, doc, 0);
        await page.evaluate((which) => {
          const { handle } = window.__lahe;
          const [on, name] = { blocks: [Node.prototype, "contains"], refresh: [handle.tab(), "refresh"] }[which] || [];
          if (which === "places") {
            while (handle.loading.stage() !== "places") window.__piece();
            const { counters } = window.__lahe.handle.replay;
            const { passes } = counters;
            Object.defineProperty(counters, "passes", {
              configurable: true,
              get: () => passes,
              set: () => {
                Object.defineProperty(counters, "passes", { configurable: true, writable: true, enumerable: true, value: passes });
                throw new Error("places broke");
              }
            });
            return;
          }
          while (which === "blocks" && handle.loading.stage() !== "blocks") window.__piece();
          const real = on[name];
          on[name] = () => {
            on[name] = real;
            throw new Error(which + " broke");
          };
        }, stage);
        expect(await atTheEnd(page), stage).toEqual(want);
      }
      expect(errors).toEqual(["places broke", "blocks broke", "refresh broke"]);
    });

    test("a page without a body at any one piece gets all of it once the body is back", async ({ page, browser }) => {
      test.setTimeout(180000);
      const doc = await prepare(page, browser);
      await openAt(page, doc, 1000);
      const want = await atTheEnd(page);
      let pieces = 0;
      for (; await openAt(page, doc, pieces); pieces += 1) {
        await page.evaluate(async () => {
          const { body } = document;
          body.remove();
          await Promise.resolve();
          window.__piece();
          document.documentElement.append(body);
        });
        const end = await atTheEnd(page);
        expect(end, "after piece " + pieces).toEqual(want);
      }
      expect(pieces).toBeGreaterThan(8);
    });
  });

  test.describe("the reader of the rail while cards come in", () => {
    const keepRail = (page, doc, state) =>
      page.addInitScript(
        ({ url, review, kept }) => {
          sessionStorage.setItem("lahe.rail.v1", JSON.stringify(Object.assign({ version: 1, exactHref: url, review }, kept)));
        },
        { url: doc.url, review: doc.config.review, kept: state }
      );
    const railNow = (page) => page.evaluate(() => window.__lahe.rail.railState());
    /** Runs the pieces one by one, with a frame after each, and keeps what `look` says. */
    const watch = async (page, look) => {
      const seen = [await page.evaluate(look)];
      while (
        await page.evaluate(async () => {
          const ran = window.__piece();
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          return ran;
        })
      )
        seen.push(await page.evaluate(look));
      return seen;
    };

    test("the note box is not shown at the top of a pane whose cards are still to come, unless the reader is in it", async ({ page, browser }) => {
      const doc = await prepare(page, browser);
      await openAt(page, doc, 0);
      await page.evaluate(() => window.__lahe.rail.collapse(false));
      const look = () => {
        const foot = window.__lahe.rail.tabBody("active").querySelector(".lahe-rail-foot");
        const { loading } = window.__lahe.handle;
        const isComing = loading.coming().some((item) => item.state !== "handled");
        return { isComing, isShown: getComputedStyle(foot).opacity === "1" };
      };
      const seen = await watch(page, look);
      expect(seen.some(({ isComing }) => isComing)).toBe(true);
      for (const { isComing, isShown } of seen) expect(isShown).toBe(!isComing);
      await openAt(page, doc, 0);
      await page.evaluate(() => {
        window.__lahe.rail.collapse(false);
        window.__lahe.handle.tab().focusNote();
      });
      await page.keyboard.type("Early");
      expect(await page.evaluate(look)).toEqual({ isComing: true, isShown: true });
    });

    for (const tab of ["active", "done"]) {
      test("a reload gives back the tab at once, and the scroll and the focus in " + tab + " with its cards", async ({ page, browser }) => {
        const doc = await prepare(page, browser);
        const { storage } = await seed(browser);
        const deep = storage
          .filter(([key]) => key.startsWith("lahe.item.v2:"))
          .map(([, value]) => JSON.parse(value))
          .find((item) => item.page_path !== "/next-page.html" && item.kind === "comment" && (tab === "done" ? item.id.endsWith("000003") : item.state === "ready" && item.note.includes("number 9."))).id;
        await keepRail(page, doc, { collapsed: false, tab, scroll: 700, focused: deep });
        await openAt(page, doc, 0);
        const kept = { collapsed: false, tab, focused: deep };
        const all = await watch(page, () => ({
          tab: window.__lahe.rail.currentTab(),
          open: !window.__lahe.rail.isCollapsed(),
          says: window.__lahe.handle.railState()
        }));
        for (const seen of all) expect(seen).toMatchObject({ tab, open: true, says: kept });
        const end = await railNow(page);
        expect(end).toMatchObject(kept);
        const inSight = await page.evaluate((id) => {
          const card = window.__lahe.rail.cardNode(id).getBoundingClientRect();
          const pane = window.__lahe.rail.tabBody(window.__lahe.rail.currentTab()).getBoundingClientRect();
          return card.bottom > pane.top && card.top < pane.bottom;
        }, deep);
        expect(inSight, "the card that had the focus is in sight").toBe(true);
      });
    }

    test("a reader who has pressed a key since is not moved by what a reload kept", async ({ page, browser }) => {
      const doc = await prepare(page, browser);
      await keepRail(page, doc, { collapsed: false, tab: "active", scroll: 700, focused: null });
      await openAt(page, doc, 3);
      await page.keyboard.press("Shift");
      await page.evaluate(() => window.__toEnd());
      expect((await railNow(page)).scroll).toBe(0);
    });

    test("a reader who scrolls the pane keeps the card they look at, whatever comes in above it", async ({ page, browser }) => {
      test.setTimeout(180000);
      const doc = await prepare(page, browser);
      await openAt(page, doc, 1000);
      let looked = 0;
      for (let pieces = 0; await openAt(page, doc, pieces); pieces += 1) {
        const began = await page.evaluate(() => {
          const { rail, handle } = window.__lahe;
          rail.collapse(false);
          // The five oldest are named first, so all the others come in above them.
          const open = window.__lahe.items().filter((item) => item.kind === "comment" && item.state === "ready");
          const oldest = open.sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).slice(0, 8);
          handle.loading.letIn(oldest.map((item) => item.id));
          const pane = rail.tabBody("active");
          const card = rail.cardNode(oldest[2].id);
          pane.scrollTop = Math.max(0, card.offsetTop - pane.offsetTop - 20);
          window.__looked = () => Math.round(card.getBoundingClientRect().top - pane.getBoundingClientRect().top);
          return pane.scrollTop > 0;
        });
        if (!began) continue;
        looked += 1;
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const tops = await watch(page, () => window.__looked());
        for (const top of tops) expect(Math.abs(top - tops[0]), "piece " + pieces + ": " + tops).toBeLessThanOrEqual(1);
      }
      expect(looked).toBeGreaterThan(5);
    });

    test("a reader who types in the search keeps the field, the words and the caret, and finds every card", async ({ page, browser }) => {
      test.setTimeout(180000);
      const doc = await prepare(page, browser);
      let pieces = 0;
      for (; await openAt(page, doc, pieces); pieces += 1) {
        await page.evaluate(() => {
          const { rail } = window.__lahe;
          rail.collapse(false);
          const field = rail.tabBody("active").getRootNode().querySelector('[data-lahe-search="active"]');
          window.__field = field;
        });
        const found = await page.evaluate(() => !!window.__field);
        expect(found, "the search field").toBe(true);
        await page.evaluate(() => window.__field.focus());
        await page.keyboard.type("number 1");
        await page.evaluate(() => window.__piece());
        await page.keyboard.type("7");
        await page.evaluate(() => window.__toEnd());
        const seen = await page.evaluate(() => {
          const { rail } = window.__lahe;
          const shown = [...rail.tabBody("active").querySelectorAll("[data-card-id]")].filter((card) => card.getClientRects().length > 0);
          return { focus: rail.activeElementInfo(), shown: shown.map((card) => window.__lahe.itemById(card.getAttribute("data-card-id")).note) };
        });
        expect(seen, "after piece " + pieces).toMatchObject({ focus: { tag: "INPUT", value: "number 17", selectionStart: 9 }, shown: ["Comment number 17."] });
      }
      expect(pieces).toBeGreaterThan(8);
    });
  });

  test("with Hold on, a comment made while cards come in is held, and counted once", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(page, browser, async () => {
      await page.evaluate(() => window.__lahe.rail.setHeld(true));
      await comment(page, "#b50", "Held while it loads.");
    });
    expect(end.held).toBe(1);
  });

  test("an answer that a full storage refuses is on its card, and lands when there is room", async ({ page, browser }) => {
    test.setTimeout(180000);
    const end = await atEveryPiece(
      page,
      browser,
      async () => {
        const id = await lastOpen(page);
        await page.evaluate(async (event) => {
          window.__full = event.item;
          window.__server.events.push(event);
          await window.__lahe.handle.sync.poll();
          window.__piece();
          window.__full = null;
          window.__lahe.remount("there is room again");
        }, answered(id, { ts: "2026-03-01T00:00:00.000Z" }));
      },
      {
        // The number of a tab is the card's own once it is in, and the card has the answer before the storage has.
        init: () => {
          const write = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (window.__full && String(key).endsWith(window.__full)) throw new DOMException("full", "QuotaExceededError");
            return write.call(this, key, value);
          };
        },
        lags: true
      }
    );
    expect(end.done).toHaveLength(DONE + 1);
  });

  test("a comment that no storage took while cards are to come has its card at the end of the load", async ({ page, browser }) => {
    test.setTimeout(180000);
    const doc = await prepare(page, browser, () => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.__full && String(key).startsWith("lahe.item")) throw new DOMException("full", "QuotaExceededError");
        return write.call(this, key, value);
      };
    });
    const words = "Only on this card.";
    let pieces = 0;
    for (; await openAt(page, doc, pieces); pieces += 1) {
      // With no card to come it is a comment made after the load: the next refresh draws it.
      if (await page.evaluate(() => window.__lahe.handle.loading.coming().length === 0)) break;
      const shown = await page.evaluate((said) => {
        const { comments, tab } = window.__lahe.handle;
        window.__full = true;
        const range = document.createRange();
        range.selectNodeContents(document.getElementById("b50"));
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        const box = comments.commentOnSelection();
        box.type(said);
        box.markReady();
        box.close();
        window.__toEnd();
        window.__full = false;
        const notes = [...window.__lahe.rail.tabBody("active").querySelectorAll("[data-card-id]")].map((card) => card.textContent);
        return { cards: notes.filter((text) => text.includes(said)).length, rows: tab().rowCount() };
      }, words);
      expect(shown, "after piece " + pieces).toEqual({ cards: 1, rows: COMMENTS + 1 });
    }
    expect(pieces).toBeGreaterThan(8);
  });

  test("a comment typed with a piece between every two keys is one record, with every word", async ({ page, browser }) => {
    const doc = await prepare(page, browser);
    await openAt(page, doc, 0);
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById("b50"));
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
    await page.keyboard.press("ControlOrMeta+Shift+KeyC");
    const words = "Every word of this one is kept.";
    for (const key of words) {
      await page.keyboard.type(key);
      await page.evaluate(() => window.__piece());
    }
    expect(await page.evaluate(() => [window.__lahe.handle.loading.stage(), window.__lahe.focusedBoxText()])).toEqual(["in", words]);
    await page.keyboard.press("ControlOrMeta+Enter");
    const notes = await page.evaluate(() => window.__lahe.items().filter((item) => item.created_at > "2026-06").map((item) => item.note));
    expect(notes.filter(Boolean)).toEqual([words]);
    expect((await atTheEnd(page)).oneCardEach).toBe(true);
  });

  test.describe("naming a record whose card is not in yet", () => {
    test("a clash draws its card, with both versions below the edit, as a load that is over does", async ({ page, browser }) => {
      const doc = await prepare(page, browser);
      // An edit made on words that the page no longer has, where the page has other words than the edit too.
      await page.addInitScript(() => {
        for (const key of Object.keys(localStorage).filter((one) => one.startsWith("lahe.item.v2:"))) {
          const item = JSON.parse(localStorage.getItem(key));
          if (item.kind === "edit" && item.state === "ready" && item.after.includes("Edited 1. "))
            localStorage.setItem(key, JSON.stringify(Object.assign(item, { before: "An older wording.", before_html: "An older wording." })));
        }
      });
      await openAt(page, doc, 0);
      expect(await cards(page)).toEqual([]);
      const [id, words] = await page.evaluate(() => {
        window.__firstPass();
        const [one] = window.__lahe.handle.replay.conflictIds();
        return [one, window.__lahe.rail.cardNode(one).textContent];
      });
      expect(words).toContain("Which version stands?");
      expect(words.indexOf("Which version stands?")).toBeGreaterThan(words.indexOf("Edited 1. "));
      const badges = (one) => page.evaluate((asked) => window.__lahe.rail.cardBadges(asked).length, one);
      expect(await badges(id)).toBe(1);
      expect(await atTheEnd(page)).toMatchObject({ oneCardEach: true, wrong: [] });
      expect(await badges(id)).toBe(1);
    });

    test("a notice for a done card is on it at once, and is still there at the end", async ({ page, browser }) => {
      const doc = await prepare(page, browser);
      await openAt(page, doc, 0);
      const said = "Your version is back in front of the agent.";
      const notice = (id) => page.evaluate((one) => (window.__lahe.rail.getCard(one) || {}).notice, id);
      const id = await page.evaluate((words) => {
        const { id } = window.__lahe.items().find((item) => item.state === "handled" && item.kind === "comment");
        window.__lahe.handle.doneTab().reopen(id, { notice: words });
        return id;
      }, said);
      expect(await notice(id)).toBe(said);
      expect(await atTheEnd(page)).toMatchObject({ oneCardEach: true, wrong: [] });
      expect(await notice(id)).toBe(said);
    });

    test("answers the page already holds bring no card in; the one that is new brings its own", async ({ page, browser }) => {
      const doc = await prepare(page, browser);
      await openAt(page, doc, 0);
      const last = await lastOpen(page);
      const drawn = await page.evaluate(
        async (event) => {
          const known = window.__lahe.items().filter((item) => item.state === "handled");
          const again = known.map((item) => ({
            event: "reply.folded", item: item.id, rev: item.rev, accepted: true, state: "handled", ts: item.reply.at,
            reply: { status: "handled", agent: "claude", text: item.reply.text, files: [] }
          }));
          window.__server.events.push(...again);
          await window.__lahe.handle.sync.poll();
          const before = window.__lahe.cardIds();
          window.__server.events.push(...again, event);
          await window.__lahe.handle.sync.poll();
          return { known: known.length, before, after: window.__lahe.cardIds() };
        },
        answered(last)
      );
      expect(drawn).toEqual({ known: DONE, before: [], after: [last] });
    });

    test("a load leaves the read marks of cards that are not in alone", async ({ page, browser }) => {
      const doc = await prepare(page, browser);
      await openAt(page, doc, 1000);
      await page.evaluate(() => {
        window.__lahe.rail.collapse(false);
        window.__lahe.rail.selectTab("done");
      });
      const readMarks = () => page.evaluate(() => window.__lahe.handle.allStore.readSeenReplies(window.__lahe.review));
      const marks = await readMarks();
      expect(Object.keys(marks).length).toBeGreaterThanOrEqual(DONE);
      await page.addInitScript(({ key, kept }) => localStorage.setItem(key, JSON.stringify(kept)), {
        key: "lahe.seenreplies.v1:" + doc.config.review,
        kept: marks
      });
      await openAt(page, doc, 0);
      await page.evaluate(() => window.__lahe.handle.doneTab().readOpenTab());
      expect(await readMarks()).toEqual(marks);
      await page.evaluate(() => window.__toEnd());
      expect(await readMarks()).toEqual(marks);
      expect(await page.evaluate(() => window.__lahe.rail.tabNewCount("done"))).toBe(0);
    });
  });
});
