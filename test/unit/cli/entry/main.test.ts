/*
 * read-when: Changing src/cli/main.ts, or when one of these tests fails.
 * not-for: What one command does; see the tests of its folder.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { COMMAND_NAMES, COMMANDS, main, USAGE } from "../../../../src/cli/main.ts";
import { BIN, CLONE } from "../../../../src/cli/server/clone.ts";

interface Ran {
  readonly code: number | null;
  readonly out: string;
  readonly err: string;
}

function lahe(argv: readonly string[], env: Readonly<Record<string, string>> = {}): Ran {
  const inherited = { ...process.env };
  delete inherited["CODEX_THREAD_ID"];
  delete inherited["CODEX_SESSION_ID"];
  const ran = childProcess.spawnSync(process.execPath, [BIN, ...argv], { encoding: "utf8", env: { ...inherited, ...env }, timeout: 60000 });
  return { code: ran.status, out: ran.stdout, err: ran.stderr };
}

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-entry-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("the commands are listed in the order of the usage", () => {
  assert.deepEqual(COMMAND_NAMES, [
    "serve", "review", "write", "session", "add", "status", "reply", "monitor", "library", "style", "install", "uninstall", "menubar", "hook"
  ]);
});

test("each command loads as something with a usage and a run", async () => {
  for (const name of COMMAND_NAMES) {
    const command = await COMMANDS[name]();
    assert.equal(typeof command.run, "function", name);
    assert.match(command.USAGE, /usage: lahe/, name);
  }
});

test("no command prints the usage and exits 4, and --help exits 0", () => {
  assert.deepEqual(lahe([]), { code: 4, out: USAGE + "\n", err: "" });
  for (const flag of ["--help", "-h", "help"]) assert.deepEqual(lahe([flag]), { code: 0, out: USAGE + "\n", err: "" }, flag);
});

test("an unknown command is named on standard error, with the usage", () => {
  for (const name of ["nope", "__proto__", "constructor"]) {
    assert.deepEqual(lahe([name]), { code: 4, out: "", err: "lahe: unknown command " + JSON.stringify(name) + "\n\n" + USAGE + "\n" });
  }
});

test("--version prints the version of package.json", () => {
  const found: unknown = JSON.parse(fs.readFileSync(path.join(CLONE, "package.json"), "utf8"));
  assert.ok(typeof found === "object" && found !== null && "version" in found);
  for (const flag of ["--version", "-v", "version"]) assert.deepEqual(lahe([flag]), { code: 0, out: String(found.version) + "\n", err: "" });
});

test("a bare monitor inside Codex becomes a monitor with --codex", (t) => {
  const dir = folder(t);
  const argv = ["monitor", "--session", "s_none", "--state-dir", dir];
  assert.match(lahe(argv, { CODEX_THREAD_ID: "../x" }).err, /^lahe monitor --codex: CODEX_THREAD_ID/);
  assert.match(lahe(argv, { CODEX_SESSION_ID: "../x" }).err, /^lahe monitor --codex: CODEX_THREAD_ID/);
  assert.doesNotMatch(lahe(argv).err, /--codex/);
});

test("main reads the Codex conversation from the environment it is given", async (t) => {
  const dir = folder(t);
  let err = "";
  t.mock.method(process.stderr, "write", (chunk: unknown) => {
    err += String(chunk);
    return true;
  });
  const code = await main(["monitor", "--session", "s_none", "--state-dir", dir], { CODEX_THREAD_ID: "../x" });
  t.mock.restoreAll();
  assert.equal(code, 4);
  assert.match(err, /^lahe monitor --codex: /);
});
