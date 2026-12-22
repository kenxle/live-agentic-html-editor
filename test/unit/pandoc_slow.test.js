// read-when: Changing how the helper waits for a slow pandoc, or when a page is served late, blocks the helper or falls back to marked.

"use strict";

// A slow pandoc is not a failed one, and it never stops the helper. One helper
// serves every open page and every agent, so a render or a version check that
// takes a loaded machine many seconds must leave the others answered.
//
// The first half runs a real helper process with a stand-in pandoc that a test
// holds and lets go (test/helpers/fake_pandoc.js). The second half asks
// pandoc.js directly about limits that would take minutes to reach otherwise.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { startService } = require("../helpers/service.js");
const { getPage, raw, sitesWorld } = require("../helpers/sites_world.js");
const { pollUntil } = require("../helpers/poll.js");
const { fakePandoc, MARK, SKIP } = require("../helpers/fake_pandoc.js");
const logModule = require("../../src/service/log.js");
const markdown = require("../../src/service/markdown.js");
const markers = require("../../src/shared/markers.js");
const pandoc = require("../../src/service/pandoc.js");
const projection = require("../../src/service/projection.js");
const protocol = require("../../src/shared/protocol.js");
const record = require("../../src/shared/record.js");
const reviewsModule = require("../../src/service/reviews.js");
const sitesModule = require("../../src/service/sites.js");
const stateDirModule = require("../../src/service/state_dir.js");
const statusCommand = require("../../src/cli/commands/status.js");

const SESSION = "s_slowpandoc0001";
const REVIEW = "review-slow";
const WAIT = { timeoutMs: 60000 };

/** Write a document with a modification time no earlier write shares. */
let tick = 0;
function save(file, text) {
  fs.writeFileSync(file, text);
  tick += 1;
  const at = new Date(Date.now() + tick * 1000);
  fs.utimesSync(file, at, at);
  return at.toISOString();
}

/**
 * A helper process over a folder of Markdown documents, with one review on
 * doc.md, the way `lahe review` leaves one. Stopped in teardown, and the
 * stand-in is let go first so nothing it started is left waiting.
 */
async function world(t, options) {
  const fake = fakePandoc(options);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-slow-pandoc-")));
  const dir = path.join(root, "state");
  const docs = path.join(root, "home", "docs");
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(docs, { recursive: true });
  const doc = path.join(docs, "doc.md");
  save(doc, "# Doc\n\nThe first words.\n");

  const log = logModule.createEventLog({ dir });
  const reviews = reviewsModule.createReviews({ dir, log });
  reviews.create({ id: REVIEW, origins: ["null"], target_path: markdown.artifactPath(dir, SESSION, doc), source_path: doc, agent_session_id: SESSION });
  const sites = sitesModule.createSites({ dir, home: path.join(root, "home"), log: () => {} });
  sites.load();
  const site = sites.bind({ root: docs, mode: "folder", entry: "doc.md" });

  const helper = await startService({
    stateDir: dir,
    args: ["--port", "0"],
    readyTimeoutMs: 60000,
    env: {
      LAHE_PAGES_PORT: "0",
      LAHE_HOME_DIR: path.join(root, "home"),
      LAHE_MARKDOWN_ENGINE: "",
      LAHE_PANDOC: fake.script,
      LAHE_REVIEWS: ""
    }
  });
  t.after(async () => {
    fake.open();
    fake.openProbe();
    await helper.stop(30000);
  });
  const ready = JSON.parse(fs.readFileSync(path.join(dir, "service.json"), "utf8"));
  const host = site.name + ".lahe.localhost:" + ready.pages.port;
  /** One request the way the page's own library makes it. */
  async function api(method, route, body) {
    const out = await raw(ready.port, {
      method,
      path: protocol.BASE + route,
      headers: {
        host: "127.0.0.1:" + ready.port,
        origin: "http://" + host,
        "content-type": "application/json",
        [protocol.HEADER.CLIENT]: protocol.CLIENT_LAYER,
        [protocol.HEADER.TOKEN]: reviews.get(REVIEW).token
      },
      body
    });
    assert.equal(out.status, 200, out.text);
    return out.json;
  }
  return {
    fake, dir, docs, doc,
    origin: "http://" + host,
    page: (name) => raw(ready.pages.port, { path: "/" + name, headers: { host } }),
    health: () => raw(ready.port, { path: protocol.BASE + "/health", headers: { host: "127.0.0.1:" + ready.port } }),
    post: (event) => api("POST", "/events", { review: REVIEW, events: [event] }),
    poll: () => api("GET", "/replies?review=" + REVIEW + "&since=0&page_path=/doc.md")
  };
}

