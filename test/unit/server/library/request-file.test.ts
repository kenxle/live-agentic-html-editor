/*
 * read-when: Changing src/server/library/request-file.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRequestFile } from "../../../../src/server/library/request-file.ts";
import type { AnswerLine, ExpiryLine, RequestLine } from "../../../../src/server/library/request-file.ts";
import { catalogRequestsPath } from "../../../../src/server/store/state-dir.ts";

const AT = "2026-09-28T16:00:00.000Z";

function line(id: string, review = "r_one"): RequestLine {
  return { id, at: AT, action: "pickup", review, session: "s_doc", for: "s_agent" };
}

const ANSWER: AnswerLine = { id: "cq_a", answered_at: AT, by: "s_agent", status: "done", text: "ok" };
const EXPIRY: ExpiryLine = { id: "cq_a", expired_at: AT, reason: "timeout" };

function opened() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-request-file-"));
  const logged: string[] = [];
  const reads: string[] = [];
  const file = createRequestFile({
    dir,
    log: (entry) => logged.push(entry),
    readFile: (from, encoding) => {
      reads.push(from);
      return fs.readFileSync(from, encoding);
    }
  });
  return { dir, file, logged, reads, path: catalogRequestsPath(dir) };
}

function ids(found: readonly { readonly request: RequestLine }[]): string[] {
  return found.map((entry) => entry.request.id);
}

test("no file reads as no requests, and the first line makes the folder", () => {
  const w = opened();
  assert.deepEqual(w.file.read(), []);
  const dir = path.join(w.dir, "state");
  const made = createRequestFile({ dir, log: () => {} });
  made.append(line("cq_a"));
  assert.equal(fs.readFileSync(catalogRequestsPath(dir), "utf8"), JSON.stringify(line("cq_a")) + "\n");
});

test("one entry for each request, in the order asked; the first request, answer and expiry for an id win", () => {
  const w = opened();
  w.file.append(line("cq_b"));
  w.file.append(line("cq_a"));
  w.file.append(line("cq_b", "r_again"));
  w.file.append(ANSWER);
  w.file.append({ ...ANSWER, text: "second" });
  w.file.append({ ...EXPIRY, id: "cq_b" });
  w.file.append({ ...EXPIRY, id: "cq_b", reason: "monitor_dead" });
  w.file.append({ ...ANSWER, id: "cq_nobody" });
  const found = w.file.read();
  assert.deepEqual(ids(found), ["cq_b", "cq_a"]);
  assert.deepEqual(found[0], { request: line("cq_b"), answer: null, expired: { ...EXPIRY, id: "cq_b" } });
  assert.deepEqual(found[1], { request: line("cq_a"), answer: ANSWER, expired: null });
});

test("an answer and an expiry stand side by side, whichever line came first", () => {
  for (const order of [
    [EXPIRY, ANSWER],
    [ANSWER, EXPIRY]
  ]) {
    const w = opened();
    w.file.append(line("cq_a"));
    for (const entry of order) w.file.append(entry);
    assert.deepEqual(w.file.read(), [{ request: line("cq_a"), answer: ANSWER, expired: EXPIRY }]);
  }
});

test("a line with an id and no known shape is passed over in silence", () => {
  const w = opened();
  const lines = [
    { ...line("cq_1"), action: "delete" },
    { id: "cq_2", at: AT, action: "pickup", review: "r_one", session: "s_doc" },
    { id: "cq_3" },
    line("cq_4")
  ];
  fs.writeFileSync(w.path, lines.map((entry) => JSON.stringify(entry) + "\n").join(""));
  assert.deepEqual(ids(w.file.read()), ["cq_4"]);
  assert.deepEqual(w.logged, []);
});

test("a torn last line is skipped with one log line, however often the file is read", () => {
  const w = opened();
  w.file.append(line("cq_a"));
  fs.appendFileSync(w.path, '{"id":"cq_torn","at":"2026-09-28T16:0');
  assert.deepEqual(ids(w.file.read()), ["cq_a"]);
  w.file.read();
  assert.deepEqual(w.logged, [
    "catalog-requests.jsonl: skipped a torn last line (37 characters); the rest of the queue still reads"
  ]);
});

test("a bad line that ends in a newline is an unreadable line, numbered; blank lines are nothing", () => {
  const w = opened();
  w.file.append(line("cq_a"));
  fs.appendFileSync(w.path, "not json\n\n   \n");
  w.file.read();
  assert.deepEqual(w.logged, [
    "catalog-requests.jsonl: skipped an unreadable line 2 (8 characters); the rest of the queue still reads"
  ]);
});

test("a last line with no newline that is whole JSON counts", () => {
  const w = opened();
  fs.writeFileSync(w.path, JSON.stringify(line("cq_a")));
  assert.deepEqual(ids(w.file.read()), ["cq_a"]);
  assert.deepEqual(w.logged, []);
});

test("a half line, then an append: the half line keeps its bytes and the new line reads", () => {
  const w = opened();
  const half = '{"id":"cq_torn","at":';
  fs.writeFileSync(w.path, half);
  w.file.append(line("cq_a"));
  assert.equal(fs.readFileSync(w.path, "utf8"), half + "\n" + JSON.stringify(line("cq_a")) + "\n");
  assert.deepEqual(ids(w.file.read()), ["cq_a"]);
});

test("a symlinked queue file is refused on read and on write, and its target stays empty", () => {
  const w = opened();
  const elsewhere = path.join(w.dir, "elsewhere");
  fs.writeFileSync(elsewhere, "");
  fs.symlinkSync(elsewhere, path.join(w.dir, "catalog-requests.jsonl"));
  assert.throws(() => w.file.read(), /symlink/);
  assert.throws(() => {
    w.file.append(line("cq_a"));
  }, /symlink/);
  assert.equal(fs.readFileSync(elsewhere, "utf8"), "");
});

test("an unchanged file is not opened again, and a changed one is", () => {
  const w = opened();
  w.file.append(line("cq_a"));
  w.file.read();
  w.file.read();
  w.file.read();
  assert.equal(w.reads.length, 1);
  createRequestFile({ dir: w.dir, log: () => {} }).append(line("cq_b"));
  assert.deepEqual(ids(w.file.read()), ["cq_a", "cq_b"]);
  assert.equal(w.reads.length, 2);
});

test("a file replaced by another of the same size is read again", () => {
  const w = opened();
  w.file.append(line("cq_a"));
  w.file.read();
  const next = path.join(w.dir, "next");
  fs.writeFileSync(next, JSON.stringify(line("cq_b")) + "\n");
  fs.renameSync(next, w.path);
  assert.deepEqual(ids(w.file.read()), ["cq_b"]);
});
