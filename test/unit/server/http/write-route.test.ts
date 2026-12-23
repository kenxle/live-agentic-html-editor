/*
 * read-when: Changing src/server/http/write-route.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { ORIGIN_LIMIT } from "../../../../src/contract/review-write.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import { metaPath } from "../../../../src/server/store/state-dir.ts";
import { listOf, NOW, rig } from "./support/rig.ts";
import type { Reply, Rig } from "./support/rig.ts";

const REVIEW = "r_write";

function setup(t: TestContext, session?: string): Rig {
  const made = rig(t);
  made.make(REVIEW, session);
  return made;
}

function write(made: Rig, body: unknown, review = REVIEW): Reply {
  return made.call("review.write", { review, body });
}

function held(made: Rig): { readonly origins: readonly string[]; readonly agent_session_id: string; readonly only_recorded_pages: boolean } {
  const review = made.deps.reviews.get(REVIEW);
  assert.ok(review !== null);
  return review;
}

function pickUp(made: Rig, review: string, session: string, action: "pickup" | "launch" = "pickup"): void {
  if (made.deps.agentSessions.read(session) === null) made.deps.agentSessions.create({ id: session });
  writeAttach(made.dir, session, NOW);
  made.deps.agentSessions.touchActivity(session);
  createQueue({ dir: made.dir }).append({ action, review, session: "legacy", for: session }, NOW);
}

test("the origins `add` legitimately sends are accepted", (t) => {
  const made = setup(t);
  const legit = ["http://localhost:3000", "http://127.0.0.1:8080", "https://localhost:4443", "null"];
  const answer = write(made, { origins: legit });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body["origins"], legit);
  for (const origin of legit) assert.ok(held(made).origins.includes(origin), origin);
});

test("an arbitrary origin is refused, and the refusal names it", (t) => {
  const made = setup(t);
  const before = held(made).origins;
  for (const origin of ["http://localhost:9999.evil.com", "https://evil.example.com", "http://192.168.1.10:3000", "file://", "*"]) {
    const answer = write(made, { origins: [origin] });
    assert.equal(answer.status, 400, origin);
    assert.equal(answer.code, "PROTO_BAD_REQUEST");
    assert.ok(answer.detail?.includes(origin), origin);
  }
  assert.deepEqual(held(made).origins, before);
});

test("a refused origin in a batch takes the whole write with it", (t) => {
  const made = setup(t);
  const answer = write(made, { origins: ["http://localhost:3000", "https://evil.example.com"] });
  assert.equal(answer.status, 400);
  assert.equal(held(made).origins.includes("http://localhost:3000"), false);
});

test("the per-review origin count is capped, and the sentence names the first origin that does not fit", (t) => {
  const made = setup(t);
  const fill = Array.from({ length: ORIGIN_LIMIT - 1 }, (...[, at]) => "http://127.0.0.1:" + String(3000 + at));
  assert.equal(write(made, { origins: fill }).status, 200);
  assert.equal(held(made).origins.length, ORIGIN_LIMIT);
  const answer = write(made, { origins: ["http://127.0.0.1:4000", "http://127.0.0.1:3000"] });
  assert.equal(answer.status, 400);
  assert.ok(answer.detail?.includes('"http://127.0.0.1:4000"'), answer.detail ?? "");
  assert.ok(answer.detail?.includes(String(ORIGIN_LIMIT)));
  assert.equal(held(made).origins.length, ORIGIN_LIMIT);
});

test("re-registering an origin the review already holds never trips the cap", (t) => {
  const made = setup(t);
  for (let at = 0; at < ORIGIN_LIMIT + 10; at += 1) {
    assert.equal(write(made, { origins: ["http://localhost:3000"] }).status, 200);
  }
});

test("review.write adopt_session: refused with no pending pick-up, and the owner stays legacy", (t) => {
  const made = setup(t);
  assert.equal(write(made, { adopt_session: "s_agent" }).status, 409);
  assert.equal(held(made).agent_session_id, "legacy");
});

test("review.write adopt_session: a pick-up pending for that session adopts; one for another session does not", (t) => {
  const made = setup(t);
  pickUp(made, REVIEW, "s_other");
  assert.equal(write(made, { adopt_session: "s_agent" }).status, 409);
  pickUp(made, REVIEW, "s_agent");
  const answer = write(made, { adopt_session: "s_agent" });
  assert.equal(answer.status, 200);
  assert.equal(answer.body["adopted_into"], "s_agent");
  assert.equal(held(made).agent_session_id, "s_agent");
});

test("review.write adopt_session: a pick-up of another review, or a launch, does not adopt", (t) => {
  const made = setup(t);
  made.make("r_else");
  pickUp(made, "r_else", "s_agent");
  assert.equal(write(made, { adopt_session: "s_agent" }).status, 409);
  const launched = setup(t);
  pickUp(launched, REVIEW, "s_agent", "launch");
  assert.equal(write(launched, { adopt_session: "s_agent" }).status, 409);
});

test("review.write adopt_session: a review with a real session is never adopted, even with a pick-up pending", (t) => {
  const made = setup(t, "s_one");
  pickUp(made, REVIEW, "s_agent");
  assert.equal(write(made, { adopt_session: "s_agent" }).status, 409);
  assert.equal(held(made).agent_session_id, "s_one");
});

test("a review can be narrowed to its own pages later, and never widened by anyone holding the token", (t) => {
  const made = setup(t);
  assert.equal(write(made, { only_recorded_pages: true }).body["only_recorded_pages"], true);
  const answer = write(made, { origins: [], only_recorded_pages: false });
  assert.equal(answer.status, 200);
  assert.equal(held(made).only_recorded_pages, true);
});

test("the notes mark is read, never set", (t) => {
  const made = setup(t);
  assert.equal(write(made, { notes: true }).body["notes"], false);
  assert.equal(made.deps.reviews.isNotes(REVIEW), false);
});

test("a retired review takes no origins and no paths", (t) => {
  const made = setup(t);
  made.deps.reviews.retire(REVIEW);
  const before = fs.readFileSync(metaPath(made.dir, REVIEW), "utf8");
  const answer = write(made, { origins: ["http://localhost:3000"], target_path: "/etc/passwd" });
  assert.equal(answer.status, 410);
  assert.equal(answer.code, "PROTO_REVIEW_RETIRED");
  assert.equal(fs.readFileSync(metaPath(made.dir, REVIEW), "utf8"), before);
});

test("three origins, a path and a source are one write of meta.json, one append and one of service.json", async (t) => {
  const made = setup(t);
  made.deps.reviews.writeReadyFile({ port: 7817 });
  const written = t.mock.method(fs, "writeFileSync");
  const appended = t.mock.method(fs, "appendFileSync");
  const of = (calls: readonly { readonly arguments: readonly unknown[] }[], name: string): number =>
    calls.filter((call) => String(call.arguments[0]).includes(name)).length;
  const answer = write(made, {
    origins: ["http://127.0.0.1:3000", "http://127.0.0.1:3001", "http://127.0.0.1:3002"],
    target_path: "/x/doc.html",
    source_hint: "doc.md"
  });
  await Promise.resolve();
  assert.equal(answer.body["recorded_paths"], true);
  assert.equal(answer.body["recorded_source"], true);
  assert.equal(listOf(answer.body["origins"]).length, 3);
  assert.equal(of(written.mock.calls, "meta.json"), 1);
  assert.equal(of(appended.mock.calls, "events.jsonl"), 1);
  assert.equal(of(written.mock.calls, "service.json"), 1);
  made.deps.reviews.stop();
  assert.equal(of(written.mock.calls, "service.json"), 1);
});
