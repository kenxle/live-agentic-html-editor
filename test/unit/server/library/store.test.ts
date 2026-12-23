/*
 * read-when: Changing src/server/library/store.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { catalogPath, createCatalogStore } from "../../../../src/server/library/store.ts";
import { NAME_MAX } from "../../../../src/server/sessions/session-names.ts";

const AT = "2026-09-28T16:20:00.000Z";

function tempState(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-catalog-store-")), "state");
}

function opened() {
  const dir = tempState();
  return { dir, store: createCatalogStore({ dir }) };
}

function written(dir: string, value: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(catalogPath(dir), JSON.stringify(value));
}

function dataOf(dir: string) {
  const read = createCatalogStore({ dir }).read();
  assert.ok(read.ok);
  return read.data;
}

test("a state dir with no catalog.json reads as no stars and no names", () => {
  assert.deepEqual(dataOf(tempState()), { schema: 1, stars: {}, names: {}, session_names: {} });
});

test("a star is written, read back, and removed by unstarring", () => {
  const w = opened();
  assert.equal(w.store.setStars(["r_alpha1"], true, AT).ok, true);
  assert.deepEqual(dataOf(w.dir).stars, { r_alpha1: AT });
  assert.equal(w.store.setStars(["r_alpha1"], false, AT).ok, true);
  assert.deepEqual(dataOf(w.dir).stars, {});
});

test("the file is owner-only and keeps its shape", () => {
  const w = opened();
  w.store.setStars(["r_alpha1"], true, AT);
  w.store.setNames(["r_alpha1"], "Brief");
  const file = catalogPath(w.dir);
  assert.equal(path.basename(file), "catalog.json");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const expected = { schema: 1, stars: { r_alpha1: AT }, names: { r_alpha1: "Brief" }, session_names: {} };
  assert.equal(fs.readFileSync(file, "utf8"), JSON.stringify(expected, null, 2) + "\n");
});

test("an unsafe review or session id is refused before anything is read", () => {
  const dir = tempState();
  let reads = 0;
  const store = createCatalogStore({
    dir,
    readFile: () => {
      reads += 1;
      return "";
    }
  });
  assert.throws(() => store.setStars(["../etc"], true, AT), /unsafe review id/);
  assert.throws(() => store.setNames(["a/b"], "x"), /unsafe review id/);
  assert.throws(() => store.setSessionName("..", "x"), /unsafe session id/);
  assert.equal(reads, 0);
  assert.equal(fs.existsSync(catalogPath(dir)), false);
});

for (const [label, bytes] of [
  ["not JSON", "{ this is not json"],
  ["the wrong schema", JSON.stringify({ schema: 2, stars: {} })],
  ["stars that are not an object", JSON.stringify({ schema: 1, stars: [] })],
  ["names that are a list", JSON.stringify({ schema: 1, stars: {}, names: ["nope"] })],
  ["session names that are a list", JSON.stringify({ schema: 1, stars: {}, session_names: [] })]
] as const) {
  test("a catalog.json that is " + label + " reads as unreadable, and every write is refused with its bytes unchanged", () => {
    const dir = tempState();
    fs.mkdirSync(dir, { recursive: true });
    const file = catalogPath(dir);
    fs.writeFileSync(file, bytes);
    const store = createCatalogStore({ dir });
    for (const attempt of [
      () => store.read(),
      () => store.setStars(["r_alpha1"], true, AT),
      () => store.setNames(["r_alpha1"], "x"),
      () => store.setSessionName("s_one", "x")
    ]) {
      const result = attempt();
      assert.ok(!result.ok);
      assert.equal(result.code, "PROTO_CATALOG_UNREADABLE");
    }
    assert.equal(fs.readFileSync(file, "utf8"), bytes);
  });
}

test("a symlinked catalog.json is refused, not followed", () => {
  const dir = tempState();
  fs.mkdirSync(dir, { recursive: true });
  const elsewhere = path.join(path.dirname(dir), "elsewhere.json");
  const bytes = JSON.stringify({ schema: 1, stars: {} });
  fs.writeFileSync(elsewhere, bytes);
  fs.symlinkSync(elsewhere, path.join(dir, "catalog.json"));
  const store = createCatalogStore({ dir });
  assert.equal(store.read().ok, false);
  const refused = store.setStars(["r_alpha1"], true, AT);
  assert.ok(!refused.ok);
  assert.equal(refused.code, "PROTO_CATALOG_UNREADABLE");
  assert.equal(fs.readFileSync(elsewhere, "utf8"), bytes);
});

test("a name is written, read back, and cleared by an empty name", () => {
  const w = opened();
  const named = w.store.setNames(["r_alpha1"], "Coach brief, v2");
  assert.ok(named.ok);
  assert.equal(named.name, "Coach brief, v2");
  assert.deepEqual(dataOf(w.dir).names, { r_alpha1: "Coach brief, v2" });
  const cleared = w.store.setNames(["r_alpha1"], "");
  assert.ok(cleared.ok);
  assert.equal(cleared.name, null);
  assert.deepEqual(dataOf(w.dir).names, {});
});

test("a name is cut to the session name's limit and loses control characters", () => {
  const w = opened();
  w.store.setNames(["r_alpha1"], "a\u0000b\u202ec\n" + "x".repeat(200));
  const name = dataOf(w.dir).names["r_alpha1"];
  assert.ok(typeof name === "string");
  assert.equal(name.length, NAME_MAX);
  assert.ok(name.startsWith("abcx"), JSON.stringify(name));
});

test("a catalog.json from before names reads as no names", () => {
  const w = opened();
  written(w.dir, { schema: 1, stars: { r_alpha1: AT } });
  assert.deepEqual(dataOf(w.dir), { schema: 1, stars: { r_alpha1: AT }, names: {}, session_names: {} });
});

test("a session name is kept apart from review names, by the same rule, and cleared by an empty name", () => {
  const w = opened();
  const named = w.store.setSessionName("s_one", "Briefing app \u0000work");
  assert.ok(named.ok);
  assert.equal(named.name, "Briefing app work");
  assert.deepEqual(dataOf(w.dir).session_names, { s_one: "Briefing app work" });
  assert.deepEqual(dataOf(w.dir).names, {});
  w.store.setSessionName("s_one", "");
  assert.deepEqual(dataOf(w.dir).session_names, {});
});

test("a write keeps the other entries in order, carries a value that is not text, and drops an unknown top key", () => {
  const w = opened();
  written(w.dir, { schema: 1, stars: { r_b: 5, r_a: AT }, reopened: { s_one: {} } });
  const read = w.store.read();
  assert.ok(read.ok);
  assert.equal("reopened" in read.data, false);
  w.store.setStars(["r_b"], true, AT);
  w.store.setStars(["r_c"], true, AT);
  assert.deepEqual(Object.keys(dataOf(w.dir).stars), ["r_b", "r_a", "r_c"]);
  written(w.dir, { schema: 1, stars: { r_b: 5 }, reopened: {} });
  w.store.setNames(["r_alpha1"], "Brief");
  const onDisk: unknown = JSON.parse(fs.readFileSync(catalogPath(w.dir), "utf8"));
  assert.deepEqual(onDisk, { schema: 1, stars: { r_b: 5 }, names: { r_alpha1: "Brief" }, session_names: {} });
});

test("a star or a name for many reviews is one write, and a refused write leaves every byte", (t) => {
  const w = opened();
  const ids = [...Array(31).keys()].map((index) => "r_" + String(index));
  w.store.setStars(["r_first"], true, AT);
  const writes: string[] = [];
  const real = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (file: string, data: string, options: fs.WriteFileOptions) => {
    writes.push(file);
    real(file, data, options);
  });
  assert.equal(w.store.setStars(ids, true, AT).ok, true);
  assert.equal(writes.length, 1);
  assert.equal(Object.keys(dataOf(w.dir).stars).length, 32);
  const named = w.store.setNames(ids, "Brief");
  assert.ok(named.ok);
  assert.equal(named.name, "Brief");
  assert.equal(writes.length, 2);
  assert.equal(Object.keys(dataOf(w.dir).names).length, 31);
  t.mock.restoreAll();
  const before = fs.readFileSync(catalogPath(w.dir), "utf8");
  t.mock.method(fs, "writeFileSync", () => {
    throw new Error("ENOSPC: full");
  });
  assert.throws(() => w.store.setStars(ids, false, AT), /ENOSPC/);
  assert.equal(fs.readFileSync(catalogPath(w.dir), "utf8"), before);
});

test("an unsafe id anywhere in the list refuses the whole write", () => {
  const w = opened();
  assert.throws(() => w.store.setStars(["r_fine", "../etc"], true, AT), /unsafe review id/);
  assert.deepEqual(dataOf(w.dir).stars, {});
});
