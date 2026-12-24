/*
 * read-when: A test of what waits for a session, or of a drain that could not read a review, fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { drain, summaryNeeded } from "../../../../src/cli/status/drain.ts";
import { createReviewReader } from "../../../../src/cli/status/read-reviews.ts";
import { createReviewIndex, whichReviews } from "../../../../src/cli/status/which-reviews.ts";
import { endedDeliveredPath, eventsPath, metaPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "./rig.ts";
import type { World } from "./rig.ts";

const drainOf = (w: World, session = "s1"): ReturnType<typeof drain> =>
  drain({ dir: w.dir, session, handoffRev: 0, reader: "drain", nowMs: Date.now(), owned: createReviewIndex(w.dir) });

function notReadable(t: { mock: { method: typeof import("node:test").mock.method } }, failing: string): void {
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    if (args[0] === failing) throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
    return read(...args);
  });
}

test("one review that cannot be read is named, and the items of the others are still drained", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "readable");
  w.review("r2", "s1");
  w.item("r2", "c2", "hidden");
  notReadable(t, eventsPath(w.dir, "r2"));
  const drained = await drainOf(w);
  assert.deepEqual(drained.items.map((item) => item.key), ["r1/c1/1"]);
  assert.deepEqual(drained.unread.map((one) => one.review), ["r2"]);
  assert.match(drained.unread[0]?.why ?? "", /EMFILE/);
});

test("a review whose owner cannot be read is named and not left out in silence", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "readable");
  w.review("r2", "s1");
  notReadable(t, metaPath(w.dir, "r2"));
  const drained = await drainOf(w);
  assert.deepEqual(drained.unread.map((one) => one.review), ["r2"]);
  assert.equal(drained.items.length, 1);
});

test("an ended review is marked only when the output is committed", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.end("r1");
  const first = await drainOf(w);
  assert.deepEqual(first.ended.map((entry) => entry.review), ["r1"]);
  assert.equal(fs.existsSync(endedDeliveredPath(w.dir, "s1")), false);
  first.commit();
  assert.equal((await drainOf(w)).ended.length, 0);
});

test("a healthy drain needs no summary line, and a page never seen does", () => {
  assert.equal(summaryNeeded({ liveness: { r1: { helper_up: true, page_last_seen_at: "x" } } }), false);
  assert.equal(summaryNeeded({ liveness: { r1: { helper_up: true, page_last_seen_at: null } } }), true);
});

test("a session owns only its reviews, and --review of another session is refused with 3", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.review("r2", "s2");
  const owned = createReviewIndex(w.dir);
  assert.deepEqual(await whichReviews({ session: "s1", review: null }, { dir: w.dir, owned }), { state: "some", ids: ["r1"], unread: [] });
  assert.deepEqual(await whichReviews({ session: null, review: null }, { dir: w.dir, owned }), {
    state: "some",
    ids: ["r1", "r2"],
    unread: []
  });
  const refused = await whichReviews({ session: "s1", review: "r2" }, { dir: w.dir, owned });
  assert.ok(refused.state === "refused" && refused.code === 3);
});

test("with no server the log is folded, a missing review is none and one that will not open is unreadable", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "one");
  w.item("r1", "c2", "draft", "draft");
  w.review("r2", "s1");
  notReadable(t, eventsPath(w.dir, "r2"));
  const reader = createReviewReader({ dir: w.dir, port: null, once: false, owned: createReviewIndex(w.dir) });
  const [one, two, three] = await reader.read(["r1", "r2", "r3"]);
  assert.ok(one?.state === "read");
  assert.equal(one.drafts, 1);
  assert.equal(one.server, null);
  assert.equal(two?.state, "unreadable");
  assert.equal(three?.state, "none");
  assert.equal(reader.serverState(), "none");
});
