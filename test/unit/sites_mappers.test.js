// read-when: Changing how helper modules (healer, reload, handled check, rebuild, review.json) ask the site registry, or when its tests fail.

// Helper modules ask the registry when the switch is on (stable addresses,
// Step 2, Tasks 2.1 and 2.2).
//
// Plan rows: V26 (healer), V27 (reload, unit half), V28 (handled check), V30
// (rebuild), each run with the switch on and off; V32 (review.json groups old
// and new origins of one page); V70 (aliases are escaped, capped, and come
// only from the helper's records).
//
// "On" means the helper has activated the registry for this state folder
// (page_routes.activate), which is what serve() does on every start. "Off"
// means no helper in this process holds the registry. Both are deactivated in
// teardown, even on failure.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = require("../../src/contract/site-addresses.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/page-identity.ts"), require("../../src/domain/item-revisions.ts"));
const reviewFormat = require("../../src/domain/review-json.ts");
const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");
const routes = require("../../src/server/http/routes.ts");
const { routeDeps } = require("../helpers/route_deps.js");
const sitesModule = require("../../src/server/sites/sites.ts");
const pageRoutes = Object.assign({}, require("../../src/server/sites/site-registry.ts"), require("../../src/server/sites/old-origins.ts"), require("../../src/server/sites/page-files.ts"), require("../../src/server/sites/site-render.ts"));
const handledCheck = require("../../src/server/store/handled-check.ts");
const rebuildModule = require("../../src/server/sites/rebuild.ts");
const markdown = require("../../src/server/rendering/artifact.ts");
const stateDir = require("../../src/server/store/state-dir.ts");
const { tempRoot, writeFile } = require("../helpers/sites_world.js");
const { createFixtures } = require("../support/data/record-fixtures.ts");

// The id the old page servers gave their record: a hash of the root.
function oldServerId(root) {
  return "ss_" + require("node:crypto").createHash("sha256").update(path.resolve(root)).digest("hex").slice(0, 16);
}

const PAGES_PORT = 61483;
const SESSION = "s_mappers";
const PAGE = "<!doctype html><html><head><title>t</title></head><body><p>first words</p></body></html>";

/**
 * A state folder, a home, a clock, and the review store, with the switch on
 * (the registry active) or off (nothing active; a page server started when a
 * test asks for one).
 */
function world(t, mode) {
  const root = tempRoot("lahe-mappers-");
  const home = path.join(root, "home");
  const dir = path.join(root, "state");
  fs.mkdirSync(home);
  fs.mkdirSync(dir);
  let now = Date.parse("2026-10-11T12:00:00.000Z");
  const clock = () => now;
  const log = logModule.createEventLog({ dir });
  const reviews = reviewsModule.createReviews({ dir, log, now: clock });
  const sites = sitesModule.createSites({ dir, home });
  sites.load();
  const priorHome = process.env.LAHE_HOME_DIR;
  process.env.LAHE_HOME_DIR = home;
  pageRoutes.activate(dir, { sites, pagesPort: PAGES_PORT });
  t.after(async () => {
    pageRoutes.deactivate(dir);
    if (priorHome === undefined) delete process.env.LAHE_HOME_DIR;
    else process.env.LAHE_HOME_DIR = priorHome;
  });
  return {
    root, home, dir, log, reviews, sites, mode,
    advance(ms) { now += ms; },
    /** Bind `folder` as a site, and return its page origin. */
    async serve(folder, entry) {
      const bound = sites.bind({ root: fs.realpathSync(folder), mode: "folder", entry });
      return protocol.siteOrigin(bound.name, PAGES_PORT);
    }
  };
}

function poll(w, reviewId, pagePath, origin) {
  return routes.handlerFor("replies.poll")(
    { review: reviewId, origin: origin, query: { since: 0, page_path: pagePath } },
    routeDeps({ log: w.log, reviews: w.reviews })
  ).body;
}

