/*
 * read-when: Changing src/server/http/answers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { HEADER } from "../../../../src/contract/headers.ts";
import {
  sendJson,
  sendLibraryJson,
  sendPreflight,
  sendScript,
  sendSigned
} from "../../../../src/server/http/answers.ts";
import { replyProof } from "../../../../src/server/http/proof.ts";
import { ask, listening } from "./support/wire.ts";
import type { Sent } from "./support/wire.ts";

async function sent(t: TestContext, answer: (res: ServerResponse) => void): Promise<Sent> {
  const port = await listening(t, (...[, res]) => {
    answer(res);
  });
  return ask(port, { path: "/" });
}

test("a JSON answer is never cached, varies by origin, and names no origin it was not given", async (t) => {
  const plain = await sent(t, (res) => {
    sendJson(res, { status: 401, body: { a: 1 }, origin: null, requestId: "r1" });
  });
  assert.equal(plain.headers["cache-control"], "no-store");
  assert.equal(plain.headers["vary"], "Origin");
  assert.equal(plain.headers[HEADER.REQUEST_ID], "r1");
  assert.equal(plain.headers["access-control-allow-origin"], undefined);
  assert.equal(plain.text, "{\"a\":1}");

  const checked = await sent(t, (res) => {
    sendJson(res, { status: 200, body: null, origin: "null", requestId: null });
  });
  assert.equal(checked.headers["access-control-allow-origin"], "null");
  assert.equal(checked.headers[HEADER.REQUEST_ID], undefined);
  assert.equal(checked.text, "");
});

test("the layer's script may be loaded by any page", async (t) => {
  const script = await sent(t, (res) => {
    sendScript(res, 200, { contentType: "application/javascript", text: "var a;" }, "r2");
  });
  assert.equal(script.headers["access-control-allow-origin"], "*");
  assert.equal(script.headers["cache-control"], "no-store");
});

test("every Library answer carries the page's policies and no CORS header", async (t) => {
  const library = await sent(t, (res) => {
    sendLibraryJson(res, 403, { error: {} }, "r3");
  });
  assert.equal(library.headers["x-frame-options"], "DENY");
  assert.match(String(library.headers["content-security-policy"]), /default-src/);
  assert.equal(library.headers["access-control-allow-origin"], undefined);
});

test("a signed answer is signed over its own bytes, and unsigned only with no secret", async (t) => {
  const secret = "a".repeat(64);
  const nonce = "b".repeat(32);
  const signed = await sent(t, (res) => {
    sendSigned(res, { status: 409, body: { x: 1 }, nonce, requestId: "r4" }, secret);
  });
  assert.equal(signed.headers[HEADER.PROOF_REPLY], replyProof(secret, nonce, 409, Buffer.from(signed.text)));
  assert.equal(signed.headers["access-control-allow-origin"], undefined);
  const unsigned = await sent(t, (res) => {
    sendSigned(res, { status: 200, body: {}, nonce, requestId: "r5" }, null);
  });
  assert.equal(unsigned.headers[HEADER.PROOF_REPLY], undefined);
});

test("a preflight approves one origin and never all of them", async (t) => {
  const preflight = await sent(t, (res) => {
    sendPreflight(res, "http://localhost:3000");
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers["access-control-allow-origin"], "http://localhost:3000");
  assert.equal(preflight.headers["access-control-allow-headers"], "content-type,x-lahe-client,x-lahe-token");
  assert.equal(preflight.headers["access-control-allow-methods"], "GET,POST,OPTIONS");
  assert.equal(preflight.headers["vary"], "Origin");
});
