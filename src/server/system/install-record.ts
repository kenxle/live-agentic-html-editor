/*
 * read-when: Changing what install.json holds, how it is read or written, or why an installed login item needs `lahe install` again.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type { System } from "./login-item.ts";

export const INSTALL_FILE = "install.json";

export interface InstalledView {
  readonly system: System | null;
  readonly label: string | null;
  readonly port: number | null;
  readonly stateDir: string | null;
  readonly node: string | null;
  readonly clone: string | null;
  readonly entry: string | null;
  readonly uid: number | null;
}

const SYSTEMS: readonly System[] = ["macos", "linux", "windows"];

export function installPath(dir: string): string {
  return path.join(dir, INSTALL_FILE);
}

export function readInstall(dir: string): JsonObject | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(installPath(dir), "utf8"));
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeInstall(dir: string, record: JsonObject): void {
  fs.mkdirSync(dir, { recursive: true });
  const target = installPath(dir);
  const temp = target + ".tmp-" + String(process.pid);
  fs.writeFileSync(temp, JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, target);
}

export function installedFor(dir: string, port: number): JsonObject | null {
  const record = readInstall(dir);
  return record !== null && record["port"] === port ? record : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function count(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

export function installedView(record: JsonObject): InstalledView {
  return {
    system: SYSTEMS.find((system) => system === record["system"]) ?? null,
    label: text(record["label"]),
    port: count(record["port"]),
    stateDir: text(record["state_dir"]),
    node: text(record["node"]),
    clone: text(record["clone"]),
    entry: text(record["entry"]),
    uid: count(record["uid"])
  };
}

export function reinstallReason(record: JsonObject | null): string | null {
  if (record === null) return null;
  const { node, clone } = installedView(record);
  if (node !== null && node !== "" && !fs.existsSync(node)) {
    return "the Node at " + node + " is gone; run `lahe install` again";
  }
  if (clone !== null && clone !== "" && !fs.existsSync(clone)) {
    return "the clone at " + clone + " is gone; run `lahe install` again from the clone you use";
  }
  return null;
}