// The switch is gone (Step 3): every run is the helper serving pages. The
// "switch off" runs these rows had in Step 2 are retired with page servers.
for (const mode of ["on"]) {
  // --- V26: the healer ----------------------------------------------------------

  test("V26 (switch " + mode + "): after a poll, a served HTML file's bytes on disk are unchanged", async (t) => {
    const w = world(t, mode);
    const folder = path.join(w.home, "ws", "repo", "docs");
    const page = writeFile(folder, "page.html", PAGE);
    const origin = await w.serve(folder, "page.html");
    const review = w.reviews.create({ target_path: page, agent_session_id: SESSION, origins: ["null"] });
    for (let i = 0; i < 4; i += 1) {
      poll(w, review.id, "/page.html", origin);
      w.advance(1000);
    }
    assert.equal(fs.readFileSync(page, "utf8"), PAGE);
  });

  // --- V27: reload, unit half ----------------------------------------------------

  test("V27 (switch " + mode + "): a poll from one page of a folder review reports that page's own file", async (t) => {
    const w = world(t, mode);
    const folder = path.join(w.home, "ws", "site", "pages");
    writeFile(folder, "index.html", PAGE);
    const two = writeFile(folder, "two.html", PAGE);
    const origin = await w.serve(folder, "index.html");
    const review = w.reviews.create({ target_path: folder, agent_session_id: SESSION, origins: ["null"] });
    const old = new Date("2026-01-01T00:00:00.000Z");
    fs.utimesSync(path.join(folder, "index.html"), old, old);
    assert.equal(poll(w, review.id, "/two.html", origin).target_mtime, fs.statSync(two).mtime.toISOString());
    assert.equal(poll(w, review.id, "/index.html", origin).target_mtime, old.toISOString());
  });

  // --- V28: the handled check -----------------------------------------------------

  test("V28 (switch " + mode + "): a handled claim on a folder review page is checked against that page's file", async (t) => {
    const w = world(t, mode);
    const folder = path.join(w.home, "ws", "site", "pages");
    writeFile(folder, "index.html", PAGE);
    const sub = writeFile(folder, "sub/b.html", "<!doctype html><body><p>the old sentence here</p></body>");
    const origin = await w.serve(folder, "index.html");
    const review = w.reviews.create({ target_path: folder, agent_session_id: SESSION, origins: ["null"] });
    const item = editItem(origin, "/sub/b.html", "the old sentence here", "the new sentence here");
    const check = handledCheck.createHandledCheck({ dir: w.dir });
    assert.equal(check.pageShows(review.id, item), false, "before the edit the page does not show it");
    fs.writeFileSync(sub, "<!doctype html><body><p>the new sentence here</p></body>");
    assert.equal(check.pageShows(review.id, item), true, "after the edit the right file shows it");
  });

  // --- V30: rebuild -----------------------------------------------------------------

  test("V30 (switch " + mode + "): a newer Markdown source re-renders on the next poll", async (t) => {
    const w = world(t, mode);
    const folder = path.join(w.home, "ws", "repo", "notes");
    const doc = writeFile(folder, "doc.md", "# Doc\n\nfirst version\n");
    const artifact = markdown.writeArtifact(w.dir, SESSION, doc).target;
    const origin = await w.serve(folder, "doc.md");
    const review = w.reviews.create({ target_path: artifact, source_path: doc, agent_session_id: SESSION, origins: ["null"] });
    const pagePath = "/doc.md";
    const first = poll(w, review.id, pagePath, origin).target_mtime;
    const later = new Date(Date.now() + 5000);
    fs.writeFileSync(doc, "# Doc\n\nsecond version\n");
    fs.utimesSync(doc, later, later);
    w.advance(1000);
    const second = poll(w, review.id, pagePath, origin).target_mtime;
    assert.notEqual(second, first, "the poll reports the new render");
    const rendered = pageRoutes.renderForFile(w.dir, fs.realpathSync(doc));
    assert.match(rendered, /second version/);
  });
}

test("V29 (unit half, switch on): a link an agent adds to a Markdown page gets a mount and this review's rail on the next poll", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "notes");
  const doc = writeFile(folder, "doc.md", "# Doc\n\nno links yet\n");
  const far = writeFile(w.home, "ws/other/far.md", "# Far\n");
  const artifact = markdown.writeArtifact(w.dir, SESSION, doc).target;
  const origin = await w.serve(folder, "doc.md");
  const review = w.reviews.create({ target_path: artifact, source_path: doc, agent_session_id: SESSION, origins: ["null"] });
  poll(w, review.id, "/doc.md", origin);
  const later = new Date(Date.now() + 5000);
  fs.writeFileSync(doc, "# Doc\n\nSee [far](../../other/far.md).\n");
  fs.utimesSync(doc, later, later);
  w.advance(1000);
  poll(w, review.id, "/doc.md", origin);
  const name = /^http:\/\/(.+)\.lahe\.localhost/.exec(origin)[1];
  const site = w.sites.get(name);
  const prefix = Object.keys(site.mounts).find((p) => site.mounts[p] === fs.realpathSync(path.dirname(far)));
  assert.ok(prefix, "the new folder is mounted on the site");
  assert.deepEqual(site.linked_files[fs.realpathSync(far)], [review.id]);
  assert.equal(pageRoutes.linkedFileForPage(w.dir, review.id, prefix + "far.md"), fs.realpathSync(far));
});

