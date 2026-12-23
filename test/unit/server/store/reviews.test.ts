/*
 * read-when: Changing src/server/store/reviews.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { createReviews } from "../../../../src/server/store/reviews.ts";
import type { Reviews } from "../../../../src/server/store/reviews.ts";

const ORIGIN = "http://127.0.0.1:3000";

interface Rig {
  readonly dir: string;
  readonly clock: { at: number };
  start(): Reviews;
}

function rig(t: TestContext): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-reviews-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const clock = { at: Date.parse("2026-12-20T12:00:00.000Z") };
  return {
    dir,
    clock,
    start: () => createReviews({ dir, log: createEventLog({ dir }), now: () => clock.at })
  };
}

test("after a restart, the page's last-seen time comes from the saved window table", (t) => {
  const r = rig(t);
  const first = r.start();
  first.create({ id: "r1", origins: ["null"] });
  first.claimWindow("r1", { window_id: "a", quiet: true });
  const heard = new Date(r.clock.at).toISOString();
  r.clock.at += 120000;
  const second = r.start();
  second.loadFromDisk();
  second.loadSessions();
  assert.equal(second.lastSeenAt("r1"), heard);
});

test("only the page counts as seen: a command moves nothing", (t) => {
  const r = rig(t);
  const reviews = r.start();
  reviews.create({ id: "r1" });
  assert.equal(reviews.touch("r1", "cli"), null);
  assert.equal(reviews.lastSeenAt("r1"), null);
  assert.equal(reviews.touch("none", "layer"), null);
  const at = new Date(r.clock.at).toISOString();
  assert.equal(reviews.touch("r1", "layer"), at);
  assert.equal(reviews.lastSeenAt("r1"), at);
});

test("the request checks get the one review asked about, as a copy", (t) => {
  const r = rig(t);
  const reviews = r.start();
  const made = reviews.create({ id: "r1", origins: [ORIGIN] });
  reviews.create({ id: "r2", origins: ["null"] });
  assert.deepEqual(reviews.configOf("r1"), { reviews: { r1: { token: made.token, origins: [ORIGIN] } } });
  assert.deepEqual(reviews.configOf("none"), { reviews: {} });
  assert.deepEqual(reviews.configOf(null), { reviews: {} });
  assert.equal(reviews.originHeld(ORIGIN), true);
  assert.equal(reviews.originHeld("http://127.0.0.1:9"), false);
});

test("ending forgets the window, retiring too, and each is what it says", (t) => {
  const r = rig(t);
  const reviews = r.start();
  reviews.create({ id: "r1", notes: true, source_path: "/x/a.md" });
  reviews.claimWindow("r1", { window_id: "a" });
  assert.equal(reviews.isNotes("r1"), true);
  assert.equal(reviews.isRetired("r1"), false);
  assert.equal(reviews.sourcePath("r1"), "/x/a.md");
  assert.equal(reviews.sourcePath("none"), null);
  assert.deepEqual(reviews.openWindowReviews(), ["r1"]);
  assert.equal(reviews.endReview("r1").ended_at, new Date(r.clock.at).toISOString());
  assert.equal(reviews.holderOf("r1"), null);
  reviews.claimWindow("r1", { window_id: "a" });
  reviews.retire("r1");
  assert.equal(reviews.holderOf("r1"), null);
  assert.equal(reviews.isRetired("r1"), true);
  assert.throws(() => reviews.endReview("none"), /endReview: no review named "none"/);
});

test("a review that is not held has no time, is not behind and was never healed", (t) => {
  const r = rig(t);
  const reviews = r.start();
  assert.equal(reviews.targetMtime("none", null, null), null);
  assert.equal(reviews.pageIsBehind("none", null, null), false);
  assert.equal(reviews.lastHealAt("none"), null);
});

test("a state folder is required", (t) => {
  const r = rig(t);
  assert.throws(() => createReviews({ dir: "", log: createEventLog({ dir: r.dir }) }), /dir is required/);
});

test("a review the server makes, and its origins, are in service.json at once; a command's registry writes none", async (t) => {
  const r = rig(t);
  const server = r.start();
  server.writeReadyFile({ port: 7817 });
  const held = (): string => fs.readFileSync(path.join(r.dir, "service.json"), "utf8");
  const made = server.create({ id: "r1", origins: [ORIGIN] });
  assert.ok(held().includes(made.token) && held().includes(ORIGIN), "written before create returns");
  r.start().create({ id: "r2" });
  assert.equal(held().includes('"r2"'), false);
  server.ensureKnown("r2");
  assert.ok(held().includes('"r2"'));
  server.registerOrigin("r1", "http://127.0.0.1:3001");
  await Promise.resolve();
  assert.ok(held().includes("http://127.0.0.1:3001"));
  server.stop();
});
