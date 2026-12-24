/*
 * read-when: Changing src/cli/watch/watch-args.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseWatch } from "../../../../src/cli/watch/watch-args.ts";
import type { WatchArgs } from "../../../../src/cli/watch/watch-args.ts";

function read(...argv: string[]): WatchArgs {
  const parsed = parseWatch(argv);
  assert.equal(parsed.state, "ok", JSON.stringify(parsed));
  return parsed.args;
}

function refused(...argv: string[]): string {
  const parsed = parseWatch(argv);
  assert.equal(parsed.state, "bad", JSON.stringify(parsed));
  return parsed.message;
}

test("monitor requires a session id and a sane interval", () => {
  assert.equal(refused(), "--session is required");
  for (const seconds of ["0", "3601", "1.5", "x"]) {
    assert.equal(refused("--session", "s_owner", "--interval", seconds), "--interval must be an integer from 1 through 3600");
  }
  assert.equal(read("--session", "s_owner").intervalSeconds, 15);
  assert.equal(read("--session", "s_owner", "--interval", "7").intervalSeconds, 7);
  assert.deepEqual(read("--session", "s_owner", "--seen-file", "/tmp/seen").sessions, ["s_owner"], "taken, and no longer taught");
});

test("--session may be given more than once", () => {
  assert.deepEqual(read("--session", "s_a", "--session", "s_b").sessions, ["s_a", "s_b"]);
  assert.deepEqual(read("--session", "s_a", "--session", "s_a").sessions, ["s_a"], "a repeated id is watched once");
  assert.match(refused("--session", "s_a", "--session", "../x"), /^--session must be a safe id: /);
});

test("a handoff number belongs to the session before it", () => {
  const args = read("--session", "s_codex", "--session", "s_other", "--session", "s_codex", "--handoff-rev", "2");
  assert.deepEqual([...args.handoffRevisions], [["s_codex", 2]]);
  const message = "--handoff-rev needs a non-negative integer after its --session";
  assert.equal(refused("--handoff-rev", "2", "--session", "s"), message);
  assert.equal(refused("--session", "s", "--handoff-rev", "-1"), message);
});

test("help wins over a mistake after it, and a mistake over help after it", () => {
  assert.equal(parseWatch(["--help", "--bogus"]).state, "help");
  assert.equal(refused("--bogus", "--help"), 'unknown option "--bogus"');
  assert.equal(refused("--session"), "--session needs a value");
});
