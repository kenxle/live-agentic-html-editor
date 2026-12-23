/*
 * read-when: Lahe starts inside a frame, or does not start in one that asked for it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { FRAMED_REASON, SKIPPED_FRAMED, frameDecision, isFramed } from "../../../../../src/browser/review-layer/boot/frame-rule.ts";
import { FRAMES_ALLOW, SCRIPT_ATTR } from "../../../../../src/contract/script-tag.ts";

const FRAMED = { top: { name: "the notes window" } };

test("a window that is its own top is not framed", () => {
  const win: { top?: unknown } = {};
  win.top = win;
  assert.deepEqual(frameDecision(win, null), { framed: false, skip: false, reason: null });
});

test("a window whose top is another window is framed and does not start", () => {
  assert.deepEqual(frameDecision(FRAMED, null), { framed: true, skip: true, reason: SKIPPED_FRAMED });
  assert.match(FRAMED_REASON, /inside a frame/);
  assert.ok(FRAMED_REASON.includes(SCRIPT_ATTR.FRAMES));
});

test("a top that may not be read is a frame", () => {
  const win = {
    get top(): unknown {
      throw new Error("Blocked a frame from accessing a cross-origin frame.");
    }
  };
  assert.equal(isFramed(win), true);
  assert.equal(frameDecision(win, null).skip, true);
});

test("no top, or no window, is not a frame", () => {
  assert.equal(isFramed({}), false);
  assert.equal(isFramed(null), false);
});

test("the tag lets a framed page start with its one value, in any case of letters", () => {
  assert.deepEqual(frameDecision(FRAMED, FRAMES_ALLOW), { framed: true, skip: false, reason: null });
  assert.equal(frameDecision(FRAMED, "ALLOW").skip, false);
  for (const value of ["yes", "true", ""]) assert.equal(frameDecision(FRAMED, value).skip, true, value);
});