/** A request in flight, and whether it has been answered yet. */
function inFlight(promise) {
  const state = { answered: false, promise };
  promise.then(() => { state.answered = true; }, () => { state.answered = true; });
  return state;
}

function drawnBy(html) {
  return html.indexOf(MARK) !== -1 ? "pandoc" : "marked";
}

test("while a page waits for its first render, the helper answers everyone else", { skip: SKIP }, async (t) => {
  const w = await world(t);
  save(w.doc, "# Doc\n\nHOLD these words.\n");
  const page = inFlight(w.page("doc.md"));
  await pollUntil(() => w.fake.starts() === 1, { ...WAIT, message: "the render to start" });

  assert.equal((await w.health()).status, 200);
  assert.equal(page.answered, false, "health answered first, with the render still going");

  w.fake.open();
  const out = await page.promise;
  assert.equal(out.status, 200);
  assert.equal(drawnBy(out.text), "pandoc");
  assert.match(out.text, /HOLD these words\./);
});

test("while the helper asks pandoc its version, it answers everyone else, and the page still gets pandoc", { skip: SKIP }, async (t) => {
  const w = await world(t, { holdProbe: true });
  const page = inFlight(w.page("doc.md"));
  await pollUntil(() => w.fake.probes() === 1, { ...WAIT, message: "the version check to start" });

  assert.equal((await w.health()).status, 200);
  assert.equal(page.answered, false, "health answered first, with the check still going");

  w.fake.openProbe();
  assert.equal(drawnBy((await page.promise).text), "pandoc");
});

test("a changed document keeps its last good page until the new one is drawn, then says to reload", { skip: SKIP }, async (t) => {
  const w = await world(t);
  const first = await w.page("doc.md");
  assert.match(first.text, /The first words\./);
  const shown = await pollUntil(async () => (await w.poll()).target_mtime, { ...WAIT, message: "the page's own time" });

  const changedAt = save(w.doc, "# Doc\n\nHOLD the second words.\n");
  assert.equal((await w.poll()).target_mtime, null, "nothing to reload onto yet");
  await pollUntil(() => w.fake.starts() === 2, { ...WAIT, message: "the new render to start" });

  const during = await w.page("doc.md");
  assert.equal(during.status, 200);
  assert.equal(drawnBy(during.text), "pandoc");
  assert.match(during.text, /The first words\./, "the last good page, not a marked one");
  // The page says which version it shows, so its next poll knows it is behind.
  assert.match(during.text, new RegExp("<meta name=\"" + markers.DRAWN_FROM_NAME + "\" content=\"" + shown + "\">"));
  assert.equal((await w.poll()).target_mtime, null);

  w.fake.open();
  await pollUntil(async () => (await w.poll()).target_mtime === changedAt, { ...WAIT, message: "the reload to be called for" });
  const after = await w.page("doc.md");
  assert.match(after.text, /HOLD the second words\./);
  // A current page says it too. A save that lands before the page first asks
  // would otherwise pass for the version it is showing, and never reload it.
  assert.match(after.text, new RegExp("<meta name=\"" + markers.DRAWN_FROM_NAME + "\" content=\"" + changedAt + "\">"));
  assert.equal(w.fake.starts(), 2, "each text was drawn once");
});

