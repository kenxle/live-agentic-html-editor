/*
 * read-when: Changing src/server/library/attach.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readAttach, writeAttach } from "../../../../src/server/library/attach.ts";
import { catalogAttachPath } from "../../../../src/server/store/state-dir.ts";

const T0 = Date.parse("2026-09-28T16:00:00.000Z");

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-attach-"));
}

test("the attach file has the documented shape, and the later of two attaches wins", () => {
  const dir = tempDir();
  writeAttach(dir, "s_first", T0);
  const made = writeAttach(dir, "s_other", T0 + 5);
  const onDisk = fs.readFileSync(catalogAttachPath(dir), "utf8");
  assert.equal(onDisk, JSON.stringify({ schema: 1, session: "s_other", at: new Date(T0 + 5).toISOString() }) + "\n");
  assert.deepEqual(readAttach(dir), made);
});

test("an unsafe session id is refused and nothing is written", () => {
  const dir = path.join(tempDir(), "state");
  assert.throws(() => writeAttach(dir, "../x", T0), /invalid agent session id "\.\.\/x"/);
  assert.equal(fs.existsSync(dir), false);
});

test("no file, a broken one, another schema or an unsafe id read as no attach", () => {
  const dir = tempDir();
  assert.equal(readAttach(dir), null);
  for (const bytes of ["{not json", "null", "[]", '{"schema":2,"session":"s_one"}', '{"schema":1,"session":"../x"}']) {
    fs.writeFileSync(catalogAttachPath(dir), bytes);
    assert.equal(readAttach(dir), null, bytes);
  }
});

test("a time that is not text reads as none", () => {
  const dir = tempDir();
  fs.writeFileSync(catalogAttachPath(dir), '{"schema":1,"session":"s_one","at":5}');
  assert.deepEqual(readAttach(dir), { schema: 1, session: "s_one", at: null });
});
