/*
 * read-when: Changing src/browser/review-layer/rail/tabs/read-marks.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadMarks, marksAfter, unreadByTab } from "../../../../../../src/browser/review-layer/rail/tabs/read-marks.ts";
import type { ReadMarkBook } from "../../../../../../src/browser/review-layer/rail/tabs/read-marks.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { replyStamp } from "../../../../../../src/domain/reply-unread.ts";
import { LATER_AT, REVIEW, answer, answered, comment, flagged, question } from "./tab-fixtures.ts";

interface World {
  readonly book: ReadMarkBook;
  readonly posted: string[];
  readonly counts: { reads: number; writes: number };
}

function world(marks: Record<string, string> = {}): World {
  const posted: string[] = [];
  const counts = { reads: 0, writes: 0 };
  let stored = marks;
  const book = createReadMarks(
    {
      readSeenReplies: (reviewId) => {
        assert.equal(reviewId, REVIEW);
        counts.reads += 1;
        return { ...stored };
      },
      writeSeenReplies: (reviewId, next) => {
        assert.equal(reviewId, REVIEW);
        counts.writes += 1;
        stored = { ...next };
      }
    },
    REVIEW,
    (item) => posted.push(item.id)
  );
  return { book, posted, counts };
}

const stampOf = (item: Item): string => replyStamp(item) ?? "";
const everything = (): boolean => true;

test("the unread ids are grouped under the tab each card sits in", () => {
  const asking = answered(comment(), question());
  const finished = answered(comment(), flagged());
  const routine = answered(comment(), answer());
  assert.deepEqual(unreadByTab([asking, finished, routine], {}), { active: [asking.id], done: [finished.id] });
  assert.deepEqual(unreadByTab([asking], { [asking.id]: stampOf(asking) }), {});
});

test("reading one tab leaves the other tab's marks as they were, and both together read everything", () => {
  const asking = answered(comment(), question());
  const finished = answered(comment(), flagged());
  const items = [asking, finished];
  const active = marksAfter(items, {}, (item) => item.id === asking.id);
  assert.deepEqual(active, { [asking.id]: stampOf(asking) });
  assert.deepEqual(marksAfter(items, active, (item) => item.id === finished.id), marksAfter(items, {}, everything));
});

test("only a record with an answer has a mark, so the map cannot grow for ever", () => {
  const done = answered(comment(), answer());
  assert.deepEqual(marksAfter([done, comment()], { itm_gone: "x@1" }, everything), { [done.id]: stampOf(done) });
});

test("a read answer is posted once, and what was never unread is marked and not posted", () => {
  const asking = answered(comment(), question());
  const routine = answered(comment(), answer());
  const { book, posted, counts } = world();
  book.read([asking, routine], everything);
  assert.deepEqual(posted, [asking.id]);
  assert.deepEqual(book.marks(), { [asking.id]: stampOf(asking), [routine.id]: stampOf(routine) });
  book.read([asking, routine], everything);
  assert.deepEqual(posted, [asking.id]);
  assert.equal(counts.writes, 1, "marks that say the same are not written");
});

test("a second answer on the same item is unread again, and is posted again", () => {
  const asked = answered(comment(), question());
  const { book, posted } = world();
  book.read([asked], everything);
  const again = answered(asked, question({ at: LATER_AT }));
  assert.deepEqual(unreadByTab([again], book.marks()), { active: [again.id] });
  book.read([again], everything);
  assert.deepEqual(posted, [asked.id, asked.id]);
});

test("a mark from another browser is adopted when it names the answer held here, and is not posted back", () => {
  const asked = answered(comment(), question());
  const { book, posted, counts } = world({ itm_other: "x@1" });
  assert.equal(book.adopt(asked, "2020-01-01T00:00:00.000Z@1"), false);
  assert.equal(book.adopt(null, stampOf(asked)), false);
  assert.equal(book.adopt(asked, stampOf(asked)), true);
  assert.equal(book.adopt(asked, stampOf(asked)), false);
  assert.deepEqual(book.marks(), { itm_other: "x@1", [asked.id]: stampOf(asked) });
  assert.equal(counts.writes, 1);
  assert.deepEqual(posted, []);
});

test("a batch reads the marks once and writes them once, however many answers it holds", () => {
  for (const size of [10, 200]) {
    const items = Array.from({ length: size }, () => answered(comment(), question()));
    const { book, posted, counts } = world();
    book.batch(() => {
      for (const item of items.slice(1)) book.adopt(item, stampOf(item));
      book.read(items, everything);
      assert.equal(Object.keys(book.marks()).length, size);
      assert.deepEqual(posted, [], "posting waits for the marks to be written");
    });
    assert.deepEqual(counts, { reads: 1, writes: 1 }, String(size));
    assert.deepEqual(posted, [items[0]?.id]);
  }
});

test("a batch that changed nothing writes nothing, and what it learned is written when it throws", () => {
  const asked = answered(comment(), question());
  const { book, counts } = world();
  book.batch(() => book.marks());
  assert.deepEqual(counts, { reads: 1, writes: 0 });
  assert.throws(() => {
    book.batch(() => {
      book.read([asked], everything);
      throw new Error("a drawing failed");
    });
  }, /a drawing failed/);
  assert.deepEqual(book.marks(), { [asked.id]: stampOf(asked) });
});
