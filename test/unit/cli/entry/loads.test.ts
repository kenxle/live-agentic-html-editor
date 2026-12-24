/*
 * read-when: A command loads more files than it did, or you are changing what src/cli/main.ts or a command imports.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { BIN, CLONE } from "../../../../src/cli/server/clone.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";

const BEFORE = { help: 25, hook: 40, drain: 144 };

const COUNTER = [
  'const { registerHooks } = require("node:module");',
  'const fs = require("node:fs");',
  "const seen = new Set();",
  'registerHooks({ load(url, context, next) { if (url.startsWith("file:")) seen.add(url); return next(url, context); } });',
  'process.on("exit", () => fs.writeFileSync(process.env.LAHE_TEST_LOADED, [...seen].join("\\n")));'
].join("\n");

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-loads-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function loadedBy(t: TestContext, dir: string, argv: readonly string[], input = ""): string[] {
  const scratch = folder(t);
  const counter = path.join(scratch, "count.cjs");
  const out = path.join(scratch, "loaded.txt");
  fs.writeFileSync(counter, COUNTER);
  const ran = childProcess.spawnSync(process.execPath, ["--require", counter, BIN, ...argv], {
    encoding: "utf8",
    input,
    env: { ...process.env, LAHE_TEST_LOADED: out, LAHE_STATE_DIR: dir, LAHE_PAGES_PORT: "0" },
    timeout: 60000
  });
  assert.equal(ran.status, 0, ran.stderr);
  const root = fs.realpathSync(CLONE);
  return fs
    .readFileSync(out, "utf8")
    .split("\n")
    .map((url) => path.relative(root, new URL(url).pathname))
    .filter((file) => !file.startsWith(".."));
}

function commandsIn(files: readonly string[]): string[] {
  return files.filter((file) => file.startsWith("src/cli/commands/")).map((file) => path.basename(file));
}

test("lahe --help loads no command", (t) => {
  const files = loadedBy(t, folder(t), ["--help"]);
  assert.ok(files.includes("src/cli/main.ts"), files.join("\n"));
  assert.deepEqual(commandsIn(files), []);
  assert.ok(files.length <= BEFORE.help, String(files.length) + " files:\n" + files.join("\n"));
});

test("the Stop hook loads its own command only, and no more files than before", (t) => {
  const files = loadedBy(t, folder(t), ["hook", "stop"], JSON.stringify({ session_id: "x", stop_hook_active: false }));
  assert.deepEqual(commandsIn(files), ["hook.ts"]);
  assert.ok(files.length <= BEFORE.hook, String(files.length) + " files:\n" + files.join("\n"));
});

test("a drain loads the status command only, and no more files than before", (t) => {
  const dir = folder(t);
  createStore({ dir }).create({ id: "s_loads" });
  const files = loadedBy(t, dir, ["status", "--session", "s_loads", "--json", "--quiet"]);
  assert.deepEqual(commandsIn(files), ["status.ts"]);
  assert.ok(files.length <= BEFORE.drain, String(files.length) + " files:\n" + files.join("\n"));
});
