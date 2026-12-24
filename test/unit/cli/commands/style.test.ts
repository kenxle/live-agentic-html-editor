/*
 * read-when: Changing lahe style, or when one of these tests fails.
 * not-for: What a style folder may hold; see test/unit/style_command.test.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { run, USAGE } from "../../../../src/cli/commands/style.ts";
import { folder } from "../server/rig.ts";

async function style(argv: readonly string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, { stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
}

test("--help wins over a bad action", async () => {
  assert.deepEqual(await style(["nope", "--help"]), { code: 0, out: USAGE + "\n", err: "" });
});

test("each kind of bad usage has its own words and exits 4", async () => {
  for (const [argv, words] of [
    [[], "name an action: add or list"],
    [["drop"], 'unknown action "drop"'],
    [["add"], "name the style folder to add"],
    [["list", "x"], "list takes no folders"],
    [["list", "--nope"], 'unknown option "--nope"'],
    [["list", "--state-dir"], "--state-dir needs a value"]
  ] as const) {
    assert.deepEqual(await style(argv), { code: 4, out: "", err: "lahe style: " + words + "\n\n" + USAGE + "\n" }, words);
  }
});

test("list of a state folder with no styles says how to add one", async (t) => {
  assert.deepEqual(await style(["list", "--state-dir", folder(t)]), {
    code: 0,
    out: "no styles installed. Add one with `lahe style add <folder>`.\n",
    err: ""
  });
});

test("a refused folder exits 1, says why with no control characters, and names no styles folder", async (t) => {
  const ran = await style(["add", "no-such\u001bfolder", "--state-dir", folder(t)]);
  assert.equal(ran.code, 1);
  assert.equal(ran.out, "");
  assert.match(ran.err, /^lahe style add: refused no-such[^\u001b]*folder: /);
});
