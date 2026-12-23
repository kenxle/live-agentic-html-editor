// read-when: Changing the refresh trigger that reloads a page when the reviewed file's modified time changes, or when its tests fail.
// not-for: The page actually reloading; see test/browser/auto_reload.spec.js.

// R36's refresh trigger, at the level it is decidable without a browser: the
// helper reporting the reviewed file's mtime on the reply poll, and the layer
// deciding from a sequence of those values whether to reload.
//
// The browser half (the page actually reloading, a comment surviving it, and no
// reload landing on top of an open edit) is test/browser/auto_reload.spec.js.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { routeRow } = require("../helpers/contract_doc.js");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");
const routes = require("../../src/service/routes.js");
const syncModule = require("../../src/layer/sync.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-mtime-"));
}

function pollBody(deps, reviewId, pagePath) {
  const query = { since: 0 };
  if (pagePath) query.page_path = pagePath;
  return routes.handlerFor("replies.poll")({ review: reviewId, query: query }, deps).body;
}

// ---------------------------------------------------------------------------
// The helper side
// ---------------------------------------------------------------------------

test("replies.poll carries the reviewed file's mtime", () => {
  const dir = tempDir();
  const page = path.join(dir, "page.html");
  fs.writeFileSync(page, "<h1>one</h1>");

  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  reviews.create({ id: "review-1", origins: ["null"], target_path: page });

  const body = pollBody({ log: log, reviews: reviews }, "review-1");
  assert.equal(typeof body.target_mtime, "string");
  assert.equal(body.target_mtime, fs.statSync(page).mtime.toISOString());
  // The route's existing promises are untouched.
  assert.deepEqual(body.events, []);
  assert.equal(typeof body.seq, "number");
});

test("an active page poll folds its review directly instead of waiting for the background scan", () => {
  const dir = tempDir();
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  reviews.create({ id: "review-1", origins: ["null"] });
  const calls = [];

  pollBody(
    {
      log: log,
      reviews: reviews,
      projection: {
        tickReview(deps, reviewId) {
          calls.push({ deps: deps, reviewId: reviewId });
        }
      }
    },
    "review-1"
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].reviewId, "review-1");
  assert.equal(calls[0].deps.log, log);
});

test("a rebuild moves the mtime the poll reports", () => {
  const dir = tempDir();
  const page = path.join(dir, "page.html");
  fs.writeFileSync(page, "<h1>one</h1>");

  const log = logModule.createEventLog({ dir: dir });
  // The read-through cache is TTL'd on this clock, so the test advances it
  // rather than sleeping past it.
  let now = 1000;
  const reviews = reviewsModule.createReviews({ dir: dir, log: log, now: () => now });
  reviews.create({ id: "review-1", origins: ["null"], target_path: page });
  const deps = { log: log, reviews: reviews };

  const before = pollBody(deps, "review-1").target_mtime;
  now += 5000;
  // Far enough that the filesystem's own timestamp resolution cannot make the
  // two writes look simultaneous.
  const later = new Date(Date.now() + 5000);
  fs.writeFileSync(page, "<h1>two</h1>");
  fs.utimesSync(page, later, later);

  const after = pollBody(deps, "review-1").target_mtime;
  assert.notEqual(after, before, "the rebuild is visible on the wire");
});

test("a multi-page poll reports only the requesting page's target mtime", () => {
  const dir = tempDir();
  const one = path.join(dir, "one.html");
  const two = path.join(dir, "two.html");
  const line = '<script data-lahe-review="review-1"></script>';
  fs.writeFileSync(one, "<h1>one</h1>" + line);
  fs.writeFileSync(two, "<h1>two</h1>" + line);

  const log = logModule.createEventLog({ dir: dir });
  let now = 1000;
  const reviews = reviewsModule.createReviews({ dir: dir, log: log, now: () => now });
  reviews.create({ id: "review-1", origins: ["null"], target_path: one });
  reviews.recordPaths("review-1", { target_path: two });
  const deps = { log: log, reviews: reviews };

  const oneBefore = pollBody(deps, "review-1", "/one.html").target_mtime;
  const twoBefore = pollBody(deps, "review-1", "/two.html").target_mtime;
  const later = new Date(Date.now() + 5000);
  fs.writeFileSync(one, "<h1>one rebuilt</h1>" + line);
  fs.utimesSync(one, later, later);
  now += 1000;

  assert.notEqual(pollBody(deps, "review-1", "/one.html").target_mtime, oneBefore);
  assert.equal(
    pollBody(deps, "review-1", "/two.html").target_mtime,
    twoBefore,
    "page one's rebuild is not page two's reload trigger"
  );
  assert.equal(
    pollBody(deps, "review-1").target_mtime,
    null,
    "an old multi-page client without page identity fails closed"
  );
});

test("the folder doc's route table documents target_mtime, so nobody has to read the handler to find it", () => {
  const row = routeRow("replies.poll");
  assert.match(row, /target_mtime/);
  assert.match(row, /page_path/);
});

// ---------------------------------------------------------------------------
// The layer side: what a sequence of mtimes decides
// ---------------------------------------------------------------------------

function syncFor(overrides) {
  const reloads = [];
  const notices = [];
  const opts = Object.assign(
    {
      review: "review-1",
      token: "t",
      store: { pendingEvents: () => [], windowId: "w1" },
      document: null,
      window: { location: { reload: () => reloads.push(Date.now()) } },
      fetch: null,
      onPageChanged: () => notices.push("said"),
      reloadDebounceMs: 5,
      reloadNoticeMs: 0
    },
    overrides || {}
  );
  const sync = syncModule.createSync(opts);
  return { sync: sync, reloads: reloads, notices: notices };
}

test("the layer identifies its current pathname on every reply poll", async () => {
  let requested = null;
  const h = syncFor({
    window: {
      location: { pathname: "/reports/two.html", reload: () => {} }
    },
    fetch: async (url) => {
      requested = url;
      return {
        ok: true,
        status: 200,
        json: async () => ({ events: [], seq: 0, target_mtime: null })
      };
    }
  });

  await h.sync.poll();
  const query = new URL(requested).searchParams;
  assert.equal(query.get("review"), "review-1");
  assert.equal(query.get("page_path"), "/reports/two.html");
});
