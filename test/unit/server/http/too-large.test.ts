/*
 * read-when: Changing what a caller hears when its request's body is over the limit, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import { route } from "../../../../src/contract/routes.ts";
import { BODY_MAX_BYTES } from "../../../../src/server/http/bodies.ts";
import { dispatched, SECRET } from "./support/dispatched.ts";
import type { Dispatched } from "./support/dispatched.ts";
import type { Sent } from "./support/wire.ts";

function post(made: Dispatched, path: string, headers: Readonly<Record<string, string>>, size: number, declared: boolean): Promise<Sent> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: made.api,
        method: "POST",
        path,
        headers: { ...headers, ...(declared && { "content-length": size }) },
        agent: false
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") });
        });
      }
    );
    req.on("error", reject);
    const piece = Buffer.alloc(1024 * 1024, 120);
    let left = size;
    const push = (): void => {
      while (left > 0) {
        const next = left >= piece.length ? piece : piece.subarray(0, left);
        left -= next.length;
        if (!req.write(next)) {
          req.once("drain", push);
          return;
        }
      }
      req.end();
    };
    push();
  });
}

function fromPage(made: Dispatched): Record<string, string> {
  return {
    host: "127.0.0.1:" + String(made.api),
    origin: "null",
    "x-lahe-client": "layer",
    "x-lahe-token": made.token,
    "content-type": "application/json"
  };
}

function codeOf(sent: Sent): unknown {
  const value: unknown = JSON.parse(sent.text);
  const error = isJsonObject(value) ? value["error"] : null;
  return isJsonObject(error) ? error["code"] : null;
}

test("exactly the limit is taken, and one byte more is a 413, declared or not", async (t) => {
  const made = await dispatched(t);
  const events = route("events.append").path + "?review=r_one";
  for (const declared of [true, false]) {
    const taken = await post(made, events, fromPage(made), BODY_MAX_BYTES, declared);
    assert.equal(codeOf(taken), "PROTO_BAD_REQUEST", "read, and refused only for what it says");
    const refused = await post(made, events, fromPage(made), BODY_MAX_BYTES + 1, declared);
    assert.equal(refused.status, 413, "declared: " + String(declared));
    assert.equal(codeOf(refused), "PROTO_TOO_LARGE");
    assert.equal(refused.headers["access-control-allow-origin"], "null", "the page that asked can read it");
  }
  assert.ok(made.world.lines.some((line) => line.includes("PROTO_TOO_LARGE") && line.includes("events.append")));
});

test("an early answer reaches a caller that is still sending", async (t) => {
  const made = await dispatched(t);
  const events = route("events.append").path + "?review=r_one";
  const sent = await post(made, events, fromPage(made), BODY_MAX_BYTES * 2 - 1024, true);
  assert.equal(sent.status, 413);
});

test("an origin that may not ask hears it without CORS, and the token is never looked at", async (t) => {
  const made = await dispatched(t);
  const events = route("events.append").path + "?review=r_one";
  const headers = { ...fromPage(made), origin: "https://evil.example", "x-lahe-token": "wrong" };
  const sent = await post(made, events, headers, BODY_MAX_BYTES + 1, true);
  assert.equal(sent.status, 413);
  assert.equal(sent.headers["access-control-allow-origin"], undefined);
  assert.equal(sent.text.includes("r_one"), false, "nothing of the review");
});

test("a command's and the Library's routes answer it too, with no CORS header", async (t) => {
  const made = await dispatched(t);
  const host = "127.0.0.1:" + String(made.api);
  const command = await post(
    made,
    route("site.bind").path,
    { host, "x-lahe-client": "cli", "x-lahe-cli-secret": SECRET, "content-type": "application/json" },
    BODY_MAX_BYTES + 1,
    true
  );
  assert.equal(command.status, 413);
  assert.equal(command.headers["access-control-allow-origin"], undefined);
  const library = await post(made, route("catalog.open").path, { host, origin: "null" }, BODY_MAX_BYTES + 1, true);
  assert.equal(library.status, 413);
  assert.equal(codeOf(library), "PROTO_TOO_LARGE");
  assert.equal(library.headers["x-frame-options"], "DENY");
  assert.equal(library.headers["access-control-allow-origin"], undefined);
});
