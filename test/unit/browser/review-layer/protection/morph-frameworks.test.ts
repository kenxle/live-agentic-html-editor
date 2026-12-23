/*
 * read-when: Adding a page framework to protection, or when a fixture page's engine renames its attribute or event.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TURBO_PERMANENT_ATTR } from "../../../../../src/contract/markers.ts";
import {
  BEFORE_MORPH_EVENTS,
  FRAMEWORKS,
  MORPH_EVENTS,
  SKIP_ATTRIBUTES
} from "../../../../../src/browser/review-layer/protection/morph-frameworks.ts";

function pinned(file: string, constant: string): string {
  const source = readFileSync(new URL("../../../../fixtures/" + file, import.meta.url), "utf8");
  const found = new RegExp("const " + constant + ' = "([^"]+)"').exec(source)?.[1];
  assert.ok(found, constant + " in " + file);
  return found;
}

test("the table covers Turbo and both fixture engines, spelled as the engines spell them", () => {
  assert.deepEqual(FRAMEWORKS.map((f) => f.name).sort(), ["app_fixture_morph_engine", "harness_repaint_engine", "turbo"]);
  assert.ok(BEFORE_MORPH_EVENTS.includes(pinned("assets/repaint-engine.js", "BEFORE_MORPH_ELEMENT")));
  assert.ok(SKIP_ATTRIBUTES.includes(pinned("assets/repaint-engine.js", "SKIP_ATTRIBUTE")));
  assert.ok(BEFORE_MORPH_EVENTS.includes(pinned("app/assets/morph-engine.js", "BEFORE_MORPH_EVENT")));
  assert.ok(SKIP_ATTRIBUTES.includes(pinned("app/assets/morph-engine.js", "PERMANENT_ATTRIBUTE")));
  assert.ok(SKIP_ATTRIBUTES.includes(TURBO_PERMANENT_ATTR));
  assert.ok(BEFORE_MORPH_EVENTS.includes("turbo:before-morph-element"));
});

test("each list holds one name for each framework", () => {
  assert.deepEqual(MORPH_EVENTS, FRAMEWORKS.map((f) => f.morphEvent));
  for (const list of [SKIP_ATTRIBUTES, BEFORE_MORPH_EVENTS, MORPH_EVENTS]) assert.equal(new Set(list).size, FRAMEWORKS.length);
});
