/*
 * read-when: A previewed style does not come back after a reload, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createKeptStyle } from "../../../../../src/browser/review-layer/rail/kept-style.ts";
import type { KeptStyle } from "../../../../../src/browser/review-layer/rail/kept-style.ts";
import { isStyleId, isStyleName } from "../../../../../src/contract/style-rules.ts";
import type { StyleId, StyleName } from "../../../../../src/contract/style-rules.ts";
import { deniedStorage, fakeStorage } from "../support/fake-storage.ts";
import type { FakeStorage } from "../support/fake-storage.ts";

const KEY = "lahe.style.v1:rev-1:/docs/a.html";

function sample(): { id: StyleId; name: StyleName } {
  const id = "sample";
  const name = "Sample";
  if (!isStyleId(id) || !isStyleName(name)) throw new Error("bad fixture");
  return { id, name };
}

function kept(storage: FakeStorage, path = "/docs/a.html", review = "rev-1"): KeptStyle {
  return createKeptStyle(() => storage, review, () => path);
}

test("one key per page of a review, the path read when it is used", () => {
  const storage = fakeStorage();
  const { id, name } = sample();
  let path = "/docs/a.html";
  const one = createKeptStyle(() => storage, "rev-1", () => path);
  one.write(id, name);
  assert.equal(storage.values.get(KEY), '{"id":"sample","name":"Sample"}');
  path = "/docs/b.html";
  assert.deepEqual(one.read(), { state: "none" });
  one.write(id, null);
  assert.equal(storage.values.get("lahe.style.v1:rev-1:/docs/b.html"), '{"id":"sample","name":null}');
  one.clear();
  assert.equal(storage.values.size, 1);
  assert.deepEqual(kept(storage, "/docs/a.html", "rev-2").read(), { state: "none" });
});

test("reading gives kept, none or unreadable", () => {
  const read = (value: string): unknown => kept(fakeStorage({ [KEY]: value })).read();
  assert.deepEqual(read('{"id":"sample","name":"Sample"}'), { state: "kept", id: "sample", name: "Sample" });
  assert.deepEqual(read("sample"), { state: "kept", id: "sample", name: null });
  assert.deepEqual(read('{"id":"sample","name":"Bad: name"}'), { state: "kept", id: "sample", name: null });
  for (const bad of ['{"id":"../x"}', "not json {", '{"name":"Sample"}', '"sample"', "Bad Id"]) {
    assert.deepEqual(read(bad), { state: "unreadable" }, bad);
  }
  assert.deepEqual(kept(fakeStorage()).read(), { state: "none" });
});

test("storage that is missing or throws reads none, and writes are lost without throwing", () => {
  const { id, name } = sample();
  const missing = createKeptStyle(() => null, "rev-1", () => "/a");
  const throwing = createKeptStyle(deniedStorage, "rev-1", () => "/a");
  const blocked = createKeptStyle(
    () => {
      throw new Error("blocked");
    },
    "rev-1",
    () => "/a"
  );
  for (const one of [missing, throwing, blocked]) {
    assert.deepEqual(one.read(), { state: "none" });
    assert.doesNotThrow(() => {
      one.write(id, name);
      one.clear();
    });
  }
});

test("with no review id nothing is read or written", () => {
  const storage = fakeStorage();
  const { id, name } = sample();
  const one = kept(storage, "/a", "");
  one.write(id, name);
  one.clear();
  assert.deepEqual(one.read(), { state: "none" });
  assert.deepEqual(storage.writes, []);
});
