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
const { test, expect, pollPage, pollUntil, placeCaret, startService, SERVICE_ENTRY } = require("../helpers");
const { layerBundle } = require("./support/bundles");
const { scriptTagFor, BUNDLE_ROUTE } = require("./support/with_layer");
const protocol = require("../../src/shared/protocol.js");
const { createFixtures } = require("../../src/shared/record_fixtures.js");
const stateDirModule = require("../../src/service/state_dir.js");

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
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

function booted(page) {
  return pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, { message: "Lahe to start" });
}

function settled(page) {
  return pollPage(page, () => window.__lahe.settled() === true, undefined, { message: "the page to settle", timeoutMs: 20000 });
}

async function open(page, options) {
  const doc = putDoc(options);
  await page.goto(doc.url);
  await booted(page);
  return doc;
}

/**
 * Lahe's server, answered inside the page. `window.__server` holds what it says:
 * `refuse` turns the window's claim away, `events` go out with the next poll.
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
    await page.evaluate(() => {
      window.__lahe.rail.tabBody("active").scrollTop = 150;
    });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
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
    await booted(page);
    await settled(page);
    expect(await page.evaluate(() => window.scrollY), "still at the top while the style is on its way").toBe(0);
    land();
    await pollPage(page, () => window.__lahe.style().settled && window.__lahe.style().previewing, undefined, { message: "the style to land" });
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById("s20").getBoundingClientRect().top))).toBe(before);
  });

  test("a reader who scrolled while the style was on its way stays there", async ({ page }) => {
    const { doc, land } = await styledPage(page);
    await page.goto(doc.url, { waitUntil: "commit" });
    await booted(page);
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, 40);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(40);
    land();
    await pollPage(page, () => window.__lahe.style().settled && window.__lahe.style().previewing, undefined, { message: "the style to land" });
    expect(await page.evaluate(() => window.scrollY)).toBe(40);
    expect(await page.evaluate(() => sessionStorage.getItem("lahe.viewport.v1")), "and the next load is not moved either").toBe(null);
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

test.describe("a browser with no Highlight API", () => {
  test("an open comment is answered, folds and stays through a reload, and one chip says why nothing is marked", async ({ page }) => {
    const errors = errorsOn(page);
    await page.addInitScript(() => {
      delete window.Highlight;
      delete Object.getPrototypeOf(CSS).highlights;
      delete CSS.highlights;
    });
    await answerInPage(page);
    await open(page);
    expect(await page.evaluate(() => "Highlight" in window || "highlights" in CSS)).toBe(false);
    const first = await comment(page, "#p1", "Name the week.");
    const second = await comment(page, "#p2", "Say who.");
    const chips = () => page.evaluate(() => window.__lahe.failures().filter((chip) => chip.code === "HIGHLIGHTS_UNSUPPORTED").map((chip) => chip.count));
    expect(await chips()).toEqual([1]);
    await pollPage(page, () => window.__server.posted.length >= 2, undefined, { message: "both comments to be sent" });

    await page.reload();
    await booted(page);
    await settled(page);
    expect(await chips()).toEqual([1]);
    expect((await cards(page)).sort()).toEqual([first, second].sort());
    await page.evaluate((event) => {
      window.__server.events.push(event);
      return window.__lahe.handle.sync.poll();
    }, answered(first));
    await expect.poll(() => page.evaluate(() => window.__lahe.rail.countFor("done"))).toBe(1);
    await edit(page, "#p3", "Honestly. ");
    expect(errors).toEqual([]);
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
