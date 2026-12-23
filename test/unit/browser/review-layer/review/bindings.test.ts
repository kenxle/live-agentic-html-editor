/*
 * read-when: A test of which element a record is remembered on fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createBindings } from "../../../../../src/browser/review-layer/review/bindings.ts";

test("a record keeps its element until it is forgotten, and a detached one is not live", () => {
  const bindings = createBindings<{ isConnected: boolean }>();
  const element = { isConnected: true };
  bindings.bind("a", element);
  bindings.bind("b", { isConnected: true });
  assert.equal(bindings.live("a"), element);
  element.isConnected = false;
  assert.equal(bindings.live("a"), null);
  assert.equal(bindings.of("a"), element, "an element pick has nothing else to find it by");
  assert.deepEqual(bindings.ids(), ["a", "b"]);
  bindings.forget("a");
  assert.equal(bindings.of("a"), null);
  assert.deepEqual(bindings.ids(), ["b"]);
});
