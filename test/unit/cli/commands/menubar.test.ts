/*
 * read-when: Changing lahe menubar, or when one of these tests fails.
 * not-for: The app and its build; see test/unit/menubar_cli.test.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { run, USAGE } from "../../../../src/cli/commands/menubar.ts";
import type { MenuBarOptions } from "../../../../src/cli/commands/menubar.ts";
import { folder } from "../server/rig.ts";

async function menubar(argv: readonly string[], seams: MenuBarOptions = {}): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, { ...seams, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
}

test("each kind of bad usage has its own words and exits 4", async () => {
  for (const [argv, words] of [
    [[], "say show or rebuild"],
    [["show", "rebuild"], 'unknown or incomplete option "rebuild"'],
    [["show", "--state-dir"], 'unknown or incomplete option "--state-dir"']
  ] as const) {
    assert.deepEqual(await menubar(argv), { code: 4, out: "", err: "lahe menubar: " + words + "\n\n" + USAGE + "\n" }, words);
  }
});

test("the checks are the options, the system, then the terminal", async () => {
  assert.deepEqual(await menubar(["show"], { platform: "linux", isTTY: false }), {
    code: 1,
    out: "",
    err: "lahe menubar: the menu bar icon is macOS only.\n"
  });
  const noTerminal = await menubar(["show"], { platform: "darwin", isTTY: false });
  assert.equal(noTerminal.code, 1);
  assert.match(noTerminal.err, /^lahe menubar show needs a terminal/);
});

test("rebuild with nothing installed says so and names no log", async (t) => {
  const ran = await menubar(["rebuild", "--state-dir", folder(t)], { platform: "darwin" });
  assert.equal(ran.code, 1);
  assert.match(ran.err, /^lahe menubar: /);
  assert.doesNotMatch(ran.err, /The old app is unchanged/);
});
