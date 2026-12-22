/*
 * read-when: Changing src/server/http/check-parts.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { PASSED, refuseUnlessJson, sameSecret } from "../../../../src/server/http/check-parts.ts";

test("a secret matches only itself, as non-empty text of one length in bytes", () => {
  assert.equal(sameSecret("abc", "abc"), true);
  for (const [presented, expected] of [
    ["abd", "abc"],
    ["ab", "abc"],
    ["abcd", "abc"],
    ["é", "e"],
    ["", ""],
    ["", "abc"],
    ["abc", ""],
    ["abc", null],
    ["abc", undefined],
    [undefined, "abc"],
    [["abc"], "abc"],
    [["abc", "abc"], "abc"]
  ] as const) {
    assert.equal(sameSecret(presented, expected), false, JSON.stringify([presented, expected]));
  }
});

test("secrets of one length are compared by timingSafeEqual, and other lengths never reach it", (t) => {
  const compare = t.mock.method(crypto, "timingSafeEqual");
  sameSecret("aaaa", "bbbb");
  assert.equal(compare.mock.callCount(), 1);
  sameSecret("aaaa", "aaaa");
  assert.equal(compare.mock.callCount(), 2);
  sameSecret("aaa", "aaaa");
  assert.equal(compare.mock.callCount(), 2);
});

test("a changing request has to say it is JSON", () => {
  const refused = (headers: Record<string, string | readonly string[] | undefined>) => refuseUnlessJson("site.bind", headers);
  for (const type of ["application/json", "Application/JSON; charset=utf-8", "  application/json  "]) {
    assert.equal(refused({ "content-type": type }), null, type);
    assert.equal(refused({ "Content-Type": type }), null, "a header name in any case");
  }
  for (const [headers, detail] of [
    [{}, "none"],
    [{ "content-type": undefined }, "none"],
    [{ "content-type": "" }, "none"],
    [{ "content-type": "Text/Plain; x=y" }, "text/plain"],
    [{ "content-type": ["application/json", "application/json"] }, "application/json,application/json"]
  ] as const) {
    assert.deepEqual(refused(headers), {
      ok: false,
      check: "content_type",
      code: "PROTO_UNSUPPORTED_MEDIA_TYPE",
      log: "refused site.bind: check content_type failed (" + detail + ")"
    });
  }
});

test("a pass carries no review and no origin", () => {
  assert.deepEqual(PASSED, { ok: true, review: null, origin: null });
});
