/*
 * read-when: A test of the highlight names, the page's stylesheet, or a browser with no highlight support fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createHighlights, shared } from "../../../../../src/browser/review-layer/protection/highlight.ts";
import type { Highlights } from "../../../../../src/browser/review-layer/protection/highlight.ts";
import { NAME } from "../../../../../src/browser/review-layer/protection/highlight-names.ts";
import { PAGE_STYLE_TEXT } from "../../../../../src/browser/review-layer/protection/page-stylesheet.ts";
import { HOST_STYLE_TEXT } from "../../../../../src/browser/review-layer/protection/surface.ts";

export function domTypesFit(doc: Document, range: Range): unknown[] {
  const highlights: Highlights = createHighlights({ document: doc });
  highlights.setActive("a", false);
  return [
    highlights.paint("a", range, NAME.PROBABLE, "q"),
    highlights.emphasize(range, "q"),
    highlights.markChanged("k", range),
    highlights.surface().root,
    CSS.highlights.get(NAME.COMMENT)
  ];
}

const RULES: ReadonlyArray<readonly [string, string]> = [
  ["lahe-comment", "rgba(60, 86, 165, 0.15)"],
  ["lahe-comment-active", "rgba(60, 86, 165, 0.26)"],
  ["lahe-emphasis", "rgba(60, 86, 165, 0.38)"],
  ["lahe-changed", "rgba(250, 204, 21, 0.55)"],
  ["lahe-changed-fading", "rgba(250, 204, 21, 0.32)"],
  ["lahe-changed-faint", "rgba(250, 204, 21, 0.14)"],
  ["lahe-comment-probable", "rgba(60, 86, 165, 0.06)"]
];

test("there are seven names, all Lahe's", () => {
  assert.deepEqual(Object.values(NAME).sort(), RULES.map(([name]) => name).sort());
});

test("the stylesheet holds the seven washes for screens, two reset rules and the edit host rule", () => {
  const lines = PAGE_STYLE_TEXT.split("\n");
  assert.deepEqual(lines.slice(-3), [
    "not-bold { font-weight: normal; }",
    "not-italic { font-style: normal; }",
    "[data-lahe-edit-host]:focus, [data-lahe-edit-host]:focus-visible { outline: none; }"
  ]);
  const media = lines.slice(0, -3).join("\n");
  assert.ok(media.startsWith("@media not print {\n") && media.endsWith("\n}"));
  const rules = media
    .slice("@media not print {\n".length, -2)
    .split("\n}")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk !== "");
  assert.equal(rules.length, RULES.length);
  for (const [name, color] of RULES) {
    const rule = rules.find((each) => each.startsWith("::highlight(" + name + ") {"));
    assert.ok(rule, name);
    const probable = name === "lahe-comment-probable" ? ["text-decoration: underline dashed rgba(60, 86, 165, 0.7);"] : [];
    assert.deepEqual(
      rule.split("\n").slice(1).map((line) => line.trim()),
      ["background-color: " + color + ";", ...probable, "color: inherit;"]
    );
  }
});

test("the surface hides for print, and while hidden, by rules against its own host", () => {
  assert.equal(
    HOST_STYLE_TEXT,
    "@media print {\n  :host { display: none !important; }\n}\n:host([data-lahe-hidden]) { display: none !important; }"
  );
});

test("with no document there is no support, and all of it answers quietly", () => {
  for (const highlights of [createHighlights({ document: null }), shared]) {
    assert.equal(highlights.supported(), false);
    assert.equal(highlights.ensureStylesheet(), null);
    assert.equal(highlights.setPageRoom(40), 0);
    assert.equal(highlights.pageRoom(), 0);
    assert.deepEqual(highlights.surface(), { host: null, root: null });
    assert.equal(highlights.addSurfaceStyle("k", "x"), null);
    assert.equal(highlights.clear("nothing"), false);
    assert.equal(highlights.rangeFor("nothing"), null);
    assert.deepEqual(highlights.paintedIds(), []);
    assert.deepEqual(highlights.changedKeys(), []);
    assert.equal(highlights.emphasisRange(), null);
    assert.equal(highlights.setHidden(true), true);
    assert.equal(highlights.isHidden(), true);
    assert.equal(highlights.setHidden(false), false);
    assert.equal(highlights.pageScheme(), "light");
    assert.equal(highlights.refreshScheme(), "light");
    highlights.teardown();
  }
});

test("a browser with no support is told of once, at the first mark, and every mark answers null", () => {
  const highlights = createHighlights({ document: null });
  const paintIt = (range: never): Range | null => highlights.paint("a", range);
  const paint = (): unknown => Reflect.apply(paintIt, undefined, [{ cloneRange: () => null }]);
  let told = 0;
  highlights.whenUnsupported(() => {
    told += 1;
  });
  assert.equal(told, 0);
  assert.equal(paint(), null);
  assert.equal(paint(), null);
  assert.equal(told, 1);
});
