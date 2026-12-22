/*
 * read-when: Changing what holds the helper stopped after the menu bar's Stop, the message a lahe command prints then, or which process start ends the hold.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";

export const STOP_FILE = "stopped.json";

const STOPPED_BY = "menu bar";
const PLAIN_WORDS = /^[A-Za-z0-9 ._-]{1,40}$/;

export interface StopMarker {
  readonly by: string;
  readonly at: string | null;
}

export type StoppedError = Error & { readonly stopped: true };

export interface Launch {
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly ppid?: number | undefined;
}

function stopPath(dir: string): string {
  return path.join(dir, STOP_FILE);
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function markerFrom(parsed: unknown): StopMarker {
  const fields: JsonObject = isJsonObject(parsed) ? parsed : {};
  const by = fields["by"];
  const at = fields["at"];
  return {
    by: typeof by === "string" && PLAIN_WORDS.test(by) ? by : STOPPED_BY,
    at: typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : null
  };
}

export function readStopMarker(dir: string): StopMarker | null {
  try {
    return markerFrom(JSON.parse(fs.readFileSync(stopPath(dir), "utf8")));
  } catch (error) {
    return isMissing(error) ? null : markerFrom(null);
  }
}

export function clearStopMarker(dir: string): void {
  try {
    fs.unlinkSync(stopPath(dir));
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export function localTime(at: string | null): string {
  const when = at === null || at === "" ? null : new Date(at);
  if (when === null || Number.isNaN(when.getTime())) return "an unknown time";
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    String(when.getFullYear()) +
    "-" +
    pad(when.getMonth() + 1) +
    "-" +
    pad(when.getDate()) +
    " " +
    pad(when.getHours()) +
    ":" +
    pad(when.getMinutes())
  );
}

export function stopMessage(marker: StopMarker): string {
  return (
    "Lahe is stopped: the person using this computer stopped it from the " +
    marker.by +
    " at " +
    localTime(marker.at) +
    ". Nothing starts it until they click Start in the Lahe menu or run `lahe install`."
  );
}

export function refuseWhileStopped(dir: string): void {
  const marker = dir === "" ? null : readStopMarker(dir);
  if (marker === null) return;
  const held: StoppedError = Object.assign(new Error(stopMessage(marker)), { stopped: true as const });
  throw held;
}

export function startedByLoginItem(record: JsonObject | null, launch: Launch = {}): boolean {
  if (record === null || record["system"] !== "macos") return false;
  const label = record["label"];
  if (typeof label !== "string" || label === "") return false;
  const env = launch.env ?? process.env;
  return env["XPC_SERVICE_NAME"] === label && (launch.ppid ?? process.ppid) === 1;
}
