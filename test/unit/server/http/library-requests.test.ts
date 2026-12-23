/*
 * read-when: Changing src/server/http/library-requests.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { route } from "../../../../src/contract/routes.ts";
import type { Outcome } from "../../../../src/server/http/route-types.ts";
import { dispatched } from "./support/dispatched.ts";
import type { Dispatched } from "./support/dispatched.ts";
import { NOW } from "./support/rig.ts";
import { ask, until } from "./support/wire.ts";

function listHeaders(made: Dispatched): Record<string, string> {
  return {
    host: "127.0.0.1:" + String(made.api),
    "sec-fetch-site": "same-origin",
    "x-lahe-client": "catalog",
    "x-lahe-token": made.deps.catalog.token,
    origin: "http://127.0.0.1:" + String(made.api)
  };
}

const LIST = route("catalog.list").path;

function answered(body: unknown): () => Promise<Outcome> {
  return () => Promise.resolve({ status: 200, body });
}

test("a list that was answered marks the Library as seen, at the server's time", async (t) => {
  const made = await dispatched(t, { actions: { list: answered({}) } });
  assert.equal(made.deps.catalog.seenAt(), null);
  const sent = await ask(made.api, { path: LIST, headers: listHeaders(made) });
  assert.equal(sent.status, 200, sent.text);
  await until(() => made.deps.catalog.seenAt() !== null);
  assert.equal(made.deps.catalog.seenAt(), new Date(NOW).toISOString());
});

test("an answer that says nothing changed is a look too, and a refused list is none", async (t) => {
  const made = await dispatched(t, {
    actions: { list: () => Promise.resolve({ status: 200, catalogRaw: { contentType: "application/json", bytes: Buffer.from("{}") } }) }
  });
  await ask(made.api, { path: LIST, headers: { ...listHeaders(made), "x-lahe-token": "wrong" } });
  assert.equal(made.deps.catalog.seenAt(), null);
  await ask(made.api, { path: LIST + "?since=a.1", headers: listHeaders(made) });
  await until(() => made.deps.catalog.seenAt() !== null);
});

test("a list whose caller left before the answer was not seen", async (t) => {
  const releases: ((outcome: Outcome) => void)[] = [];
  const made = await dispatched(t, {
    actions: {
      list: () =>
        new Promise<Outcome>((resolve) => {
          releases.push(resolve);
        })
    }
  });
  const req = http.get({ host: "127.0.0.1", port: made.api, path: LIST, headers: listHeaders(made), agent: false });
  req.on("error", () => {});
  await until(() => releases.length === 1);
  req.destroy();
  await until(() => made.arrived[0]?.socket.destroyed === true);
  for (const release of releases) release({ status: 200, body: {} });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(made.deps.catalog.seenAt(), null);
});
