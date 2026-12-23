/*
 * read-when: Changing src/browser/library-page/helper-client.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createHelperClient } from "../../../../src/browser/library-page/helper-client.ts";
import type { Fetch } from "../../../../src/browser/library-page/helper-client.ts";

interface Call {
  readonly path: string;
  readonly init: RequestInit;
}

function helper(status: number, body: string | Error): { readonly calls: Call[]; readonly fetch: Fetch } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: (path, init) => {
      calls.push({ path, init });
      return Promise.resolve({
        ok: status < 300,
        status,
        text: () => (typeof body === "string" ? Promise.resolve(body) : Promise.reject(body))
      });
    }
  };
}

test("the list is a GET with the client and token headers, and answers its text", async () => {
  const made = helper(200, '{"sessions":[]}');
  assert.deepEqual(await createHelperClient("tok", made.fetch).list(null), { ok: true, text: '{"sessions":[]}' });
  assert.deepEqual(made.calls, [
    {
      path: "/lahe/v1/catalog/list",
      init: { method: "GET", headers: { "x-lahe-client": "catalog", "x-lahe-token": "tok" }, credentials: "same-origin", cache: "no-store" }
    }
  ]);
});

test("the list asked with a stamp carries it, escaped", async () => {
  const made = helper(200, "{}");
  await createHelperClient("tok", made.fetch).list("0a1b2c3d.7 &x");
  assert.deepEqual(made.calls.map((c) => c.path), ["/lahe/v1/catalog/list?since=0a1b2c3d.7%20%26x"]);
});

test("a POST also carries the JSON type and body, on the route's path", async () => {
  const made = helper(200, '{"a":1}');
  const client = createHelperClient("tok", made.fetch);
  assert.deepEqual(await client.post("catalog.star", { review: "r1", starred: true }), { ok: true, body: { a: 1 } });
  await client.post("catalog.open", {});
  await client.post("catalog.rename", {});
  await client.post("catalog.request", {});
  assert.deepEqual(
    made.calls.map((c) => c.path),
    ["/lahe/v1/catalog/star", "/lahe/v1/catalog/open", "/lahe/v1/catalog/rename", "/lahe/v1/catalog/request"]
  );
  assert.deepEqual(made.calls[0]?.init, {
    method: "POST",
    headers: { "x-lahe-client": "catalog", "x-lahe-token": "tok", "content-type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: '{"review":"r1","starred":true}'
  });
});

test("a refused connection, or one that drops while the body arrives, is no answer", async () => {
  const refused = createHelperClient("t", () => Promise.reject(new TypeError("refused")));
  assert.deepEqual(await refused.list(null), { ok: false, reason: "no-answer" });
  assert.deepEqual(await refused.post("catalog.open", {}), { ok: false, reason: "no-answer" });
  const dropped = createHelperClient("t", helper(200, new TypeError("cut off")).fetch);
  assert.deepEqual(await dropped.list(null), { ok: false, reason: "no-answer" });
  assert.deepEqual(await dropped.post("catalog.open", {}), { ok: false, reason: "no-answer" });
});

test("a good POST answer that is not a JSON object has an empty body", async () => {
  for (const text of ["", "nope", "[1]", "null", "3"]) {
    assert.deepEqual(await createHelperClient("t", helper(200, text).fetch).post("catalog.open", {}), { ok: true, body: {} }, text);
  }
});

test("a bad answer carries its status, and its code, message and remedy when it has them", async () => {
  const full = createHelperClient("t", helper(409, '{"error":{"code":"C","message":"M","remedy":"R"}}').fetch);
  assert.deepEqual(await full.post("catalog.open", {}), { ok: false, reason: "refused", status: 409, code: "C", message: "M", remedy: "R" });
  const bare = createHelperClient("t", helper(500, "<html>").fetch);
  assert.deepEqual(await bare.list(null), { ok: false, reason: "refused", status: 500, code: null, message: null, remedy: null });
});