function editItem(origin, pagePath, before, after) {
  const item = record.newItem({
    kind: record.KIND.EDIT,
    state: record.STATE.READY,
    page_origin: origin,
    page_path: pagePath,
    page_title: "t",
    page_seq: 1
  });
  item[record.FIELD.BEFORE] = before;
  item[record.FIELD.AFTER] = after;
  // Committed after every write in these tests, so the check reads the
  // words on the page rather than standing down on "something was written".
  item[record.FIELD.UPDATED_AT] = "2099-01-01T00:00:00.000Z";
  return item;
}

// --- the registry's own page-to-file mapping ----------------------------------------

test("on: a single-page review lending its rail is checked against the sibling the item was made on", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "docs");
  const a = writeFile(folder, "a.html", "<!doctype html><body><p>page a words</p></body>");
  const b = writeFile(folder, "b.html", "<!doctype html><body><p>the old b sentence</p></body>");
  const origin = await w.serve(folder, "a.html");
  const review = w.reviews.create({ target_path: a, agent_session_id: SESSION, origins: ["null"] });
  const item = editItem(origin, "/b.html", "the old b sentence", "the new b sentence");
  fs.writeFileSync(b, "<!doctype html><body><p>the new b sentence</p></body>");
  assert.equal(handledCheck.createHandledCheck({ dir: w.dir }).pageShows(review.id, item), true);
});

test("V26 (switch on): a poll from an old address, with no site origin, still leaves a site's file alone", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "docs");
  const page = writeFile(folder, "page.html", PAGE);
  await w.serve(folder, "page.html");
  const review = w.reviews.create({ target_path: page, agent_session_id: SESSION, origins: ["null"] });
  for (let i = 0; i < 4; i += 1) {
    poll(w, review.id, "/page.html", "http://127.0.0.1:51234");
    w.advance(1000);
  }
  assert.equal(fs.readFileSync(page, "utf8"), PAGE);
});

test("V27 (switch on): a sibling page a single-page review lends its rail to reloads on its own file", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "docs");
  const a = writeFile(folder, "a.html", PAGE);
  const b = writeFile(folder, "b.html", PAGE);
  const origin = await w.serve(folder, "a.html");
  const review = w.reviews.create({ target_path: a, agent_session_id: SESSION, origins: ["null"] });
  const old = new Date("2026-01-01T00:00:00.000Z");
  fs.utimesSync(a, old, old);
  assert.equal(poll(w, review.id, "/b.html", origin).target_mtime, fs.statSync(b).mtime.toISOString());
});

test("on: fileForPage maps a site origin and path to the file, and refuses what the server refuses", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "docs");
  const page = writeFile(folder, "sub/page.html", PAGE);
  writeFile(folder, ".secret.html", PAGE);
  const origin = await w.serve(folder, "sub/page.html");
  assert.equal(pageRoutes.fileForPage(w.dir, origin, "/sub/page.html"), page);
  assert.equal(pageRoutes.fileForPage(w.dir, origin, "/sub/"), path.join(folder, "sub", "index.html"));
  for (const bad of ["/../x.html", "/sub/%2e%2e/%2e%2e/x.html"]) {
    assert.equal(pageRoutes.fileForPage(w.dir, origin, bad), null, bad);
  }
  // A hidden file is served, so it maps like any other.
  assert.equal(pageRoutes.fileForPage(w.dir, origin, "/.secret.html"), path.join(folder, ".secret.html"));
  assert.equal(pageRoutes.fileForPage(w.dir, "http://127.0.0.1:5555", "/sub/page.html"), null);
  assert.equal(pageRoutes.fileForPage(w.dir, "http://no.such.lahe.localhost:" + PAGES_PORT, "/sub/page.html"), null);
});

