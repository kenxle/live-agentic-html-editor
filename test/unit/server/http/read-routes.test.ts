/*
 * read-when: Changing src/server/http/read-routes.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { EVENT } from "../../../../src/contract/events.ts";
import { STATE } from "../../../../src/contract/record.ts";
import { eventsPath } from "../../../../src/server/store/state-dir.ts";
import { itemOf, listOf, objectOf, rig } from "./support/rig.ts";
import type { Rig } from "./support/rig.ts";

const REVIEW = "r_read";

function page(made: Rig, name: string, html: string): string {
  const file = path.join(made.root, name);
  fs.writeFileSync(file, html);
  return file;
}

function poll(made: Rig, query: Record<string, string> = {}): ReturnType<Rig["call"]> {
  return made.call("replies.poll", { review: REVIEW, query });
}

function post(made: Rig, ...events: unknown[]): void {
  made.call("events.append", { review: REVIEW, body: { events } });
}

function wholeReads(t: TestContext, made: Rig): () => number {
  const spy = t.mock.method(fs, "readFileSync");
  const file = eventsPath(made.dir, REVIEW);
  return () => spy.mock.calls.filter((call) => call.arguments[0] === file).length;
}

function notesOf(body: Record<string, unknown>): unknown[] {
  return listOf(body["pages"]).flatMap((one) => listOf(objectOf(one)["items"]).map((item) => objectOf(item)["note"]));
}

test("replies.poll carries the reviewed file's mtime", (t) => {
  const made = rig(t);
  const file = page(made, "page.html", "<h1>one</h1>");
  made.make(REVIEW, undefined, file);
  const answer = poll(made);
  assert.equal(answer.body["target_mtime"], fs.statSync(file).mtime.toISOString());
  assert.deepEqual(answer.body["events"], []);
  assert.equal(typeof answer.body["seq"], "number");
});

test("an active page poll folds its review directly instead of waiting for the background scan", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  made.deps.log.append(REVIEW, [made.ready(REVIEW, itemOf("first", { id: "itm_one" }))]);
  const written = path.join(made.dir, "reviews", REVIEW, "review.json");
  assert.equal(fs.existsSync(written), false);
  poll(made);
  assert.ok(fs.readFileSync(written, "utf8").includes("first"));
});

test("a rebuild moves the mtime the poll reports", (t) => {
  const made = rig(t);
  const file = page(made, "page.html", "<h1>one</h1>");
  made.make(REVIEW, undefined, file);
  const before = poll(made).body["target_mtime"];
  const later = new Date(Date.now() + 5000);
  fs.writeFileSync(file, "<h1>two</h1>");
  fs.utimesSync(file, later, later);
  made.clock.at += 1000;
  assert.notEqual(poll(made).body["target_mtime"], before);
});

test("a missing file and a review with no path both report null, and the route still answers", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  assert.equal(poll(made).body["target_mtime"], null);
  made.make("r_gone", undefined, path.join(made.root, "gone.html"));
  const answer = made.call("replies.poll", { review: "r_gone" });
  assert.equal(answer.status, 200);
  assert.equal(answer.body["target_mtime"], null);
});

test("the poll carries replies and read marks only, and never a draft", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  post(made, made.ready(REVIEW, itemOf("half a thought", { state: STATE.DRAFT }), EVENT.ITEM_CREATED));
  post(made, { event: EVENT.REPLY_SEEN, event_id: "ev_seen", item: "itm_x", stamp: "s1" });
  const events = listOf(poll(made, { since: "not a number" }).body["events"]);
  assert.deepEqual(events.map((event) => objectOf(event)["event"]), [EVENT.REPLY_SEEN]);
  assert.equal(JSON.stringify(events).includes("half a thought"), false);
});

test("the heal is reported to lahe status through review.read", (t) => {
  const made = rig(t);
  const file = page(made, "page.html", "<!doctype html><html><body><p>x</p></body></html>");
  made.make(REVIEW, undefined, file);
  assert.equal(made.call("review.read", { review: REVIEW }).body["last_heal_at"], null);
  poll(made);
  made.clock.at += 2000;
  poll(made);
  const at = made.call("review.read", { review: REVIEW }).body["last_heal_at"];
  assert.equal(typeof at, "string");
});

test("review.read answers off the kept fold, with drafts counted and withheld", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  post(made, made.ready(REVIEW, itemOf("the first comment", { id: "itm_first" })));
  post(made, made.ready(REVIEW, itemOf("half a thought", { id: "itm_draft", state: STATE.DRAFT }), EVENT.ITEM_CREATED));
  assert.equal(made.call("review.read", { review: REVIEW }).body["draft_count"], 1);
  const whole = wholeReads(t, made);
  post(made, made.ready(REVIEW, itemOf("the second comment", { id: "itm_second" })));
  const answer = made.call("review.read", { review: REVIEW });
  assert.equal(whole(), 0);
  assert.deepEqual(notesOf(answer.body), ["the first comment", "the second comment"]);
  assert.equal(JSON.stringify(answer.body).includes("half a thought"), false);
  assert.equal(answer.body["seq"], made.deps.log.currentSeq(REVIEW));
});

test("once=1 reads a review without putting it on the reply timer", (t) => {
  const made = rig(t);
  made.make(REVIEW);
  const answer = made.call("review.read", { review: REVIEW, query: { once: "1" } });
  assert.equal(answer.status, 200);
  assert.equal(fs.existsSync(path.join(made.dir, "reviews", REVIEW, "review.json")), true);
});

test("the reply poll counts outstanding work off the kept fold", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_tail");
  post(made, made.ready(REVIEW, itemOf("one thing")));
  assert.equal(objectOf(poll(made).body["agent_liveness"])["unanswered"], 1);
  const whole = wholeReads(t, made);
  post(made, made.ready(REVIEW, itemOf("a second thing")));
  post(made, made.ready(REVIEW, itemOf("a third thing")));
  assert.equal(objectOf(poll(made).body["agent_liveness"])["unanswered"], 3);
  assert.equal(whole(), 0);
});

test("the page's poll, an event behind, is answered without reading the log", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_tail");
  for (let at = 0; at < 20; at += 1) post(made, made.ready(REVIEW, itemOf("warming up " + String(at))));
  poll(made);
  let cursor = made.deps.log.currentSeq(REVIEW);
  const whole = wholeReads(t, made);
  for (let round = 0; round < 5; round += 1) {
    post(made, made.ready(REVIEW, itemOf("round " + String(round))));
    const seq = poll(made, { since: String(cursor) }).body["seq"];
    assert.equal(typeof seq, "number");
    cursor = Number(seq);
  }
  assert.equal(whole(), 0);
  assert.equal(cursor, made.deps.log.currentSeq(REVIEW));
});

test("a poll with nothing new writes nothing", (t) => {
  const made = rig(t);
  made.make(REVIEW, "s_tail");
  post(made, made.ready(REVIEW, itemOf("one")));
  poll(made);
  const written = t.mock.method(fs, "writeFileSync");
  const appended = t.mock.method(fs, "appendFileSync");
  poll(made);
  assert.equal(written.mock.callCount() + appended.mock.callCount(), 0);
});
