/*
 * read-when: Changing src/server/menu-bar/rebuild-tick.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { rebuildNow } from "../../../../src/server/menu-bar/app.ts";
import { appPath, sourceStamp } from "../../../../src/server/menu-bar/build.ts";
import { tick } from "../../../../src/server/menu-bar/rebuild-tick.ts";
import type { TickOptions, TickResult } from "../../../../src/server/menu-bar/rebuild-tick.ts";
import { readInstall, writeInstall } from "../../../../src/server/system/install-record.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import type { CommandResult } from "../../../../src/server/system/service-manager.ts";
import { fakeMac, writeMenubarSources, XCRUN } from "./support/fake-mac.ts";
import type { FakeMac } from "./support/fake-mac.ts";
import { LABEL, options, withIcon, world } from "./support/world.ts";
import type { World } from "./support/world.ts";

function env(w: World, spawnRebuild: TickOptions["spawnRebuild"], extra: Partial<TickOptions> = {}): TickOptions {
  return { stateDir: w.dir, platform: "darwin", home: w.home, uid: 501, label: LABEL, spawnRebuild, ...extra };
}

interface Child {
  readonly spawn: (dir: string) => Promise<{ readonly ok: boolean }>;
  builds: number;
}

function inProcess(w: World, mac: FakeMac, runner = mac.runner): Child {
  const child: Child = {
    builds: 0,
    spawn: (dir) => {
      child.builds += 1;
      return rebuildNow({ ...options(w, mac), stateDir: dir, runner });
    }
  };
  return child;
}

function reason(result: TickResult): string {
  return result.rebuilt ? "rebuilt" : result.reason;
}

function program(w: World): string {
  return path.join(appPath(w.dir), "Contents", "MacOS", "LaheMenuBar");
}

function block(dir: string): JsonObject {
  const held = readInstall(dir)?.["menubar"];
  assert.ok(isJsonObject(held));
  return held;
}

const never = (): Promise<{ readonly ok: boolean }> => {
  throw new Error("must not build");
};

test("an unchanged source stamp does nothing", async (t) => {
  const { w, mac } = await withIcon(t);
  assert.equal(reason(await tick(env(w, never))), "current");
  assert.deepEqual(mac.calls, []);
});

test("a changed stamp in the installed clone rebuilds once, swaps the app in, and restarts it because it was running", async (t) => {
  const { w, mac } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  const child = inProcess(w, mac);
  const [first, second] = await Promise.all([tick(env(w, child.spawn)), tick(env(w, child.spawn))]);
  assert.equal(child.builds, 1);
  assert.deepEqual([reason(first), reason(second)], ["rebuilt", "building"]);
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version two\n");
  assert.equal(block(w.dir)["source_stamp"], sourceStamp(w.clone));
  assert.deepEqual(mac.calls.filter((call) => call[0] === "launchctl"), [
    ["launchctl", "print", "gui/501/" + LABEL],
    ["launchctl", "kickstart", "-k", "gui/501/" + LABEL]
  ]);
  assert.equal(reason(await tick(env(w, child.spawn))), "current");
  assert.equal(child.builds, 1);
});

test("a hidden app is rebuilt but not restarted, so it stays hidden", async (t) => {
  const { w, mac } = await withIcon(t);
  mac.job(LABEL).running = false;
  writeMenubarSources(w.clone, "// version two\n");
  await tick(env(w, inProcess(w, mac).spawn));
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version two\n");
  assert.equal(mac.calls.some((call) => call[1] === "kickstart"), false);
  assert.equal(mac.job(LABEL).running, false);
});

test("a failed build keeps the old app, records last_error, and is not retried until the stamp changes", async (t) => {
  const { w, mac } = await withIcon(t);
  const before = block(w.dir);
  writeMenubarSources(w.clone, "// broken\n");
  const broken = fakeMac({ compiles: false });
  const child = inProcess(w, broken);
  assert.equal(reason(await tick(env(w, child.spawn))), "did not finish");
  assert.equal(child.builds, 1);
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version one\n", "the old app stays");
  const after = block(w.dir);
  assert.equal(after["source_stamp"], before["source_stamp"]);
  const lastError = after["last_error"];
  assert.ok(isJsonObject(lastError));
  assert.equal(lastError["source_stamp"], sourceStamp(w.clone));
  assert.equal(reason(await tick(env(w, child.spawn))), "failed before");
  assert.equal(reason(await tick(env(w, child.spawn))), "failed before");
  assert.equal(child.builds, 1);

  writeMenubarSources(w.clone, "// fixed\n");
  const fixed = inProcess(w, mac);
  assert.equal(reason(await tick(env(w, fixed.spawn))), "rebuilt");
  assert.equal(fs.readFileSync(program(w), "utf8"), "// fixed\n");
  assert.equal(block(w.dir)["last_error"], undefined, "a good build clears the error");
});

test("a fix saved while the broken source compiled is built on the next tick", async (t) => {
  const { w, mac } = await withIcon(t);
  writeMenubarSources(w.clone, "// broken\n");
  const racing = (command: string, args: readonly string[]): CommandResult => {
    if (command === XCRUN && args[0] === "swiftc") {
      writeMenubarSources(w.clone, "// fixed while it compiled\n");
      return { status: 1, output: "error: expected expression" };
    }
    return mac.runner(command, args);
  };
  assert.equal(reason(await tick(env(w, inProcess(w, mac, racing).spawn))), "did not finish");
  assert.equal(reason(await tick(env(w, inProcess(w, mac).spawn))), "rebuilt");
  assert.equal(fs.readFileSync(program(w), "utf8"), "// fixed while it compiled\n");
});

test("a rebuild that crashes rests for an hour, then is tried again; a changed source is tried at once", async (t) => {
  const { w } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  let builds = 0;
  const crash = (): Promise<{ readonly ok: boolean }> => {
    builds += 1;
    return Promise.reject(new Error("no space left"));
  };
  let now = 1_000_000;
  const at = (): Promise<TickResult> => tick(env(w, crash, { now: () => now }));
  assert.equal(reason(await at()), "did not finish");
  assert.match(fs.readFileSync(path.join(w.dir, "menubar.log"), "utf8"), /rebuild crashed: no space left/);
  now += 60 * 60 * 1000 - 1;
  assert.equal(reason(await at()), "resting");
  assert.equal(builds, 1);
  now += 1;
  assert.equal(reason(await at()), "did not finish");
  assert.equal(builds, 2);
  writeMenubarSources(w.clone, "// version three, longer\n");
  assert.equal(reason(await at()), "did not finish");
  assert.equal(builds, 3);
});

test("a build another process has in hand is waited for", async (t) => {
  const { w } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  fs.mkdirSync(path.join(w.dir, "menubar", ".build-" + String(process.pid) + "-abcdef"));
  assert.equal(reason(await tick(env(w, never))), "building");
});

test("only the clone install.json names is compiled, never a worktree's copy", async (t) => {
  const { w, mac } = await withIcon(t);
  const worktree = path.join(w.root, "worktree");
  writeMenubarSources(worktree, "// worktree copy\n");
  writeMenubarSources(w.clone, "// version two\n");
  const child = inProcess(w, mac);
  await tick(env(w, child.spawn));
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version two\n");
  assert.equal(mac.calls.some((call) => call.some((arg) => arg.includes(worktree))), false);
  writeMenubarSources(worktree, "// worktree copy, edited\n");
  assert.equal(reason(await tick(env(w, child.spawn))), "current");
  assert.equal(child.builds, 1);
});

test("the tick does nothing off macOS, without the icon, or without the source", async (t) => {
  const w = world(t);
  assert.equal(reason(await tick(env(w, never, { platform: "linux" }))), "not_macos");
  assert.equal(reason(await tick(env(w, never))), "not_installed");
  const record = readInstall(w.dir);
  assert.ok(record !== null);
  writeInstall(w.dir, { ...record, menubar: { source_stamp: "0".repeat(64) } });
  fs.renameSync(path.join(w.clone, "macos"), path.join(w.root, "macos-moved"));
  assert.equal(reason(await tick(env(w, never))), "source");
});

test("another state folder's icon is not built", async (t) => {
  const { w } = await withIcon(t);
  const copy = path.join(w.root, "state-copy");
  fs.cpSync(w.dir, copy, { recursive: true });
  writeMenubarSources(w.clone, "// version two\n");
  assert.equal(reason(await tick(env(w, never, { stateDir: copy }))), "another state folder's icon");
});

test("a quiet tick stats the source and reads none of it; a changed file is still hashed and built", async (t) => {
  const { w, mac } = await withIcon(t);
  const child = inProcess(w, mac);
  assert.equal(reason(await tick(env(w, child.spawn))), "current");
  const source = path.join(w.clone, "macos", "menubar");
  const read = t.mock.method(fs, "readFileSync");
  const quiet = [await tick(env(w, child.spawn)), await tick(env(w, child.spawn))];
  const opened = read.mock.calls.filter((call) => String(call.arguments[0]).startsWith(source));
  read.mock.restore();
  assert.deepEqual(quiet.map(reason), ["current", "current"]);
  assert.equal(opened.length, 0);
  writeMenubarSources(w.clone, "// version two, longer\n");
  assert.equal(reason(await tick(env(w, child.spawn))), "rebuilt");
  assert.equal(child.builds, 1);
});

interface Spawned {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: unknown;
}

function fakeSpawn(t: TestContext, event: "exit" | "error", value: unknown): Spawned[] {
  const seen: Spawned[] = [];
  t.mock.method(childProcess, "spawn", (command: string, args: readonly string[], opts: unknown) => {
    seen.push({ command, args, options: opts });
    const child = new EventEmitter();
    queueMicrotask(() => {
      child.emit(event, value);
    });
    return child;
  });
  return seen;
}

const CLONE = path.resolve(import.meta.dirname, "..", "..", "..", "..");

test("the build runs as lahe menubar rebuild in a process of its own, from this server's clone", async (t) => {
  const { w } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  const seen = fakeSpawn(t, "exit", 0);
  assert.equal(reason(await tick(env(w, undefined))), "rebuilt");
  assert.deepEqual(seen, [
    {
      command: process.execPath,
      args: [path.join(CLONE, "bin", "lahe.js"), "menubar", "rebuild", "--state-dir", w.dir],
      options: { stdio: "ignore" }
    }
  ]);
});

test("a rebuild that cannot start is logged", async (t) => {
  const { w } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  fakeSpawn(t, "error", new Error("spawn EAGAIN"));
  assert.equal(reason(await tick(env(w, undefined))), "did not finish");
  assert.match(fs.readFileSync(path.join(w.dir, "menubar.log"), "utf8"), /could not start the rebuild: spawn EAGAIN/);
});
