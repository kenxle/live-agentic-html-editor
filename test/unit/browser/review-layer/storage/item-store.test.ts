/*
 * read-when: Changing how records are stored in the browser (item-store.ts, stamps.ts), or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { failure } from "../../../../../src/contract/failures.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { PAGE_CHECK_STAMP_NOTE } from "../../../../../src/domain/page-check.ts";
import { fakeStorage, parsesDuring } from "../support/fake-storage.ts";
import type { FakeStorage } from "../support/fake-storage.ts";
import {
  INDEX_KEY,
  OLD_KEY,
  OLD_STAMP_KEY,
  REVIEW,
  STAMP_KEY,
  holding,
  itemKey,
  lockGiving,
  notes,
  record,
  storeOver
} from "../support/store-fixtures.ts";

const written = (storage: FakeStorage, key: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(storage.values.get(key) ?? "null");
  return typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
};

function cost(storage: FakeStorage, run: () => void): { reads: string[]; writes: string[]; parses: number } {
  storage.reset();
  const parsed: string[] = [];
  parsesDuring(parsed, run);
  return { reads: [...storage.reads], writes: [...storage.writes], parses: parsed.length };
}

function filled(count: number): { storage: FakeStorage; store: Store; last: Item } {
  const storage = fakeStorage();
  const store = storeOver(storage);
  let last = record("record 0");
  store.write(REVIEW, last);
  for (let n = 1; n < count; n += 1) {
    last = record("record " + String(n));
    store.write(REVIEW, last);
  }
  return { storage, store, last };
}

test("a new record writes its key, then the index, then the stamp", () => {
  const storage = fakeStorage();
  const item = record();
  const store = storeOver(storage);
  assert.equal(store.write(REVIEW, item), item);
  assert.deepEqual(storage.writes, [itemKey(item.id), INDEX_KEY, STAMP_KEY]);
  assert.deepEqual(written(storage, INDEX_KEY), { ids: [item.id], removed: [] });
});

test("a keystroke writes one item key and the review's stamp, at any size of review", () => {
  const measured = [1, 500].map((count) => {
    const { storage, store, last } = filled(count);
    store.markAcknowledged(REVIEW, [last]);
    const spent = cost(storage, () => {
      store.write(REVIEW, { ...last, note: "typed" });
    });
    assert.deepEqual(spent.writes, [itemKey(last.id), STAMP_KEY]);
    assert.equal(spent.parses, 0);
    assert.equal(storage.values.get(OLD_KEY), undefined);
    assert.deepEqual(spent.reads, [STAMP_KEY, "lahe.gen.v1:" + OLD_KEY]);
    return spent.reads.length;
  });
  assert.equal(measured[0], measured[1]);
});

test("a warm read or readItem makes two storage reads and parses nothing", () => {
  for (const count of [1, 500]) {
    const { storage, store, last } = filled(count);
    for (const run of [() => void store.read(REVIEW), () => void store.readItem(REVIEW, last.id)]) {
      const spent = cost(storage, run);
      assert.deepEqual(spent.reads, [STAMP_KEY, OLD_STAMP_KEY]);
      assert.equal(spent.parses, 0);
      assert.deepEqual(spent.writes, []);
    }
  }
});

test("an invalid record is refused and nothing is written", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  assert.throws(() => store.write(REVIEW, { ...record(), id: "" }), /invalid item/);
  assert.deepEqual(storage.writes, []);
});

test("the repeated page-check sentence is collapsed on the way in and on the way out", () => {
  const doubled = PAGE_CHECK_STAMP_NOTE + " " + PAGE_CHECK_STAMP_NOTE;
  const storage = fakeStorage();
  const store = storeOver(storage);
  const item = record(doubled, { state: STATE.READY });
  store.write(REVIEW, item);
  assert.equal(store.readItem(REVIEW, item.id)?.note, PAGE_CHECK_STAMP_NOTE);
  assert.equal(written(storage, itemKey(item.id))["note"], PAGE_CHECK_STAMP_NOTE);

  const adopted = record(doubled, { state: STATE.READY });
  store.adopt(REVIEW, [adopted]);
  assert.equal(written(storage, itemKey(adopted.id))["note"], PAGE_CHECK_STAMP_NOTE);

  const old = record(doubled, { state: STATE.READY });
  storage.values.set(itemKey(old.id), JSON.stringify(old));
  storage.values.set(INDEX_KEY, JSON.stringify({ ids: [old.id], removed: [] }));
  assert.equal(storeOver(storage).readItem(REVIEW, old.id)?.note, PAGE_CHECK_STAMP_NOTE);
});

test("creation order survives a reload, and a keystroke does not move a record", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  const [a, b, c] = [record("a"), record("b"), record("c")];
  for (const item of [a, b, c]) store.write(REVIEW, item);
  store.write(REVIEW, { ...a, note: "a, reworded" });
  assert.deepEqual(notes(storeOver(storage)), ["a, reworded", "b", "c"]);
  assert.equal(store.readItem(REVIEW, "nobody"), null);
});

test("what a caller does to the record it was handed does not reach the store", () => {
  const store = storeOver(fakeStorage());
  const item = record("one");
  store.write(REVIEW, item);
  const [got] = store.read(REVIEW);
  assert.ok(got);
  got.note = "scribbled on";
  const one = store.readItem(REVIEW, item.id);
  assert.ok(one);
  one.state = STATE.HANDLED;
  item.note = "scribbled on the input";
  assert.equal(store.readItem(REVIEW, item.id)?.note, "one");
  assert.equal(store.readItem(REVIEW, item.id)?.state, STATE.DRAFT);
});

test("two stores over one storage see each other's writes, new records and removals", () => {
  const storage = fakeStorage();
  const one = storeOver(storage);
  const two = storeOver(storage);
  const a = record("a");
  one.write(REVIEW, a);
  assert.equal(two.readItem(REVIEW, a.id)?.note, "a");
  two.write(REVIEW, record("b"));
  two.write(REVIEW, { ...a, note: "a, reworded over there" });
  assert.deepEqual(notes(one), ["a, reworded over there", "b"]);
  two.remove(REVIEW, a.id);
  assert.deepEqual(notes(one), ["b"]);
});

test("a read that lands inside another store's write is right by the next read, and parses once", () => {
  const storage = fakeStorage();
  const writer = storeOver(storage);
  const reader = storeOver(storage);
  const item = record("one");
  writer.write(REVIEW, item);
  assert.equal(reader.readItem(REVIEW, item.id)?.note, "one");

  let during = 0;
  storage.afterWrite = () => {
    during += 1;
    if (during === 1) reader.read(REVIEW);
  };
  writer.write(REVIEW, { ...item, note: "two" });
  storage.afterWrite = null;
  assert.equal(reader.readItem(REVIEW, item.id)?.note, "two");

  const cold = storeOver(storage);
  let wrote = 0;
  storage.afterRead = (key) => {
    if (key !== itemKey(item.id)) return;
    wrote += 1;
    if (wrote === 1) writer.write(REVIEW, { ...item, note: "three" });
  };
  const parsed: string[] = [];
  parsesDuring(parsed, () => cold.read(REVIEW));
  storage.afterRead = null;
  assert.equal(parsed.filter((text) => text.includes('"two"')).length, 1, "the bytes were parsed once");
  assert.equal(cold.readItem(REVIEW, item.id)?.note, "three");
});

test("a stamp that could not be written leaves no reader trusting what it held", () => {
  const storage = fakeStorage();
  const writer = storeOver(storage);
  const reader = storeOver(storage);
  const item = record("one");
  writer.write(REVIEW, item);
  assert.equal(reader.readItem(REVIEW, item.id)?.note, "one");

  storage.refuse = "lahe.gen.v1:";
  assert.throws(() => writer.write(REVIEW, { ...item, note: "two" }), /full/);
  storage.refuse = null;
  assert.equal(storage.values.get(STAMP_KEY), undefined);
  assert.equal(reader.readItem(REVIEW, item.id)?.note, "two");
  assert.equal(writer.readItem(REVIEW, item.id)?.note, "two");
});

test("a refused record write changes nothing, and the next read parses nothing", () => {
  const { storage, store, last } = filled(3);
  storage.refuse = "lahe.item.v2:";
  assert.throws(() => store.write(REVIEW, { ...last, note: "no room for this" }), /full/);
  assert.throws(() => store.write(REVIEW, record("new, no room")), /full/);
  storage.refuse = null;
  let read: (string | null)[] = [];
  const spent = cost(storage, () => {
    read = notes(store);
  });
  assert.deepEqual(read, ["record 0", "record 1", "record 2"]);
  assert.equal(spent.parses, 0);
});

for (const prefix of ["lahe.index.v2:", "lahe.gen.v1:"]) {
  test("a new record whose key landed is found on this page and after a reload, " + prefix + " refused", () => {
    const { storage, store } = filled(1);
    const second = record("the first keystroke of a new comment");
    storage.refuse = prefix;
    assert.throws(() => store.write(REVIEW, second), /full/);
    storage.refuse = null;
    assert.ok(storage.values.get(itemKey(second.id)));
    assert.deepEqual(notes(store), ["record 0", "the first keystroke of a new comment"]);
    assert.deepEqual(notes(storeOver(storage)), ["record 0", "the first keystroke of a new comment"]);
  });
}

test("removing writes the index, removes the key, then moves the stamp", () => {
  const { storage, store, last } = filled(2);
  storage.reset();
  assert.equal(store.remove(REVIEW, last.id), true);
  assert.deepEqual(storage.writes, [INDEX_KEY, "remove:" + itemKey(last.id), STAMP_KEY]);
  assert.deepEqual(notes(storeOver(storage)), ["record 0"]);
  storage.reset();
  assert.equal(store.remove(REVIEW, last.id), false);
  assert.deepEqual(storage.writes, []);
});

test("a refused index write leaves the record there, on disk and held", () => {
  const { storage, store, last } = filled(2);
  storage.refuse = "lahe.index.v2:";
  assert.throws(() => store.remove(REVIEW, last.id), /full/);
  storage.refuse = null;
  assert.ok(storage.values.get(itemKey(last.id)));
  assert.deepEqual(notes(store), ["record 0", "record 1"]);
  assert.deepEqual(notes(storeOver(storage)), ["record 0", "record 1"]);
});

test("an id the old list still carries stays removed, until it is written again", async () => {
  const a = record("from the old bundle");
  const b = record("also old");
  const storage = fakeStorage({ [OLD_KEY]: JSON.stringify([a, b]) });
  const store = await holding(storage);
  assert.equal(store.remove(REVIEW, a.id), true);
  assert.deepEqual(written(storage, INDEX_KEY)["removed"], [a.id]);
  assert.deepEqual(notes(await holding(storage)), ["also old"]);

  store.write(REVIEW, { ...a, note: "brought back" });
  assert.deepEqual(written(storage, INDEX_KEY)["removed"], []);
  assert.deepEqual(notes(await holding(storage)), ["also old", "brought back"]);
});

test("the next index write forgets a removed id the old list no longer carries", async () => {
  const a = record("from the old bundle");
  const b = record("stays");
  const storage = fakeStorage({ [OLD_KEY]: JSON.stringify([a, b]) });
  const store = await holding(storage);
  store.remove(REVIEW, a.id);
  assert.deepEqual(written(storage, INDEX_KEY)["removed"], [a.id]);
  storage.setItem(OLD_KEY, JSON.stringify([b]));
  storage.setItem(OLD_STAMP_KEY, "old-bundle:1");
  store.write(REVIEW, record("new comment"));
  assert.deepEqual(written(storage, INDEX_KEY)["removed"], []);
});

test("junk in the index does no harm, and a record under another id is left on disk", () => {
  const good = record("kept");
  const other = record("stored under another id");
  const storage = fakeStorage({
    [itemKey(good.id)]: JSON.stringify(good),
    [itemKey("wrong")]: JSON.stringify(other),
    [itemKey("text")]: '"a string"',
    [INDEX_KEY]: JSON.stringify({ ids: [good.id, good.id, 7, "", null, "gone", "wrong", "text"], removed: "x" })
  });
  assert.deepEqual(notes(storeOver(storage)), ["kept"]);
  assert.ok(storage.values.get(itemKey("wrong")));
  for (const index of ["null", "[]", '"ids"', "3"]) {
    storage.values.set(INDEX_KEY, index);
    storage.values.delete(itemKey("wrong"));
    storage.values.delete(itemKey("text"));
    assert.deepEqual(notes(storeOver(storage)), ["kept"], index);
  }
});

test("a record from an older version, without thread or after_history, is still read", () => {
  const item: Record<string, unknown> = { ...record("old shape") };
  delete item["thread"];
  delete item["after_history"];
  const id = String(item["id"]);
  const storage = fakeStorage({ [itemKey(id)]: JSON.stringify(item), [INDEX_KEY]: JSON.stringify({ ids: [id] }) });
  assert.equal(storeOver(storage).readItem(REVIEW, id)?.note, "old shape");
});

test("unlisted records follow the listed ones, oldest first", () => {
  const listed = record("listed");
  const late = record("late", { created_at: "2026-09-02T00:00:00.000Z" });
  const early = record("early", { created_at: "2026-09-01T00:00:00.000Z" });
  const storage = fakeStorage({
    [itemKey(late.id)]: JSON.stringify(late),
    [itemKey(early.id)]: JSON.stringify(early),
    [itemKey(listed.id)]: JSON.stringify(listed),
    [INDEX_KEY]: JSON.stringify({ ids: [listed.id], removed: [] })
  });
  assert.deepEqual(notes(storeOver(storage)), ["listed", "early", "late"]);
});

test("unlisted records are looked for on the first read and on taking the review, not on other reads", async () => {
  const storage = fakeStorage();
  const store = storeOver(storage, lockGiving(true));
  assert.deepEqual(notes(store), []);
  const orphan = record("written, never indexed");
  storage.values.set(itemKey(orphan.id), JSON.stringify(orphan));
  store.write(REVIEW, record("written normally"));
  storage.values.set(STAMP_KEY, "another:1");
  assert.deepEqual(notes(store), ["written normally"]);
  await store.claimWindow(REVIEW);
  assert.deepEqual(notes(store), ["written normally", "written, never indexed"]);
});

test("a storage that cannot list its keys is not asked for unlisted records", () => {
  const storage = fakeStorage();
  const item = record("unlisted");
  storage.values.set(itemKey(item.id), JSON.stringify(item));
  const bare = { getItem: storage.getItem, setItem: storage.setItem, removeItem: storage.removeItem };
  assert.deepEqual(notes(storeOver(bare)), []);
});

test("per record the higher rev wins, then the later updated_at, and a tie is ours", async () => {
  const at = (second: number): string => "2026-09-20T00:00:0" + String(second) + ".000Z";
  const a = record("a ours", { state: STATE.READY, rev: 2, updated_at: at(0) });
  const b = record("b ours", { updated_at: at(5) });
  const c = record("c ours", { updated_at: at(1) });
  const d = record("d ours", { updated_at: at(3) });
  const e = record("e ours", { updated_at: at(3) });
  const storage = fakeStorage();
  const first = storeOver(storage);
  for (const item of [a, b, c, d, e]) first.write(REVIEW, item);
  const noRev: Record<string, unknown> = { ...e, note: "e theirs, no rev", updated_at: at(9) };
  delete noRev["rev"];
  const extra = record("only theirs");
  storage.values.set(
    OLD_KEY,
    JSON.stringify([
      { ...a, rev: 1, note: "a theirs", updated_at: at(9) },
      { ...b, note: "b theirs", updated_at: at(1) },
      { ...c, note: "c theirs", updated_at: at(9) },
      { ...d, note: "d theirs" },
      noRev,
      null,
      "text",
      { note: "no id" },
      extra
    ])
  );
  assert.deepEqual(notes(await holding(storage)), ["a ours", "b ours", "c theirs", "d ours", "e ours", "only theirs"]);

  storage.values.set(OLD_KEY, '{"not":"a list"}');
  assert.equal(notes(storeOver(storage)).length, 6);
});

test("only the window holding the review writes the old list's merge down, and never the old list", async () => {
  const a = record("from the old bundle");
  const b = record("also old");
  const bytes = JSON.stringify([a, b]);
  const storage = fakeStorage({ [OLD_KEY]: bytes });
  const reading = await holding(storage, false);
  storage.reset();
  assert.deepEqual(notes(reading), ["from the old bundle", "also old"]);
  assert.deepEqual(storage.writes, []);

  const store = await holding(storage);
  storage.reset();
  assert.deepEqual(notes(store), ["from the old bundle", "also old"]);
  assert.deepEqual(storage.writes, [itemKey(a.id), itemKey(b.id), INDEX_KEY, STAMP_KEY]);
  assert.deepEqual(written(storage, INDEX_KEY)["ids"], [a.id, b.id]);
  assert.equal(storage.values.get(OLD_KEY), bytes);
});

test("a refusal while writing the merge down is swallowed, and the next cold read tries again", async () => {
  const a = record("from the old bundle");
  const storage = fakeStorage({ [OLD_KEY]: JSON.stringify([a]) });
  const store = await holding(storage);
  storage.refuse = "lahe.item.v2:";
  assert.deepEqual(notes(store), ["from the old bundle"]);
  storage.refuse = null;
  storage.values.set(STAMP_KEY, "another:1");
  assert.deepEqual(notes(store), ["from the old bundle"]);
  assert.ok(storage.values.get(itemKey(a.id)));
});

test("an old bundle's stamped write is seen on the next read", async () => {
  const a = record("typed in the old tab");
  const storage = fakeStorage({ [OLD_KEY]: JSON.stringify([a]) });
  const store = await holding(storage);
  assert.equal(store.readItem(REVIEW, a.id)?.note, "typed in the old tab");
  const later = { ...a, note: "and more", updated_at: "2099-01-01T00:00:00.000Z" };
  storage.setItem(OLD_KEY, JSON.stringify([later]));
  storage.setItem(OLD_STAMP_KEY, "old-bundle:1");
  assert.equal(store.readItem(REVIEW, a.id)?.note, "and more");
  assert.equal(written(storage, itemKey(a.id))["note"], "and more");
});

test("an old bundle's unstamped write lands when this window takes the review", async () => {
  const a = record("first");
  const storage = fakeStorage({ [OLD_KEY]: JSON.stringify([a]) });
  const store = storeOver(storage, lockGiving(true));
  assert.equal(store.readItem(REVIEW, a.id)?.note, "first");
  storage.values.set(OLD_KEY, JSON.stringify([{ ...a, note: "and the last words", updated_at: "2099-01-01T00:00:00.000Z" }]));
  assert.equal(store.readItem(REVIEW, a.id)?.note, "first");
  await store.claimWindow(REVIEW);
  assert.equal(store.readItem(REVIEW, a.id)?.note, "and the last words");
  assert.equal(written(storage, itemKey(a.id))["note"], "and the last words");
});

test("every loud operation needs a review id", () => {
  const store = storeOver(fakeStorage());
  const item = record();
  const event = { event_id: "e1" };
  const refusal = failure("RUN_EVENT_REFUSED");
  const calls: (() => unknown)[] = [
    () => store.read(""),
    () => store.readItem("", "a"),
    () => store.write("", item),
    () => store.remove("", "a"),
    () => store.adopt("", [item]),
    () => store.pendingEvents(""),
    () => store.pendingCount(""),
    () => { store.queueEvent("", event); },
    () => { store.acknowledge("", ["e1"]); },
    () => { store.markAcknowledged("", [{ id: "a", rev: 1 }]); },
    () => store.acknowledgedRev("", "a"),
    () => { store.markRefused("", "a", refusal); },
    () => { store.clearRefused("", "a"); },
    () => store.refusedFor("", "a"),
    () => store.readChips(""),
    () => { store.writeChips("", { chips: [], dismissed: [] }); },
    () => store.readFollowupDraft("", "a"),
    () => { store.writeFollowupDraft("", "a", "t"); },
    () => { store.clearFollowupDraft("", "a"); }
  ];
  for (const call of calls) assert.throws(call, /TypeError: .*review id is needed/, call.toString());
});
