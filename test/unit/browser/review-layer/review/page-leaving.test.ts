/*
 * read-when: The last words are lost when a page closes, or a page that stayed behaves as if it had gone, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPageLeaving } from "../../../../../src/browser/review-layer/review/sync/page-leaving.ts";

function rig() {
  const page = new EventTarget();
  const told: string[] = [];
  const leaving = createPageLeaving({
    window: page,
    onMayLeave: () => told.push("may leave"),
    onLeave: () => told.push("leaves"),
    onStayed: () => told.push("stayed"),
    onRestored: () => told.push("restored")
  });
  leaving.start();
  return { page, told, leaving, fire: (type: string) => page.dispatchEvent(new Event(type)) };
}

test("beforeunload is a question, and a person at the page answers it", () => {
  const r = rig();
  r.leaving.personActed();
  assert.deepEqual(r.told, []);
  r.fire("beforeunload");
  assert.equal(r.leaving.isLeaving(), true);
  r.leaving.personActed();
  r.leaving.personActed();
  assert.equal(r.leaving.isLeaving(), false);
  assert.deepEqual(r.told, ["may leave", "stayed"]);
});

test("pagehide is the answer, and no key takes it back", () => {
  const r = rig();
  r.fire("beforeunload");
  r.fire("pagehide");
  r.leaving.personActed();
  assert.equal(r.leaving.isLeaving(), true);
  assert.deepEqual(r.told, ["may leave", "leaves"]);
});

test("a page shown after it had gone starts again; one shown after the question stayed; an ordinary load is neither", () => {
  const r = rig();
  r.fire("pageshow");
  assert.deepEqual(r.told, []);
  r.fire("beforeunload");
  r.fire("pageshow");
  r.fire("pagehide");
  r.fire("pageshow");
  assert.deepEqual(r.told, ["may leave", "stayed", "leaves", "restored"]);
  assert.equal(r.leaving.isLeaving(), false);
});

test("the goodbye can be said by hand, once, and nothing is heard after stop", () => {
  const r = rig();
  r.leaving.leave();
  r.leaving.leave();
  r.fire("pagehide");
  assert.deepEqual(r.told, ["leaves"]);
  r.leaving.stop();
  r.fire("pageshow");
  assert.deepEqual(r.told, ["leaves"]);
});

test("after stop the page counts as gone, so an answer that is still to come starts nothing; a new start is here again", () => {
  const r = rig();
  r.leaving.stop();
  assert.equal(r.leaving.isLeaving(), true);
  r.leaving.start();
  assert.equal(r.leaving.isLeaving(), false);
  assert.deepEqual(r.told, []);
});
