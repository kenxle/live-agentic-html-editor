/*
 * read-when: Changing src/server/http/cli-routes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { metaPath } from "../../../../src/server/store/state-dir.ts";
import { rig } from "./support/rig.ts";
import type { Rig } from "./support/rig.ts";

const REVIEW = "r_bind";

interface World {
  readonly made: Rig;
  readonly folder: string;
  readonly meta: () => string;
  bind(change?: Record<string, unknown>): ReturnType<Rig["call"]>;
}

function world(t: TestContext): World {
  const made = rig(t);
  const folder = path.join(made.root, "ws", "repo", "docs");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "page.html");
  fs.writeFileSync(file, "<!doctype html><p>x</p>");
  made.make(REVIEW, "s1", file);
  return {
    made,
    folder,
    meta: () => fs.readFileSync(metaPath(made.dir, REVIEW), "utf8"),
    bind: (change = {}) => made.call("site.bind", { body: { review: REVIEW, root: folder, mode: "folder", entry: "page.html", ...change } })
  };
}

test("site.bind prints the port the helper has proved, and stamps the review", (t) => {
  const made = world(t);
  const first = made.bind();
  assert.equal(first.status, 200);
  assert.match(String(first.body["url"]), /^http:\/\/ws\.repo\.docs\.lahe\.localhost:1483\/page\.html$/);
  assert.match(made.meta(), /"served_at"/);
  t.mock.method(made.made.deps, "printedPort", () => 80);
  assert.equal(made.bind().body["url"], "http://ws.repo.docs.lahe.localhost/page.html");
});

test("site.bind refuses what it was not given properly", (t) => {
  const made = world(t);
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ review: "../x" }, /review id/],
    [{ root: "docs" }, /absolute path/],
    [{ mode: "everything" }, /folder or page-only/],
    [{ entry: "../.env" }, /plain path/],
    [{ entry: "a/.hidden" }, /plain path/],
    [{ entry: 4 }, /plain path/],
    [{ root: path.join(made.made.root, "nowhere") }, /not there/]
  ];
  for (const [change, why] of cases) {
    const answer = made.bind(change);
    assert.equal(answer.status, 400, JSON.stringify(change));
    assert.match(answer.detail ?? "", why);
  }
  assert.equal(made.bind({ review: "r_nobody" }).status, 404);
});

test("site.bind binds the root's real path, and records only absolute linked files", (t) => {
  const made = world(t);
  const link = path.join(made.made.root, "link");
  fs.symlinkSync(made.folder, link);
  const added = t.mock.method(made.made.deps.sites, "addLinked");
  const answer = made.bind({ root: link, linked: ["/abs/one.html", "relative.html", 3] });
  assert.equal(answer.body["root"], made.folder);
  assert.deepEqual(added.mock.calls[0]?.arguments[2], ["/abs/one.html"]);
});

test("stamp: false gives the file an address and leaves the review as it was", (t) => {
  const made = world(t);
  const before = made.meta();
  assert.equal(made.bind({ stamp: false }).status, 200);
  assert.equal(made.meta(), before);
});

test("only the owning session retires its review", (t) => {
  const made = world(t);
  const foreign = made.made.call("review.retire", { body: { review: REVIEW, session: "s2" } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.code, "PROTO_NOT_OWNER");
  assert.equal(made.made.deps.reviews.isRetired(REVIEW), false);
  const own = made.made.call("review.retire", { body: { review: REVIEW, session: "s1" } });
  assert.equal(own.status, 200);
  assert.equal(own.body["retired_at"], new Date(made.made.clock.at).toISOString());
  assert.equal(made.made.call("review.retire", { body: { review: "r_nobody", session: "s1" } }).status, 404);
});

test("a retirement names a safe review and a safe session", (t) => {
  const made = world(t);
  for (const body of [{ review: "../x", session: "s1" }, { review: REVIEW, session: "../s1" }, {}]) {
    assert.equal(made.made.call("review.retire", { body }).status, 400, JSON.stringify(body));
  }
});
