/*
 * read-when: A page at a stable address lacks comments made at its old one.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { asksForOldRecords, bringOldRecords } from "../../../../../src/browser/review-layer/boot/old-address.ts";
import { record } from "../support/store-fixtures.ts";

const NONE = { aliases: [], pathAliases: [], spellings: [] };

test("a page asks for old records at a stable address, or when its tag names another one", () => {
  assert.equal(asksForOldRecords("notes.lahe", NONE), true);
  assert.equal(asksForOldRecords("a.notes.lahe.localhost", NONE), true);
  assert.equal(asksForOldRecords("127.0.0.1", { ...NONE, aliases: ["http://127.0.0.1:4000"] }), true);
  assert.equal(asksForOldRecords("127.0.0.1", { ...NONE, spellings: ["http://a.lahe /x"] }), true);
  for (const host of ["127.0.0.1", "lahe.example.com", "notlahe", ""]) assert.equal(asksForOldRecords(host, NONE), false, host);
  assert.equal(asksForOldRecords("127.0.0.1", { ...NONE, pathAliases: ["/old.html"] }), false);
});

const here = record("made here", { page_path: "/here" });
const there = record("made there", { page_path: "/there" });

async function bring(held: readonly unknown[], mayWrite = true) {
  const calls: string[] = [];
  const taken = await bringOldRecords({
    read: () => Promise.resolve({ records: held, others: ["another review"] }),
    mayWrite: () => mayWrite,
    isHere: (item) => item.page_path === "/here",
    adopt: (records) => {
      calls.push("adopt " + String(records.length));
      return records;
    },
    showOthers: (groups) => {
      calls.push("others " + JSON.stringify(groups));
    },
    adopted: (items) => {
      calls.push("adopted " + items.map((item) => item.note).join());
    }
  });
  return { calls, taken };
}

test("only this page's own, whole records are taken in, and what another review holds is shown", async () => {
  const { calls, taken } = await bring([here, there, null, "text", { id: here.id }, { ...here, state: "nonsense" }]);
  assert.deepEqual(calls, ['others ["another review"]', "adopt 1", "adopted made here"]);
  assert.deepEqual(taken.map((item) => item.id), [here.id]);
});

test("a read-only window shows the other reviews and writes nothing", async () => {
  const { calls, taken } = await bring([here], false);
  assert.deepEqual(calls, ['others ["another review"]']);
  assert.deepEqual(taken, []);
});

test("when nothing new came, nobody is told", async () => {
  const { calls } = await bring([there]);
  assert.deepEqual(calls, ['others ["another review"]', "adopt 0"]);
});
