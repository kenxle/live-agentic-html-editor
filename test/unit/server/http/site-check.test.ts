/*
 * read-when: Changing src/server/http/site-check.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { HeaderValue } from "../../../../src/contract/request-checks.ts";
import { checkSiteRequest } from "../../../../src/server/http/site-check.ts";

const SECRET = "a".repeat(64);
const GOOD = {
  host: "127.0.0.1:7817",
  "x-lahe-client": "cli",
  "content-type": "application/json",
  "x-lahe-cli-secret": SECRET
};

function answer(headers: Record<string, HeaderValue>, secret: string | null = SECRET): string {
  const result = checkSiteRequest({ routeName: "site.bind", headers }, secret);
  return result.ok ? "passed" : result.log;
}

test("the checks run in order: host, any origin at all, client, JSON, secret", () => {
  const headers: Record<string, HeaderValue> = {
    host: "evil.example",
    origin: "null",
    "x-lahe-client": "layer",
    "content-type": "text/plain",
    "x-lahe-cli-secret": "wrong"
  };
  assert.equal(answer(headers), "refused site.bind: check host failed (evil.example)");
  headers["host"] = GOOD.host;
  assert.equal(answer(headers), "refused site.bind: check origin failed (null)");
  delete headers["origin"];
  assert.equal(answer(headers), "refused site.bind: check custom_header failed");
  headers["x-lahe-client"] = "cli";
  assert.equal(answer(headers), "refused site.bind: check content_type failed (text/plain)");
  headers["content-type"] = "application/json";
  assert.equal(answer(headers), "refused site.bind: check token failed");
  headers["x-lahe-cli-secret"] = SECRET;
  assert.equal(answer(headers), "passed");
});

test("an Origin of any value is refused, cut to 200 characters in the line", () => {
  for (const origin of ["", "http://127.0.0.1:7817", ["a", "b"]]) {
    assert.match(answer({ ...GOOD, origin }), /check origin failed/, JSON.stringify(origin));
  }
  assert.equal(answer({ ...GOOD, origin: "o".repeat(300) }), "refused site.bind: check origin failed (" + "o".repeat(200) + ")");
  assert.equal(answer({ ...GOOD, origin: undefined }), "passed");
});

test("with no secret to compare against, every request is refused at the token", () => {
  for (const presented of ["", SECRET, undefined, "null"]) {
    for (const held of [null, ""]) {
      assert.equal(
        answer({ ...GOOD, "x-lahe-cli-secret": presented }, held),
        "refused site.bind: check token failed",
        JSON.stringify([presented, held])
      );
    }
  }
});

test("review.retire is checked the same way", () => {
  assert.deepEqual(checkSiteRequest({ routeName: "review.retire", headers: GOOD }, SECRET), { ok: true, review: null, origin: null });
});
