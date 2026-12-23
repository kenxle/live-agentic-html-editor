/*
 * read-when: Changing src/server/library/last-worked.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { newestWorkIn } from "../../../../src/server/library/last-worked.ts";

function logOf(t: TestContext, lines: readonly string[]): { readonly file: string; readonly size: number } {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-worked-"));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const file = path.join(folder, "events.jsonl");
  fs.writeFileSync(file, lines.join("\n"));
  return { file, size: fs.statSync(file).size };
}

const at = (second: number): string => new Date(second * 1000).toISOString();
const line = (event: string, second: number): string => JSON.stringify({ event, ts: at(second) });
function visit(...[, i]: [unknown, number]): string {
  return line("page.visited", 100 + i);
}

test("the newest event that is work gives the time", (t) => {
  const log = logOf(t, [line("item.added", 1), line("item.updated", 2), line("page.visited", 3), line("reply.seen", 4), ""]);
  assert.equal(newestWorkIn(log.file, log.size), 2000);
});

test("a torn last line, a line that is no event and one with no time are passed over", (t) => {
  const log = logOf(t, [line("item.added", 5), "7", "[]", JSON.stringify({ event: "item.added" }), "{\"event\":\"item.ad"]);
  assert.equal(newestWorkIn(log.file, log.size), 5000);
});

test("with no work event there is no time", (t) => {
  const log = logOf(t, [line("page.visited", 3), ""]);
  assert.equal(newestWorkIn(log.file, log.size), null);
  assert.equal(newestWorkIn(log.file, 0), null);
});

test("work further back than one piece is found, across the pieces' edges", (t) => {
  const filler = Array.from({ length: 4000 }, visit);
  const log = logOf(t, [line("item.added", 9), ...filler, ""]);
  assert.ok(log.size > 3 * 64 * 1024);
  assert.equal(newestWorkIn(log.file, log.size), 9000);
});

test("the look stops after 5 MiB", (t) => {
  const filler = Array.from({ length: 120000 }, visit);
  const log = logOf(t, [line("item.added", 9), ...filler, ""]);
  assert.ok(log.size > 5 * 1024 * 1024);
  assert.equal(newestWorkIn(log.file, log.size), null);
});

test("a log that cannot be opened is an error, never a time", () => {
  assert.throws(() => newestWorkIn(path.join(os.tmpdir(), "lahe-no-such-log"), 10));
});
