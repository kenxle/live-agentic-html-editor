/*
 * read-when: Changing src/server/rendering/pandoc-process.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import {
  COMMAND_TIMEOUT_MS,
  PandocPendingError,
  REST_MS,
  runAndWait,
  runBeside,
  TIMEOUT_MS
} from "../../../../src/server/rendering/pandoc-process.ts";
import type { ProcessEnd, RunOptions } from "../../../../src/server/rendering/pandoc-process.ts";
import { alive, SKIP, until } from "./support/stand-in-pandoc.ts";

function folder(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-pandoc-process-"));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function script(t: TestContext, lines: readonly string[]): string {
  const file = path.join(folder(t), "stand-in");
  fs.writeFileSync(file, ["#!/bin/sh", ...lines].join("\n") + "\n", { mode: 0o755 });
  return file;
}

function finished(pid: number | undefined): boolean {
  const seen = childProcess.spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
  return seen === "" || seen.startsWith("Z");
}

async function bothWays(file: string, options: RunOptions = {}): Promise<ProcessEnd> {
  const waited = runAndWait(file, [], options);
  assert.deepEqual(await runBeside(file, [], options), waited, "both ways judge an ending the same");
  return waited;
}

test("the limit beside the helper only stops a runaway, and a command gives up while its caller still listens", () => {
  assert.equal(TIMEOUT_MS, 120000);
  assert.equal(COMMAND_TIMEOUT_MS, 15000);
  assert.ok(COMMAND_TIMEOUT_MS * 3 <= 50000, "two version questions and a render, one after another");
  assert.equal(REST_MS, 60000);
});

test("the pending error is an Error that says whether pandoc ran out of time", () => {
  const ready = Promise.resolve();
  const running = new PandocPendingError(ready, false);
  assert.ok(running instanceof Error);
  assert.equal(running.pending, true);
  assert.equal(running.stalled, false);
  assert.equal(running.ready, ready);
  assert.equal(running.message, "pandoc is still running");
  assert.equal(
    new PandocPendingError(ready, true).message,
    "pandoc did not finish in time, which a heavily loaded machine can cause; try again"
  );
});

test("a clean exit answers with stdout, and reads its input", { skip: SKIP }, async (t) => {
  const file = script(t, ["cat"]);
  assert.deepEqual(await bothWays(file, { input: "caf\u00e9\n" }), { end: "answered", stdout: "caf\u00e9\n" });
});

test("a nonzero exit fails with the first line of stderr, cut at 200 characters, or the status", { skip: SKIP }, async (t) => {
  const said = script(t, ["echo >&2", "echo " + "b".repeat(300) + " >&2", "echo more >&2", "exit 3"]);
  assert.deepEqual(await bothWays(said), { end: "failed", detail: "b".repeat(200) });
  assert.deepEqual(await bothWays(script(t, ["exit 7"])), { end: "failed", detail: "exit 7" });
  assert.deepEqual(await bothWays(script(t, ["kill -SEGV $$"])), { end: "failed", detail: "exit SIGSEGV" });
});

test("a pandoc the system killed is slow, not failed", { skip: SKIP }, async (t) => {
  for (const signal of ["KILL", "TERM"]) {
    assert.deepEqual(await bothWays(script(t, ["kill -" + signal + " $$"])), { end: "slow", started: true }, signal);
  }
});

test("a kill while a large text is still being written is slow, not a broken pipe", { skip: SKIP }, async (t) => {
  const big = "x ".repeat(2 * 1024 * 1024);
  assert.deepEqual(await bothWays(script(t, ["kill -KILL $$"]), { input: big }), { end: "slow", started: true });
});

test("a pandoc past its limit is killed and is slow", { skip: SKIP }, async (t) => {
  const root = folder(t);
  const pids = path.join(root, "pids");
  const file = script(t, ["echo $$ >> " + JSON.stringify(pids), "while :; do sleep 0.05; done"]);
  assert.deepEqual(await bothWays(file, { timeoutMs: 1000 }), { end: "slow", started: true });
  for (const pid of fs.readFileSync(pids, "utf8").split("\n").filter(Boolean).map(Number)) {
    await until(() => !alive(pid));
  }
});

test("exiting before reading all the input says pandoc's own reason, not EPIPE", { skip: SKIP }, async (t) => {
  const big = "x ".repeat(2 * 1024 * 1024);
  const failing = script(t, ["echo boom >&2", "exit 3"]);
  assert.deepEqual(await bothWays(failing, { input: big }), { end: "failed", detail: "boom" });
  assert.deepEqual(await bothWays(script(t, ["exit 0"]), { input: big }), { end: "failed", detail: "EPIPE" });
});

test("a program given no input answers even when it is done before its input is closed", { skip: SKIP }, async (t) => {
  const file = script(t, ["echo 3.9"]);
  const start = childProcess.execFile;
  t.mock.method(childProcess, "execFile", (...call: Parameters<typeof start>) => {
    const child = start(...call);
    const pause = new Int32Array(new SharedArrayBuffer(4));
    const giveUpAt = Date.now() + 60000;
    while (!finished(child.pid) && Date.now() < giveUpAt) Atomics.wait(pause, 0, 0, 20);
    return child;
  });
  assert.deepEqual(await bothWays(file), { end: "answered", stdout: "3.9\n" });
});

test("output over 32 MiB is a failure that says so, though Node ends it with SIGKILL", { skip: SKIP }, async (t) => {
  const file = script(t, ["head -c 34000000 /dev/zero"]);
  assert.deepEqual(await bothWays(file), { end: "failed", detail: "its output is larger than 32 MB" });
});

test("a program that is not there is gone, and one that may not run fails with its code", { skip: SKIP }, async (t) => {
  const root = folder(t);
  assert.deepEqual(await bothWays(path.join(root, "nothing")), { end: "gone" });
  const plain = path.join(root, "plain");
  fs.writeFileSync(plain, "text", { mode: 0o644 });
  assert.deepEqual(await bothWays(plain), { end: "failed", detail: "EACCES" });
});

test("a machine with no room to start it is slow, and pandoc never started", async (t) => {
  for (const code of ["EAGAIN", "EMFILE", "ENFILE", "ENOMEM"]) {
    const noRoom = (): never => {
      throw Object.assign(new Error(code), { code });
    };
    t.mock.method(childProcess, "execFile", noRoom);
    t.mock.method(childProcess, "spawnSync", () => ({ error: Object.assign(new Error(code), { code }), status: null, signal: null }));
    assert.deepEqual(await bothWays("/any/pandoc"), { end: "slow", started: false }, code);
    t.mock.restoreAll();
  }
});

test("beside the helper at most two run at once, and the rest start in order", { skip: SKIP }, async (t) => {
  const root = folder(t);
  const log = path.join(root, "log");
  const open = path.join(root, "open");
  const file = script(t, [
    'echo "start $1" >> ' + JSON.stringify(log),
    "while [ ! -e " + JSON.stringify(open) + " ]; do [ -d " + JSON.stringify(root) + " ] || exit 1; sleep 0.05; done",
    'echo "end $1" >> ' + JSON.stringify(log)
  ]);
  const lines = (): string[] => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  const all = ["a", "b", "c", "d"].map((name) => runBeside(file, [name], {}));
  await until(() => lines().length >= 2);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(lines().toSorted(), ["start a", "start b"]);
  fs.writeFileSync(open, "");
  assert.ok((await Promise.all(all)).every((end) => end.end === "answered"));
  assert.equal(lines().filter((line) => line.startsWith("start")).length, 4);
});

test("the child gets a bare environment and runs in the temp folder", { skip: SKIP }, async (t) => {
  process.env["LUA_PATH"] = "/somewhere/?.lua";
  t.after(() => {
    delete process.env["LUA_PATH"];
  });
  const end = await bothWays(script(t, ["env", "pwd -P"]));
  assert.ok(end.end === "answered");
  const names = end.stdout.split("\n").filter((line) => line.includes("=")).map((line) => line.slice(0, line.indexOf("=")));
  const allowed = ["HOME", "LANG", "SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "TMPDIR", "PWD", "SHLVL", "_", "OLDPWD"];
  assert.deepEqual(names.filter((name) => !allowed.includes(name)), []);
  assert.match(end.stdout, /^LANG=C\.UTF-8$/m);
  assert.ok(end.stdout.trimEnd().endsWith(fs.realpathSync(os.tmpdir())));
});

test("a helper that exits takes its pandoc with it", { skip: SKIP }, async (t) => {
  const root = folder(t);
  const pid = path.join(root, "pid");
  const file = script(t, [
    "echo $$ > " + JSON.stringify(pid),
    "while [ -d " + JSON.stringify(root) + " ]; do sleep 0.05; done"
  ]);
  const module = pathToFileURL(path.join(import.meta.dirname, "../../../../src/server/rendering/pandoc-process.ts")).href;
  const code = [
    'import fs from "node:fs";',
    "const { runBeside } = await import(" + JSON.stringify(module) + ");",
    "void runBeside(" + JSON.stringify(file) + ", [], {});",
    "const wait = setInterval(() => {",
    "  if (fs.existsSync(" + JSON.stringify(pid) + ") && fs.statSync(" + JSON.stringify(pid) + ").size > 0) process.exit(0);",
    "}, 20);"
  ].join("\n");
  childProcess.execFileSync(process.execPath, ["--input-type=module", "-e", code], { timeout: 60000 });
  const started = Number(fs.readFileSync(pid, "utf8"));
  await until(() => !alive(started));
});
