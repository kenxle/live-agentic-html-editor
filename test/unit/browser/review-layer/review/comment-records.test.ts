/*
 * read-when: Changing how a comment is saved, told or removed, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createCommentRecords } from "../../../../../src/browser/review-layer/review/comment-records.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { KIND, STATE, emptyContext, emptyRegion } from "../../../../../src/contract/record.ts";
import { validateItem } from "../../../../../src/contract/item-check.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { PAGE, REVIEW, quotaError, rig } from "./words-fixtures.ts";

function isElement(value: unknown): value is Element {
  return typeof value === "object" && value !== null && "nodeType" in value;
}

function target(quote: string): { region: ReturnType<typeof emptyRegion>; context: ReturnType<typeof emptyContext>; element: null } {
  return { region: emptyRegion(), context: { ...emptyContext(), quote }, element: null };
}

function typed(item: Item, note: string): Item {
  return { ...item, note };
}

test("a minted comment is a real draft record for the page, and saving it tells it as opened", () => {
  const { records, stored, told } = rig();
  const item = records.mint(target("Warm up."), PAGE);
  assert.doesNotThrow(() => {
    validateItem(item);
  });
  assert.equal(item.kind, KIND.COMMENT);
  assert.equal(item.state, STATE.DRAFT);
  assert.equal(item.page_path, "/clients");
  assert.equal(records.save(item, "opened"), "saved");
  assert.equal(stored(item.id)?.context.quote, "Warm up.");
  assert.deepEqual(told.map((each) => each.event), ["opened"]);
});

test("the page note is nobody's record until it is saved", () => {
  const { records, store } = rig();
  const note = records.mintNote(PAGE);
  assert.equal(note.kind, KIND.NOTE);
  assert.equal(note.context.quote, null);
  assert.equal(note.region.ref, null);
  assert.equal(store.read(REVIEW).length, 0);
});

test("only the first event told carries the node the comment was made on", () => {
  const { records, told } = rig();
  const element: unknown = { nodeType: 1 };
  assert.ok(isElement(element));
  const item = records.mint({ region: emptyRegion(), context: emptyContext(), element }, PAGE);
  records.save(item, "opened");
  records.save(typed(item, "a"), "typed");
  assert.equal(told[0]?.madeOn, element);
  assert.equal(told[1]?.madeOn, null);
});

test("a listener that cannot write does not stop the next, and any other error is thrown", () => {
  const { records } = rig();
  const heard: string[] = [];
  records.onChange(() => {
    throw Object.assign(new Error("full"), { failure: { code: "STORAGE_QUOTA" } });
  });
  records.onChange((...told) => {
    heard.push(told[1]);
  });
  records.save(records.mint(target("q"), PAGE), "opened");
  assert.deepEqual(heard, ["opened"]);
  records.onChange(() => {
    throw new Error("broken listener");
  });
  assert.throws(() => records.save(records.mint(target("q"), PAGE), "opened"), /broken listener/);
});

test("a listener taken off hears nothing more", () => {
  const { records } = rig();
  const heard: string[] = [];
  const off = records.onChange((...told) => {
    heard.push(told[1]);
  });
  off();
  records.save(records.mint(target("q"), PAGE), "opened");
  assert.deepEqual(heard, []);
});

test("a refused save raises the failure, tells nobody and keeps the words", () => {
  const { records, stored, told, raised, fill } = rig();
  const item = records.mint(target("q"), PAGE);
  records.save(item, "opened");
  fill();
  assert.equal(records.save(typed(item, "fifteen"), "typed"), "refused");
  assert.equal(raised.length, 1);
  assert.equal(raised[0]?.code, "STORAGE_QUOTA");
  assert.deepEqual(told.map((each) => each.event), ["opened"]);
  assert.equal(stored(item.id)?.note, "");
  assert.equal(records.current(item.id)?.note, "fifteen");
  assert.equal(records.outstanding()[0]?.note, "fifteen");
  assert.deepEqual(records.unsaved(), [item.id]);
});

test("a write that fails for any other reason is still loud", () => {
  const { records, store } = rig();
  const item = records.mint(target("q"), PAGE);
  store.write = () => {
    throw new Error("the store is broken");
  };
  assert.throws(() => records.save(item, "typed"), /the store is broken/);
});

test("a comment never stored at all is still outstanding with its words", () => {
  const { records, fill } = rig();
  const item = records.mint(target("q"), PAGE);
  fill();
  records.save(typed(item, "typed into a full storage"), "opened");
  assert.equal(records.current(item.id)?.note, "typed into a full storage");
  assert.equal(records.outstanding()[0]?.note, "typed into a full storage");
});

test("refused words are tried again after any other save that lands", () => {
  const { records, stored, told, fill, free } = rig();
  const first = records.mint(target("one"), PAGE);
  records.save(first, "opened");
  fill();
  records.save(typed(first, "kept words"), "typed");
  free();
  const second = records.mint(target("two"), PAGE);
  records.save(second, "opened");
  assert.equal(stored(first.id)?.note, "kept words");
  assert.deepEqual(records.unsaved(), []);
  assert.deepEqual(
    told.slice(-2).map((each) => [each.item.id, each.event]),
    [
      [second.id, "opened"],
      [first.id, "typed"]
    ]
  );
});

test("a refused send holds the words and never the send", () => {
  const { records, stored, fill, free } = rig();
  const item = records.mint(target("q"), PAGE);
  records.save(typed(item, "say this"), "opened");
  fill();
  assert.equal(records.save({ ...item, note: "say this", state: STATE.READY }, "ready"), "refused");
  free();
  records.save(records.mint(target("other"), PAGE), "opened");
  assert.equal(stored(item.id)?.state, STATE.DRAFT);
});

test("adding a message joins it after a blank line at a new revision", () => {
  const { records, stored, told } = rig();
  const item = records.mint(target("q"), PAGE);
  records.save({ ...item, note: "first", state: STATE.READY }, "ready");
  const next = records.append(item.id, "  and second  ");
  assert.equal(next?.note, "first\n\nand second");
  assert.equal(next.rev, 2);
  assert.equal(stored(item.id)?.note, "first\n\nand second");
  assert.equal(told.at(-1)?.event, "reworded");
});

test("adding a message is refused for blank words, a missing record, an answered one and a full storage", () => {
  const { records, store, stored, fill, free, told } = rig();
  const item = records.mint(target("q"), PAGE);
  records.save({ ...item, note: "first", state: STATE.READY }, "ready");
  assert.equal(records.append(item.id, "   "), null);
  assert.equal(records.append("nothing", "words"), null);
  const before = told.length;
  fill();
  assert.equal(records.append(item.id, "more"), null);
  assert.equal(told.length, before);
  assert.deepEqual(records.unsaved(), []);
  free();
  records.save(records.mint(target("other"), PAGE), "opened");
  assert.equal(stored(item.id)?.note, "first");
  const kept = stored(item.id);
  assert.ok(kept);
  store.write(REVIEW, { ...kept, reply: { status: "handled", agent: null, reason: null, text: null, files: [], at: "2026-01-01T00:00:00.000Z" } });
  assert.equal(records.append(item.id, "after the answer"), null);
});

test("removing tells the listeners with the record, and drops words still waiting", () => {
  const { records, stored, told, fill, free } = rig();
  const item = records.mint(target("q"), PAGE);
  records.save(item, "opened");
  fill();
  records.save(typed(item, "doomed words"), "typed");
  free();
  assert.equal(records.remove(item.id), true);
  assert.equal(stored(item.id), null);
  assert.equal(told.at(-1)?.event, "removed");
  assert.equal(told.at(-1)?.item.id, item.id);
  records.save(records.mint(target("other"), PAGE), "opened");
  assert.equal(stored(item.id), null);
  assert.equal(records.remove(item.id), false);
});

test("removing a comment of another page still tells the listeners which", () => {
  const page = { now: "/clients" };
  const { records, told, stored } = rig({ pageOnly: () => page.now });
  const item = records.mint(target("q"), PAGE);
  records.save(item, "opened");
  page.now = "/elsewhere";
  assert.equal(records.current(item.id), null);
  assert.equal(records.remove(item.id), true);
  assert.equal(stored(item.id), null);
  assert.equal(told.at(-1)?.item.page_path, "/clients");
});

test("a record is new until it has been sent", () => {
  const { records } = rig();
  const item = records.mint(target("q"), PAGE);
  records.save(item, "opened");
  assert.equal(records.revisionUnsent(item.id), true);
  records.save({ ...item, note: "n", state: STATE.READY }, "ready");
  assert.equal(records.revisionUnsent(item.id), false);
  assert.equal(records.revisionUnsent("itm_from_before_the_reload"), false);
});

test("outstanding is newest first, the later of two alike first, and a handled item is not outstanding", () => {
  const { records, store } = rig();
  const at = "2026-01-01T00:00:00.000Z";
  const first = { ...records.mint(target("one"), PAGE), created_at: at, updated_at: at, note: "a" };
  const second = { ...records.mint(target("two"), PAGE), created_at: at, updated_at: at, note: "b" };
  const newest = { ...records.mint(target("three"), PAGE), updated_at: "2027-01-01T00:00:00.000Z", note: "c" };
  for (const item of [newest, first, second]) store.write(REVIEW, item);
  assert.deepEqual(
    records.outstanding().map((each) => each.id),
    [newest.id, second.id, first.id]
  );
  store.write(REVIEW, { ...newest, state: STATE.HANDLED });
  assert.deepEqual(
    records.outstanding().map((each) => each.id),
    [second.id, first.id]
  );
});

test("a ready note is saved with no box, and blank words throw", () => {
  const { records, stored, told, fill } = rig();
  const note = records.mintReadyNote("Make me a PDF", PAGE);
  assert.ok(note);
  assert.equal(note.state, STATE.READY);
  assert.equal(stored(note.id)?.note, "Make me a PDF");
  assert.equal(told.at(-1)?.event, "ready");
  assert.throws(() => records.mintReadyNote("   ", PAGE), /words are required/);
  fill();
  assert.equal(records.mintReadyNote("again", PAGE), null);
  assert.deepEqual(records.unsaved(), []);
});

test("a surface with nowhere to report a full storage still does not throw", () => {
  const backing = fakeStorage();
  backing.setItem = () => {
    throw quotaError();
  };
  const records = createCommentRecords({ store: createStore({ backing }), reviewId: REVIEW, onFailure: null });
  assert.equal(records.save(records.mint(target("q"), PAGE), "opened"), "refused");
});
