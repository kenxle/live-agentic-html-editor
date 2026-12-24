/*
 * read-when: Changing what boot does before it builds anything, or what window.__lahe.handle.config shows.
 * not-for: A whole start and a start that fails, which need a page; see test/browser/start_and_stop.spec.js.
 */

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as boot from "../../../../../src/browser/review-layer/boot/boot.ts";
import { FRAMED_REASON } from "../../../../../src/browser/review-layer/boot/frame-rule.ts";
import { SCRIPT_ATTR } from "../../../../../src/contract/script-tag.ts";

const asked: string[] = [];

function recording(name: string, known: Readonly<Record<string, unknown>>): object {
  return new Proxy(known, {
    get: (from, key) => {
      asked.push(name + "." + String(key));
      const value: unknown = Reflect.get(from, key);
      return value;
    }
  });
}

function start(options: Readonly<Record<string, unknown>>, top?: object): unknown {
  const page = recording("document", { querySelector: () => null });
  const window: Record<string, unknown> = {};
  window["top"] = top ?? window;
  const answer: unknown = Reflect.apply(boot.boot, undefined, [{ document: page, window, ...options }]);
  return answer;
}

beforeEach(() => {
  asked.length = 0;
});

test("boot in a frame returns the reason, touches nothing but the script tag, and says why", () => {
  assert.equal(boot.skipped(), null);
  const answer = start({ review: "rev-framed", token: "t" }, {});
  assert.deepEqual(answer, { booted: false, skipped: "framed", reason: FRAMED_REASON, version: "0.0.0-dev" });
  assert.match(FRAMED_REASON, new RegExp(SCRIPT_ATTR.FRAMES));
  assert.deepEqual(asked, ["document.querySelector"]);
  assert.equal(boot.booted(), null, "nothing was wired, so there is no handle");
  assert.equal(boot.skipped(), "framed");
});

test("a frame with no review id is silent too, and never throws in a window nobody looks at", () => {
  assert.partialDeepStrictEqual(start({}, {}), { booted: false, skipped: "framed" });
});

test("a page that is no frame and has no review id throws, and names the attribute", () => {
  assert.throws(() => start({}), new RegExp("no review id.*" + SCRIPT_ATTR.REVIEW));
  assert.deepEqual(asked, ["document.querySelector"]);
  assert.equal(boot.booted(), null);
});
