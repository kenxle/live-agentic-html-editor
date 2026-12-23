/*
 * read-when: Changing src/server/menu-bar/cutoff.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createCutoff, SUMMARY_FILE } from "../../../../src/server/menu-bar/cutoff.ts";

const T = Date.parse("2026-12-01T10:00:00.000Z");
const HELD = Date.parse("2026-11-01T10:00:00.000Z");

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-cutoff-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const fileIn = (dir: string): string => path.join(dir, SUMMARY_FILE);
const written = (dir: string): string => fs.readFileSync(fileIn(dir), "utf8");
const textFor = (ms: number): string => JSON.stringify({ version: 1, seeded_at: new Date(ms).toISOString() }, null, 2) + "\n";

function refused(code: string): () => never {
  return () => {
    throw Object.assign(new Error(code + ": refused"), { code });
  };
}

test("a missing file is written with the time of the first ask, once", (t) => {
  const dir = folder(t);
  const cutoff = createCutoff({ dir, log: () => undefined });
  assert.equal(cutoff.held(), null);
  assert.equal(fs.existsSync(fileIn(dir)), false);
  assert.equal(cutoff.at(T), T);
  assert.equal(written(dir), textFor(T));
  assert.equal(cutoff.at(T + 5000), T);
  assert.equal(written(dir), textFor(T));
});

test("held() reads what is there and writes nothing", (t) => {
  const dir = folder(t);
  fs.writeFileSync(fileIn(dir), textFor(HELD));
  assert.equal(createCutoff({ dir, log: () => undefined }).held(), HELD);
  assert.equal(written(dir), textFor(HELD));
});

test("a damaged file, or one of another version, is written new", (t) => {
  for (const text of ["{ torn", "[]", '{"version":2,"seeded_at":"2026-01-01T00:00:00.000Z"}', '{"version":1,"seeded_at":"no time"}']) {
    const dir = folder(t);
    fs.writeFileSync(fileIn(dir), text);
    assert.equal(createCutoff({ dir, log: () => undefined }).at(T), T, text);
    assert.equal(written(dir), textFor(T), text);
  }
});

test("a file that cannot be read just now is left alone, and the held time counts", (t) => {
  const dir = folder(t);
  fs.writeFileSync(fileIn(dir), textFor(HELD));
  let refuse = false;
  const lines: string[] = [];
  const cutoff = createCutoff({
    dir,
    log: (line) => lines.push(line),
    readFile: (file, encoding) => (refuse ? refused("EMFILE")() : fs.readFileSync(file, encoding))
  });
  assert.equal(cutoff.at(T), HELD);
  refuse = true;
  assert.equal(cutoff.at(T + 1000), HELD);
  assert.equal(cutoff.at(T + 2000), HELD);
  assert.equal(cutoff.held(), null);
  assert.equal(written(dir), textFor(HELD));
  assert.equal(lines.length, 1, "said once");
  assert.match(lines[0] ?? "", /^summary: summary\.json could not be read just now \(EMFILE: refused\)\. The time it had still counts$/);
});

test("a file that cannot be read with nothing held is an error, and nothing is written", (t) => {
  const dir = folder(t);
  fs.writeFileSync(fileIn(dir), textFor(HELD));
  const cutoff = createCutoff({ dir, log: () => undefined, readFile: refused("EACCES") });
  assert.throws(() => cutoff.at(T), /summary\.json could not be read/);
  assert.equal(written(dir), textFor(HELD));
});

test("a full disk: the time is held, and written when there is room", (t) => {
  const dir = folder(t);
  const real = fs.renameSync;
  let full = true;
  t.mock.method(fs, "renameSync", (from: string, to: string) => {
    if (full && to === fileIn(dir)) refused("ENOSPC")();
    real(from, to);
  });
  const lines: string[] = [];
  const cutoff = createCutoff({ dir, log: (line) => lines.push(line) });
  assert.equal(cutoff.at(T), T);
  assert.equal(cutoff.at(T + 15000), T, "not moved on by a later beat");
  assert.equal(fs.existsSync(fileIn(dir)), false);
  assert.equal(lines.length, 1);
  full = false;
  assert.equal(cutoff.at(T + 30000), T);
  assert.equal(written(dir), textFor(T));
});

test("a folder in the file's place fails the ask", (t) => {
  const dir = folder(t);
  fs.mkdirSync(fileIn(dir));
  assert.throws(() => createCutoff({ dir, log: () => undefined }).at(T), { code: "EISDIR" });
});
