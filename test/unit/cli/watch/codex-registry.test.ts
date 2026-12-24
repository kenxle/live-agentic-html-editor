/*
 * read-when: Changing src/cli/watch/codex-registry.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { codexRegistry, isThreadId } from "../../../../src/cli/watch/codex-registry.ts";
import { tempFolder } from "../file-calls.ts";

const THREAD = "11111111-2222-3333-4444-555555555555";
const NOBODY = 2 ** 22 + 1;

function holder(pid: number, agoMs: number): string {
  return JSON.stringify({ pid, at: new Date(Date.now() - agoMs).toISOString(), nonce: "n" });
}

test("a conversation id is checked before it becomes a file name", (t) => {
  const dir = tempFolder(t);
  for (const thread of ["../x", "", THREAD + "/..", THREAD + "\n", "1111"]) {
    assert.equal(isThreadId(thread), false, thread);
    assert.throws(() => codexRegistry(dir, thread), /not a Codex conversation id/);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("the file keeps the shape an older watcher reads", (t) => {
  const dir = tempFolder(t);
  const registry = codexRegistry(dir, THREAD);
  assert.equal(registry.read(), null);
  registry.write({ pid: 7, sessions: [{ id: "s1", handoffRev: 2 }] });
  const file = path.join(dir, "codex-monitors", THREAD + ".json");
  assert.equal(fs.readFileSync(file, "utf8"), '{"pid":7,"sessions":[{"id":"s1","rev":2}]}\n');
  assert.deepEqual(registry.read(), { pid: 7, sessions: [{ id: "s1", handoffRev: 2 }] });
  fs.writeFileSync(file, '{"pid":null,"sessions":[{"id":"../x","rev":0},{"id":"s2"},3]}');
  assert.deepEqual(registry.read(), { pid: null, sessions: [] });
});

test("a file that cannot be read just now is not taken for none", (t) => {
  const dir = tempFolder(t);
  const registry = codexRegistry(dir, THREAD);
  registry.write({ pid: 7, sessions: [] });
  t.mock.method(fs, "readFileSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.throws(() => registry.read(), /could not read .*EMFILE/);
});

test("the lock is held by one, given back by its holder only, and leaves nothing behind", async (t) => {
  const dir = tempFolder(t);
  const registry = codexRegistry(dir, THREAD);
  const unlock = await registry.lock(0);
  await assert.rejects(registry.lock(0), /another Codex watcher is still starting; retry this command/);
  const waiting = registry.lock(5000);
  unlock();
  const second = await waiting;
  unlock();
  await assert.rejects(registry.lock(0), /still starting/);
  second();
  assert.deepEqual(fs.readdirSync(path.join(dir, "codex-monitors")), []);
});

test("a lock is taken over when its process has ended, or its number is another program's, and never for its age", async (t) => {
  const dir = tempFolder(t);
  const registry = codexRegistry(dir, THREAD);
  registry.write({ pid: null, sessions: [] });
  const lock = path.join(dir, "codex-monitors", THREAD + ".json.lock");
  fs.writeFileSync(lock, holder(NOBODY, 0));
  (await registry.lock(0))();
  fs.writeFileSync(lock, holder(process.pid, 24 * 3600000));
  (await registry.lock(0))();
  fs.symlinkSync(String(NOBODY) + ".0123", lock);
  (await registry.lock(0))();
  fs.symlinkSync(String(process.pid) + ".0123", lock);
  await assert.rejects(registry.lock(0), /still starting/, "a lock an older lahe holds");
});
