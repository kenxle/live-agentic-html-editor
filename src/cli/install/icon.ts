/*
 * read-when: Changing when lahe install adds, keeps or removes the menu bar icon.
 */

import fs from "node:fs";
import path from "node:path";
import { describeApp, installApp, LOG_FILE, ownsItem, removeApp } from "../../server/menu-bar/app.ts";
import type { AppOptions } from "../../server/menu-bar/app.ts";
import { FAILED } from "../../server/menu-bar/build.ts";
import type { BuildOptions } from "../../server/menu-bar/build.ts";
import { installedView, readInstall } from "../../server/system/install-record.ts";
import { readStopMarker } from "../../server/system/stop-hold.ts";
import { shown } from "./install-parts.ts";
import type { InstallParts } from "./install-parts.ts";

const QUESTION = "Add the Lahe icon to the menu bar? It shows what is waiting on you. [y/N] ";
const NO_ICON = "lahe install: no menu bar icon. `lahe install --menu-bar` adds it later.\n";
const YES = /^\s*y(es)?\s*$/i;

function appOptions(parts: InstallParts): AppOptions & BuildOptions {
  const { dir, home, uid, runner, wait, arch } = parts;
  const record = readInstall(dir) ?? parts.record;
  const recorded = record === null ? null : installedView(record).clone;
  return {
    clone: recorded === null || recorded === "" ? parts.clone : recorded,
    stateDir: dir,
    home,
    uid: uid ?? undefined,
    label: parts.menubarLabel,
    runner,
    wait,
    arch
  };
}

function isRecorded(parts: InstallParts): boolean {
  return Boolean(parts.record?.["menubar"]);
}

export function iconIsThere(parts: InstallParts): boolean {
  if (parts.system !== "macos") return false;
  const { home, uid, menubarLabel, dir } = parts;
  return isRecorded(parts) || ownsItem(describeApp({ home, uid: uid ?? 0, label: menubarLabel, stateDir: dir }));
}

export function wantsIconOnly(parts: InstallParts): boolean {
  const { args, dir, item, record, system } = parts;
  if (system !== "macos" || args.menuBar !== true || args.port80 || args.laheNames || record === null) return false;
  const installed = installedView(record);
  if (installed.system !== "macos" || (args.port !== null && installed.port !== args.port)) return false;
  return fs.existsSync(item.path) && readStopMarker(dir) === null;
}

export async function addIcon(parts: InstallParts): Promise<boolean> {
  const { dir, streams } = parts;
  const without = (why: string): boolean => {
    streams.err("lahe install: no menu bar icon: " + why + "\n  The rest of Lahe is installed and works without the icon.\n");
    return false;
  };
  const log = " Its log is " + path.join(dir, LOG_FILE) + ".";
  let result: Awaited<ReturnType<typeof installApp>>;
  try {
    result = await installApp(appOptions(parts));
  } catch (error) {
    return without((error instanceof Error ? error.message : String(error)) + "." + log);
  }
  if (!result.ok) return without(shown(result.message) + (result.code === FAILED.NO_TOOLS ? "" : log));
  streams.out(
    [
      "lahe install: the Lahe icon is in the menu bar, and starts at login.",
      "  app         " + result.app,
      "  login item  " + result.item.path,
      "  Hide it from its menu; `lahe menubar show` brings it back. The helper rebuilds it when its source changes.",
      ""
    ].join("\n")
  );
  if (!result.loaded.ok) {
    streams.err("lahe install: launchd did not start the icon yet (" + shown(result.loaded.failed) + "). It starts at the next login.\n");
  }
  return true;
}

export async function removeIcon(parts: InstallParts): Promise<string | null> {
  try {
    await removeApp(appOptions(parts));
    return null;
  } catch (error) {
    return "the menu bar icon (" + (error instanceof Error ? error.message : String(error)) + ")";
  }
}

export async function iconStep(parts: InstallParts): Promise<void> {
  const { args, ask, canAsk, streams, system } = parts;
  if (system !== "macos") return;
  if (args.menuBar === false) {
    if (!iconIsThere(parts)) return;
    const left = await removeIcon(parts);
    if (left === null) streams.out("lahe install: the menu bar icon is removed.\n");
    else streams.err("lahe install: still in place, because removing it failed: " + left + ". Run `lahe install --no-menu-bar` again.\n");
    return;
  }
  if (args.menuBar === null) {
    if (isRecorded(parts)) return;
    if (!canAsk || !YES.test(await ask(QUESTION))) {
      streams.out(NO_ICON);
      return;
    }
  }
  await addIcon(parts);
}
