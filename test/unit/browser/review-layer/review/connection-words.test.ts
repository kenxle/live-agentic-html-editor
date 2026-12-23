/*
 * read-when: Changing the message a connection chip copies, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionDetail } from "../../../../../src/browser/review-layer/review/sync/connection-words.ts";
import type { ConnectionCode } from "../../../../../src/browser/review-layer/review/sync/connection-words.ts";

const PAGE = {
  review: "review-1",
  href: "http://app.test/plan?tab=2",
  origin: "http://app.test",
  helperOrigin: "http://127.0.0.1:7817"
};

const CODES: readonly ConnectionCode[] = [
  "HELPER_UNREACHABLE",
  "CSP_REFUSED",
  "SYNC_UNAUTHORIZED",
  "SYNC_ORIGIN_NOT_ALLOWED",
  "SYNC_NOT_STORED",
  "PROTO_REVIEW_RETIRED"
];

test("every message names the review, and none gives a token away", () => {
  const page = { ...PAGE, token: "tok-SECRET-123" };
  for (const code of CODES) {
    const detail = connectionDetail(code, page, null);
    assert.ok(detail.includes("review-1"), code);
    assert.equal(detail.includes(page.token), false, code);
  }
});

test("the address message names the page, the origin to register and the review", () => {
  assert.equal(
    connectionDetail("SYNC_ORIGIN_NOT_ALLOWED", PAGE, "ignored"),
    "My Lahe review page http://app.test/plan?tab=2 says its address is not registered. Register the origin http://app.test for review review-1, then tell me to reload."
  );
});

test("the token and policy messages name the page, the server and the fix", () => {
  for (const code of ["SYNC_UNAUTHORIZED", "CSP_REFUSED"] as const) {
    const detail = connectionDetail(code, PAGE, null);
    assert.ok(detail.includes(PAGE.href), code);
    assert.ok(detail.includes(PAGE.helperOrigin), code);
    assert.match(detail, /then tell me to reload/, code);
  }
});

test("a silent server is named with what was said, if anything", () => {
  assert.equal(
    connectionDetail("HELPER_UNREACHABLE", PAGE, "Failed to fetch"),
    "No answer from http://127.0.0.1:7817 for review review-1: Failed to fetch."
  );
  assert.equal(connectionDetail("HELPER_UNREACHABLE", PAGE, null), "No answer from http://127.0.0.1:7817 for review review-1.");
});

test("a post that was not stored and a retired review name the page, the server and what to do", () => {
  assert.equal(
    connectionDetail("SYNC_NOT_STORED", PAGE, "disk full"),
    "Lahe at http://127.0.0.1:7817 answered my review page http://app.test/plan?tab=2 but did not store its work for review review-1: disk full. Look at Lahe's log."
  );
  assert.equal(
    connectionDetail("PROTO_REVIEW_RETIRED", PAGE, null),
    "My Lahe review page http://app.test/plan?tab=2 says that Lahe at http://127.0.0.1:7817 has retired review review-1. If the file has a current review, reloading the page opens it."
  );
});
