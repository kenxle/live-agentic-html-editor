/*
 * read-when: Changing src/browser/review-layer/rail/tabs/visits.ts, or when one of these tests fails.
 * not-for: The badge and the pill's count in a real rail; see test/unit/done_tab_replies.test.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadMarks } from "../../../../../../src/browser/review-layer/rail/tabs/read-marks.ts";
import { createVisits } from "../../../../../../src/browser/review-layer/rail/tabs/visits.ts";
import type { Visits } from "../../../../../../src/browser/review-layer/rail/tabs/visits.ts";
import { TAB } from "../../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { TabName } from "../../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { REVIEW, answered, comment, flagged, question } from "./tab-fixtures.ts";

interface World {
  readonly visits: Visits;
  readonly badges: Record<TabName, number>;
  readonly folded: Set<string>;
  readonly posted: string[];
  tab: TabName;
  collapsed: boolean;
}

function world(): World {
  const badges = { active: 0, done: 0 };
  const folded = new Set<string>();
  const posted: string[] = [];
  let marks: Record<string, string> = {};
  const book = createReadMarks(
    {
      readSeenReplies: () => ({ ...marks }),
      writeSeenReplies: (reviewId, next) => {
        assert.equal(reviewId, REVIEW);
        marks = { ...next };
      }
    },
    REVIEW,
    (item) => posted.push(item.id)
  );
  const made: Omit<World, "visits"> = { badges, folded, posted, tab: TAB.ACTIVE, collapsed: false };
  const visits = createVisits(
    {
      cardNode: () => null,
      currentTab: () => made.tab,
      isCollapsed: () => made.collapsed,
      isCardCollapsed: (id) => folded.has(id),
      setTabNewCount: (tab, count) => {
        badges[tab] = count;
        return count;
      }
    },
    book
  );
  return Object.assign(made, { visits });
}

function pair(): readonly [Item, Item] {
  return [answered(comment(), question()), answered(comment(), flagged())];
}

test("each badge counts the unread cards of its own tab, and goes when that tab is visited", () => {
  const [asking, finished] = pair();
  const { visits, badges } = world();
  assert.deepEqual([...visits.paint([asking, finished])], [asking.id, finished.id]);
  assert.deepEqual(badges, { active: 1, done: 1 });
  visits.arrive(TAB.ACTIVE, [asking, finished]);
  visits.paint([asking, finished]);
  assert.deepEqual(badges, { active: 0, done: 1 });
  assert.deepEqual(visits.unseen(), { done: [finished.id] });
});

test("the cards that were unread on arrival stay marked for the visit, and only for the visit", () => {
  const [asking, finished] = pair();
  const items = [asking, finished];
  const { visits } = world();
  visits.paint(items);
  visits.arrive(TAB.ACTIVE, items);
  visits.paint(items);
  assert.deepEqual(visits.fresh(), { tab: TAB.ACTIVE, ids: [asking.id] });
  assert.deepEqual([...visits.marked()].sort(), [asking.id, finished.id].sort());
  visits.arrive(TAB.DONE, items);
  visits.paint(items);
  assert.deepEqual(visits.fresh(), { tab: TAB.DONE, ids: [finished.id] });
  assert.deepEqual(visits.marked(), [finished.id]);
  visits.leave();
  visits.paint(items);
  assert.deepEqual(visits.fresh(), { tab: null, ids: [] });
  assert.deepEqual(visits.marked(), []);
  visits.arrive(TAB.DONE, items);
  visits.paint(items);
  assert.deepEqual(visits.marked(), [], "coming back is an ordinary visit");
});

test("a visit does not read a folded card; opening it does", () => {
  const finished = answered(comment(), flagged());
  const { visits, folded, posted } = world();
  folded.add(finished.id);
  visits.arrive(TAB.DONE, [finished]);
  assert.deepEqual([...visits.paint([finished])], [finished.id]);
  assert.deepEqual(posted, []);
  folded.delete(finished.id);
  visits.opened(finished.id, [finished]);
  assert.deepEqual([...visits.paint([finished])], []);
  assert.deepEqual(posted, [finished.id]);
});

test("folding a card that was read ends its mark; folding an unread one does not", () => {
  const [asking, finished] = pair();
  const { visits, folded } = world();
  visits.arrive(TAB.ACTIVE, [asking]);
  visits.paint([asking]);
  visits.folded(asking.id, [asking]);
  visits.paint([asking]);
  assert.deepEqual(visits.marked(), []);
  folded.add(finished.id);
  visits.arrive(TAB.DONE, [finished]);
  visits.paint([finished]);
  visits.folded(finished.id, [finished]);
  visits.paint([finished]);
  assert.deepEqual(visits.marked(), [finished.id]);
  assert.deepEqual(visits.fresh().ids, [finished.id]);
});

test("a tab is being watched when it is the open tab of an open rail", () => {
  const made = world();
  assert.equal(made.visits.isWatching(TAB.ACTIVE), true);
  assert.equal(made.visits.isWatching(TAB.DONE), false);
  made.collapsed = true;
  assert.equal(made.visits.isWatching(TAB.ACTIVE), false);
});

test("dropped, nothing is marked and nothing is fresh, and what was read stays read", () => {
  const [asking, finished] = pair();
  const items = [asking, finished];
  const { visits } = world();
  visits.arrive(TAB.ACTIVE, items);
  visits.paint(items);
  visits.drop();
  assert.deepEqual(visits.marked(), []);
  assert.deepEqual(visits.unseen(), {});
  assert.deepEqual(visits.fresh(), { tab: null, ids: [] });
  assert.deepEqual([...visits.paint(items)], [finished.id]);
});
