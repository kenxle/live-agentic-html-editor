/*
 * read-when: Changing src/cli/reply/reply-args.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseReply } from "../../../../src/cli/reply/reply-args.ts";

const ONE = ["--item", "itm_x", "--rev", "1", "--status", "question", "--text", "t"];

function complaint(argv: readonly string[]): string {
  const parsed = parseReply(argv);
  assert.equal(parsed.state, "bad", argv.join(" "));
  return parsed.message;
}

test("--batch together with a single-form flag is refused", () => {
  for (const flags of [
    ["--item", "itm_a"],
    ["--rev", "1"],
    ["--status", "handled"],
    ["--text", "hi"],
    ["--reason", "no"],
    ["--file", "a.md"],
    ["--needs-see"],
    ["--proofread"],
    ["--suggest", "0", "a", "b"]
  ]) {
    assert.match(complaint(["--review", "rev_a", "--batch", ...flags]), new RegExp("--batch.*cannot be combined with " + String(flags[0])));
  }
  assert.deepEqual(parseReply(["--review", "rev_a", "--batch", "--agent", "claude", "--session", "s_one"]), {
    state: "ok",
    args: { kind: "batch", where: { review: "rev_a", agent: "claude", session: "s_one", stateDir: null } }
  });
});

test("--suggest needs a whole-number block", () => {
  assert.match(complaint(["--review", "rev_a", ...ONE, "--proofread", "--suggest", "one", "a", "b"]), /--suggest/);
});

test("a review, a session, an agent or an item that is no safe id is refused: each becomes a path", () => {
  for (const bad of ["../x", "a/b", ".hidden", "a b"]) {
    assert.match(complaint(["--review", bad, ...ONE]), /--review must be a safe id/);
    assert.match(complaint(["--review", bad, "--batch"]), /--review must be a safe id/);
    for (const form of [ONE, ["--batch"]]) {
      assert.match(complaint(["--review", "rev_a", ...form, "--session", bad]), /--session must be a safe id/);
      assert.match(complaint(["--review", "rev_a", ...form, "--agent", bad]), /--agent names a file too/);
    }
    assert.match(complaint(["--review", "rev_a", "--rev", "1", "--status", "handled", "--item", bad]), /--item must be an item id/);
  }
});
