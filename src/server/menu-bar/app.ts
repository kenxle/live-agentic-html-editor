/*
 * read-when: Changing how the menu bar icon is installed, shown, removed, rebuilt or reported.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { readInstall, writeInstall } from "../system/install-record.ts";
import { isInstalledText, knownLabel, MENUBAR_LABEL, plistText, writeItem } from "../system/login-item.ts";
import type { Command, LoginItem } from "../system/login-item.ts";
import { defaultRunner, loadItem, runCommands } from "../system/service-manager.ts";
import type { CommandRunner, RunResult } from "../system/service-manager.ts";
import { readStopMarker } from "../system/stop-hold.ts";
import type { StopMarker } from "../system/stop-hold.ts";
import { appPath, build, didNotFinish, EXECUTABLE, FAILED, sourceStamp } from "./build.ts";
import type { BuildOptions, MenuBarFailure } from "./build.ts";

export const LABEL: string = MENUBAR_LABEL;
export const LOG_FILE = "menubar.log";

const RUNNING = /^\s*state = running\s*$/m;

export type MenuBarItem = Extract<LoginItem, { readonly system: "macos" }> & {
  readonly restart: Command;
  readonly print: Command;
};

export interface ItemPlace {
  readonly home: string;
  readonly uid: number;
  readonly label?: string | undefined;
  readonly stateDir: string;
}

export interface AppOptions {
  readonly stateDir: string;
  readonly home?: string | undefined;
  readonly uid?: number | undefined;
  readonly label?: string | undefined;
  readonly runner?: CommandRunner | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

export type Restart = "restarted" | "was-not-running" | "other-folder" | "failed" | "unknown";

export interface AppState {
  readonly installed: boolean;
  readonly running: boolean | null;
  readonly stopped: StopMarker | null;
  readonly lastError: { readonly at: string | null; readonly message: string } | null;
}

export function describeApp(place: ItemPlace): MenuBarItem {
  const label = knownLabel(place.label ?? LABEL);
  const domain = `gui/${String(place.uid)}` as const;
  const target = domain + "/" + label;
  const plist = path.join(place.home, "Library", "LaunchAgents", label + ".plist");
  const program = path.join(appPath(place.stateDir), "Contents", "MacOS", EXECUTABLE);
  return {
    system: "macos",
    domain,
    label,
    path: plist,
    contents: plistText(label, [program, "--state-dir", place.stateDir], path.join(place.stateDir, LOG_FILE), {
      keepAliveOnCrash: true
    }),
    load: [["launchctl", "bootstrap", domain, plist]],
    start: [["launchctl", "kickstart", target]],
    unload: [["launchctl", "bootout", target]],
    restart: ["launchctl", "kickstart", "-k", target],
    print: ["launchctl", "print", target]
  };
}

function itemFor(options: AppOptions): MenuBarItem {
  return describeApp({
    home: options.home ?? os.homedir(),
    uid: options.uid ?? process.getuid?.() ?? 0,
    label: options.label,
    stateDir: options.stateDir
  });
}

function blockOf(record: JsonObject | null): JsonObject | null {
  const block = record?.["menubar"];
  return isJsonObject(block) ? block : null;
}

function writeBlock(stateDir: string, change: (block: JsonObject) => JsonObject | null): void {
  const record = readInstall(stateDir);
  if (record === null) return;
  const next = change(blockOf(record) ?? {});
  const rest = Object.fromEntries(Object.entries(record).filter(([key]) => key !== "menubar"));
  writeInstall(stateDir, next === null ? rest : { ...record, menubar: next });
}

export function appendMenuBarLog(stateDir: string, line: string): void {
  try {
    fs.appendFileSync(
      path.join(stateDir, LOG_FILE),
      new Date().toISOString() + " " + line.replace(/\n/g, "\n    ") + "\n"
    );
  } catch {
    return;
  }
}

export function ownsItem(item: MenuBarItem): boolean {
  try {
    return isInstalledText(item, fs.readFileSync(item.path, "utf8"));
  } catch {
    return false;
  }
}

async function isRunning(item: MenuBarItem, runner: CommandRunner): Promise<boolean | null> {
  const [program, ...args] = item.print;
  const printed = await runner(program, args);
  if (didNotFinish(printed)) return null;
  return printed.status === 0 && RUNNING.test(printed.output);
}

async function loadAndStart(item: MenuBarItem, options: AppOptions): Promise<RunResult> {
  const loaded = await loadItem(item, { runner: options.runner, wait: options.wait });
  return loaded.ok ? runCommands(item.start, options.runner ?? defaultRunner) : loaded;
}

export async function installApp(
  options: AppOptions & BuildOptions
): Promise<
  { readonly ok: true; readonly item: MenuBarItem; readonly app: string; readonly loaded: RunResult } | MenuBarFailure
> {
  const built = await build(options);
  if (!built.ok) {
    if (built.code !== FAILED.NO_TOOLS) appendMenuBarLog(options.stateDir, "install build failed: " + built.message);
    return built;
  }
  const item = itemFor(options);
  writeItem(item);
  const loaded = await loadAndStart(item, options);
  writeBlock(options.stateDir, () => ({
    app: built.app,
    label: item.label,
    login_item: item.path,
    source_stamp: built.stamp,
    built_at: built.builtAt
  }));
  return { ok: true, item, app: built.app, loaded };
}

function notInstalled(): MenuBarFailure {
  return {
    ok: false,
    code: FAILED.NOT_INSTALLED,
    message: "the menu bar icon is not installed; `lahe install --menu-bar` adds it"
  };
}

function notStarted(failed: string): MenuBarFailure {
  return { ok: false, code: FAILED.LAUNCHD, message: "launchd did not start the menu bar app (" + failed + ")" };
}

export async function showApp(options: AppOptions): Promise<{ readonly ok: true } | MenuBarFailure> {
  if (blockOf(readInstall(options.stateDir)) === null) return notInstalled();
  const item = itemFor(options);
  if (!ownsItem(item)) {
    return {
      ok: false,
      code: FAILED.NOT_INSTALLED,
      message:
        "the menu bar app's login item " +
        item.path +
        " is missing or not what Lahe writes for this state folder, so it was not started; run `lahe install --menu-bar`"
    };
  }
  const shown = await runCommands(item.start, options.runner ?? defaultRunner);
  if (shown.ok) return { ok: true };
  if (!shown.notLoaded) return notStarted(shown.failed);
  const loaded = await loadAndStart(item, options);
  return loaded.ok ? { ok: true } : notStarted(loaded.failed);
}

export async function removeApp(options: AppOptions): Promise<{ readonly ok: true; readonly item: MenuBarItem }> {
  const item = itemFor(options);
  if (ownsItem(item)) {
    await runCommands(item.unload, options.runner ?? defaultRunner);
    fs.rmSync(item.path, { force: true });
  }
  fs.rmSync(appPath(options.stateDir), { recursive: true, force: true });
  writeBlock(options.stateDir, () => null);
  return { ok: true, item };
}

function stampOrNull(clone: string): string | null {
  try {
    return sourceStamp(clone);
  } catch {
    return null;
  }
}

async function restartIfRunning(options: AppOptions): Promise<Restart> {
  const runner = options.runner ?? defaultRunner;
  const item = itemFor(options);
  if (!ownsItem(item)) return "other-folder";
  const running = await isRunning(item, runner);
  if (running === null) return "unknown";
  if (!running) return "was-not-running";
  const again = await runCommands([item.restart], runner);
  if (again.ok) return "restarted";
  appendMenuBarLog(options.stateDir, "rebuilt, but the restart failed: " + again.failed);
  return "failed";
}

const RESTART_WORDS: Readonly<Record<Restart, string>> = {
  restarted: "restarted",
  "was-not-running": "not running so not restarted",
  "other-folder": "the icon's login item is another state folder's, so not restarted",
  failed: "not restarted",
  unknown: "macOS did not say whether it was running, so not restarted"
};

export async function rebuildNow(
  options: AppOptions & Omit<BuildOptions, "clone">
): Promise<
  { readonly ok: true; readonly app: string; readonly stamp: string; readonly restart: Restart } | MenuBarFailure
> {
  const record = readInstall(options.stateDir);
  if (record === null || blockOf(record) === null) return notInstalled();
  const clone = record["clone"];
  if (typeof clone !== "string" || clone === "") {
    return {
      ok: false,
      code: FAILED.SOURCE,
      message: "install.json names no clone to build from; run `lahe install --menu-bar`"
    };
  }
  const before = stampOrNull(clone);
  const built = await build({
    clone,
    stateDir: options.stateDir,
    runner: options.runner,
    arch: options.arch,
    defines: options.defines,
    now: options.now
  });
  if (!built.ok) {
    const stamp = built.stamp ?? before;
    appendMenuBarLog(
      options.stateDir,
      "rebuild failed (source " + (stamp === null ? "unreadable" : stamp.slice(0, 12)) + "): " + built.message
    );
    const lastError = {
      at: new Date((options.now ?? Date.now)()).toISOString(),
      message: built.message,
      source_stamp: built.code === FAILED.NOT_FINISHED ? null : stamp
    };
    writeBlock(options.stateDir, (block) => ({ ...block, last_error: lastError }));
    return built;
  }
  writeBlock(options.stateDir, (block) => ({
    ...Object.fromEntries(Object.entries(block).filter(([key]) => key !== "last_error")),
    app: built.app,
    source_stamp: built.stamp,
    built_at: built.builtAt
  }));
  const restart = await restartIfRunning(options);
  appendMenuBarLog(options.stateDir, "rebuilt from source " + built.stamp.slice(0, 12) + ", " + RESTART_WORDS[restart]);
  return { ok: true, app: built.app, stamp: built.stamp, restart };
}

function lastErrorOf(block: JsonObject): AppState["lastError"] {
  const held = block["last_error"];
  if (!isJsonObject(held)) return null;
  const at = held["at"];
  const message = held["message"];
  return { at: typeof at === "string" ? at : null, message: typeof message === "string" ? message : "" };
}

export async function appState(options: AppOptions & { readonly platform?: string | undefined }): Promise<AppState> {
  const block = blockOf(readInstall(options.stateDir));
  let running: boolean | null = false;
  if (block !== null && (options.platform ?? process.platform) === "darwin") {
    const item = itemFor(options);
    if (ownsItem(item)) running = await isRunning(item, options.runner ?? defaultRunner);
  }
  return {
    installed: block !== null,
    running,
    stopped: readStopMarker(options.stateDir),
    lastError: block === null ? null : lastErrorOf(block)
  };
}