test("one text asked for by several pages is drawn once, and a burst runs two at a time", { skip: SKIP }, async (t) => {
  const w = await world(t);
  const names = ["one", "two", "three", "four", "five"].map((name) => {
    save(path.join(w.docs, name + ".md"), "# " + name + "\n\nHOLD " + name + ".\n");
    return name + ".md";
  });
  save(path.join(w.docs, "twin.md"), "# one\n\nHOLD one.\n");
  const pages = names.concat(["one.md", "twin.md"]).map((name) => inFlight(w.page(name)));
  await pollUntil(() => w.fake.starts() === 2, { ...WAIT, message: "two renders to start" });
  assert.equal((await w.health()).status, 200);
  assert.equal(w.fake.starts(), 2, "the rest wait their turn");

  w.fake.open();
  const answers = await Promise.all(pages.map((page) => page.promise));
  answers.forEach((out) => assert.equal(drawnBy(out.text), "pandoc"));
  assert.equal(w.fake.starts(), 5, "seven requests, five texts");
  assert.equal(w.fake.most(), 2);
});

function postEdit(w, after, origin, rev) {
  const item = record.newItem({
    id: "itm_slow_1", kind: record.KIND.EDIT, state: record.STATE.READY, change: "the reviewer's words",
    before: "The first words.", after, page_origin: origin, page_path: "/doc.md"
  });
  if (rev) item[record.FIELD.REV] = rev;
  return w.post(protocol.newEvent({
    event: protocol.EVENT.ITEM_CREATED, event_id: "evt_slow_" + item[record.FIELD.REV], review: REVIEW, item: item[record.FIELD.ID],
    rev: item[record.FIELD.REV], page_path: "/doc.md", payload: { draft: false, record: item }
  }));
}

function postReply(w) {
  fs.appendFileSync(stateDirModule.replyFilePath(w.dir, REVIEW, "replies.jsonl"),
    JSON.stringify({ item: "itm_slow_1", rev: 1, status: "handled", agent: "claude" }) + "\n");
}

function judged(w) {
  const events = logModule.createEventLog({ dir: w.dir }).read(REVIEW);
  const item = projection.itemsFrom(events)[0];
  return item[record.FIELD.REPLY] ? item : null;
}

// One made at the page's own address, one at the address of an old page server,
// which is judged against the review's rendered copy in the state folder.
[
  { name: "whose words are there retires", old: false, words: "The second words.", state: record.STATE.HANDLED, notOnPage: false },
  { name: "whose words are not there stays open", old: true, words: "Some other words.", state: record.STATE.READY, notOnPage: true }
].forEach((each) => {
  test("a handled reply waits for the new render, and one " + each.name, { skip: SKIP }, async (t) => {
    const w = await world(t);
    await w.page("doc.md");
    await postEdit(w, "The second words.", each.old ? "http://127.0.0.1:4321" : w.origin);
    save(w.doc, "# Doc\n\nThe first words.\n\nHOLD\n\n".replace("The first words.", each.notOnPage ? "The first words.\n\n" + each.words : each.words));
    postReply(w);
    await w.poll();
    await pollUntil(() => w.fake.starts() === 2, { ...WAIT, message: "the new render to start" });
    await w.poll();
    assert.equal(judged(w), null, "no verdict from a page that is not drawn yet");

    w.fake.open();
    const item = await pollUntil(() => judged(w), { ...WAIT, message: "the reply to be judged, with no page asking" });
    assert.equal(item[record.FIELD.STATE], each.state);
    assert.equal(item[record.FIELD.HANDLED_NOT_ON_PAGE], each.notOnPage);
  });
});

/** What an agent's drain prints for this review: the items it is told to do. */
async function drained(w) {
  const lines = [];
  const code = await statusCommand.run(["--state-dir", w.dir, "--review", REVIEW, "--json", "--quiet"], {
    stdout: (text) => lines.push(text), stderr: (text) => lines.push(text)
  });
  assert.equal(code, 0, lines.join(""));
  return lines.join("").split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((row) => row.id);
}

[
  { name: "stays gone when the page shows the words", words: "The second words.", after: [] },
  { name: "comes back when the page does not show them", words: "The first words.", after: ["itm_slow_1"] }
].forEach((each) => {
  test("an edit just answered is not handed back while its page is drawn, and " + each.name, { skip: SKIP }, async (t) => {
    const w = await world(t);
    await w.page("doc.md");
    await postEdit(w, "The second words.", w.origin);
    assert.deepEqual((await drained(w)).map((row) => row.id), ["itm_slow_1"], "work before it is answered");

    save(w.doc, "# Doc\n\n" + each.words + "\n\nHOLD\n");
    postReply(w);
    assert.deepEqual(await drained(w), [], "the agent already answered it");
    assert.equal(judged(w), null, "and the page is still being drawn");

    w.fake.open();
    await pollUntil(() => judged(w), { ...WAIT, message: "the reply to be judged" });
    assert.deepEqual((await drained(w)).map((row) => row.id), each.after);
  });
});

