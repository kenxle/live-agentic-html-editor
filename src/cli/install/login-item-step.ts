/*
 * read-when: Changing how install loads the login item, waits for its server, or puts back what was there when that fails.
 */

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { realOrNull } from "../../server/store/real-paths.ts";
import { installPath, writeInstall } from "../../server/system/install-record.ts";
import { LOG_FILE, stateDirIn, writeItem } from "../../server/system/login-item.ts";
import { loadItem, runCommands } from "../../server/system/service-manager.ts";
import type { RunResult } from "../../server/system/service-manager.ts";
import { clearStopMarker, STOP_FILE } from "../../server/system/stop-hold.ts";
import { caller, LIMITS, note, pause } from "../server/ask-server.ts";
import { ensureServer, ourServerElsewhere } from "../server/ensure-server.ts";
import { findServer, isOnRecord, lookOnce, whyUnusable } from "../server/find-server.ts";
import { portTaken } from "../server/port-holder.ts";
import { stopServer } from "../server/stop-server.ts";
import { namesOf, removeSetup, rootFilesHere, sayLeft, setUpBefore } from "./address-setup.ts";
import type { AddressSetup, Which } from "./address-setup.ts";
import { iconIsThere } from "./icon.ts";
import { shown } from "./install-parts.ts";
import type { InstallParts } from "./install-parts.ts";

export const INSTALLING = "a person ran install, and the login item starts a new one";
export const UNINSTALLING = "a person ran uninstall";
const ROLLING_BACK = "the login item did not start the helper, so the install was undone";

const UNLOADED_WAIT_MS = 60000;
const LOOK_EVERY_MS = 100;

type Failed = { readonly state: "failed"; readonly why: string };
export type Loaded = { readonly state: "up" } | { readonly state: "stopped" } | (Failed & { readonly step: "write" | "start" });
export type Halted = { readonly state: "stopped" } | { readonly state: "not-ours" } | Failed;
export type ServerNow = { readonly state: "known"; readonly port: number | null } | Failed;

