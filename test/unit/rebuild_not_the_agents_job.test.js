// read-when: Changing how the helper rebuilds a rendered review and checks an agent's handled claim, or when its tests fail.

// The rebuild is not the agent's job, and a handled claim is checked.
//
// Two halves of one failure. An agent edits the Markdown behind a rendered
// review and does not rerun the review command: the artifact the page is
// showing never changes, so the page never reloads. The agent then replies
// handled, the item retires, replay stops re-applying the reviewer's own edit,
// and their words disappear on the next refresh. The owner made one edit three
// times before reporting it.
//
// Here: the helper re-renders the artifact itself, on the same stat the reload
// trigger already makes, and the rail's clock on a held card. The check of a
// handled reply against the page is in test/unit/server/store/.
//
// The browser half (the page actually reloading onto the new render, and the
// card saying the change has not arrived) is
// test/browser/rebuild_not_the_agents_job.spec.js.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");
const routes = require("../../src/server/http/routes.ts");
const { routeDeps } = require("../helpers/route_deps.js");
const markdown = require("../../src/server/rendering/artifact.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/contract/field-class.ts"), require("../../src/contract/run-limits.ts"), require("../../src/contract/choice.ts"), require("../../src/contract/item-check.ts"), require("../../src/domain/mint.ts"), require("../../src/domain/page-identity.ts"), require("../../src/domain/stamp-source.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"), require("../../src/domain/tool-round.ts"), require("../../src/domain/thread.ts"), require("../../src/domain/page-check.ts"), require("../../src/domain/reply-unread.ts"), require("../../src/domain/accepted-page-texts.ts"), require("../../src/domain/subject.ts"), require("../../src/domain/change-text.ts"), require("../../src/domain/revert.ts"), require("../../src/domain/run-record.ts"), require("../../src/domain/run-check.ts"), require("../../src/domain/proofread.ts"), require("../../src/domain/choice-state.ts"));

const SESSION = "s_rebuildtest0001";

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-rebuild-"));
}

/** A state directory plus a source folder, the way `lahe review` leaves them. */
function markdownReview(body, options) {
  const opts = options || {};
  const root = tempRoot();
  const dir = path.join(root, "state");
  fs.mkdirSync(dir, { recursive: true });
  const work = path.join(root, "work");
  fs.mkdirSync(work, { recursive: true });
  const source = path.join(work, "guide.md");
  fs.writeFileSync(source, body);

  const rendered = markdown.writeArtifact(dir, SESSION, source);
  // The source and its render were written before the review began, and the
  // test says so with explicit mtimes. Left at wall time, they could land in
  // the same millisecond an item is stamped, a fraction after it (mtimeMs
  // 1000.4 against a created_at of 1000). On a fast Linux runner the handled
  // check then read "written since" and retired an item that nothing touched.
  const before = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(source, before, before);
  fs.utimesSync(rendered.target, before, before);
  const log = logModule.createEventLog({ dir: dir });
  let now = opts.startAt || 1000;
  const reviews = reviewsModule.createReviews({
    dir: dir,
    log: log,
    now: function () {
      return now;
    }
  });
  reviews.create({
    id: "review-md",
    origins: ["null"],
    target_path: rendered.target,
    source_path: source,
    agent_session_id: SESSION
  });
  return {
    root: root,
    dir: dir,
    source: source,
    target: rendered.target,
    log: log,
    reviews: reviews,
    advance: function (ms) {
      now += ms;
    }
  };
}

/** Write the source and push its mtime clear of the artifact's. */
function editSource(setup, body) {
  fs.writeFileSync(setup.source, body);
  const later = new Date(Date.now() + 10000);
  fs.utimesSync(setup.source, later, later);
}

function pollBody(setup) {
  return routes.handlerFor("replies.poll")(
    { review: "review-md", query: { since: 0 } },
    routeDeps({ log: setup.log, reviews: setup.reviews })
  ).body;
}

/**
 * Poll until the page stops moving, and answer its settled mtime.
 *
 * The script-line healer writes the review's tag into an artifact that no
 * static server is serving, which is what a unit test's review looks like, and
 * that write moves the mtime once. A test about re-rendering measures what
 * happens after it.
 */
