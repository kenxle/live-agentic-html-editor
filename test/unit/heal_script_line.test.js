// read-when: Changing how the helper puts the lahe script line back after a rebuild removes it (src/server/sites/heal.ts), or when its tests fail.

// The helper putting the script line back after a rebuild stripped it out.
//
// Owner: 1A. The failure this covers happened twice in live use on 2026-08-18:
// a rebuild regenerated a reviewed page, the lahe script line went with it, and
// the reviewer's page came back with no rail at all. The documented fix (re-run
// `lahe add` after every rebuild) is discipline, and discipline is not a
// mechanism, so the helper heals the page itself on the stat it already does.
//
// The browser half (the page actually reloading onto the healed file with its
// items intact) is test/browser/auto_reload.spec.js.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");
const protocol = require("../../src/shared/protocol.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-heal-"));
}

// A review holding one static page, on a clock the test drives: the stability
// window and the mtime cache are both measured on it, so nothing sleeps here.
function fixture(options) {
  const opts = options || {};
  const dir = tempDir();
  const page = path.join(dir, "page.html");
  fs.writeFileSync(page, opts.html === undefined ? BUILT_WITHOUT_LINE : opts.html);
  const log = logModule.createEventLog({ dir: dir });
  const clock = { at: 10000 };
  const reviews = reviewsModule.createReviews({ dir: dir, log: log, now: () => clock.at });
  const review = reviews.create({ id: "r1", origins: ["null"], target_path: page });
  return { dir: dir, page: page, log: log, reviews: reviews, review: review, clock: clock };
}

const BUILT_WITHOUT_LINE = "<html>\n  <body>\n    <h1>rebuilt</h1>\n  </body>\n</html>\n";

/**
 * Two polls with the stability window between them, which is what an ordinary
 * session does at one second per poll: the first sighting records the mtime,
 * the second one acts on a file that has stopped changing.
 */
function pollTwice(f) {
  f.reviews.targetMtime("r1");
  f.clock.at += 2000;
  return f.reviews.targetMtime("r1");
}

test("the heal is reported to lahe status through review.read", () => {
  const f = fixture();
  assert.equal(f.reviews.lastHealAt("r1"), null, "nothing has happened yet");
  pollTwice(f);

  const at = f.reviews.lastHealAt("r1");
  assert.equal(typeof at, "string");
  assert.ok(!Number.isNaN(Date.parse(at)));

  const status = require("../../src/cli/commands/status.js");
  const line = status.healLine({ last_heal_at: new Date(Date.now() - 4000).toISOString() }, Date.now());
  assert.match(line, /script line re-injected after a rebuild, 4s ago/);
  assert.equal(status.healLine({ last_heal_at: null }), null, "a review that never needed one says nothing");
});

// RULE 5: A PAGE SOMETHING IS SERVING IS NOT HEALED AT ALL.
//
// `lahe review` owns a static server for the page, and that server puts the
// script line into every response (src/service/static_servers.js). Writing the
// line into the file here would put a review id and a per-review token into the
// reviewer's own working tree, which is usually a git checkout: `git add -A`
// commits both, and because the line's onerror names its fallback by a RELATIVE
// path, a page and a bundle deployed together bring the review rail up for
// every visitor of the live site. That is the whole reason nothing is written
// beside the page any more, and healing would have put it straight back.