export interface Before {
  readonly serverPort: number | null;
  readonly itemFile: Buffer | null;
  readonly isLoaded: boolean;
  readonly stopFile: Buffer | null;
  readonly rootFiles: Which;
  readonly setup: AddressSetup;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function hasLoginItem(parts: InstallParts): boolean {
  return parts.record !== null || fs.existsSync(parts.item.path);
}

export function notOurs(parts: InstallParts): string {
  return (
    "something on " + DEFAULT_HOST + ":" + String(parts.port) +
    " is not this state folder's helper. Stop it, or install with --port <n>."
  );
}

export async function serverNow(parts: InstallParts): Promise<ServerNow> {
  const { dir, port } = parts;
  const found = await findServer(dir, port, { startingMs: LIMITS.startingMs });
  if (found.state === "ours") return { state: "known", port };
  if (found.state === "silent" || found.state === "starting") {
    return hasLoginItem(parts) ? { state: "known", port } : { state: "failed", why: whyUnusable(dir, port, found) };
  }
  if (found.state !== "none") return { state: "failed", why: notOurs(parts) };
  const elsewhere = await ourServerElsewhere(dir, port);
  if (elsewhere !== null && !elsewhere.answers && !hasLoginItem(parts)) return { state: "failed", why: elsewhere.why };
  return { state: "known", port: elsewhere?.port ?? null };
}

export async function stopOurServer(parts: InstallParts, why: string, isUnloaded: boolean): Promise<Halted> {
  const { dir, port } = parts;
  const ends = Date.now() + UNLOADED_WAIT_MS;
  for (;;) {
    const found = await findServer(dir, port, { startingMs: LIMITS.startingMs });
    if (found.state === "other-folder" || found.state === "stranger") return { state: "not-ours" };
    let silent = found.state === "silent" || found.state === "starting" ? { ...found, port } : null;
    if (silent === null) {
      const halted = await stopServer(dir, why);
      if (halted.state === "failed") return halted;
      if (halted.state === "silent") silent = halted;
      else if (found.state === "none" || halted.state === "stopped") return { state: "stopped" };
      else if (halted.state === "not-ours") return { state: "failed", why: "refusing to stop an unverified pid from service.json" };
      else return { state: (await lookOnce(dir, port)).state === "none" ? "stopped" : "not-ours" };
    }
    if (!isUnloaded || Date.now() >= ends) return { state: "failed", why: whyUnusable(dir, silent.port, silent) };
  }
}

export function removeFile(file: string): string | null {
  try {
    fs.unlinkSync(file);
    return null;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ENOENT" ? null : file + " (" + messageOf(error) + ")";
  }
}

export async function removeLoginItem(parts: InstallParts, why: string): Promise<{ readonly unloaded: RunResult; readonly left: string | null }> {
  const { dir, item, runner, system } = parts;
  note(dir, "unloading the login item, which stops the helper it runs: " + caller() + " asked, because " + why);
  const unloaded = await runCommands(item.unload, runner);
  const left = removeFile(item.path);
  if (system === "linux") await runCommands([["systemctl", "--user", "daemon-reload"]], runner);
  return { unloaded, left };
}

function bytesOf(file: string): Buffer | null {
  try {
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}

async function isItemLoaded(parts: InstallParts): Promise<boolean> {
  const { item, runner } = parts;
  if (item.system !== "macos") return true;
  const shownItem = await runCommands([["launchctl", "print", item.domain + "/" + item.label]], runner);
  return shownItem.ok || !shownItem.notLoaded;
}

export async function lookBefore(parts: InstallParts, serverPort: number | null): Promise<Before> {
  const itemFile = bytesOf(parts.item.path);
  return {
    serverPort,
    itemFile,
    isLoaded: itemFile !== null && (await isItemLoaded(parts)),
    stopFile: bytesOf(path.join(parts.dir, STOP_FILE)),
    rootFiles: rootFilesHere(parts),
    setup: setUpBefore(parts)
  };
}

export function itemOfAnotherFolder(parts: InstallParts): string | null {
  const text = bytesOf(parts.item.path)?.toString("utf8") ?? "";
  const named = stateDirIn(parts.item, text);
  if (named === null || named === parts.dir) return null;
  const real = realOrNull(named);
  return real !== null && real === realOrNull(parts.dir) ? null : named;
}

async function waitForServer(parts: InstallParts, failed: string | null, stopped: () => Promise<boolean>): Promise<Loaded> {
  const { dir, port, pagesPort, streams, noticeMs, waitMs } = parts;
  const began = Date.now();
  let isTold = false;
  for (;;) {
    const seen = await lookOnce(dir, port);
    const isUp = seen.state === "ours" && seen.health.always_on === true && isOnRecord(dir, port, seen.health);
    if (await stopped()) return { state: "stopped" };
    if (failed === null && isUp) return { state: "up" };
    if (!isTold && Date.now() - began >= noticeMs) {
      streams.out("lahe install: still waiting for the helper to start. A busy computer can take a minute or two.\n");
      isTold = true;
    }
    if (failed !== null || Date.now() - began >= waitMs) {
      const isBlocked = seen.state === "none" && (await portTaken(pagesPort));
      const why =
        "the login item did not start the helper" + (failed === null ? "" : " (" + shown(failed) + ")") + "." +
        (isBlocked ? " The pages port " + String(pagesPort) + " is taken by another program, so the helper could not start." : "") +
        " Its log is " + path.join(dir, LOG_FILE) + ".";
      return { state: "failed", step: "start", why };
    }
    await pause(LOOK_EVERY_MS);
  }
}

export async function loadAndWait(parts: InstallParts, record: JsonObject, stopped: () => Promise<boolean>): Promise<Loaded> {
  const { dir, item, runner, wait } = parts;
  try {
    writeInstall(dir, record);
    clearStopMarker(dir);
    writeItem(item);
  } catch (error) {
    return { state: "failed", step: "write", why: "the login item could not be written (" + messageOf(error) + ")." };
  }
  const loaded = await loadItem(item, { runner, wait });
  return waitForServer(parts, loaded.failed, stopped);
}

async function takeOutNewSetup(parts: InstallParts, before: Before): Promise<readonly string[]> {
  const now = rootFilesHere(parts);
  return removeSetup(parts, {
    resolver: parts.args.laheNames && now.resolver && !before.rootFiles.resolver,
    forward: parts.args.port80 && now.forward && !before.rootFiles.forward
  });
}

function startsAgain(before: Before): boolean {
  return before.isLoaded && before.stopFile === null;
}

async function restoreItem(parts: InstallParts, before: Before, itemFile: Buffer): Promise<string | null> {
  const { dir, item, record, runner, system, wait } = parts;
  const starts = startsAgain(before);
  if ((system !== "macos" || !starts) && fs.existsSync(item.path)) await removeLoginItem(parts, ROLLING_BACK);
  try {
    if (record !== null) writeInstall(dir, record);
    fs.mkdirSync(path.dirname(item.path), { recursive: true });
    fs.writeFileSync(item.path, itemFile, { mode: 0o644 });
    if (before.stopFile !== null) fs.writeFileSync(path.join(dir, STOP_FILE), before.stopFile);
  } catch (error) {
    return messageOf(error);
  }
  if (!starts) return null;
  const loaded = await loadItem(item, { runner, wait });
  return loaded.ok ? null : shown(loaded.failed);
}

export async function putBack(parts: InstallParts, before: Before): Promise<void> {
  if (before.itemFile === null) {
    await rollBack(parts, before);
    return;
  }
  const { err } = parts.streams;
  sayLeft(parts, await takeOutNewSetup(parts, before));
  const failed = await restoreItem(parts, before, before.itemFile);
  const leftRecord = parts.record === null ? removeFile(installPath(parts.dir)) : null;
  if (leftRecord !== null) sayLeft(parts, [leftRecord]);
  const idle = before.stopFile === null ? " It was not running, so it was not started.\n" : " Lahe was stopped from the menu bar, and it still is.\n";
  err(
    failed === null
      ? "lahe install: the login item that was there before is back" + (startsAgain(before) ? ", and it starts the helper.\n" : "." + idle)
      : "lahe install: the login item that was there before could not be put back (" + failed +
        "). Run `lahe install` again, or `lahe uninstall` to start the helper on demand.\n"
  );
}

async function isStillLoaded(parts: InstallParts, unloaded: RunResult): Promise<boolean> {
  if (unloaded.ok || parts.item.system !== "macos") return false;
  return (await runCommands([["launchctl", "print", parts.item.domain + "/" + parts.item.label]], parts.runner)).ok;
}

function staying(parts: InstallParts, before: Before): string | null {
  const now = rootFilesHere(parts);
  const earlier = namesOf({ resolver: now.resolver && before.rootFiles.resolver, forward: now.forward && before.rootFiles.forward });
  const stays = [...earlier, ...(iconIsThere(parts) ? ["the menu bar icon"] : [])];
  if (stays.length > 0) {
    return (
      "lahe install: nothing of this install is left. Still there from an earlier one: " + stays.join(", ") +
      ". `lahe uninstall` takes that out."
    );
  }
  if (!before.setup.by_hand) return null;
  const flags = [...(before.setup.port_80 ? ["--port-80"] : []), ...(before.setup.lahe_names ? ["--lahe-names"] : [])];
  return (
    "lahe install: nothing is left installed. What you set up by hand is still there: give the next `lahe install` " +
    flags.join(" ") + " to use it."
  );
}

export async function rollBack(parts: InstallParts, before: Before): Promise<void> {
  const { dir, item } = parts;
  const { err } = parts.streams;
  const left: string[] = [];
  if (fs.existsSync(item.path)) {
    const removed = await removeLoginItem(parts, ROLLING_BACK);
    if (removed.left !== null) left.push(removed.left);
    if (await isStillLoaded(parts, removed.unloaded)) left.push("the loaded login item " + item.label);
  }
  const record = removeFile(installPath(dir));
  if (record !== null) left.push(record);
  left.push(...(await takeOutNewSetup(parts, before)));
  sayLeft(parts, left);
  const stays = staying(parts, before);
  if (left.length === 0 || stays !== null) {
    const isOver = before.serverPort === null && left.length === 0;
    err((stays ?? "lahe install: nothing is left installed.") + (isOver ? " `lahe review` starts the helper on demand, as before." : "") + "\n");
  }
  if (before.serverPort === null) return;
  const ensured = await ensureServer(dir, before.serverPort);
  err(
    ensured.state === "failed"
      ? "lahe install: the helper could not be started on demand (" + ensured.why + "). `lahe review` starts it when it is next needed.\n"
      : "lahe install: the helper is running on demand again, as it does without a login item.\n"
  );
}
