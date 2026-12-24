/*
 * read-when: Changing src/server/http/layer-script.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { loadLibrary } from "../../../../src/server/http/layer-script.ts";

function built(t: TestContext, text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-layer-script-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, "lahe-layer.js");
  fs.writeFileSync(file, text);
  return file;
}

test("a rebuilt layer is served without a restart", (t) => {
  const file = built(t, "// build one\n");
  const script = loadLibrary(file);
  assert.equal(script.source, "// build one\n");
  fs.writeFileSync(file, "// build two, longer\n");
  assert.equal(script.source, "// build two, longer\n");
  assert.equal(script.bytes, 21);
  assert.equal(script.path, file);
});

test("a layer that goes missing during a review is served from the last good bytes, and again when it is back", (t) => {
  const file = built(t, "// build one\n");
  const script = loadLibrary(file);
  fs.renameSync(file, file + ".away");
  assert.equal(script.source, "// build one\n");
  fs.writeFileSync(file, "// build two, longer\n");
  assert.equal(script.source, "// build two, longer\n");
});

test("a layer that cannot be read for a moment is read at the next ask", (t) => {
  const file = built(t, "// build one\n");
  const script = loadLibrary(file);
  fs.writeFileSync(file, "// build two, longer\n");
  const refused = t.mock.method(fs, "readFileSync", () => {
    throw new Error("no file handles");
  });
  assert.equal(script.source, "// build one\n");
  refused.mock.restore();
  assert.equal(script.source, "// build two, longer\n");
});

test("a layer rebuilt while it is first read is not taken for the one that was read", (t) => {
  const file = built(t, "// build one\n");
  const read = fs.readFileSync;
  const once = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof fs.readFileSync>) => {
    const text = read(...args);
    fs.writeFileSync(file, "// build two, longer\n");
    return text;
  });
  const script = loadLibrary(file);
  once.mock.restore();
  assert.equal(script.source, "// build two, longer\n");
});

test("an ask costs one look at the file, and no read while it is the same", (t) => {
  const script = loadLibrary(built(t, "// build one\n"));
  const looks = t.mock.method(fs, "statSync");
  const reads = t.mock.method(fs, "readFileSync");
  for (let i = 0; i < 5; i += 1) assert.equal(script.source, "// build one\n");
  assert.equal(looks.mock.callCount(), 5);
  assert.equal(reads.mock.callCount(), 0);
});

test("a layer that is missing at the start is an error that names the file and the command that builds it", (t) => {
  const file = built(t, "") + ".never";
  assert.throws(() => loadLibrary(file), (error) => error instanceof Error && error.message.includes(file) && /the built library is missing .*npm run build:layer/.test(error.message));
});
