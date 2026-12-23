/*
 * read-when: Changing src/server/sites/lahe-pages.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { gonePage, libraryAddress, movedNote, ownReviewNote, unknownNamePage } from "../../../../src/server/sites/lahe-pages.ts";

const EVIL = "/tmp/<script>alert(1)</script>&\"'.html";
const ESCAPED = /&lt;script&gt;alert\(1\)&lt;\/script&gt;&amp;&quot;&#39;\.html/;

test("V69: the name and path on these pages are escaped", () => {
  const gone = gonePage(EVIL, "http://127.0.0.1:7817");
  assert.doesNotMatch(gone, /<script>alert/);
  assert.match(gone, ESCAPED);
  const unknown = unknownNamePage('a<b>"c', 'http://127.0.0.1:7817"><x');
  assert.doesNotMatch(unknown, /a<b>/);
  assert.doesNotMatch(unknown, /"><x/);
});

test("the note on a copy escapes both paths, the Library's address and the title of the review that holds it", () => {
  const note = movedNote(EVIL, "/main/<b>.md", '"><x', "<i>held</i>");
  assert.doesNotMatch(note, /<script>alert|<b>\.md|"><x|<i>held/);
  assert.match(note, ESCAPED);
  assert.match(note, /&lt;b&gt;\.md/);
  assert.match(note, /&lt;i&gt;held&lt;\/i&gt;/);
  assert.doesNotMatch(movedNote("/a", "/b", "/c", null), /its own review/);
  assert.match(ownReviewNote(EVIL), ESCAPED);
  assert.doesNotMatch(ownReviewNote(EVIL), /<script>alert/);
});

test("no command is printed on a copy's note", () => {
  assert.doesNotMatch(movedNote("/a", "/b", "/c", null), /lahe review/);
});

test("a page that is not there says what is known and nothing more", () => {
  const gone = gonePage("/home/x/report.html", "/library");
  assert.match(gone, /<h1>This file is not there right now<\/h1>/);
  assert.match(
    gone,
    /Lahe looked for <code>\/home\/x\/report\.html<\/code> and it is not on disk\. If something is building it, this page will show it when it is ready\. Otherwise it may have been moved, renamed or deleted\./
  );
  assert.doesNotMatch(gone, /gone/);
});

test("the Library's address has no port when the printed port is 80", () => {
  assert.equal(libraryAddress(1483), "http://library.lahe.localhost:1483/catalog");
  assert.equal(libraryAddress(80), "http://library.lahe.localhost/catalog");
});
