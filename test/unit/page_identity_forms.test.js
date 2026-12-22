// read-when: Changing how review.json groups a page's different address spellings, or when its tests fail.

// With the port-80 forward one page has two origins: <name>.lahe.localhost
// and <name>.lahe.localhost:<pages port>. With .lahe names it has a third,
// <name>.lahe. They did not match, so a comment made at one spelling was
// missing from the rail at the other, and review.json split one page into two
// groups. Every place that compares page identity now treats them as one page.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const reviewFormat = require("../../src/shared/review_format.js");

function item(origin, pagePath, seq) {
  return { id: "i" + seq, page_origin: origin, page_path: pagePath, page_seq: seq };
}

const FORMS = ["http://brief.docs.lahe.localhost:1483", "http://brief.docs.lahe.localhost", "http://brief.docs.lahe"];

test("review.json groups every spelling of one page into one group", () => {
  const items = FORMS.map((origin, i) => item(origin, "/page.html", i + 1));
  const groups = reviewFormat.pageGroups(items, {});
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 3);
});

test("an old port origin aliased to one spelling joins items made at another", () => {
  const items = [item("http://127.0.0.1:61234", "/page.html", 1), item("http://brief.docs.lahe.localhost", "/page.html", 2)];
  const groups = reviewFormat.pageGroups(items, { "http://127.0.0.1:61234": "http://brief.docs.lahe.localhost:1483" });
  assert.equal(groups.length, 1);
});
