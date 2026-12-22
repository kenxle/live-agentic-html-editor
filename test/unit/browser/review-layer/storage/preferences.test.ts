/*
 * read-when: Changing a setting the rail remembers (preferences.ts), or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RailPreferences } from "../../../../../src/browser/review-layer/storage/preferences.ts";
import { deniedStorage, fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, storeOver } from "../support/store-fixtures.ts";

const UI = "lahe.ui.v1:" + REVIEW;
const HELD = "lahe.held.v1:" + REVIEW;
const SEEN = "lahe.seenreplies.v1:" + REVIEW;
const DEFAULT: RailPreferences = { collapsed: false, pill: null, width: null, present: false, cards: {}, filter: "all" };

const stored = (value: unknown): RailPreferences =>
  storeOver(fakeStorage({ [UI]: JSON.stringify(value) })).readUiPreferences(REVIEW);

test("the rail preferences are written whole, per review, and default to open", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  assert.deepEqual(store.readUiPreferences(REVIEW), DEFAULT);
  const chosen: RailPreferences = {
    collapsed: true,
    pill: { h: "left", x: 12, v: "top", y: 90 },
    width: 5000,
    present: true,
    cards: { c1: true },
    filter: "edits"
  };
  store.writeUiPreferences(REVIEW, chosen);
  assert.deepEqual(JSON.parse(storage.values.get(UI) ?? ""), chosen);
  assert.deepEqual(storeOver(storage).readUiPreferences(REVIEW), chosen);
  assert.deepEqual(store.readUiPreferences("another"), DEFAULT);
  store.writeUiPreferences(REVIEW, { ...chosen, collapsed: false });
  assert.deepEqual(store.readUiPreferences(REVIEW).pill, chosen.pill);
});

test("a value that cannot be trusted reads as its default", () => {
  for (const collapsed of [1, "true", null]) assert.equal(stored({ collapsed, present: collapsed }).collapsed, false);
  for (const present of [1, "true", null]) assert.equal(stored({ present }).present, false);
  const spots = [
    { h: "middle", x: 1, v: "top", y: 1 },
    { h: "left", x: 1, v: "middle", y: 1 },
    { h: "left", v: "top" },
    { h: "left", x: -5, v: "top", y: 10 },
    { h: "left", x: "12", v: "top", y: 1 },
    { h: "left", x: 1, v: "top", y: null },
    "bottom-left",
    null
  ];
  spots.forEach((pill, n) => { assert.equal(stored({ pill }).pill, null, "spot " + String(n)); });
  for (const width of [0, -1, "300", null, true]) assert.equal(stored({ width }).width, null, String(width));
  assert.equal(stored({ width: 1 }).width, 1);
  for (const cards of [["c_1"], "c_1", 7, null, { c_1: "yes" }, { c_1: false }]) assert.deepEqual(stored({ cards }).cards, {});
  assert.deepEqual(stored({ cards: { a: true, b: 1 } }).cards, { a: true });
  for (const filter of ["<script>", 7, undefined]) assert.equal(stored({ filter }).filter, "all");
  assert.equal(stored({ filter: "comments" }).filter, "comments");
  for (const whole of [null, "text", 3]) assert.deepEqual(stored(whole), DEFAULT);
});

test("the same rules apply on the way in", () => {
  const storage = fakeStorage();
  const junk = { collapsed: 1, pill: { h: "middle" }, width: "9", present: "y", cards: [1], filter: 7, extra: "no" };
  Reflect.apply(storeOver(storage).writeUiPreferences, null, [REVIEW, junk]);
  assert.deepEqual(JSON.parse(storage.values.get(UI) ?? ""), DEFAULT);
});

test("the send key is Enter until chosen otherwise, one key for every review", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  assert.equal(store.readSendKey(), "enter");
  store.writeSendKey("mod_enter");
  assert.equal(storeOver(storage).readSendKey(), "mod_enter");
  assert.deepEqual([...storage.values.keys()], ["lahe.sendkey.v1"]);
  store.writeSendKey("enter");
  assert.equal(store.readSendKey(), "enter");
  storage.values.set("lahe.sendkey.v1", "shift_enter");
  assert.equal(store.readSendKey(), "enter");
});

test("a send key storage refuses holds for as long as the page is open", () => {
  const store = storeOver(deniedStorage());
  assert.equal(store.readSendKey(), "enter");
  store.writeSendKey("mod_enter");
  assert.equal(store.readSendKey(), "mod_enter");
});

test("Hold is per review, survives a reload, and off leaves no key", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  assert.equal(store.isHeld(REVIEW), false);
  store.setHeld(REVIEW, true);
  assert.equal(storage.values.get(HELD), "1");
  assert.equal(storeOver(storage).isHeld(REVIEW), true);
  assert.equal(store.isHeld("another"), false);
  storage.reset();
  store.isHeld(REVIEW);
  assert.deepEqual(storage.reads, [HELD]);
  store.setHeld(REVIEW, false);
  assert.equal(storage.values.has(HELD), false);
  storage.values.set(HELD, "yes");
  assert.equal(store.isHeld(REVIEW), false);
});

test("seen replies keep only strings", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  Reflect.apply(store.writeSeenReplies, null, [REVIEW, { a: "stamp", b: 2 }]);
  assert.deepEqual(store.readSeenReplies(REVIEW), { a: "stamp" });
  for (const junk of ["[]", "null", "3", '"t"', "{no"]) {
    storage.values.set(SEEN, junk);
    assert.deepEqual(store.readSeenReplies(REVIEW), {}, junk);
  }
});

test("nothing here throws, whatever storage throws or holds", () => {
  const store = storeOver(deniedStorage());
  for (const review of [REVIEW, ""]) {
    assert.doesNotThrow(() => {
      store.setHeld(review, true);
      store.writeUiPreferences(review, DEFAULT);
      store.writeSeenReplies(review, { a: "b" });
      store.writeSendKey("mod_enter");
    });
    assert.equal(store.isHeld(review), false);
    assert.deepEqual(store.readUiPreferences(review), DEFAULT);
    assert.deepEqual(store.readSeenReplies(review), {});
  }
  const broken = storeOver(fakeStorage({ [UI]: "{no" }));
  assert.deepEqual(broken.readUiPreferences(REVIEW), DEFAULT);
});

test("an empty review id reads the default and writes nothing", () => {
  const storage = fakeStorage();
  const store = storeOver(storage);
  store.setHeld("", true);
  store.writeUiPreferences("", DEFAULT);
  store.writeSeenReplies("", { a: "b" });
  assert.equal(store.isHeld(""), false);
  assert.deepEqual(storage.writes, []);
});