test("on: linkedFileForPage answers only for a file this review linked, under one of the site's mounts", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "notes");
  writeFile(folder, "doc.md", "# d\n");
  const far = writeFile(w.home, "ws/other/far.md", "# far\n");
  writeFile(w.home, "ws/other/unlinked.md", "# u\n");
  const prefix = "/.lahe-source/00112233445566ff/";
  const bound = w.sites.bind({ root: fs.realpathSync(folder), mode: "folder", entry: "doc.md", mounts: { [prefix]: fs.realpathSync(path.dirname(far)) } });
  w.sites.addLinked(bound.name, "rev-1", [fs.realpathSync(far)]);
  assert.equal(pageRoutes.linkedFileForPage(w.dir, "rev-1", prefix + "far.md"), fs.realpathSync(far));
  assert.equal(pageRoutes.linkedFileForPage(w.dir, "rev-2", prefix + "far.md"), null);
  assert.equal(pageRoutes.linkedFileForPage(w.dir, "rev-1", prefix + "unlinked.md"), null);
  assert.equal(pageRoutes.linkedFileForPage(w.dir, "rev-1", "/%2Elahe-source/00112233445566ff/far.md"), null);
});

test("on: the Markdown render is cached by file time and shared", async (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "notes");
  const doc = writeFile(folder, "doc.md", "# Doc\n\nversion one\n");
  await w.serve(folder, "doc.md");
  const real = fs.realpathSync(doc);
  const a = pageRoutes.renderForFile(w.dir, real);
  assert.strictEqual(pageRoutes.renderForFile(w.dir, real), a, "a second ask is the same render");
  fs.writeFileSync(doc, "# Doc\n\nversion two\n");
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(doc, later, later);
  assert.match(pageRoutes.renderForFile(w.dir, real), /version two/);
});

// --- the site that owns a file wins over one that only mounts it ----------------------
//
// spec 20261017.01. A docs site that linked into an assignments folder holds a
// mount of it, and when it is listed first, the lookup took it for the
// assignments page. The render then refused (the file is not under that site's
// root), and the handled check read the raw Markdown, where a placed paragraph
// is never found.

/** A docs site with a mount into `assignments`, bound before the assignments site. */
function mountedFirst(w) {
  const docs = path.join(w.home, "ws", "repo", "docs", "ongoing");
  const assignments = path.join(w.home, "ws", "repo", "assignments");
  writeFile(docs, "plan.md", "# Plan\n");
  const doc = writeFile(assignments, "hw.md", "# Homework\n\nWrite the strategy.\n\nWe will check your public pages for tags.\n");
  const prefix = "/.lahe-source/00112233445566aa/";
  const mounting = w.sites.bind({ root: fs.realpathSync(docs), mode: "folder", entry: "plan.md", mounts: { [prefix]: fs.realpathSync(assignments) } });
  const owner = w.sites.bind({ root: fs.realpathSync(assignments), mode: "folder", entry: "hw.md" });
  assert.deepEqual(w.sites.list().map((e) => e.name).slice(0, 2), [mounting.name, owner.name], "the mounting site is listed first");
  return { doc, assignments, owner, origin: protocol.siteOrigin(owner.name, PAGES_PORT) };
}

test("a Markdown file is rendered through the site whose folder holds it, not one that mounts it", (t) => {
  const w = world(t, "on");
  const { doc } = mountedFirst(w);
  const rendered = pageRoutes.renderForFile(w.dir, fs.realpathSync(doc));
  assert.ok(rendered, "the render is found");
  assert.match(rendered, /We will check your public pages for tags/);
});

test("a paragraph placed in a Markdown file passes the handled check when a mounting site is listed first", (t) => {
  const w = world(t, "on");
  const { doc, origin } = mountedFirst(w);
  const artifact = markdown.writeArtifact(w.dir, SESSION, doc).target;
  const review = w.reviews.create({ target_path: artifact, source_path: doc, agent_session_id: SESSION, origins: ["null"] });
  const item = createFixtures({ seed: "ownersite" }).runItem({
    before: "Write the strategy.",
    before_html: "Write the strategy.",
    anchor_after_html: "Write the strategy.",
    new_blocks: [{ tag: "p", html: "We will check your public pages for tags." }]
  });
  item[record.FIELD.PAGE_ORIGIN] = origin;
  item[record.FIELD.PAGE_PATH] = "/hw.md";
  item[record.FIELD.UPDATED_AT] = "2000-01-01T00:00:00.000Z";
  const check = handledCheck.createHandledCheck({ dir: w.dir });
  assert.equal(check.pageShows(review.id, item), true);
});

