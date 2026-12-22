// read-when: Changing how often helper.log repeats the "not injecting" line for a page, or when its tests fail.

// A helper.log line any page could repeat without end: the "not injecting"
// line (a page's image requests can trigger it). It is logged once per review
// and file.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const pageRoutes = require("../../src/service/page_routes.js");

test("the not-injecting line is logged once per review and file", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-inject-once-")), "state");
  fs.mkdirSync(dir);
  const html = '<!doctype html><html><head><script src="/lahe.js" data-lahe-review="r_other" data-lahe-token="t"></script></head><body></body></html>';
  assert.equal(pageRoutes.injectForMatch(dir, { review: "r_mine", token: "t" }, "/tmp/x.html", html), null, "the fixture carries another review");
  for (let i = 0; i < 4; i++) pageRoutes.injectForMatch(dir, { review: "r_mine", token: "t" }, "/tmp/x.html", html);
  const lines = fs.readFileSync(path.join(dir, "helper.log"), "utf8").split("\n").filter((l) => /not injecting/.test(l));
  assert.equal(lines.length, 1);
});
