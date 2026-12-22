/*
 * read-when: Changing src/server/system/service-manager.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { writeInstall } from "../../../../src/server/system/install-record.ts";
import { describe, writeItem } from "../../../../src/server/system/login-item.ts";
import type { LoginItem } from "../../../../src/server/system/login-item.ts";
import {
  defaultRunner,
  loadItem,
  runCommands,
  runnerTimeoutMs,
  START_WAIT_MS,
  startThroughItem
} from "../../../../src/server/system/service-manager.ts";
import type { CommandResult, CommandRunner } from "../../../../src/server/system/service-manager.ts";
import { localTime, STOP_FILE } from "../../../../src/server/system/stop-hold.ts";

const LABEL = "lahe-test-" + String(process.pid);
const TARGET = "gui/501/" + LABEL;
const AT = "2026-10-12T15:41:00.000Z";
const OK: CommandResult = { status: 0, output: "" };
const GONE: CommandResult = { status: 113, output: 'Could not find service "' + LABEL + '" in domain for user gui: 501' };
const PROGRAM = { node: "/n", entry: "/e", port: 47999, stateDir: "/s" } as const;

interface Script {
  readonly runner: CommandRunner;
  readonly calls: string[];
  readonly waits: number[];
  readonly wait: (ms: number) => Promise<void>;
}

function script(answer: (verb: string, nth: number) => CommandResult): Script {
  const calls: string[] = [];
  const waits: number[] = [];
  const counts = new Map<string, number>();
  return {
    calls,
    waits,
    runner: (command, args) => {
      calls.push([command, ...args].join(" "));
      const verb = command === "launchctl" ? (args[0] ?? "") : command;
      const nth = (counts.get(verb) ?? 0) + 1;
      counts.set(verb, nth);
      return answer(verb, nth);
    },
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    }
  };
}

function macItem(): LoginItem {
  return describe({ system: "macos", home: "/h", uid: 501, label: LABEL, ...PROGRAM });
}

const BOOTOUT = "launchctl bootout " + TARGET;
const PRINT = "launchctl print " + TARGET;
const BOOTSTRAP = "launchctl bootstrap gui/501 /h/Library/LaunchAgents/" + LABEL + ".plist";
const KICKSTART = "launchctl kickstart " + TARGET;

test("commands run in order and stop at the first that fails, naming it", async () => {
  const fake = script((verb) => (verb === "b" ? { status: 2, output: "  " + "x".repeat(500) + "\n" } : OK));
  const result = await runCommands([["a", "1"], ["b", "2", "3"], ["c"]], fake.runner);
  assert.deepEqual(result, { ok: false, failed: "b 2 3 exited 2: " + "x".repeat(400), notLoaded: false });
  assert.deepEqual(fake.calls, ["a 1", "b 2 3"]);
  assert.deepEqual(await runCommands([["a"]], () => Promise.resolve(OK)), { ok: true, failed: null });
  assert.deepEqual(await runCommands([["a"]], () => ({ status: 3, output: "" })), {
    ok: false,
    failed: "a exited 3",
    notLoaded: false
  });
});

test("launchd having no record of a label is status 113 or its words", async () => {
  const table: readonly (readonly [CommandResult, boolean])[] = [
    [{ status: 113, output: "" }, true],
    [{ status: 1, output: "COULD NOT FIND SERVICE" }, true],
    [{ status: 1, output: "no such process" }, false]
  ];
  for (const [answer, notLoaded] of table) {
    const result = await runCommands([["launchctl"]], () => answer);
    assert.equal(!result.ok && result.notLoaded, notLoaded, answer.output);
  }
});

test("sudo waits for a password as long as it takes; other commands get two minutes", () => {
  assert.equal(runnerTimeoutMs("sudo"), 0);
  assert.equal(runnerTimeoutMs("launchctl"), 120000);
});

test("the real runner answers status and both streams, and -1 when a program cannot start", () => {
  assert.deepEqual(defaultRunner("/bin/sh", ["-c", "printf out; printf err >&2; exit 4"]), { status: 4, output: "outerr" });
  const missing = defaultRunner("/nowhere/lahe-no-such-program", []);
  assert.equal(missing.status, -1);
  assert.match(missing.output, /ENOENT/);
});

test("macOS load: a label that is not loaded is booted out, asked about once, and bootstrapped", async () => {
  const fake = script((verb) => (verb === "bootout" ? { status: 3, output: "No such process" } : verb === "print" ? GONE : OK));
  assert.deepEqual(await loadItem(macItem(), fake), { ok: true, failed: null });
  assert.deepEqual(fake.calls, [BOOTOUT, PRINT, BOOTSTRAP]);
  assert.deepEqual(fake.waits, []);
});

test("macOS load: it waits for launchd to forget the old job", async () => {
  const fake = script((verb, nth) => (verb === "print" && nth === 3 ? GONE : OK));
  assert.equal((await loadItem(macItem(), fake)).ok, true);
  assert.deepEqual(fake.calls, [BOOTOUT, PRINT, PRINT, PRINT, BOOTSTRAP]);
  assert.deepEqual(fake.waits, [100, 200]);
});

test("macOS load: after 64 asks it goes on anyway, about a minute of waits", async () => {
  const fake = script(() => OK);
  assert.equal((await loadItem(macItem(), fake)).ok, true);
  assert.equal(fake.calls.filter((call) => call === PRINT).length, 64);
  assert.equal(fake.calls.at(-1), BOOTSTRAP);
  assert.equal(fake.waits.length, 63);
  assert.deepEqual(fake.waits.slice(0, 5), [100, 200, 400, 800, 1000]);
  assert.ok(fake.waits.slice(4).every((ms) => ms === 1000));
});

test("macOS load: a bootstrap that answers 5 or 37 is tried again", async () => {
  for (const status of [5, 37]) {
    const fake = script((verb, nth) => (verb === "print" ? GONE : verb === "bootstrap" && nth === 1 ? { status, output: "busy" } : OK));
    assert.deepEqual(await loadItem(macItem(), fake), { ok: true, failed: null });
    assert.deepEqual(fake.calls, [BOOTOUT, PRINT, BOOTSTRAP, BOOTSTRAP]);
    assert.deepEqual(fake.waits, [1000]);
  }
});

test("macOS load: at most four bootstraps, and the last answer is the answer", async () => {
  const eio = { status: 5, output: "Bootstrap failed: 5: Input/output error\n" };
  const fake = script((verb) => (verb === "print" ? GONE : verb === "bootstrap" ? eio : OK));
  assert.deepEqual(await loadItem(macItem(), fake), {
    ok: false,
    failed: BOOTSTRAP + " exited 5: Bootstrap failed: 5: Input/output error",
    notLoaded: false
  });
  assert.equal(fake.calls.filter((call) => call === BOOTSTRAP).length, 4);
  assert.deepEqual(fake.waits, [1000, 2000, 4000]);
});

test("macOS load: any other bootstrap status is final at once", async () => {
  const fake = script((verb) => (verb === "print" ? GONE : verb === "bootstrap" ? { status: 2, output: "" } : OK));
  assert.equal((await loadItem(macItem(), fake)).ok, false);
  assert.deepEqual(fake.calls, [BOOTOUT, PRINT, BOOTSTRAP]);
  assert.deepEqual(fake.waits, []);
});

test("Linux and Windows load their own commands and nothing more", async () => {
  const linux = describe({ system: "linux", home: "/h", label: LABEL, ...PROGRAM });
  const windows = describe({ system: "windows", home: "/h", user: "u", label: LABEL, ...PROGRAM });
  for (const item of [linux, windows]) {
    const fake = script(() => OK);
    assert.equal((await loadItem(item, fake)).ok, true);
    assert.deepEqual(
      fake.calls,
      item.load.map((command) => command.join(" "))
    );
    assert.deepEqual(fake.waits, []);
  }
});

interface World {
  readonly root: string;
  readonly home: string;
  readonly dir: string;
  readonly record: Readonly<Record<string, unknown>>;
}

function world(t: TestContext): World {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-service-manager-")));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const home = path.join(root, "home");
  const dir = path.join(root, "state");
  const node = path.join(root, "node bin", "node");
  const clone = path.join(root, "clone");
  fs.mkdirSync(home);
  fs.mkdirSync(dir);
  fs.mkdirSync(path.dirname(node));
  fs.writeFileSync(node, "");
  fs.mkdirSync(path.join(clone, "bin"), { recursive: true });
  const record = {
    system: "macos",
    label: LABEL,
    login_item: path.join(home, "Library", "LaunchAgents", LABEL + ".plist"),
    node,
    clone,
    entry: path.join(clone, "bin", "lahe.js"),
    port: 47999,
    state_dir: dir
  };
  writeInstall(dir, record);
  return { root, home, dir, record };
}

function writeTheRightPlist(w: World): LoginItem {
  const item = describe({
    system: "macos",
    home: w.home,
    label: LABEL,
    uid: 501,
    node: path.join(w.root, "node bin", "node"),
    entry: path.join(w.root, "clone", "bin", "lahe.js"),
    port: 47999,
    stateDir: w.dir
  });
  writeItem(item);
  return item;
}

interface Launchd {
  readonly runner: CommandRunner;
  readonly calls: string[];
  readonly isUp: () => Promise<boolean>;
}

function unloadedLaunchd(): Launchd {
  const calls: string[] = [];
  let loaded = false;
  let up = false;
  return {
    calls,
    runner: (command, args) => {
      calls.push([command, ...args].join(" "));
      if (args[0] === "bootstrap") loaded = true;
      if (args[0] === "print") return loaded ? OK : GONE;
      if (args[0] === "kickstart") {
        if (!loaded) return GONE;
        up = true;
      }
      return OK;
    },
    isUp: () => Promise.resolve(up)
  };
}

function writeMarker(dir: string): void {
  fs.writeFileSync(path.join(dir, STOP_FILE), JSON.stringify({ by: "menu bar", at: AT }) + "\n");
}

test("with stopped.json standing, it names who stopped Lahe and when, and starts nothing", async (t) => {
  const w = world(t);
  writeMarker(w.dir);
  for (const system of ["macos", "linux"]) {
    const launchd = unloadedLaunchd();
    await assert.rejects(
      startThroughItem({ ...w.record, system }, launchd.isUp, { runner: launchd.runner, home: w.home, uid: 501, waitMs: 0 }),
      {
        stopped: true,
        message:
          "Lahe is stopped: the person using this computer stopped it from the menu bar at " +
          localTime(AT) +
          ". Nothing starts it until they click Start in the Lahe menu or run `lahe install`."
      }
    );
    assert.deepEqual(launchd.calls, []);
  }
});

test("a stop marker that cannot be read still holds", async (t) => {
  const w = world(t);
  fs.writeFileSync(path.join(w.dir, STOP_FILE), "{not json");
  const launchd = unloadedLaunchd();
  await assert.rejects(
    startThroughItem(w.record, launchd.isUp, { runner: launchd.runner, home: w.home, uid: 501, waitMs: 0 }),
    /Lahe is stopped/
  );
  assert.deepEqual(launchd.calls, []);
});

test("an unloaded item whose plist is what install writes is loaded, then started", async (t) => {
  const w = world(t);
  const item = writeTheRightPlist(w);
  const launchd = unloadedLaunchd();
  await startThroughItem(w.record, launchd.isUp, {
    runner: launchd.runner,
    wait: () => Promise.resolve(),
    home: w.home,
    uid: 501,
    waitMs: 1000
  });
  assert.deepEqual(launchd.calls, [KICKSTART, BOOTOUT, PRINT, "launchctl bootstrap gui/501 " + item.path, KICKSTART]);
});

test("a load that fails says so, with the wait", async (t) => {
  const w = world(t);
  const item = writeTheRightPlist(w);
  const fake = script((verb) => (verb === "kickstart" || verb === "print" ? GONE : verb === "bootstrap" ? { status: 2, output: "no" } : OK));
  await assert.rejects(
    startThroughItem(w.record, () => Promise.resolve(false), { ...fake, home: w.home, uid: 501, waitMs: 0 }),
    new RegExp("within 0 seconds \\(launchctl bootstrap gui/501 .*exited 2: no\\)")
  );
  assert.deepEqual(fake.calls, [KICKSTART, BOOTOUT, PRINT, "launchctl bootstrap gui/501 " + item.path]);
});

test("an unloaded item from before the process type was written still loads", async (t) => {
  const w = world(t);
  const item = writeTheRightPlist(w);
  fs.writeFileSync(item.path, item.contents.replace(/ {2}<key>ProcessType<\/key>\n.*\n/, ""));
  assert.doesNotMatch(fs.readFileSync(item.path, "utf8"), /ProcessType/);
  const launchd = unloadedLaunchd();
  await startThroughItem(w.record, launchd.isUp, {
    runner: launchd.runner,
    wait: () => Promise.resolve(),
    home: w.home,
    uid: 501,
    waitMs: 1000
  });
  assert.ok(launchd.calls.includes("launchctl bootstrap gui/501 " + item.path));
});

test("a plist that differs from what install writes is refused, and is not loaded", async (t) => {
  const w = world(t);
  const item = writeTheRightPlist(w);
  fs.writeFileSync(item.path, item.contents.replace("--always-on", "--always-on</string><string>--something-else"));
  const launchd = unloadedLaunchd();
  await assert.rejects(
    startThroughItem(w.record, launchd.isUp, { runner: launchd.runner, home: w.home, uid: 501, waitMs: 0 }),
    {
      message:
        "the login item " + LABEL + " did not start the helper on 127.0.0.1:47999 (" +
        KICKSTART + " exited 113: " + GONE.output + "); it is not loaded, and " + item.path +
        " is not what `lahe install` writes for this install, so it was not loaded; run `lahe install` to write it again"
    }
  );
  assert.deepEqual(launchd.calls, [KICKSTART]);
});

test("a missing plist, or a record with a field missing, is refused the same way", async (t) => {
  const w = world(t);
  for (const record of [w.record, { ...w.record, port: "47999" }, { ...w.record, entry: undefined }]) {
    const launchd = unloadedLaunchd();
    await assert.rejects(
      startThroughItem(record, launchd.isUp, { runner: launchd.runner, home: w.home, uid: 501, waitMs: 0 }),
      /run `lahe install` to write it again$/
    );
    assert.deepEqual(launchd.calls, [KICKSTART]);
  }
});

test("the load reads the plist from the fixed folder, never the path install.json names", async (t) => {
  const w = world(t);
  const elsewhere = path.join(w.root, "elsewhere.plist");
  const item = writeTheRightPlist(w);
  fs.renameSync(item.path, elsewhere);
  const launchd = unloadedLaunchd();
  await assert.rejects(
    startThroughItem({ ...w.record, login_item: elsewhere }, launchd.isUp, {
      runner: launchd.runner,
      home: w.home,
      uid: 501,
      waitMs: 0
    }),
    /run `lahe install`/
  );
  assert.deepEqual(launchd.calls, [KICKSTART]);
});

test("a label that is not Lahe's own never reaches launchctl", async (t) => {
  const w = world(t);
  const launchd = unloadedLaunchd();
  await assert.rejects(
    startThroughItem({ ...w.record, label: "com.apple.Finder" }, launchd.isUp, {
      runner: launchd.runner,
      home: w.home,
      waitMs: 0
    }),
    /not a label lahe install writes/
  );
  assert.deepEqual(launchd.calls, []);
});

test("one uid for every launchctl call: the caller's, else the record's, else this process's", async (t) => {
  const w = world(t);
  const mine = String(process.getuid?.());
  const cases = [
    { record: { ...w.record, uid: 777 }, uid: 501, expected: "501" },
    { record: { ...w.record, uid: 777 }, uid: null, expected: "777" },
    { record: w.record, uid: null, expected: mine }
  ];
  for (const { record, uid, expected } of cases) {
    const calls: string[] = [];
    await startThroughItem(record, () => Promise.resolve(true), {
      runner: (command, args) => {
        calls.push([command, ...args].join(" "));
        return OK;
      },
      ...(uid === null ? {} : { uid })
    });
    assert.deepEqual(calls, ["launchctl kickstart gui/" + expected + "/" + LABEL]);
  }
});

test("anything but null, undefined or false means the helper is up", async (t) => {
  const w = world(t);
  const answers = [null, undefined, false, { port: 1 }];
  let asked = 0;
  await startThroughItem(
    w.record,
    () => {
      const answer = answers[asked];
      asked += 1;
      return Promise.resolve(answer);
    },
    { runner: () => OK, uid: 501 }
  );
  assert.equal(asked, 4);
});

test("the wait is 40 seconds, and a helper that never comes up is said, with what to do", async (t) => {
  assert.equal(START_WAIT_MS, 40000);
  const w = world(t);
  await assert.rejects(startThroughItem(w.record, () => Promise.resolve(null), { runner: () => OK, uid: 501, waitMs: 0 }), {
    message:
      "the login item " + LABEL + " did not start the helper on 127.0.0.1:47999 within 0 seconds. Its log is " +
      path.join(w.dir, "login-item.log") +
      ". It may still be starting: run the same command again. `lahe uninstall` goes back to starting the helper on demand."
  });
  const gone = path.join(w.root, "no-node");
  await assert.rejects(
    startThroughItem({ system: "linux", label: LABEL, port: 47999, node: gone }, () => Promise.resolve(false), {
      runner: () => ({ status: 1, output: "failed to start" }),
      waitMs: 0
    }),
    {
      message:
        "the login item " + LABEL + " did not start the helper on 127.0.0.1:47999 within 0 seconds (systemctl --user start " +
        LABEL + ".service exited 1: failed to start); the Node at " + gone +
        " is gone; run `lahe install` again. It may still be starting: run the same command again. `lahe uninstall` goes back to starting the helper on demand."
    }
  );
});

test("a health probe that never answers cannot hold the wait", { timeout: 60000 }, async (t) => {
  const w = world(t);
  const record = { system: "linux", label: LABEL, port: 47999, state_dir: w.dir };
  await assert.rejects(
    startThroughItem(record, () => new Promise(() => undefined), { runner: () => OK, waitMs: 200 }),
    /did not start the helper/
  );
});