// LAHE-handled-check-raw-markdown: when the site render is not available, the
// handled check used to read the raw Markdown, where a placed paragraph is never
// found, so the item was held as "not on the page". It now reads the review's
// state-folder render, and with none, it cannot tell. The source is never read.

function placedItem(origin) {
  const item = createFixtures({ seed: "rawmd" }).runItem({
    before: "Write the strategy.",
    before_html: "Write the strategy.",
    anchor_after_html: "Write the strategy.",
    new_blocks: [{ tag: "p", html: "We will check your public pages for tags." }]
  });
  item[record.FIELD.PAGE_ORIGIN] = origin;
  item[record.FIELD.PAGE_PATH] = "/hw.md";
  item[record.FIELD.UPDATED_AT] = "2000-01-01T00:00:00.000Z";
  return item;
}

test("with no site render, a Markdown page is checked against the review's state-folder render", (t) => {
  const w = world(t, "on");
  const { doc, origin } = mountedFirst(w);
  const artifact = markdown.writeArtifact(w.dir, SESSION, doc).target;
  const review = w.reviews.create({ target_path: artifact, source_path: doc, agent_session_id: SESSION, origins: ["null"] });
  pageRoutes.deactivate(w.dir);
  assert.equal(handledCheck.createHandledCheck({ dir: w.dir }).pageShows(review.id, placedItem(origin)), true);
});

test("with no site render, a state-folder render older than the source is not evidence", (t) => {
  const w = world(t, "on");
  const { doc, origin } = mountedFirst(w);
  const artifact = markdown.writeArtifact(w.dir, SESSION, doc).target;
  const review = w.reviews.create({ target_path: path.join(w.dir, "elsewhere.html"), source_path: doc, agent_session_id: SESSION, origins: ["null"] });
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(artifact, old, old);
  pageRoutes.deactivate(w.dir);
  assert.equal(handledCheck.createHandledCheck({ dir: w.dir }).pageShows(review.id, placedItem(origin)), null);
});

test("with no site render and no state-folder render, a Markdown page is cannot-tell, never its raw source", (t) => {
  const w = world(t, "on");
  const { doc, origin } = mountedFirst(w);
  const review = w.reviews.create({ target_path: doc, agent_session_id: SESSION, origins: ["null"] });
  pageRoutes.deactivate(w.dir);
  const read = [];
  const realRead = fs.readFileSync;
  t.mock.method(fs, "readFileSync", function (file) {
    read.push(String(file));
    return realRead.apply(fs, arguments);
  });
  const verdict = handledCheck.createHandledCheck({ dir: w.dir }).pageShows(review.id, placedItem(origin));
  assert.equal(verdict, null);
  assert.ok(!read.some((file) => file.endsWith("hw.md")), "the raw Markdown was not read as the page");
});

test("the deepest folder site owns a file, and a file only a mount reaches is still served", (t) => {
  const w = world(t, "on");
  const outer = path.join(w.home, "ws", "repo");
  const inner = path.join(outer, "notes");
  const far = path.join(w.home, "ws", "elsewhere");
  writeFile(outer, "readme.md", "# Repo\n\nouter words\n");
  const doc = writeFile(inner, "doc.md", "# Doc\n\ninner words\n");
  const reached = writeFile(far, "far.md", "# Far\n");
  w.sites.bind({ root: fs.realpathSync(outer), mode: "folder", entry: "readme.md", mounts: { "/.lahe-source/00112233445566bb/": fs.realpathSync(far) } });
  const innerSite = w.sites.bind({ root: fs.realpathSync(inner), mode: "folder", entry: "doc.md" });
  w.sites.addLinked(innerSite.name, "rev-1", [fs.realpathSync(reached)]);
  assert.deepEqual(w.sites.get(innerSite.name).linked_files[fs.realpathSync(reached)], ["rev-1"]);
  pageRoutes.recordLinkedFor(w.dir, fs.realpathSync(doc), "rev-2", [fs.realpathSync(reached)]);
  assert.deepEqual(w.sites.get(innerSite.name).linked_files[fs.realpathSync(reached)], ["rev-1", "rev-2"],
    "the link is recorded on the inner site, the one that owns doc.md");
  assert.equal(pageRoutes.servesFile(w.dir, fs.realpathSync(reached)), true, "a mount still counts when no site owns the file");
});