test("an edit reworded after its answer is work again, even while the page is drawn", { skip: SKIP }, async (t) => {
  const w = await world(t);
  await w.page("doc.md");
  await postEdit(w, "The second words.", w.origin);
  save(w.doc, "# Doc\n\nThe second words.\n\nHOLD\n");
  postReply(w);
  assert.deepEqual(await drained(w), []);
  await postEdit(w, "The third words.", w.origin, 2);
  assert.deepEqual((await drained(w)).map((row) => row.rev), [2]);
});

// --- the limits, asked of pandoc.js itself ----------------------------------

async function withFake(t, options, fn) {
  const fake = fakePandoc(options);
  const saved = { engine: process.env.LAHE_MARKDOWN_ENGINE, file: process.env.LAHE_PANDOC };
  delete process.env.LAHE_MARKDOWN_ENGINE;
  process.env.LAHE_PANDOC = fake.script;
  pandoc.reset();
  try {
    await fn(fake);
  } finally {
    fake.open();
    fake.openProbe();
    if (saved.engine === undefined) delete process.env.LAHE_MARKDOWN_ENGINE;
    else process.env.LAHE_MARKDOWN_ENGINE = saved.engine;
    if (saved.file === undefined) delete process.env.LAHE_PANDOC;
    else process.env.LAHE_PANDOC = saved.file;
    pandoc.reset();
  }
}

/** What a call threw, or null. */
function thrownBy(fn) {
  try { fn(); } catch (err) { return err; }
  return null;
}

/** The background render's answer, waiting through each "not yet". */
async function rendered(text, options) {
  for (;;) {
    try {
      return pandoc.render(text, Object.assign({ background: "/doc.md" }, options));
    } catch (err) {
      if (!err.pending || err.stalled) throw err;
      await err.ready;
    }
  }
}

test("the limit on a render only stops a runaway: a minute or more", () => {
  assert.ok(pandoc.TIMEOUT_MS >= 60000);
});

test("a render that hits the limit is not remembered as the answer", { skip: SKIP }, async (t) => {
  await withFake(t, {}, async (fake) => {
    await assert.rejects(rendered("HOLD on", { timeoutMs: 300 }), (err) => err.stalled === true);
    // Rested, not retried at once: a document that never finishes would
    // otherwise keep pandoc running for as long as a page asks.
    assert.equal(thrownBy(() => pandoc.render("HOLD on", { background: "/doc.md" })).stalled, true);
    fake.open();
    const out = await rendered("HOLD on", { restMs: 0 });
    assert.match(out.html, /<p>HOLD on<\/p>/);
  });
});

test("a document pandoc never finishes is drawn plain after three tries, and tried again much later", { skip: SKIP }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await withFake(t, {}, async (fake) => {
    // The version check gets its full time, so only the render runs out of it.
    await rendered("words");
    const before = fake.starts();
    const ask = () => rendered("HOLD on", { timeoutMs: 300 });
    await assert.rejects(ask(), (err) => err.stalled === true);
    t.mock.timers.tick(pandoc.REST_MS);
    await assert.rejects(ask(), (err) => err.stalled === true);
    t.mock.timers.tick(pandoc.REST_MS);
    const plain = await ask();
    assert.equal(plain.html, null, "null means draw it with marked");
    assert.match(plain.note, /did not finish/);

    t.mock.timers.tick(pandoc.RETRY_MS - 1000);
    assert.equal((await ask()).html, null);
    assert.ok(fake.starts() - before <= 3, "no more tries while its page stays open");
    t.mock.timers.tick(1000);
    fake.open();
    assert.match((await rendered("HOLD on")).html, /<p>HOLD on<\/p>/);
  });
});

