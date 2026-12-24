/*
 * read-when: A test of what a drain prints of one item fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { drainLine } from "../../../../src/cli/status/drain-line.ts";
import { countsOf, itemsOf, lastItemAt, openItems } from "../../../../src/cli/status/open-items.ts";
import { project } from "../../../../src/server/store/review-projection.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { world } from "./rig.ts";

test("page text is grouped under page, and only the reviewer's words stay at the top", (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "fix this");
  const item = itemsOf(project("r1", createEventLog({ dir: w.dir }).read("r1")))[0];
  assert.ok(item);
  const line = drainLine("r1", item, { drain: true, takenOverAt: null });
  assert.equal(line["note"], "fix this");
  assert.equal(line["review"], "r1");
  assert.equal(line["quote"], undefined);
  assert.equal(line["card_first_created_at"], undefined);
  assert.deepEqual(Object.keys(line).slice(0, 2), ["review", "page"]);
});

test("an answered item that waits for a drawing is not work", (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "c1", "one");
  w.item("r1", "c2", "two");
  w.item("r1", "c3", "a draft", "draft");
  const projection = project("r1", createEventLog({ dir: w.dir }).read("r1"));
  const open = openItems({ projection, answeredWaiting: new Set(["c1/1"]) });
  assert.deepEqual(open.map((item) => item.id), ["c2"]);
  const items = itemsOf(projection);
  assert.deepEqual(countsOf(items, open), { total: 2, unanswered_ready: 1, draft: 0, ready: 2, handled: 0, not_handled: 0 });
  assert.equal(typeof lastItemAt(items), "string");
});
