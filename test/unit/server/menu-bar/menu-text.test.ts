/*
 * read-when: Changing src/server/menu-bar/menu-text.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { MENU_PATH_HINT_MAX, MENU_TITLE_MAX, menuText } from "../../../../src/server/menu-bar/menu-text.ts";

test("menuText removes lone surrogates, C1 controls and line and paragraph separators", () => {
  assert.equal(menuText("a\uD800b", 120), "ab");
  assert.equal(menuText("a\uDC00b", 120), "ab");
  assert.equal(menuText("a\u0085b\u2028c\u2029d", 120), "abcd");
  assert.equal(menuText("\u{1F600}x", 120), "\u{1F600}x");
});

test("control and format characters go, the text is trimmed, and nothing left is null", () => {
  assert.equal(menuText("Pay \u202Eredro\u202C now\u0007\u200B", 120), "Pay redro now");
  assert.equal(menuText("  padded  ", 120), "padded");
  assert.equal(menuText("\u0000\u202E", 120), null);
  assert.equal(menuText(12, 120), null);
  assert.equal(menuText(null, 120), null);
});

test("the cut counts characters and never splits a pair", () => {
  assert.equal([MENU_TITLE_MAX, MENU_PATH_HINT_MAX].join(), "120,200");
  assert.equal(menuText("x".repeat(300), MENU_TITLE_MAX)?.length, 120);
  assert.equal(menuText("\u{1F600}".repeat(130), 120), "\u{1F600}".repeat(120));
});
