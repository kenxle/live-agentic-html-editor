/*
 * read-when: Changing src/server/menu-bar/build.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  appPath,
  build,
  buildRunning,
  EXECUTABLE,
  FAILED,
  SOURCE_FILES,
  sourceStamp,
  targetFor
} from "../../../../src/server/menu-bar/build.ts";
import type { BuildResult } from "../../../../src/server/menu-bar/build.ts";
import type { CommandResult } from "../../../../src/server/system/service-manager.ts";
import { fakeMac, writeMenubarSources, XCRUN } from "./support/fake-mac.ts";
import { world } from "./support/world.ts";
import type { World } from "./support/world.ts";

function failed(result: BuildResult): Extract<BuildResult, { readonly ok: false }> {
  assert.ok(!result.ok);
  return result;
}

function program(w: World): string {
  return path.join(appPath(w.dir), "Contents", "MacOS", EXECUTABLE);
}

function deadPid(): number {
  return childProcess.spawnSync(process.execPath, ["-e", ""]).pid;
}

function buildFolder(w: World, name: string, ageMs = 0): string {
  const folder = path.join(w.dir, "menubar", name);
  fs.mkdirSync(folder, { recursive: true });
  const when = new Date(Date.now() - ageMs);
  fs.utimesSync(folder, when, when);
  return folder;
}

test("the build copies the fixed file list into a fresh folder in the state folder, compiles the copy with pinned flags, and leaves no build folder", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const built = await build({ clone: w.clone, stateDir: w.dir, runner: mac.runner, arch: "arm64" });
  assert.ok(built.ok);
  assert.deepEqual(mac.calls[0], [XCRUN, "--find", "swiftc"]);
  const compile = mac.calls[1];
  assert.ok(compile !== undefined);
  const source = compile[compile.length - 1] ?? "";
  const work = path.dirname(path.dirname(source));
  assert.equal(path.dirname(work), path.join(w.dir, "menubar"), "the build folder is inside the state folder");
  assert.match(path.basename(work), new RegExp("^\\.build-" + String(process.pid) + "-"));
  assert.deepEqual(compile, [
    XCRUN, "swiftc", "-swift-version", "5", "-target", "arm64-apple-macosx13.0", "-O",
    "-o", path.join(work, "Lahe.app", "Contents", "MacOS", EXECUTABLE),
    path.join(work, "src", "LaheMenuBar.swift")
  ]);
  assert.equal(fs.existsSync(work), false, "the build folder is gone");
  assert.deepEqual(fs.readdirSync(path.join(w.dir, "menubar")), ["Lahe.app"]);
  assert.equal(built.stamp, sourceStamp(w.clone));
});

test("the host architecture names the target: arm64 and x86_64, and nothing else", () => {
  assert.equal(targetFor("arm64"), "arm64-apple-macosx13.0");
  assert.equal(targetFor("x64"), "x86_64-apple-macosx13.0");
  assert.throws(() => targetFor("ia32"), /no menu bar app for the ia32 architecture/);
});

test("a test build can add compile-time names, and refuses anything that is not a plain name", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const given = { clone: w.clone, stateDir: w.dir, runner: mac.runner, arch: "arm64" };
  assert.equal((await build({ ...given, defines: ["LAHE_TEST_LABELS"] })).ok, true);
  assert.deepEqual(mac.calls[1]?.slice(7, 9), ["-D", "LAHE_TEST_LABELS"]);
  mac.calls.length = 0;
  await assert.rejects(build({ ...given, defines: ["X; echo"] }), /not a compile-time name/);
  assert.deepEqual(mac.calls, []);
});

test("the source stamp covers the fixed list only, in a fixed order, and moves when one byte does", (t) => {
  const w = world(t);
  const first = sourceStamp(w.clone);
  assert.match(first, /^[0-9a-f]{64}$/);
  fs.writeFileSync(path.join(w.clone, "macos", "menubar", "README.md"), "other notes\n");
  assert.equal(sourceStamp(w.clone), first, "a file off the list does not move it");
  fs.appendFileSync(path.join(w.clone, "macos", "menubar", "Info.plist"), " ");
  assert.notEqual(sourceStamp(w.clone), first);
  assert.deepEqual(SOURCE_FILES, ["LaheMenuBar.swift", "Info.plist"]);
});

test("the stamp of a known source is the one an earlier Lahe computed for it", (t) => {
  const w = world(t);
  assert.equal(sourceStamp(w.clone), "237c4734689957b957192d709bbe25cd045a120fee7ca06ed5fd34718ab7f9df");
});

test("a source file missing from the clone, or one that is a link, fails the build and writes no app", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const given = { clone: w.clone, stateDir: w.dir, runner: mac.runner, arch: "arm64" };
  const info = path.join(w.clone, "macos", "menubar", "Info.plist");
  fs.renameSync(info, path.join(w.root, "Info.plist"));
  assert.match(failed(await build(given)).message, /source .*Info\.plist is missing/);
  fs.symlinkSync(path.join(w.root, "Info.plist"), info);
  const linked = failed(await build(given));
  assert.equal(linked.code, FAILED.SOURCE);
  assert.match(linked.message, /not a plain file/);
  assert.equal(fs.existsSync(appPath(w.dir)), false);
  assert.deepEqual(fs.readdirSync(path.join(w.dir, "menubar")), [], "no build folder left behind");
});

test("a compiler that fails, or writes nothing, replaces nothing", async (t) => {
  const w = world(t);
  const given = { clone: w.clone, stateDir: w.dir, arch: "arm64" };
  assert.ok((await build({ ...given, runner: fakeMac().runner })).ok);
  writeMenubarSources(w.clone, "// version two\n");
  const broken = failed(await build({ ...given, runner: fakeMac({ compiles: false }).runner }));
  assert.equal(broken.code, FAILED.COMPILE);
  assert.match(broken.message, /^swiftc failed: .*expected expression/);
  assert.equal(broken.stamp, sourceStamp(w.clone));
  const silent = failed(await build({ ...given, runner: () => ({ status: 0, output: "" }) }));
  assert.equal(silent.message, "swiftc reported success but wrote no program");
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version one\n");
});

const UNFINISHED: readonly CommandResult[] = [
  { status: null, output: "" },
  { status: -1, output: "spawnSync /usr/bin/xcrun ETIMEDOUT" }
];

for (const answer of UNFINISHED) {
  for (const command of ["--find", "swiftc"]) {
    test(command + " that did not finish (status " + String(answer.status) + ") is not a broken build", async (t: TestContext) => {
      const w = world(t);
      const mac = fakeMac();
      const runner = (name: string, args: readonly string[]): CommandResult => (args[0] === command ? answer : mac.runner(name, args));
      const result = failed(await build({ clone: w.clone, stateDir: w.dir, runner, arch: "arm64" }));
      assert.equal(result.code, FAILED.NOT_FINISHED);
      assert.equal(
        result.message,
        "this Mac did not finish building the menu bar app (" +
          (answer.output === "" ? "no output" : answer.output) +
          "). Nothing is wrong with the app; run the same command again when the Mac is less busy."
      );
      assert.equal(result.stamp, command === "swiftc" ? sourceStamp(w.clone) : undefined);
    });
  }
}

test("the compiler is given thirty minutes, and every other command two", async (t) => {
  const w = world(t);
  const asked: (number | undefined)[] = [];
  t.mock.method(childProcess, "spawnSync", (command: string, args: readonly string[], opts: { readonly timeout?: number }) => {
    asked.push(opts.timeout);
    if (args[0] === "swiftc") return { status: 1, stdout: "", stderr: "no" };
    return { status: 0, stdout: command, stderr: "" };
  });
  failed(await build({ clone: w.clone, stateDir: w.dir, arch: "arm64" }));
  assert.deepEqual(asked, [120000, 30 * 60 * 1000]);
});

test("starting a build clears folders whose process is gone and any over an hour old, and keeps a live one", async (t) => {
  const w = world(t);
  const live = buildFolder(w, ".build-" + String(process.pid) + "-liveab");
  const dead = buildFolder(w, ".build-" + String(deadPid()) + "-deadab");
  const stale = buildFolder(w, ".build-" + String(process.pid) + "-staleb", 2 * 60 * 60 * 1000);
  const unnamed = buildFolder(w, ".build-abc123");
  const oldUnnamed = buildFolder(w, ".build-def456", 2 * 60 * 60 * 1000);
  assert.ok((await build({ clone: w.clone, stateDir: w.dir, runner: fakeMac().runner, arch: "arm64" })).ok);
  assert.deepEqual(
    [live, dead, stale, unnamed, oldUnnamed].map((folder) => fs.existsSync(folder)),
    [true, false, false, true, false]
  );
});

test("a build is running while a young folder's process is alive", (t) => {
  const w = world(t);
  assert.equal(buildRunning(w.dir), false);
  buildFolder(w, ".build-" + String(deadPid()) + "-deadab");
  buildFolder(w, ".build-" + String(process.pid) + "-staleb", 2 * 60 * 60 * 1000);
  buildFolder(w, ".build-abc123");
  assert.equal(buildRunning(w.dir), false);
  buildFolder(w, ".build-" + String(process.pid) + "-liveab");
  assert.equal(buildRunning(w.dir), true);
});
