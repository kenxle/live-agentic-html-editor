/*
 * read-when: A test of whether a page reads as light or dark fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { schemeOf } from "../../../../../src/browser/review-layer/protection/page-scheme.ts";
import type { SchemeDocument, SchemeWindow } from "../../../../../src/browser/review-layer/protection/page-scheme.ts";

export function domTypesFit(doc: Document, win: Window): string {
  return schemeOf(doc, win);
}

function page(body: string, root: string, systemDark = false): [SchemeDocument, SchemeWindow] {
  const bodyElement = {} as const;
  const rootElement = {} as const;
  const doc = { body: bodyElement, documentElement: rootElement };
  const win: SchemeWindow = {
    getComputedStyle: (element) => ({ backgroundColor: element === bodyElement ? body : root }),
    matchMedia: () => ({ matches: systemDark })
  };
  return [doc, win];
}

test("the body's background decides, then the root's, by brightness under one half", () => {
  assert.equal(schemeOf(...page("rgb(20, 20, 20)", "rgb(255, 255, 255)")), "dark");
  assert.equal(schemeOf(...page("rgb(255, 255, 255)", "rgb(0, 0, 0)", true)), "light");
  assert.equal(schemeOf(...page("rgba(0, 0, 0, 0)", "rgb(0, 0, 0)")), "dark");
  assert.equal(schemeOf(...page("rgb(128, 128, 128)", "")), "light");
  assert.equal(schemeOf(...page("rgb(127, 127, 127)", "")), "dark");
});

test("a background under half opaque, or not rgb, counts as none, and the system decides", () => {
  assert.equal(schemeOf(...page("rgba(0, 0, 0, 0.49)", "rgba(255, 255, 255, 0.1)")), "light");
  assert.equal(schemeOf(...page("rgba(0, 0, 0, 0.5)", "")), "dark");
  assert.equal(schemeOf(...page("black", "oklch(0.1 0 0)", true)), "dark");
  assert.equal(schemeOf(...page("transparent", "transparent", false)), "light");
});

test("with no answer at all the page reads light", () => {
  assert.equal(schemeOf(null, null), "light");
  assert.equal(schemeOf(null, { matchMedia: () => ({ matches: true }) }), "dark");
  assert.equal(
    schemeOf(null, {
      matchMedia: () => {
        throw new Error("no media queries");
      }
    }),
    "light"
  );
});
