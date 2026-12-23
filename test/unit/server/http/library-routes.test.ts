/*
 * read-when: Changing src/server/http/library-routes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { SUMMARY_VERSION } from "../../../../src/contract/headers.ts";
import { NOW, rig } from "./support/rig.ts";

test("an asset is a name in a list, and anything else is a 404 with no bytes", (t) => {
  const made = rig(t);
  for (const name of ["../page.ts", "%2e%2e/page.ts", "../../lahe/v1/catalog/list", ""]) {
    assert.equal(made.call("catalog.asset", { assetName: name }).status, 404, name);
  }
});

test("only a list that was answered marks the Library as seen, at the helper's time", async (t) => {
  const made = rig(t, { actions: { list: () => Promise.resolve({ status: 200, body: {} }) } });
  assert.equal(made.call("health").body["catalog_seen_at"], null);
  await made.later("catalog.list");
  assert.equal(made.call("health").body["catalog_seen_at"], new Date(NOW).toISOString());
});

test("the list is asked for with the stamp the page sent, or with none", async (t) => {
  const asked: (string | null)[] = [];
  const made = rig(t, {
    actions: {
      list: (...[, since]) => {
        asked.push(since);
        return Promise.resolve({ status: 200, body: {} });
      }
    }
  });
  await made.later("catalog.list");
  await made.later("catalog.list", { query: { since: "0a1b2c3d.4" } });
  assert.deepEqual(asked, [null, "0a1b2c3d.4"]);
});

test("health carries no review data", (t) => {
  const made = rig(t);
  made.make("r_secret");
  const text = JSON.stringify(made.call("health").body);
  assert.equal(text.includes("r_secret"), false);
  assert.equal(text.includes(made.deps.reviews.get("r_secret")?.token ?? "?"), false);
  assert.equal(text.includes(made.deps.catalog.token), false);
});

test("the summary is read only at its own version", (t) => {
  const made = rig(t);
  assert.equal(made.call("summary.read", { query: { v: String(SUMMARY_VERSION) } }).status, 200);
  assert.equal(made.call("summary.read", { query: { v: "99" } }).code, "SUMMARY_VERSION");
});

test("summary.open checks the version, then the review id, and never hands anything to an agent", async (t) => {
  const asked: unknown[] = [];
  const made = rig(t, {
    actions: {
      open: (body) => {
        asked.push(body);
        return Promise.resolve({ status: 200, body: { url: "http://x.lahe.localhost/p.html" } });
      }
    }
  });
  const open = (body: unknown): ReturnType<typeof made.later> => made.later("summary.open", { body });
  assert.equal((await open({ review: "../x", summary_version: 99 })).code, "SUMMARY_VERSION");
  assert.equal((await open({ review: "../x", summary_version: SUMMARY_VERSION })).status, 400);
  assert.equal(asked.length, 0);
  const answer = await open({ review: "r_one", summary_version: SUMMARY_VERSION });
  assert.equal(answer.body["url"], "http://x.lahe.localhost/p.html");
  assert.deepEqual(asked, [{ review: "r_one", handoff: false }]);
});

test("a row only an agent could serve answers no address", async (t) => {
  const made = rig(t, {
    actions: { open: () => Promise.resolve({ status: 409, error: { code: "PROTO_NOT_OPENABLE", detail: "x" } }) }
  });
  const answer = await made.later("summary.open", { body: { review: "r_one", summary_version: SUMMARY_VERSION } });
  assert.deepEqual([answer.status, answer.body["url"]], [200, null]);
});
