/*
 * read-when: Changing how a command reads service.json, or what it does when the file is torn, missing or names a server that is gone.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { readyPath } from "./state-dir.ts";

export interface ReadyPages {
  readonly port: number;
  readonly printed_port: number;
  readonly printed_ending: string | null;
  readonly printed_ending_reason: string | null;
  readonly port_free: JsonObject;
  readonly lahe_names: JsonObject;
  readonly lahe_proved_on: number | null;
}
export interface Ready {
  readonly port: number;
  readonly pid: number;
  readonly started_at: string;
  readonly service_contract: number;
  readonly always_on: boolean;
  readonly state_dir: string | null;
  readonly pages: ReadyPages | null;
  readonly install: { readonly system: string; readonly label: string } | null;
}
export type FoundReady =
  | { readonly state: "read"; readonly value: Ready }
  | { readonly state: "none" }
  | { readonly state: "damaged" }
  | { readonly state: "unreadable"; readonly why: string };

const NOTHING: JsonObject = {};

function textOr(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function pagesOf(value: unknown): ReadyPages | null {
  if (!isJsonObject(value) || typeof value["port"] !== "number") return null;
  const { port, printed_port: printed, port_free: portFree, lahe_names: names, lahe_proved_on: provedOn } = value;
  return {
    port,
    printed_port: typeof printed === "number" ? printed : port,
    printed_ending: textOr(value["printed_ending"]),
    printed_ending_reason: textOr(value["printed_ending_reason"]),
    port_free: isJsonObject(portFree) ? portFree : NOTHING,
    lahe_names: isJsonObject(names) ? names : NOTHING,
    lahe_proved_on: typeof provedOn === "number" ? provedOn : null
  };
}

function readyOf(value: unknown): Ready | null {
  if (!isJsonObject(value)) return null;
  const { port, pid, started_at: startedAt, service_contract: contract, install } = value;
  if (typeof port !== "number" || typeof pid !== "number" || typeof startedAt !== "string") return null;
  const system = isJsonObject(install) ? textOr(install["system"]) : null;
  const label = isJsonObject(install) ? textOr(install["label"]) : null;
  return {
    port,
    pid,
    started_at: startedAt,
    service_contract: typeof contract === "number" ? contract : 0,
    always_on: value["always_on"] === true,
    state_dir: textOr(value["state_dir"]),
    pages: pagesOf(value["pages"]),
    install: system === null ? null : { system, label: label ?? "" }
  };
}

export function findReady(dir: string): FoundReady {
  let text: string;
  try {
    text = fs.readFileSync(readyPath(dir), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return { state: "none" };
    return { state: "unreadable", why: error instanceof Error ? error.message : String(error) };
  }
  try {
    const value = readyOf(JSON.parse(text));
    return value === null ? { state: "damaged" } : { state: "read", value };
  } catch {
    return { state: "damaged" };
  }
}

export function readyOrNull(dir: string): Ready | null {
  const found = findReady(dir);
  return found.state === "read" ? found.value : null;
}
