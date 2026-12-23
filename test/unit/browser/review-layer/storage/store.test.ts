/*
 * read-when: Adding a member to the browser store, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore, shared } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, record } from "../support/store-fixtures.ts";

const MEMBERS = [
  "windowId", "read", "readItem", "write", "remove", "adopt", "pendingEvents", "pendingCount", "queueEvent",
  "acknowledge", "markAcknowledged", "acknowledgedRev", "markRefused", "clearRefused", "refusedFor", "isHeld",
  "setHeld", "readChips", "writeChips", "readUiPreferences", "writeUiPreferences", "readSendKey", "writeSendKey",
  "readSeenReplies", "writeSeenReplies", "readFollowupDraft", "writeFollowupDraft", "clearFollowupDraft",
  "claimWindow", "releaseWindow", "sessionSecretFor", "rememberSessionSecret", "undoneEdit", "keepUndone", "dropUndone"
];

test("a store has exactly these members, all its own and writable", () => {
  const store = createStore({ backing: fakeStorage(), locks: null });
  assert.deepEqual(Object.keys(store).sort(), [...MEMBERS].sort());
  for (const name of MEMBERS) assert.equal(Object.getOwnPropertyDescriptor(store, name)?.writable, true, name);
  assert.equal(Object.getPrototypeOf(store), Object.prototype);
});

test("a member copied out works without this, and a caller may replace one", () => {
  const store = createStore({ backing: fakeStorage(), locks: null });
  const copy: Store = { ...store };
  const item = record();
  const { write, read } = copy;
  write(REVIEW, item);
  assert.equal(read(REVIEW)[0]?.id, item.id);
  let replaced = 0;
  copy.write = (...given) => {
    replaced += 1;
    return given[1];
  };
  copy.write(REVIEW, item);
  assert.equal(replaced, 1);
});

test("shared is one store", () => {
  assert.deepEqual(Object.keys(shared).sort(), [...MEMBERS].sort());
  assert.match(shared.windowId, /^win_/);
});
