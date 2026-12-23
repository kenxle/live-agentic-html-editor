/*
 * read-when: A test of the problem chips the rail holds fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createFailureList } from "../../../../../src/browser/review-layer/rail/failure-list.ts";
import type { FailureBook } from "../../../../../src/browser/review-layer/rail/failure-list.ts";
import type { StoredChips } from "../../../../../src/browser/review-layer/storage/chips.ts";
import { failure } from "../../../../../src/contract/failures.ts";

const REVIEW = "review-1";

interface World {
  readonly book: FailureBook;
  readonly writes: StoredChips[];
  readonly drawn: { chips: number; standing: number };
}

function world(stored: StoredChips = { chips: [], dismissed: [] }, full = false): World {
  const writes: StoredChips[] = [];
  const drawn = { chips: 0, standing: 0 };
  let kept = stored;
  const book = createFailureList(
    {
      reviewId: REVIEW,
      store: {
        readChips: () => kept,
        writeChips: (review, value) => {
          assert.equal(review, REVIEW);
          if (full) throw Object.assign(new Error("full"), { name: "QuotaExceededError", failure: failure("STORAGE_QUOTA") });
          kept = value;
          writes.push(value);
        }
      }
    },
    {
      chips: () => {
        drawn.chips += 1;
      },
      standing: () => {
        drawn.standing += 1;
      }
    }
  );
  return { book, writes, drawn };
}

function codes(book: FailureBook): string[] {
  return book.list().map((chip) => chip.code);
}

test("a code raised again counts up on one chip", () => {
  const { book } = world();
  book.add(failure("COPY_FAILED", "one"));
  book.add(failure("COPY_FAILED", "two"));
  assert.equal(book.count(), 1);
  assert.equal(book.list()[0]?.count, 2);
  assert.equal(book.list()[0]?.detail, "two");
});

test("the unreachable helper is a standing state, so its chip never counts", () => {
  const { book, writes, drawn } = world();
  book.add(failure("HELPER_UNREACHABLE", "one"));
  book.add(failure("HELPER_UNREACHABLE", "two"));
  book.add(failure("HELPER_UNREACHABLE", "three"));
  assert.equal(book.count(), 1);
  assert.equal(book.list()[0]?.count, 1);
  const before = { writes: writes.length, drawn: drawn.chips };
  book.add(failure("HELPER_UNREACHABLE", "three"));
  assert.deepEqual({ writes: writes.length, drawn: drawn.chips }, before, "nothing new to say, nothing done");
});

test("clearing one code leaves every other chip standing, and clearing none writes nothing", () => {
  const { book, writes } = world();
  book.add(failure("HELPER_UNREACHABLE"));
  book.add(failure("COPY_FAILED"));
  book.clear("HELPER_UNREACHABLE");
  assert.deepEqual(codes(book), ["COPY_FAILED"]);
  const after = writes.length;
  for (let poll = 0; poll < 5; poll += 1) {
    assert.equal(book.clear("HELPER_UNREACHABLE"), false);
    assert.equal(book.clear("SYNC_ORIGIN_NOT_ALLOWED"), false);
  }
  assert.equal(writes.length, after);
  assert.equal(book.clear(), true, "with no code every chip goes");
  assert.deepEqual(codes(book), []);
  assert.equal(book.isDismissed("COPY_FAILED"), false);
});

test("a dismissed code stays dismissed, here and after a reload", () => {
  const first = world();
  first.book.add(failure("COPY_FAILED"));
  assert.equal(first.book.dismiss("COPY_FAILED"), true);
  assert.equal(first.book.add(failure("COPY_FAILED")), null);
  assert.deepEqual(codes(first.book), []);
  const again = world(first.writes.at(-1));
  assert.equal(again.book.isDismissed("COPY_FAILED"), true);
  assert.equal(again.book.add(failure("COPY_FAILED")), null);
});

test("after a reload only the chips that are not standing come back, with their counts", () => {
  const first = world();
  first.book.add(failure("HELPER_UNREACHABLE"));
  first.book.add(failure("COPY_FAILED", "no room"));
  first.book.add(failure("COPY_FAILED", "no room"));
  const again = world(first.writes.at(-1));
  assert.deepEqual(codes(again.book), ["COPY_FAILED"]);
  assert.equal(again.book.list()[0]?.count, 2);
  assert.equal(again.book.list()[0]?.detail, "no room");
});

test("a chip is on the rail even when the storage that remembers it is full", () => {
  const { book, drawn } = world(undefined, true);
  assert.ok(book.add(failure("STORAGE_QUOTA", "no room")));
  assert.deepEqual(codes(book), ["STORAGE_QUOTA"]);
  assert.equal(drawn.chips, 1);
});

test("with no storage the chips still stand", () => {
  const book = createFailureList(null, { chips: () => undefined, standing: () => undefined });
  book.add(failure("COPY_FAILED"));
  assert.deepEqual(codes(book), ["COPY_FAILED"]);
});

test("a refusal of the page stands until it is cleared, also when its chip is dismissed", () => {
  const { book, drawn } = world();
  assert.equal(book.standing(), null);
  const refused = failure("SYNC_ORIGIN_NOT_ALLOWED", "Register the origin.");
  book.add(refused);
  assert.deepEqual(book.standing(), { code: "SYNC_ORIGIN_NOT_ALLOWED", message: refused.message, copy: "Register the origin." });
  assert.equal(drawn.standing, 1);
  book.dismiss("SYNC_ORIGIN_NOT_ALLOWED");
  assert.ok(book.standing());
  book.add(failure("COPY_FAILED"));
  book.clear("COPY_FAILED");
  assert.ok(book.standing());
  book.clear("SYNC_ORIGIN_NOT_ALLOWED");
  assert.equal(book.standing(), null);
});

test("a remount reads the stored chips again, after the standing ones it already holds", () => {
  const { book } = world();
  book.add(failure("COPY_FAILED"));
  book.add(failure("HELPER_UNREACHABLE"));
  assert.deepEqual(codes(book), ["COPY_FAILED", "HELPER_UNREACHABLE"]);
  book.reload();
  assert.deepEqual(codes(book), ["HELPER_UNREACHABLE", "COPY_FAILED"]);
});

test("the newest failure of the connection stands, and the one before it when that ends", () => {
  const { book, drawn } = world();
  const says = (): string | undefined => book.standing()?.code;
  book.add(failure("HELPER_UNREACHABLE"));
  assert.equal(says(), "HELPER_UNREACHABLE");
  book.add(failure("HELPER_CONTRACT_OLDER", "the helper reports service contract 1"));
  assert.deepEqual([says(), book.standing()?.copy], ["HELPER_CONTRACT_OLDER", "the helper reports service contract 1"]);
  book.add(failure("CHOICE_GROUP_INERT", "one"));
  book.add(failure("COPY_FAILED"));
  assert.equal(says(), "HELPER_CONTRACT_OLDER", "neither is about the connection");
  const before = drawn.standing;
  book.add(failure("HELPER_UNREACHABLE"));
  assert.deepEqual([says(), drawn.standing], ["HELPER_CONTRACT_OLDER", before], "one that already stands is not newer");
  book.clear("HELPER_CONTRACT_OLDER");
  assert.equal(says(), "HELPER_UNREACHABLE");
  book.add(failure("SECOND_WINDOW_REFUSED"));
  assert.equal(says(), "SECOND_WINDOW_REFUSED");
  book.clear();
  assert.equal(book.standing(), null);
});
