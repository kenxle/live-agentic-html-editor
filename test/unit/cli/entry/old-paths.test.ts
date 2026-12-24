/*
 * read-when: Changing a file at an old path under src/cli/ that only hands on, or the entry of the Codex watcher.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { CLONE } from "../../../../src/cli/server/clone.ts";

const load = createRequire(import.meta.url);

const COMMAND_FILES = [
  "add", "hook", "install", "library", "menubar", "monitor", "reply", "review", "serve", "session", "status", "style", "write"
];
const OLD_PATHS = ["index", "ask_helper", "codex_monitor", ...COMMAND_FILES.map((name) => "commands/" + name)];

test("a require of an old path still works, and finds the new modules", () => {
  for (const name of OLD_PATHS) {
    const found: unknown = load(path.join(CLONE, "src", "cli", name + ".js"));
    assert.equal(Object.prototype.toString.call(found), "[object Module]", name);
  }
});

test("each command file at its old path hands on the usage and the run of the new one", async () => {
  for (const name of COMMAND_FILES) {
    const old: unknown = load(path.join(CLONE, "src", "cli", "commands", name + ".js"));
    const now: unknown = await import("../../../../src/cli/commands/" + name + ".ts");
    assert.ok(typeof old === "object" && old !== null && typeof now === "object" && now !== null);
    assert.equal(Reflect.get(old, "run"), Reflect.get(now, "run"), name);
    assert.equal(Reflect.get(old, "USAGE"), Reflect.get(now, "USAGE"), name);
  }
});

for (const entry of ["watch/codex-worker.ts", "codex_monitor.js"]) {
  test("the Codex watcher starts when " + entry + " is run", () => {
    const env = { ...process.env };
    delete env["CODEX_THREAD_ID"];
    delete env["CODEX_SESSION_ID"];
    const ran = childProcess.spawnSync(process.execPath, [path.join(CLONE, "src", "cli", entry)], { encoding: "utf8", env, timeout: 60000 });
    assert.equal(ran.status, 4, ran.stderr);
    assert.notEqual(ran.stderr, "");
  });
}
