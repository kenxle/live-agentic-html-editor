/*
 * read-when: Changing how a client-side move is noticed, or what happens to the page's history functions.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { hookRoutes } from "../../../../../src/browser/review-layer/boot/route-hooks.ts";
import type { RouteHistory } from "../../../../../src/browser/review-layer/boot/route-hooks.ts";

function fakeHistory(heard: string[]): RouteHistory {
  const history: RouteHistory = {
    pushState(...args) {
      heard.push("browser push " + String(args[2]) + (this === history ? "" : " (wrong this)"));
    },
    replaceState(...args) {
      heard.push("browser replace " + String(args[2]) + (this === history ? "" : " (wrong this)"));
    }
  };
  return history;
}

test("the browser's own function runs first, on the history object, then the route is told", () => {
  const heard: string[] = [];
  const history = fakeHistory(heard);
  hookRoutes(history, (call) => heard.push("told " + call));
  history.pushState({}, "", "/one");
  history.replaceState({}, "", "/two");
  assert.deepEqual(heard, ["browser push /one", "told pushState", "browser replace /two", "told replaceState"]);
});

test("unhooking puts the browser's functions back", () => {
  const history = fakeHistory([]);
  const { pushState, replaceState } = history;
  const unhook = hookRoutes(history, () => undefined);
  assert.notEqual(history.pushState, pushState);
  unhook();
  assert.equal(history.pushState, pushState);
  assert.equal(history.replaceState, replaceState);
});

test("a hook the page added after ours is kept, and ours then only passes the call on", () => {
  const heard: string[] = [];
  const history = fakeHistory(heard);
  const unhook = hookRoutes(history, (call) => heard.push("told " + call));
  const ours = history.pushState.bind(history);
  const theirs: RouteHistory["pushState"] = (...args) => {
    heard.push("the page's hook");
    ours(...args);
  };
  history.pushState = theirs;

  unhook();

  assert.equal(history.pushState, theirs);
  history.pushState({}, "", "/three");
  assert.deepEqual(heard, ["the page's hook", "browser push /three"]);
});