test("a page-only site whose root is the file owns it over a folder site listed first", (t) => {
  const w = world(t, "on");
  const folder = path.join(w.home, "ws", "repo", "notes");
  const doc = writeFile(folder, "today.md", "# Today\n");
  const far = writeFile(w.home, "ws/other/far.md", "# far\n");
  const folderSite = w.sites.bind({ root: fs.realpathSync(folder), mode: "folder", entry: "today.md" });
  const pageSite = w.sites.bind({ root: fs.realpathSync(doc), mode: "page-only" });
  assert.notEqual(pageSite.name, folderSite.name);
  pageRoutes.recordLinkedFor(w.dir, fs.realpathSync(doc), "rev-1", [fs.realpathSync(far)]);
  assert.deepEqual(w.sites.get(pageSite.name).linked_files[fs.realpathSync(far)], ["rev-1"]);
  assert.equal((w.sites.get(folderSite.name).linked_files || {})[fs.realpathSync(far)], undefined);
});

// --- V32: grouping old and new origins of one page ------------------------------------

test("V32: review.json groups old-origin and new-origin items of one page together", () => {
  const site = "http://ws.repo.docs.lahe.localhost:1483";
  const old = "http://127.0.0.1:51234";
  const items = [
    record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "old", page_origin: old, page_path: "/page.html", page_title: "P", page_seq: 1 }),
    record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "new", page_origin: site, page_path: "/page.html", page_title: "P", page_seq: 2 }),
    record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "other page", page_origin: old, page_path: "/other.html", page_title: "O", page_seq: 3 }),
    record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "unrelated server", page_origin: "http://127.0.0.1:9999", page_path: "/page.html", page_title: "P", page_seq: 4 })
  ];
  const aliases = {};
  aliases[old] = site;
  const projected = reviewFormat.projectReview({ id: "r1", items, origin_aliases: aliases });
  const page = projected.pages.find((p) => p.path === "/page.html" && p.origin === site);
  assert.ok(page, JSON.stringify(projected.pages.map((p) => p.key)));
  assert.equal(page.items.length, 2);
  assert.equal(projected.pages.length, 3);
  // Without the aliases, today's grouping is unchanged.
  assert.equal(reviewFormat.projectReview({ id: "r1", items }).pages.length, 4);
});

test("V31 (unit half): samePage matches an item made on an alias origin, at the same path only", () => {
  const site = "http://ws.repo.docs.lahe.localhost:1483";
  const old = "http://127.0.0.1:51234";
  const item = record.newItem({ kind: record.KIND.COMMENT, state: record.STATE.READY, note: "x", page_origin: old, page_path: "/page.html", page_title: "P", page_seq: 1 });
  const page = record.pageFrom({ origin: site, pathname: "/page.html", href: site + "/page.html" }, { seq: 1, aliases: [old] });
  assert.equal(record.samePage(item, page), true);
  const otherPath = record.pageFrom({ origin: site, pathname: "/b.html", href: site + "/b.html" }, { seq: 1, aliases: [old] });
  assert.equal(record.samePage(item, otherPath), false);
  const noAlias = record.pageFrom({ origin: site, pathname: "/page.html", href: site + "/page.html" }, { seq: 1 });
  assert.equal(record.samePage(item, noAlias), false);
});

// --- V70: aliases -----------------------------------------------------------------

function oldRecord(dir, session, root, ports, extra) {
  const id = oldServerId(root);
  stateDir.ensureStaticServersRoot(dir, session);
  fs.writeFileSync(stateDir.staticServerPath(dir, session, id), JSON.stringify(Object.assign({
    schema: 1, id, session_id: session, instance: "x", root, logical_root: root, host: "127.0.0.1",
    port: ports[ports.length - 1], ports, pid: 999999, started_at: "2026-01-01T00:00:00.000Z",
    stopped_at: "2026-01-02T00:00:00.000Z", mounts: {}, linked_files: {}
  }, extra || {})));
}

