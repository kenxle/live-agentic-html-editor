/*
 * read-when: Changing the rail's accent color or the Library's, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RAIL_TOKENS, RAIL_TOKENS_DARK } from "../../../../../src/browser/review-layer/rail/rail-theme.ts";

const LIBRARY = readFileSync(new URL("../../../../../src/server/library/page-style.ts", import.meta.url), "utf8");

function valueOf(css: string, token: string): string | null {
  return new RegExp(token + ":(#[0-9a-f]+)").exec(css)?.[1] ?? null;
}

test("the Library, which may not import browser code, wears the rail's accent in both schemes", () => {
  const library = [...LIBRARY.matchAll(/--lib-primary:(#[0-9a-f]+)/g)].map((found) => found[1]);
  assert.deepEqual(library, [valueOf(RAIL_TOKENS, "--accent"), valueOf(RAIL_TOKENS_DARK, "--accent")]);
});
