/*
 * read-when: Changing src/browser/library-page/addresses.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLink, isLaheSiteUrl, isLoopbackHttpUrl } from "../../../../src/browser/library-page/addresses.ts";

test("the Open URL check accepts loopback http only", () => {
  assert.equal(isLoopbackHttpUrl("http://127.0.0.1:5123/docs/a.html"), true);
  assert.equal(isLoopbackHttpUrl("http://localhost:5123/a.html"), true);
  assert.equal(isLoopbackHttpUrl("http://[::1]:5123/a.html"), true);
});

test("the Open URL check refuses a non-loopback host", () => {
  assert.equal(isLoopbackHttpUrl("http://evil.test:5123/a.html"), false);
  assert.equal(isLoopbackHttpUrl("http://127.0.0.1.evil.test/a.html"), false);
  assert.equal(isLoopbackHttpUrl("http://10.0.0.2:5123/a.html"), false);
});

test("the Open URL check refuses a non-http scheme and a malformed value", () => {
  assert.equal(isLoopbackHttpUrl("https://127.0.0.1:5123/a.html"), false);
  assert.equal(isLoopbackHttpUrl("javascript:alert(1)"), false);
  assert.equal(isLoopbackHttpUrl("file:///etc/passwd"), false);
  assert.equal(isLoopbackHttpUrl("/relative/a.html"), false);
  assert.equal(isLoopbackHttpUrl(null), false);
  assert.equal(isLoopbackHttpUrl("http://user:pw@127.0.0.1:5123/"), false);
});

test("the address check accepts a Lahe site and nothing else", () => {
  assert.equal(isLaheSiteUrl("http://docs.ongoing.lahe.localhost:1483/a.md"), true);
  assert.equal(isLaheSiteUrl("http://one.lahe.localhost/a.html"), true);
  assert.equal(isLaheSiteUrl("http://one.two.three.four.lahe.localhost:1483/"), true);
  for (const bad of [
    "http://lahe.localhost:1483/a.md",
    "http://evil.test:1483/a.md",
    "http://one.lahe.localhost.evil.test/a.md",
    "http://one.lahe.localhost@evil.test/a.md",
    "http://user:pw@one.lahe.localhost/a.md",
    "http://one.two.three.four.five.lahe.localhost/a.md",
    "http://xn--a.lahe.localhost/a.md",
    "https://one.lahe.localhost/a.md",
    "javascript:alert(1)",
    "/relative",
    null,
    ""
  ]) {
    assert.equal(isLaheSiteUrl(bad), false, String(bad));
  }
});

test("a link keeps the address and words the host and the decoded path", () => {
  assert.deepEqual(addressLink("http://docs.ongoing.lahe.localhost:1483/spec%20one.html"), {
    href: "http://docs.ongoing.lahe.localhost:1483/spec%20one.html",
    text: "docs.ongoing.lahe.localhost:1483/spec one.html"
  });
  assert.equal(addressLink("http://one.lahe.localhost/%E0%A4%A")?.text, "one.lahe.localhost/%E0%A4%A");
  assert.equal(addressLink("http://127.0.0.1/x.html"), null);
  assert.equal(addressLink(null), null);
});
