/*
 * read-when: Changing src/cli/hook/transcript.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { CHUNK_BYTES, scanTranscript, TRANSCRIPT_CAP_BYTES } from "../../../../src/cli/hook/transcript.ts";
import { tempFolder } from "../file-calls.ts";

const OURS = "s_0123456789abcdef";
const OTHER = "s_fedcba9876543210";

function transcript(t: TestContext, text: string): string {
  const file = path.join(tempFolder(t), "session.jsonl");
  fs.writeFileSync(file, text);
  return file;
}

function printed(output: string): string {
  return JSON.stringify({ type: "tool_result", content: output }) + "\n";
}

test("the transcript scan reads the last 32 MB at most, from the end", (t) => {
  assert.equal(TRANSCRIPT_CAP_BYTES, 32 * 1024 * 1024);
  const text = printed("lahe monitor --session " + OTHER) + printed("x".repeat(500000)) + printed("lahe monitor --session " + OURS);
  const file = transcript(t, text);
  assert.deepEqual([...scanTranscript(file, { capBytes: Math.floor(text.length / 2) }).keys()], [OURS], "only the last cap bytes are read");
  assert.deepEqual([...scanTranscript(file, { capBytes: text.length }).keys()].sort(), [OURS, OTHER]);
});

test("a match that straddles a chunk boundary is still found", (t) => {
  const line = printed("lahe monitor --session " + OURS);
  const boundary = line.indexOf(OURS) + 5;
  const file = transcript(t, line + "y".repeat(CHUNK_BYTES - (line.length - boundary)));
  assert.equal(fs.statSync(file).size - CHUNK_BYTES, boundary, "the last piece begins inside the id");
  assert.deepEqual([...scanTranscript(file).keys()], [OURS]);
});

test("a folder and a handoff number are taken from the lines that print them", (t) => {
  const file = transcript(
    t,
    printed("lahe monitor --session " + OURS + " --session " + OTHER + " --state-dir '/a folder/x'") +
      printed("agent session " + OTHER + " taken over explicitly; shared helper already running\n  handoff   2  (older)")
  );
  assert.deepEqual(
    scanTranscript(file),
    new Map([
      [OURS, { stateDirs: new Set(["/a folder/x"]), takeoverRevs: new Set() }],
      [OTHER, { stateDirs: new Set(["/a folder/x"]), takeoverRevs: new Set([2]) }]
    ])
  );
});

test("an id that is longer than a safe one is nobody's session: it becomes a path", (t) => {
  assert.equal(scanTranscript(transcript(t, printed("lahe monitor --session s_" + "a".repeat(62)))).size, 1);
  const tooLong = "s_" + "b".repeat(63);
  for (const claimed of ["session   " + tooLong + "  (started for this agent)", "lahe monitor --session ../" + OURS]) {
    assert.equal(scanTranscript(transcript(t, printed(claimed))).size, 0, claimed);
  }
});
