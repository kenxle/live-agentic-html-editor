/*
 * read-when: Changing src/server/http/request-bodies.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseClaim, parseEvents, parseRelease, parseReviewWrite } from "../../../../src/server/http/request-bodies.ts";

test("the window.claim body passes quiet through as a boolean and nothing else", () => {
  const quiet = [{ quiet: true }, { quiet: "yes" }, {}].map((more) => {
    const parsed = parseClaim({ window_id: "w", ...more });
    assert.ok(parsed.ok);
    return parsed.value.quiet;
  });
  assert.deepEqual(quiet, [true, false, false]);
});

test("a body that is no object, or has wrong types, holds nothing", () => {
  for (const body of [null, 3, "text", [], JSON.parse('{"__proto__": {"window_id": "w", "events": []}}')]) {
    assert.equal(parseClaim(body).ok, false);
    assert.equal(parseEvents(body).ok, false);
    assert.equal(parseRelease(body).session_secret, undefined);
    const write = parseReviewWrite(body);
    assert.ok(write.ok);
    assert.deepEqual(write.value, {
      origins: [],
      adoptSession: undefined,
      paths: null,
      only: false,
      source: null,
      notes: false
    });
  }
});