function settle(setup) {
  var at = null;
  for (var i = 0; i < 5; i += 1) {
    pollBody(setup);
    setup.advance(5000);
    var now = fs.statSync(setup.target).mtimeMs;
    if (now === at) return at;
    at = now;
  }
  return at;
}

// ---------------------------------------------------------------------------
// The re-render trigger
// ---------------------------------------------------------------------------

test("a Markdown source newer than the page re-renders it, with no agent action at all", () => {
  const setup = markdownReview("# Guide\n\n## One\n\nThe first paragraph.\n");
  const before = pollBody(setup).target_mtime;
  assert.ok(fs.readFileSync(setup.target, "utf8").includes("The first paragraph."));

  // The whole point: the .md changes and NOTHING else happens. No review
  // command is rerun, no build, no agent.
  editSource(setup, "# Guide\n\n## One\n\nThe agent rewrote this paragraph.\n");
  setup.advance(5000);

  const after = pollBody(setup).target_mtime;
  assert.notEqual(after, before, "the page the browser polls has moved");
  const html = fs.readFileSync(setup.target, "utf8");
  assert.ok(html.includes("The agent rewrote this paragraph."), "the new render is on disk");
  assert.ok(!html.includes("The first paragraph."), "the old render is gone");
});

test("an unchanged source is not re-rendered", () => {
  const setup = markdownReview("# Guide\n\n## One\n\nUntouched.\n");
  // Poll until nothing moves first. The script-line healer writes into an
  // artifact no static server is serving in a unit test, and that write moves
  // the mtime once. What is being measured is every poll AFTER that.
  const settledAt = settle(setup);
  pollBody(setup);
  setup.advance(5000);
  pollBody(setup);
  assert.equal(fs.statSync(setup.target).mtimeMs, settledAt, "nothing was rewritten");
});

test("a source that cannot be rendered still answers the poll", () => {
  const setup = markdownReview("# Guide\n\n## One\n\nFine so far.\n");
  settle(setup);
  const before = pollBody(setup).target_mtime;
  // A source that is gone is the render failure the helper is most likely to
  // meet: an agent moving the file, or a save that goes through a rename.
  fs.rmSync(setup.source);
  setup.advance(5000);

  const body = pollBody(setup);
  assert.equal(body.target_mtime, before, "the page is still the page it was");
  assert.deepEqual(body.events, []);
  assert.equal(typeof body.seq, "number");
  assert.ok(fs.existsSync(setup.target), "the artifact the reviewer is reading is left alone");
});

test("a review whose page is not LAHE's own render is never rewritten", () => {
  const root = tempRoot();
  const dir = path.join(root, "state");
  fs.mkdirSync(dir, { recursive: true });
  const work = path.join(root, "work");
  fs.mkdirSync(work, { recursive: true });
  // Somebody else's build: a Markdown source, and an HTML page THEY produce.
  const source = path.join(work, "notes.md");
  const built = path.join(work, "notes.html");
  fs.writeFileSync(source, "# Notes\n\n## One\n\nTheir words.\n");
  fs.writeFileSync(built, "<h1>Notes</h1><p>Their words.</p>");

  const log = logModule.createEventLog({ dir: dir });
  let now = 1000;
  const reviews = reviewsModule.createReviews({ dir: dir, log: log, now: () => now });
  reviews.create({
    id: "review-theirs",
    origins: ["null"],
    target_path: built,
    source_path: source,
    agent_session_id: SESSION
  });

  const bytes = fs.readFileSync(built, "utf8");
  const later = new Date(Date.now() + 10000);
  fs.writeFileSync(source, "# Notes\n\n## One\n\nTheir new words.\n");
  fs.utimesSync(source, later, later);
  now += 5000;
  routes.handlerFor("replies.poll")({ review: "review-theirs", query: { since: 0 } }, routeDeps({ log: log, reviews: reviews }));

  assert.equal(fs.readFileSync(built, "utf8"), bytes, "their build output is theirs");
});
