/*
 * read-when: Changing what lahe status takes from service.json: the server's port and each review's token.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { findJson } from "../../server/store/found-file.ts";
import { readyPath } from "../../server/store/state-dir.ts";
import { runsAsUs } from "../../server/system/one-server.ts";

export interface Credentials {
  readonly token: string;
  readonly origin: string | null;
}

export function serviceFile(dir: string): JsonObject | null {
  const found = findJson(readyPath(dir));
  return found.state === "read" ? found.value : null;
}

export function servicePort(file: JsonObject | null): number | null {
  const port = file?.["port"];
  return typeof port === "number" && port > 0 ? port : null;
}

export function serverRuns(file: JsonObject | null): boolean {
  const pid = file?.["pid"];
  return typeof pid === "number" && runsAsUs(pid);
}

function credentialsOf(held: unknown): Credentials | null {
  if (!isJsonObject(held)) return null;
  const origins = held["origins"];
  const first: unknown = Array.isArray(origins) ? origins[0] : null;
  const token = held["token"];
  return { token: typeof token === "string" ? token : "", origin: typeof first === "string" ? first : null };
}

export function heldReviews(dir: string, file: JsonObject | null = serviceFile(dir)): ReadonlyMap<string, Credentials> {
  const listed = file?.["reviews"];
  const held = new Map<string, Credentials>();
  if (!isJsonObject(listed)) return held;
  for (const [id, entry] of Object.entries(listed)) {
    const credentials = credentialsOf(entry);
    if (credentials !== null) held.set(id, credentials);
  }
  return held;
}
