/*
 * read-when: Changing when the server rebuilds the menu bar icon by itself, or why it has not.
 */

import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { readInstall } from "../system/install-record.ts";
import { appendMenuBarLog, describeApp, ownsItem } from "./app.ts";
import { buildRunning, SOURCE_FILES, sourceDir, sourceStamp } from "./build.ts";

const REST_MS = 60 * 60 * 1000;
const CLI_ENTRY = path.join(import.meta.dirname, "..", "..", "..", "bin", "lahe.js");

export type TickResult =
  | { readonly rebuilt: true }
  | {
      readonly rebuilt: false;
      readonly reason:
        | "not_macos"
        | "building"
        | "not_installed"
        | "source"
        | "current"
        | "failed before"
        | "resting"
        | "another state folder's icon"
        | "did not finish";
    };

export interface TickOptions {
  readonly stateDir: string;
  readonly platform?: string | undefined;
  readonly home?: string | undefined;
  readonly uid?: number | undefined;
  readonly label?: string | undefined;
  readonly now?: (() => number) | undefined;
  readonly spawnRebuild?: ((stateDir: string) => Promise<{ readonly ok: boolean }>) | undefined;
}

type Reason = Extract<TickResult, { readonly rebuilt: false }>["reason"];

interface Due {
  readonly stamp: string;
  readonly now: () => number;
}

const inFlight = new Set<string>();
const resting = new Map<string, { readonly stamp: string; readonly until: number }>();
const stamps = new Map<string, { readonly key: string; readonly stamp: string }>();

function sourceStatKey(clone: string): string | null {
  const parts: string[] = [];
  for (const name of SOURCE_FILES) {
    const stat = fs.statSync(path.join(sourceDir(clone), name), { throwIfNoEntry: false });
    if (stat === undefined) return null;
    parts.push([stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join(":"));
  }
  return parts.join("|");
}

function currentStamp(clone: string): string | null {
  try {
    const key = sourceStatKey(clone);
    const held = stamps.get(clone);
    if (key !== null && held?.key === key) return held.stamp;
    const stamp = sourceStamp(clone);
    if (key !== null) stamps.set(clone, { key, stamp });
    return stamp;
  } catch {
    return null;
  }
}

function spawnRebuildChild(stateDir: string): Promise<{ readonly ok: boolean }> {
  return new Promise((resolve) => {
    const child = childProcess.spawn(process.execPath, [CLI_ENTRY, "menubar", "rebuild", "--state-dir", stateDir], {
      stdio: "ignore"
    });
    child.once("error", (error) => {
      appendMenuBarLog(stateDir, "could not start the rebuild: " + error.message);
      resolve({ ok: false });
    });
    child.once("exit", (code) => {
      resolve({ ok: code === 0 });
    });
  });
}

function hasFailed(block: JsonObject, stamp: string): boolean {
  const lastError = block["last_error"];
  return isJsonObject(lastError) && lastError["source_stamp"] === stamp;
}

function dueBuild(options: TickOptions): Due | Reason {
  const record = readInstall(options.stateDir);
  const block = record?.["menubar"];
  const clone = record?.["clone"];
  if (!isJsonObject(block) || typeof clone !== "string" || clone === "") return "not_installed";
  const stamp = currentStamp(clone);
  if (stamp === null) return "source";
  if (stamp === block["source_stamp"]) return "current";
  if (hasFailed(block, stamp)) return "failed before";
  const now = options.now ?? Date.now;
  const rest = resting.get(options.stateDir);
  if (rest?.stamp === stamp && now() < rest.until) return "resting";
  if (buildRunning(options.stateDir)) return "building";
  const item = describeApp({
    home: options.home ?? os.homedir(),
    uid: options.uid ?? process.getuid?.() ?? 0,
    label: options.label,
    stateDir: options.stateDir
  });
  return ownsItem(item) ? { stamp, now } : "another state folder's icon";
}

async function runBuild(options: TickOptions, due: Due): Promise<TickResult> {
  const dir = options.stateDir;
  let built = false;
  try {
    built = (await (options.spawnRebuild ?? spawnRebuildChild)(dir)).ok;
  } catch (error) {
    appendMenuBarLog(dir, "rebuild crashed: " + (error instanceof Error ? error.message : String(error)));
  }
  inFlight.delete(dir);
  if (built) {
    resting.delete(dir);
    return { rebuilt: true };
  }
  resting.set(dir, { stamp: due.stamp, until: due.now() + REST_MS });
  return { rebuilt: false, reason: "did not finish" };
}

function skipped(reason: Reason): Promise<TickResult> {
  return Promise.resolve({ rebuilt: false, reason });
}

export function tick(options: TickOptions): Promise<TickResult> {
  if ((options.platform ?? process.platform) !== "darwin") return skipped("not_macos");
  if (inFlight.has(options.stateDir)) return skipped("building");
  const due = dueBuild(options);
  if (typeof due === "string") return skipped(due);
  inFlight.add(options.stateDir);
  return runBuild(options, due);
}
