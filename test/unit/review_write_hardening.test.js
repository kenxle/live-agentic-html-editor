// read-when: Changing what review.write and the facts it records may do (origins, pages, targets), or when its tests fail.

// What `review.write` and the facts it records are allowed to do.
//
// Four things that were each a live flaw:
//
//   1. any holder of a review token could add an ARBITRARY origin, which turned
//      the token-plus-origin pair into the token alone,
//   2. one review holds several pages, and a scalar target_path meant each add
//      overwrote the last,
//   3. the mtime trigger stat'd whatever was recorded, including a DIRECTORY,
//      so it fired on npm install and never on the page's own edit,
//   4. the source template could become the reload target.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const routes = require("../../src/service/routes.js");
const protocol = require("../../src/shared/protocol.js");
const service = require("../../src/service/index.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-write-"));
}

function write(f, reviewId, body) {
  return routes.handlerFor("review.write")({ review: reviewId, query: {}, body: body }, f.deps);
}

// ---------------------------------------------------------------------------
// The origin allowlist is not writable to anywhere the caller likes
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// The served library follows the build
// ---------------------------------------------------------------------------

test("a rebuilt bundle is served without restarting the helper", () => {
  const dir = tempDir();
  const bundle = path.join(dir, "lahe-layer.js");
  fs.writeFileSync(bundle, "// build one\n");
  const library = service.loadLibrary(bundle);

  const first = routes.handlerFor("library.get")({}, { library: library });
  assert.equal(first.raw.text, "// build one\n");

  fs.writeFileSync(bundle, "// build two, longer\n");
  const second = routes.handlerFor("library.get")({}, { library: library });
  assert.equal(second.raw.text, "// build two, longer\n");
});

test("a bundle that goes missing mid-review keeps serving the last good bytes", () => {
  const dir = tempDir();
  const bundle = path.join(dir, "lahe-layer.js");
  fs.writeFileSync(bundle, "// build one\n");
  const library = service.loadLibrary(bundle);
  assert.equal(library.source, "// build one\n");

  // Renamed out of the way, which is what a rebuild's write-beside-and-rename
  // looks like from here, and what a cleaned dist looks like too.
  fs.renameSync(bundle, bundle + ".away");
  const served = routes.handlerFor("library.get")({}, { library: library });
  assert.equal(served.status, 200, "a page mid-review is not failed over a rebuild window");
  assert.equal(served.raw.text, "// build one\n");
});

test("a bundle missing at startup is still a loud failure", () => {
  const dir = tempDir();
  assert.throws(
    () => service.loadLibrary(path.join(dir, "never-built.js")),
    /the built library is missing/
  );
});