test("V70: aliases are this site's root's old loopback origins, from the helper's own records", async (t) => {
  const w = world(t, "on");
  const folder = fs.realpathSync(path.dirname(writeFile(path.join(w.home, "ws", "repo", "docs"), "page.html", PAGE)));
  const other = fs.realpathSync(path.dirname(writeFile(path.join(w.home, "ws", "repo", "elsewhere"), "x.html", PAGE)));
  oldRecord(w.dir, "s_one", folder, [51001, 51002]);
  oldRecord(w.dir, "s_two", folder, [51003]);
  oldRecord(w.dir, "s_one", other, [52000]);
  const origin = await w.serve(folder, "page.html");
  const site = w.sites.get(/^http:\/\/(.+)\.lahe\.localhost/.exec(origin)[1]);
  const aliases = pageRoutes.aliasesFor(pageRoutes.registryFor(w.dir), site);
  assert.deepEqual(aliases.slice().sort(), [
    "http://127.0.0.1:51001", "http://127.0.0.1:51002", "http://127.0.0.1:51003",
    "http://localhost:51001", "http://localhost:51002", "http://localhost:51003"
  ]);
  assert.equal(pageRoutes.aliasMap(w.dir)["http://127.0.0.1:51001"], origin);
  assert.equal(pageRoutes.aliasMap(w.dir)["http://127.0.0.1:52000"], undefined);
});

test("V70: at most 16 aliases, the newest ports first", async (t) => {
  const w = world(t, "on");
  const folder = fs.realpathSync(path.dirname(writeFile(path.join(w.home, "ws", "repo", "docs"), "page.html", PAGE)));
  const ports = [];
  for (let p = 53000; p < 53020; p += 1) ports.push(p);
  oldRecord(w.dir, "s_one", folder, ports);
  const origin = await w.serve(folder, "page.html");
  const site = w.sites.get(/^http:\/\/(.+)\.lahe\.localhost/.exec(origin)[1]);
  const aliases = pageRoutes.aliasesFor(pageRoutes.registryFor(w.dir), site);
  assert.equal(aliases.length, 16);
  assert.ok(aliases.includes("http://127.0.0.1:53019"));
  assert.ok(!aliases.includes("http://127.0.0.1:53000"));
});

test("V70: a record's odd root or port never becomes an alias", async (t) => {
  const w = world(t, "on");
  const folder = fs.realpathSync(path.dirname(writeFile(path.join(w.home, "ws", "repo", "docs"), "page.html", PAGE)));
  oldRecord(w.dir, "s_one", folder, [51001, "51002\"><script>", 0, 70000, -1], { host: "evil.example" });
  const origin = await w.serve(folder, "page.html");
  const site = w.sites.get(/^http:\/\/(.+)\.lahe\.localhost/.exec(origin)[1]);
  assert.deepEqual(pageRoutes.aliasesFor(pageRoutes.registryFor(w.dir), site).sort(), ["http://127.0.0.1:51001", "http://localhost:51001"]);
});


test("aliasMap, asked on every review.read, resolves no path once its index is built, however many sites there are", async (t) => {
  const w = world(t, "on");
  const first = fs.realpathSync(path.dirname(writeFile(path.join(w.home, "ws", "site0"), "page.html", PAGE)));
  oldRecord(w.dir, "s_one", first, [51001]);
  const origin = await w.serve(first, "page.html");
  for (let n = 1; n < 300; n += 1) {
    await w.serve(path.dirname(writeFile(path.join(w.home, "ws", "site" + n), "page.html", PAGE)), "page.html");
  }
  const before = pageRoutes.aliasMap(w.dir);
  assert.equal(before["http://127.0.0.1:51001"], origin);
  const calls = [];
  const real = { realpathSync: fs.realpathSync, native: fs.realpathSync.native, lstatSync: fs.lstatSync, readdirSync: fs.readdirSync };
  const wrapped = function () { calls.push("realpath"); return real.realpathSync.apply(fs, arguments); };
  wrapped.native = function () { calls.push("realpath"); return real.native.apply(fs, arguments); };
  fs.realpathSync = wrapped;
  fs.lstatSync = function () { calls.push("lstat"); return real.lstatSync.apply(fs, arguments); };
  fs.readdirSync = function () { calls.push("readdir"); return real.readdirSync.apply(fs, arguments); };
  let after;
  try {
    after = pageRoutes.aliasMap(w.dir);
  } finally {
    Object.assign(fs, { realpathSync: real.realpathSync, lstatSync: real.lstatSync, readdirSync: real.readdirSync });
  }
  assert.deepEqual(after, before);
  assert.deepEqual(calls, [], "no file system call for 300 sites");
});