test("a pandoc the system killed says nothing about the document", { skip: SKIP }, async (t) => {
  await withFake(t, {}, async (fake) => {
    fs.writeFileSync(fake.script, fs.readFileSync(fake.script, "utf8").replace("body=$(cat)", (line) => line + "\n" +
      "[ -e " + JSON.stringify(path.join(path.dirname(fake.script), "open")) + " ] || kill -9 $$"));
    await assert.rejects(rendered("words"), (err) => err.stalled === true);
    assert.equal(thrownBy(() => pandoc.render("other words")).stalled, true, "the CLI's own call too");
    fake.open();
    assert.match((await rendered("words", { restMs: 0 })).html, /<p>words<\/p>/);
  });
});

test("a command gives up on a slow pandoc inside the minute its caller allows", () => {
  // Two version questions and a render, one after another.
  assert.ok(pandoc.COMMAND_TIMEOUT_MS * 3 <= 50000);
  assert.ok(pandoc.COMMAND_TIMEOUT_MS >= 10000, "and not before a loaded machine has had a fair try");
});

test("a version check that hits the limit says nothing about the installed pandoc", { skip: SKIP }, async (t) => {
  await withFake(t, { holdProbe: true }, async (fake) => {
    await assert.rejects(rendered("words", { timeoutMs: 300 }), (err) => err.stalled === true);
    assert.equal(thrownBy(() => pandoc.render("words", { timeoutMs: 300 })).stalled, true, "the CLI's own call too");
    fake.openProbe();
    const out = await rendered("words", { restMs: 0 });
    assert.match(out.html, /<p>words<\/p>/);
  });
});

test("a page whose render ran out of time is never a marked one: the last good page, or a page that asks again", { skip: SKIP }, async (t) => {
  await withFake(t, {}, async () => {
    const w = await sitesWorld(t);
    const docs = path.join(w.home, "docs");
    fs.mkdirSync(docs);
    save(path.join(docs, "shown.md"), "# Shown\n\nThe first words.\n");
    const site = w.helper.sites.bind({ root: docs, mode: "folder", entry: "shown.md" });
    assert.equal(drawnBy((await getPage(w, site.name, "/shown.md")).text), "pandoc");

    // The limit is two minutes; this asks for a short one.
    const render = pandoc.render;
    pandoc.render = (text, options) => render(text, Object.assign({}, options, { timeoutMs: 300 }));
    t.after(() => { pandoc.render = render; });

    save(path.join(docs, "shown.md"), "# Shown\n\nHOLD the second words.\n");
    save(path.join(docs, "new.md"), "# New\n\nHOLD.\n");
    const never = await getPage(w, site.name, "/new.md");
    assert.equal(never.status, 503);
    assert.ok(Number(never.headers.refresh) > 0, "the browser asks again by itself");
    const shown = await getPage(w, site.name, "/shown.md");
    assert.equal(shown.status, 200);
    assert.equal(drawnBy(shown.text), "pandoc");
    assert.match(shown.text, /The first words\./);
  });
});

test("a real failure is remembered in the helper too", { skip: SKIP }, async (t) => {
  await withFake(t, {}, async (fake) => {
    fs.writeFileSync(fake.script, fs.readFileSync(fake.script, "utf8").replace("body=$(cat)", "body=$(cat)\necho start >> " +
      JSON.stringify(path.join(path.dirname(fake.script), "log")) + "\necho boom >&2; exit 3"));
    const first = await rendered("words");
    assert.equal(first.reason, "failed");
    assert.match(first.note, /boom/);
    assert.equal((await rendered("words")).reason, "failed");
    assert.equal(fake.starts(), 1);
  });
});

test("the helper's render and the CLI's give the same bytes", async (t) => {
  const saved = process.env.LAHE_PANDOC;
  delete process.env.LAHE_PANDOC;
  pandoc.reset();
  try {
    if (!pandoc.locate().path) return t.skip("pandoc 3 is not installed here");
    const text = "# T\n\n::: callout-req\n**R1.** caf\u00e9 \u201cquoted\u201d\n:::\n\n" + "A long line. ".repeat(20000);
    const here = pandoc.render(text, { ignoreEnv: true });
    pandoc.reset();
    const there = await rendered(text, { ignoreEnv: true });
    assert.equal(there.html, here.html);
  } finally {
    if (saved !== undefined) process.env.LAHE_PANDOC = saved;
    pandoc.reset();
  }
});
