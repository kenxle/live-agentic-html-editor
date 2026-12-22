/*
 * read-when: Changing src/server/menu-bar/app.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  appState,
  describeApp,
  installApp,
  LABEL as REAL_LABEL,
  LOG_FILE,
  ownsItem,
  rebuildNow,
  removeApp,
  showApp
} from "../../../../src/server/menu-bar/app.ts";
import { appPath, FAILED, sourceStamp } from "../../../../src/server/menu-bar/build.ts";
import { describe } from "../../../../src/server/system/login-item.ts";
import { readInstall, writeInstall } from "../../../../src/server/system/install-record.ts";
import { STOP_FILE } from "../../../../src/server/system/stop-hold.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import type { CommandResult } from "../../../../src/server/system/service-manager.ts";
import { fakeMac, writeMenubarSources, XCRUN } from "./support/fake-mac.ts";
import { LABEL, options, plistPath, withIcon, world } from "./support/world.ts";
import type { World } from "./support/world.ts";

function installRecord(dir: string): JsonObject {
  const record = readInstall(dir);
  assert.ok(record !== null);
  return record;
}

function block(dir: string): JsonObject {
  const held = installRecord(dir)["menubar"];
  assert.ok(isJsonObject(held));
  return held;
}

function program(w: World): string {
  return path.join(appPath(w.dir), "Contents", "MacOS", "LaheMenuBar");
}

test("installApp builds Lahe.app in the state folder, writes its plist, loads and starts it, and records the menubar block", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const result = await installApp({ ...options(w, mac), clone: w.clone });
  assert.ok(result.ok);
  assert.deepEqual(result.loaded, { ok: true, failed: null });
  const app = appPath(w.dir);
  assert.equal(result.app, app);
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version one\n");
  assert.match(fs.readFileSync(path.join(app, "Contents", "Info.plist"), "utf8"), /CFBundleExecutable/);

  const plist = fs.readFileSync(plistPath(w), "utf8");
  assert.equal(plist, result.item.contents);
  assert.ok(
    plist.includes("<string>" + program(w) + "</string>\n    <string>--state-dir</string>\n    <string>" + w.dir + "</string>"),
    "the app's arguments are pinned as absolute values"
  );
  const launchctl = mac.calls.filter((call) => call[0] === "launchctl");
  assert.deepEqual(launchctl.slice(-2), [
    ["launchctl", "bootstrap", "gui/501", plistPath(w)],
    ["launchctl", "kickstart", "gui/501/" + LABEL]
  ]);
  assert.equal(mac.job(LABEL).running, true);

  const held = block(w.dir);
  assert.deepEqual(Object.keys(held).sort(), ["app", "built_at", "label", "login_item", "source_stamp"]);
  assert.equal(held["app"], app);
  assert.equal(held["label"], LABEL);
  assert.equal(held["login_item"], plistPath(w));
  assert.equal(held["source_stamp"], sourceStamp(w.clone));
  assert.equal(typeof held["built_at"], "string");
  const rest = { ...installRecord(w.dir) };
  delete rest["menubar"];
  assert.deepEqual(rest, w.record, "the rest of install.json is untouched");
});

test("installing over a loaded icon waits for launchd to forget it and tries errors 5 again", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const waits: number[] = [];
  let refusals = 0;
  const runner = (command: string, args: readonly string[]): CommandResult => {
    if (args[0] === "bootstrap" && refusals < 2) {
      refusals += 1;
      return { status: 5, output: "Bootstrap failed: 5: Input/output error" };
    }
    return mac.runner(command, args);
  };
  const result = await installApp({
    ...options(w, mac),
    clone: w.clone,
    runner,
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    }
  });
  assert.ok(result.ok);
  assert.deepEqual(result.loaded, { ok: true, failed: null });
  assert.equal(mac.job(LABEL).running, true);
  assert.deepEqual(waits, [1000, 2000]);
});

test("a load that launchd refuses is still recorded, and loaded says what it answered", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const runner = (command: string, args: readonly string[]): CommandResult =>
    args[0] === "bootstrap" ? { status: 1, output: "no" } : mac.runner(command, args);
  const result = await installApp({ ...options(w, mac), clone: w.clone, runner });
  assert.ok(result.ok);
  assert.equal(result.loaded.ok, false);
  assert.equal(mac.calls.some((call) => call[1] === "kickstart"), false);
  assert.ok(block(w.dir));
});

test("with no swiftc, the build names xcode-select --install and nothing is written", async (t) => {
  const w = world(t);
  const mac = fakeMac({ swiftc: false });
  const result = await installApp({ ...options(w, mac), clone: w.clone });
  assert.ok(!result.ok);
  assert.equal(result.code, FAILED.NO_TOOLS);
  assert.match(result.message, /xcode-select --install/);
  assert.equal(fs.existsSync(plistPath(w)), false, "no plist");
  assert.equal(fs.existsSync(appPath(w.dir)), false, "no app");
  assert.equal(installRecord(w.dir)["menubar"], undefined, "no block");
  assert.deepEqual(mac.calls, [[XCRUN, "--find", "swiftc"]], "nothing past the tools check");
  assert.equal(fs.existsSync(path.join(w.dir, LOG_FILE)), false);
});

test("with no install.json nothing is written", async (t) => {
  const w = world(t);
  fs.renameSync(path.join(w.dir, "install.json"), path.join(w.root, "install.json"));
  assert.ok((await installApp({ ...options(w, fakeMac()), clone: w.clone })).ok);
  assert.equal(readInstall(w.dir), null);
});

test("the app's login item restarts it only on a crash, so Hide (a clean exit) holds", (t) => {
  const w = world(t);
  const item = describeApp({ home: w.home, uid: 501, label: LABEL, stateDir: w.dir });
  assert.match(item.contents, /<key>KeepAlive<\/key>\s*<dict>\s*<key>SuccessfulExit<\/key>\s*<false\/>\s*<\/dict>/);
  assert.match(item.contents, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.doesNotMatch(item.contents, /<key>KeepAlive<\/key>\s*<true\/>/);
  const helper = describe({ system: "macos", home: w.home, uid: 501, label: "lahe-test", node: "/n", entry: "/e", port: 1, stateDir: w.dir });
  assert.match(helper.contents, /<key>KeepAlive<\/key>\s*<true\/>/);
});

test("labels are constants: the real label is lahe-menubar, another is refused, and install.json's is never used", async (t) => {
  assert.equal(REAL_LABEL, "lahe-menubar");
  const { w, mac } = await withIcon(t);
  assert.throws(() => describeApp({ home: w.home, uid: 501, label: "com.apple.Finder", stateDir: w.dir }), /not a label/);
  const record = installRecord(w.dir);
  writeInstall(w.dir, { ...record, menubar: { ...block(w.dir), label: "com.apple.Finder" } });
  await showApp(options(w, mac));
  await appState({ ...options(w, mac), platform: "darwin" });
  await removeApp(options(w, mac));
  assert.equal(mac.calls.some((call) => call.join(" ").includes("com.apple.Finder")), false);
});

test("an icon installed before the process type was written is still this folder's, and another folder's is not", (t) => {
  const w = world(t);
  const place = { home: w.home, uid: 501, label: LABEL, stateDir: w.dir };
  const item = describeApp(place);
  const earlier = item.contents.replace(/ {2}<key>ProcessType<\/key>\n.*\n/, "");
  assert.notEqual(earlier, item.contents);
  fs.mkdirSync(path.dirname(item.path), { recursive: true });
  fs.writeFileSync(item.path, earlier);
  assert.equal(ownsItem(item), true);
  assert.equal(ownsItem(describeApp({ ...place, stateDir: w.dir + "-copy" })), false);
});

test("showApp starts the app's item; an unloaded item is loaded again only when its plist is what install writes", async (t) => {
  const { w, mac } = await withIcon(t);
  mac.job(LABEL).running = false;
  assert.deepEqual(await showApp(options(w, mac)), { ok: true });
  assert.deepEqual(mac.calls, [["launchctl", "kickstart", "gui/501/" + LABEL]]);
  assert.equal(mac.job(LABEL).running, true);

  mac.jobs[LABEL] = { loaded: false, running: false };
  mac.calls.length = 0;
  assert.deepEqual(await showApp(options(w, mac)), { ok: true });
  assert.deepEqual(mac.calls.map((call) => call[1]), ["kickstart", "bootout", "print", "bootstrap", "kickstart"]);
  assert.equal(mac.job(LABEL).running, true);

  mac.jobs[LABEL] = { loaded: false, running: false };
  fs.appendFileSync(plistPath(w), "<!-- changed -->\n");
  mac.calls.length = 0;
  const refused = await showApp(options(w, mac));
  assert.ok(!refused.ok);
  assert.equal(refused.code, FAILED.NOT_INSTALLED);
  assert.match(refused.message, /is missing or not what Lahe writes for this state folder.*lahe install --menu-bar/);
  assert.deepEqual(mac.calls, []);
});

test("showApp says what launchd said when it will not start the icon", async (t) => {
  const { w, mac } = await withIcon(t);
  const shown = await showApp({ ...options(w, mac), runner: () => ({ status: 1, output: "denied" }) });
  assert.ok(!shown.ok);
  assert.equal(shown.code, FAILED.LAUNCHD);
  assert.match(shown.message, /^launchd did not start the menu bar app \(launchctl kickstart .*denied\)$/);
});

test("showApp and rebuildNow with the icon not installed say how to install it and run nothing", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  for (const result of [await showApp(options(w, mac)), await rebuildNow(options(w, mac))]) {
    assert.ok(!result.ok);
    assert.equal(result.code, FAILED.NOT_INSTALLED);
    assert.equal(result.message, "the menu bar icon is not installed; `lahe install --menu-bar` adds it");
  }
  assert.deepEqual(mac.calls, []);
});

test("removeApp unloads the item, removes its plist, the built app and the menubar block, and leaves nothing loaded", async (t) => {
  const { w, mac } = await withIcon(t);
  const removed = await removeApp(options(w, mac));
  assert.equal(removed.ok, true);
  assert.equal(fs.existsSync(plistPath(w)), false);
  assert.equal(fs.existsSync(appPath(w.dir)), false);
  assert.equal(installRecord(w.dir)["menubar"], undefined);
  assert.deepEqual(mac.job(LABEL), { loaded: false, running: false });
  assert.equal(installRecord(w.dir)["port"], w.record["port"], "the rest of install.json stays");
});

test("a failed rebuild records the stamp of the source it compiled, keeps the old app and logs it", async (t) => {
  const { w, mac } = await withIcon(t);
  writeMenubarSources(w.clone, "// broken\n");
  const compiled = sourceStamp(w.clone);
  const racing = (command: string, args: readonly string[]): CommandResult => {
    if (command === XCRUN && args[0] === "swiftc") {
      writeMenubarSources(w.clone, "// fixed while it compiled\n");
      return { status: 1, output: "LaheMenuBar.swift:1:1: error: expected expression\nsecond line" };
    }
    return mac.runner(command, args);
  };
  const result = await rebuildNow({ ...options(w, mac), runner: racing, now: () => Date.parse("2026-10-12T15:00:00.000Z") });
  assert.ok(!result.ok);
  assert.deepEqual(block(w.dir)["last_error"], { at: "2026-10-12T15:00:00.000Z", message: result.message, source_stamp: compiled });
  assert.equal(fs.readFileSync(program(w), "utf8"), "// version one\n");
  const log = fs.readFileSync(path.join(w.dir, LOG_FILE), "utf8");
  assert.ok(log.includes("rebuild failed (source " + compiled.slice(0, 12) + "): swiftc failed: "));
  assert.match(log, /\n {4}second line\n$/);
});

test("a rebuild that did not finish marks no source as bad", async (t) => {
  const { w, mac } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  const slow = (command: string, args: readonly string[]): CommandResult =>
    args[0] === "swiftc" ? { status: null, output: "" } : mac.runner(command, args);
  const result = await rebuildNow({ ...options(w, mac), runner: slow });
  assert.ok(!result.ok);
  assert.equal(result.code, FAILED.NOT_FINISHED);
  const lastError = block(w.dir)["last_error"];
  assert.ok(isJsonObject(lastError));
  assert.equal(lastError["source_stamp"], null);
});

test("rebuildNow with no clone recorded says so", async (t) => {
  const { w, mac } = await withIcon(t);
  const record = { ...installRecord(w.dir) };
  delete record["clone"];
  writeInstall(w.dir, record);
  const result = await rebuildNow(options(w, mac));
  assert.ok(!result.ok);
  assert.equal(result.code, FAILED.SOURCE);
});

async function rebuilt(t: import("node:test").TestContext, answer: (args: readonly string[]) => CommandResult | null): Promise<{ readonly restart: string; readonly log: string; readonly running: boolean | null }> {
  const { w, mac } = await withIcon(t);
  writeMenubarSources(w.clone, "// version two\n");
  const runner = (command: string, args: readonly string[]): CommandResult => answer(args) ?? mac.runner(command, args);
  const result = await rebuildNow({ ...options(w, mac), runner });
  assert.ok(result.ok);
  const state = await appState({ ...options(w, mac), runner, platform: "darwin" });
  return { restart: result.restart, log: fs.readFileSync(path.join(w.dir, LOG_FILE), "utf8"), running: state.running };
}

test("a running icon is restarted", async (t) => {
  const outcome = await rebuilt(t, () => null);
  assert.equal(outcome.restart, "restarted");
  assert.match(outcome.log, /rebuilt from source [0-9a-f]{12}, restarted\n$/);
});

test("a restart that launchd refuses is told as failed, not as not running", async (t) => {
  const outcome = await rebuilt(t, (args) => (args[0] === "kickstart" ? { status: 1, output: "denied" } : null));
  assert.equal(outcome.restart, "failed");
  assert.match(outcome.log, /rebuilt, but the restart failed: .*denied/);
});

test("a print that does not finish is unknown, and running is null", async (t) => {
  const outcome = await rebuilt(t, (args) => (args[0] === "print" ? { status: -1, output: "ETIMEDOUT" } : null));
  assert.equal(outcome.restart, "unknown");
  assert.equal(outcome.running, null);
  assert.match(outcome.log, /macOS did not say whether it was running, so not restarted\n$/);
});

test("a hidden icon is rebuilt and left hidden", async (t) => {
  const { w, mac } = await withIcon(t);
  mac.job(LABEL).running = false;
  const result = await rebuildNow(options(w, mac));
  assert.ok(result.ok);
  assert.equal(result.restart, "was-not-running");
  assert.equal(mac.calls.some((call) => call[1] === "kickstart"), false);
});

test("one label, two state folders: a copy's commands run no launchctl and leave the other folder's icon and plist alone", async (t) => {
  const { w, mac } = await withIcon(t);
  const plist = fs.readFileSync(plistPath(w), "utf8");
  const copy = path.join(w.root, "state-copy");
  fs.cpSync(w.dir, copy, { recursive: true });
  const onCopy = { ...options(w, mac), stateDir: copy };
  writeMenubarSources(w.clone, "// version two\n");

  const result = await rebuildNow(onCopy);
  assert.ok(result.ok);
  assert.equal(result.restart, "other-folder");
  const shown = await showApp(onCopy);
  assert.ok(!shown.ok);
  assert.match(shown.message, /lahe install --menu-bar/);
  assert.equal((await appState({ ...onCopy, platform: "darwin" })).running, false);
  assert.equal((await removeApp(onCopy)).ok, true);
  assert.deepEqual(mac.calls.filter((call) => call[0] === "launchctl"), [], "no launchctl call from the copy");
  assert.equal(fs.readFileSync(plistPath(w), "utf8"), plist);
  assert.deepEqual(mac.job(LABEL), { loaded: true, running: true });
  assert.equal(fs.existsSync(appPath(copy)), false);
  assert.equal(installRecord(copy)["menubar"], undefined);
  assert.ok(block(w.dir));
  assert.ok(fs.existsSync(program(w)));
});

test("appState reads installed and running, installed and not running, not installed, a failed rebuild, and stopped, and changes nothing", async (t) => {
  const w = world(t);
  const mac = fakeMac();
  const ask = () => appState({ ...options(w, mac), platform: "darwin" });
  assert.deepEqual(await ask(), { installed: false, running: false, stopped: null, lastError: null });
  assert.ok((await installApp({ ...options(w, mac), clone: w.clone })).ok);
  mac.calls.length = 0;
  assert.equal((await ask()).running, true);
  mac.job(LABEL).running = false;
  assert.equal((await ask()).running, false);
  assert.equal((await ask()).installed, true);
  writeInstall(w.dir, {
    ...installRecord(w.dir),
    menubar: { ...block(w.dir), last_error: { at: "2026-10-12T15:00:00.000Z", message: "error: expected expression" } }
  });
  assert.deepEqual((await ask()).lastError, { at: "2026-10-12T15:00:00.000Z", message: "error: expected expression" });
  writeInstall(w.dir, { ...installRecord(w.dir), menubar: { ...block(w.dir), last_error: {} } });
  assert.deepEqual((await ask()).lastError, { at: null, message: "" });
  fs.writeFileSync(path.join(w.dir, STOP_FILE), JSON.stringify({ by: "menu bar", at: "2026-10-12T15:41:00.000Z" }));
  assert.deepEqual((await ask()).stopped, { by: "menu bar", at: "2026-10-12T15:41:00.000Z" });
  assert.ok(mac.calls.filter((call) => call[0] === "launchctl").every((call) => call[1] === "print"), "status only reads");
});
