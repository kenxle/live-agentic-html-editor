/*
 * read-when: Changing src/server/rendering/tab-icon.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  hasTabIcon,
  LIBRARY_ICON_URI,
  LIBRARY_LINK,
  TAB_ICON_LINK,
  withTabIcon
} from "../../../../src/server/rendering/tab-icon.ts";

test("a page that declares its own icon keeps it, in every relation an author uses", () => {
  const declared = [
    '<link rel="icon" href="/favicon.ico">',
    '<link rel="shortcut icon" href="/favicon.ico">',
    '<link rel="apple-touch-icon" href="/touch.png">',
    '<link rel="mask-icon" href="/mask.svg" color="#000">',
    "<link rel=icon href=/favicon.ico>",
    "<link href='/favicon.ico' rel='ICON'>"
  ];
  for (const link of declared) {
    const html = "<!doctype html><html><head>" + link + "</head><body>hi</body></html>";
    assert.equal(hasTabIcon(html), true, link);
    assert.equal(hasTabIcon(html), true, "asked twice: " + link);
    assert.equal(withTabIcon(html), html, link);
  }
});

test("a link that merely mentions icons is not an icon", () => {
  const html = '<!doctype html><html><head><link rel="stylesheet" href="/css/icons.css"></head><body></body></html>';
  assert.equal(hasTabIcon(html), false);
  assert.ok(withTabIcon(html).includes(TAB_ICON_LINK));
});

test("the fallback goes inside head, else html, else after the doctype, else first", () => {
  assert.equal(
    withTabIcon("<!doctype html>\n<html><head><title>Draft</title></head></html>"),
    "<!doctype html>\n<html><head>\n" + TAB_ICON_LINK + "<title>Draft</title></head></html>"
  );
  assert.equal(
    withTabIcon("<!doctype html>\n<html><body>x</body></html>"),
    "<!doctype html>\n<html>\n" + TAB_ICON_LINK + "<body>x</body></html>"
  );
  assert.equal(withTabIcon("<!DOCTYPE html>\n<p>f</p>"), "<!DOCTYPE html>\n" + TAB_ICON_LINK + "\n<p>f</p>");
  assert.equal(withTabIcon("<p>f</p>"), TAB_ICON_LINK + "\n<p>f</p>");
});

test("adding the icon twice leaves a page with one", () => {
  const once = withTabIcon("<!doctype html><html><head></head><body></body></html>");
  assert.equal(withTabIcon(once), once);
  assert.equal(once.split('rel="icon"').length - 1, 1);
});

test("the three icon strings are the ones pages already carry", () => {
  const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
  assert.match(TAB_ICON_LINK, /^<link rel="icon" href="data:image\/svg\+xml,[^"]*">$/);
  assert.match(LIBRARY_ICON_URI, /^data:image\/svg\+xml,/);
  assert.equal(LIBRARY_LINK, '<link rel="icon" href="' + LIBRARY_ICON_URI + '">');
  assert.equal(sha(TAB_ICON_LINK), "e3c2f9334d0f2e28aa8d8f0a217e2319e7fd49992e95f7850690625ab7dc5690");
  assert.equal(sha(LIBRARY_ICON_URI), "c9871e26e0ed2f86b1d3b045e6402a1f6baa1ed1938c814e6c96435a2a5e4595");
});
