/*
 * read-when: Changing src/server/store/found-file.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { findJson, findOwnJson } from "../../../../src/server/store/found-file.ts";

function folder(t: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-found-"));
  t.after(() => {
    fs.rmSync(made, { recursive: true, force: true });
  });
  return made;
}

function written(t: TestContext, text: string): string {
  const file = path.join(folder(t), "a.json");
  fs.writeFileSync(file, text);
  return file;
}

function refusing(code: string): () => never {
  return () => {
    throw Object.assign(new Error(code + ": refused"), { code });
  };
}

test("a JSON object is read", (t) => {
  assert.deepEqual(findJson(written(t, "{\"a\":1}")), { state: "read", value: { a: 1 } });
});

test("no file is none, and so is a file where a folder of the path should be", (t) => {
  assert.deepEqual(findJson(path.join(folder(t), "a.json")), { state: "none" });
  assert.deepEqual(findJson(path.join(written(t, "{}"), "a.json")), { state: "none" });
});

test("a link to nothing is none", (t) => {
  const link = path.join(folder(t), "a.json");
  fs.symlinkSync(path.join(path.dirname(link), "gone.json"), link);
  assert.deepEqual(findJson(link), { state: "none" });
});

test("torn text, an array, a bare value and a folder in the file's place are damaged", (t) => {
  for (const text of ["{ torn", "[1]", "7", "null"]) assert.deepEqual(findJson(written(t, text)), { state: "damaged" }, text);
  assert.deepEqual(findJson(folder(t)), { state: "damaged" });
});

for (const code of ["EMFILE", "EACCES", "EIO"]) {
  test(code + " is unreadable, with the system's message", () => {
    assert.deepEqual(findJson("a.json", refusing(code)), { state: "unreadable", why: code + ": refused" });
  });
}

test("a file of the state folder is never read through a link", (t) => {
  const real = written(t, "{}");
  const link = path.join(folder(t), "a.json");
  fs.symlinkSync(real, link);
  assert.deepEqual(findOwnJson(link), { state: "damaged" });
  assert.deepEqual(findOwnJson(real), { state: "read", value: {} });
  assert.deepEqual(findOwnJson(real + ".gone"), { state: "none" });
});
