/*
 * read-when: Changing browser-storage.ts or stored-json.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage, pageStorage } from "../../../../../src/browser/review-layer/storage/browser-storage.ts";
import { StorageRefused, readJson, writeJson, writeText } from "../../../../../src/browser/review-layer/storage/stored-json.ts";
import { isStorageQuota } from "../../../../../src/contract/failures.ts";
import { fakeStorage } from "../support/fake-storage.ts";

test("memory storage holds strings, lists keys in insertion order, and shares nothing", () => {
  const one = memoryStorage();
  const two = memoryStorage();
  assert.equal(one.getItem("a"), null);
  one.setItem("b", "2");
  one.setItem("a", "1");
  assert.equal(one.getItem("b"), "2");
  assert.equal(one.length, 2);
  assert.deepEqual([one.key?.(0), one.key?.(1), one.key?.(2)], ["b", "a", null]);
  one.removeItem("b");
  assert.equal(one.getItem("b"), null);
  assert.equal(one.length, 1);
  assert.equal(two.getItem("a"), null);
});

for (const name of ["localStorage", "sessionStorage"] as const) {
  test("pageStorage gives the page's own " + name + ", and memory when it is missing or blocked", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    const own = memoryStorage();
    try {
      Object.defineProperty(globalThis, name, { configurable: true, get: () => own });
      assert.equal(pageStorage(name), own);
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get: () => {
          throw new Error("The operation is insecure.");
        }
      });
      const blocked = pageStorage(name);
      blocked.setItem("k", "v");
      assert.equal(blocked.getItem("k"), "v");
      Object.defineProperty(globalThis, name, { configurable: true, get: () => undefined });
      assert.notEqual(pageStorage(name), pageStorage(name));
    } finally {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
}

test("readJson is null for absent or empty, the value otherwise, and loud on unreadable text", () => {
  const storage = fakeStorage({ empty: "", ok: '{"a":1}', bad: "{nope" });
  assert.equal(readJson(storage, "absent"), null);
  assert.equal(readJson(storage, "empty"), null);
  assert.deepEqual(readJson(storage, "ok"), { a: 1 });
  assert.throws(() => readJson(storage, "bad"), /^Error: store: bad is not readable JSON \(.+\)$/);
});

test("a write is one setItem, and a refusal is a StorageRefused naming the quota", () => {
  const storage = fakeStorage();
  writeText(storage, "t", "x");
  writeJson(storage, "j", { a: 1 });
  assert.deepEqual(storage.writes, ["t", "j"]);
  assert.equal(storage.values.get("j"), '{"a":1}');
  storage.refuse = "j";
  assert.throws(
    () => { writeJson(storage, "j", 2); },
    (err: unknown) => {
      assert.ok(err instanceof StorageRefused);
      assert.equal(err.failure.code, "STORAGE_QUOTA");
      assert.equal(err.failure.detail, "The quota has been exceeded.");
      assert.equal(err.message, "store: " + err.failure.message + " (key j)");
      assert.equal(isStorageQuota(err), true);
      return true;
    }
  );
});
