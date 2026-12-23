/*
 * read-when: Changing src/server/library/launch.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createLauncher } from "../../../../src/server/library/launch.ts";
import type { LauncherOptions, StartProcess } from "../../../../src/server/library/launch.ts";

const ID = "cq_0123456789abcdef";

interface Call {
  readonly command: string;
  readonly args: readonly string[];
  readonly shell: unknown;
}

interface Ending {
  readonly code?: number;
  readonly stderr?: string;
  readonly error?: string;
}

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-launch-"));
}

function starting(ending: Ending, calls: Call[]): StartProcess {
  return (command, args, options) => {
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
    calls.push({ command, args, shell: options.shell });
    setImmediate(() => {
      if (ending.error !== undefined) {
        child.emit("error", new Error(ending.error));
        return;
      }
      if (ending.stderr !== undefined) child.stderr.emit("data", ending.stderr);
      child.emit("close", ending.code ?? 0);
    });
    return child;
  };
}

function launcherFor(ending: Ending = {}, options: Partial<LauncherOptions> = {}) {
  const dir = options.dir ?? tempDir();
  const calls: Call[] = [];
  const logged: string[] = [];
  const launcher = createLauncher({
    enabled: true,
    platform: "darwin",
    host: "claude",
    spawn: starting(ending, calls),
    log: (line) => logged.push(line),
    ...options,
    dir
  });
  return { dir, calls, logged, launcher };
}

test("direct launch is only on a Mac, and the launcher names its host", () => {
  const dir = tempDir();
  const spawn = starting({}, []);
  assert.equal(createLauncher({ dir, enabled: true, platform: "darwin", spawn }).available(), true);
  assert.equal(createLauncher({ dir, enabled: true, platform: "linux", spawn }).available(), false);
  assert.equal(createLauncher({ dir, enabled: false, platform: "darwin", spawn }).available(), false);
  const codex = createLauncher({ dir, enabled: true, platform: "darwin", host: "codex", spawn });
  assert.deepEqual(codex.describe(), { direct: true, host: "codex" });
});

test("the host is claude or codex, whatever else is asked for", (t) => {
  const saved = process.env["LAHE_LAUNCH_HOST"];
  t.after(() => {
    if (saved === undefined) delete process.env["LAHE_LAUNCH_HOST"];
    else process.env["LAHE_LAUNCH_HOST"] = saved;
  });
  const hostFor = (host?: string) => launcherFor({}, { host }).launcher.describe().host;
  assert.equal(hostFor("bash -c x"), "claude");
  process.env["LAHE_LAUNCH_HOST"] = "codex";
  assert.equal(hostFor(undefined), "codex");
  process.env["LAHE_LAUNCH_HOST"] = "bash -c x";
  assert.equal(hostFor(undefined), "claude");
});

test("a state folder under the temp folder never launches unless told to", (t) => {
  const saved = process.env["LAHE_DIRECT_LAUNCH"];
  t.after(() => {
    if (saved !== undefined) process.env["LAHE_DIRECT_LAUNCH"] = saved;
  });
  delete process.env["LAHE_DIRECT_LAUNCH"];
  const spawn = starting({}, []);
  const available = (dir: string) => createLauncher({ dir, platform: "darwin", spawn }).available();
  assert.equal(available(tempDir()), false);
  assert.equal(available("/lahe-no-such-folder/state"), true);
  process.env["LAHE_DIRECT_LAUNCH"] = "off";
  assert.equal(available("/lahe-no-such-folder/state"), false);
});

test("launch runs osascript with the fixed script, then the host and two files, with no shell", async () => {
  const w = launcherFor();
  const result = await w.launcher.launch({ id: ID }, "Please take over my review.", "/Users/me/project");
  assert.deepEqual(result, { ok: true, text: "Launched claude in a new Terminal window." });
  const [call] = w.calls;
  assert.ok(call);
  assert.equal(call.command, "osascript");
  assert.equal(call.shell, false);
  const handoffFile = path.join(w.dir, "launches", ID + ".handoff.txt");
  const folderFile = path.join(w.dir, "launches", ID + ".folder.txt");
  assert.deepEqual(call.args.slice(-3), ["claude", handoffFile, folderFile]);
  assert.equal(fs.readFileSync(handoffFile, "utf8"), "Please take over my review.");
  assert.equal(fs.readFileSync(folderFile, "utf8"), "/Users/me/project\n");
  for (const file of [handoffFile, folderFile]) assert.equal(fs.statSync(file).mode & 0o777, 0o600, file);
  const script = call.args.slice(0, -3);
  assert.equal(
    script.every((arg, index) => index % 2 === 1 || arg === "-e"),
    true
  );
  assert.ok(script.includes('do script "cd " & (quoted form of dir) & " && " & (quoted form of (item 1 of argv)) & " " & (quoted form of msg)'));
  assert.equal(call.args.some((arg) => arg.includes("Please take over") || arg.includes("/Users/me/project")), false);
  assert.deepEqual(w.logged, ["catalog launch " + ID + ": opened claude in /Users/me/project"]);
});

test("with no folder the script has no cd, and the row's text says so", async () => {
  const w = launcherFor();
  const result = await w.launcher.launch({ id: ID }, "msg", null);
  assert.deepEqual(result, {
    ok: true,
    text: "Launched claude in a new Terminal window. It started in its default folder, since this document has no project folder on record."
  });
  const args = w.calls[0]?.args ?? [];
  assert.equal(args.at(-2), "claude");
  assert.equal(args.some((arg) => arg.includes("cd ")), false);
  assert.equal(fs.existsSync(path.join(w.dir, "launches", ID + ".folder.txt")), false);
  assert.deepEqual(w.logged, ["catalog launch " + ID + ": opened claude in its default folder"]);
});

for (const [label, ending, why] of [
  ["an exit with a message", { code: 1, stderr: "execution error: nope (-1743)\nmore\n" }, "execution error: nope (-1743)"],
  ["an exit with no message", { code: 2 }, "osascript exited 2"],
  ["a start that fails", { error: "spawn osascript ENOENT" }, "spawn osascript ENOENT"]
] as const) {
  test(label + " is reported, not thrown", async () => {
    const w = launcherFor(ending);
    const result = await w.launcher.launch({ id: ID }, "msg", "/x");
    assert.deepEqual(result, { ok: false, text: "Couldn't open a Terminal window: " + why });
  });
}

test("a Terminal that did not answer in time is not called a failure", async () => {
  const w = launcherFor({ code: 1, stderr: "execution error: Terminal got an error: AppleEvent timed out. (-1712)\n" });
  assert.deepEqual(await w.launcher.launch({ id: ID }, "msg", "/x"), {
    ok: true,
    text: "Asked Terminal to open claude, and it has not answered yet. Look for the new window before you launch again."
  });
  assert.deepEqual(w.logged, ["catalog launch " + ID + ": asked claude in /x, and Terminal has not answered"]);
});

test("a start that throws is reported, not thrown", async () => {
  const w = launcherFor(
    {},
    {
      spawn: () => {
        throw new Error("boom");
      }
    }
  );
  assert.deepEqual(await w.launcher.launch({ id: ID }, "msg", null), {
    ok: false,
    text: "Couldn't open a Terminal window: boom"
  });
});

test("off a Mac nothing is written or started", async () => {
  const w = launcherFor({}, { platform: "linux" });
  assert.deepEqual(await w.launcher.launch({ id: ID }, "msg", null), {
    ok: false,
    text: "Couldn't open a Terminal window: this is not a Mac"
  });
  assert.equal(w.calls.length, 0);
  assert.deepEqual(fs.readdirSync(w.dir), []);
});

test("an unsafe request id writes nothing and starts nothing", async () => {
  const w = launcherFor();
  assert.deepEqual(await w.launcher.launch({ id: "../x" }, "msg", "/x"), {
    ok: false,
    text: "Couldn't open a Terminal window: bad request id"
  });
  assert.equal(w.calls.length, 0);
  assert.deepEqual(fs.readdirSync(w.dir), []);
});

for (const planted of ["launches", "launches/" + ID + ".handoff.txt", "launches/" + ID + ".folder.txt"]) {
  test("a symlink at " + planted + " refuses the launch, and nothing outside is written", async () => {
    const w = launcherFor();
    const outside = tempDir();
    const at = path.join(w.dir, planted);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    const target = planted === "launches" ? outside : path.join(outside, "target");
    fs.symlinkSync(target, at);
    const result = await w.launcher.launch({ id: ID }, "msg", "/x");
    assert.equal(result.ok, false);
    assert.match(result.text, /symlink/);
    assert.equal(w.calls.length, 0);
    assert.deepEqual(fs.readdirSync(outside), []);
  });
}
