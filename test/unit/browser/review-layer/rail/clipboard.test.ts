/*
 * read-when: A test of copying from the rail fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { copyText } from "../../../../../src/browser/review-layer/rail/clipboard.ts";
import type { ClipboardPort } from "../../../../../src/browser/review-layer/rail/clipboard.ts";

export function domTypesFit(nav: Navigator): ClipboardPort {
  return nav.clipboard;
}

test("the text reaches the clipboard, and only then is it a success", async () => {
  const written: string[] = [];
  const clipboard: ClipboardPort = {
    writeText: (text) => {
      written.push(text);
      return Promise.resolve();
    }
  };
  assert.deepEqual(await copyText(clipboard, "hand off"), { ok: true, text: "hand off" });
  assert.deepEqual(written, ["hand off"]);
});

test("a clipboard that refuses, throws or is missing is no success", async () => {
  const refusing: ClipboardPort = { writeText: () => Promise.reject(new Error("denied")) };
  const throwing: ClipboardPort = {
    writeText: () => {
      throw new Error("not allowed");
    }
  };
  assert.deepEqual(await copyText(refusing, "a"), { ok: false, text: "a", error: "denied" });
  assert.deepEqual(await copyText(throwing, "a"), { ok: false, text: "a", error: "not allowed" });
  const missing = await copyText(null, "a");
  assert.equal(missing.ok, false);
  assert.equal(missing.error, "this browser gave the page no clipboard to write to");
});
