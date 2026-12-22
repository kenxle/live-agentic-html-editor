/*
 * read-when: Changing src/server/system/state-id.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  differentFolderSentence,
  readToken,
  stateFolderMismatch,
  stateToken
} from "../../../../src/server/system/state-id.ts";

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-state-id-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("a folder gets one random owner-only token, and keeps it", (t) => {
  const dir = path.join(tempDir(t), "state");
  assert.deepEqual(readToken(dir), { state: "missing" });
  const token = stateToken(dir);
  assert.match(String(token), /^[0-9a-f]{32}$/);
  assert.equal(stateToken(dir), token);
  assert.deepEqual(readToken(dir), { state: "token", token });
  assert.equal(fs.readFileSync(path.join(dir, "state-id"), "utf8"), String(token) + "\n");
  assert.equal(fs.statSync(path.join(dir, "state-id")).mode & 0o777, 0o600);
  assert.notEqual(stateToken(path.join(tempDir(t), "other")), token);
});

test("of two processes starting at once, both read the winner's token", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "state-id");
  const realWrite = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", () => {
    realWrite(file, "winner\n");
    throw Object.assign(new Error("exists"), { code: "EEXIST" });
  });
  assert.equal(stateToken(dir), "winner");
});

test("an empty token file, or one that can be neither read nor written, gives no token", (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, "state-id"), "");
  assert.deepEqual(readToken(dir), { state: "unreadable" });
  assert.equal(stateToken(dir), null);
  fs.rmSync(path.join(dir, "state-id"));
  fs.mkdirSync(path.join(dir, "state-id"));
  assert.deepEqual(readToken(dir), { state: "unreadable" });
  assert.equal(stateToken(dir), null);
});

test("another folder is said only when the server and this folder both gave a token", (t) => {
  const dir = tempDir(t);
  const mine = stateToken(dir);
  assert.equal(stateFolderMismatch(dir, { state_id: mine }), false);
  assert.equal(stateFolderMismatch(dir, { state_id: "another" }), true);
  for (const live of [null, undefined, "text", {}, { state_id: "" }, { state_id: 7 }]) {
    assert.equal(stateFolderMismatch(dir, live), false, JSON.stringify(live));
  }
  fs.rmSync(path.join(dir, "state-id"));
  fs.mkdirSync(path.join(dir, "state-id"));
  assert.equal(stateFolderMismatch(dir, { state_id: "another" }), false);
});

test("the sentence a command prints for another folder", () => {
  assert.equal(
    differentFolderSentence("127.0.0.1", 7817, "/x/state"),
    "the helper on 127.0.0.1:7817 uses a different state folder than /x/state. Point this command at that helper's folder (--state-dir, or LAHE_STATE_DIR), or use another --port"
  );
});
