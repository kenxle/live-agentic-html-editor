/*
 * read-when: Changing when a new server believes the last one that .lahe works, or what turns that belief away.
 */

import fs from "node:fs";
import type { JsonObject } from "../../contract/json-object.ts";
import { realOrNull } from "../store/real-paths.ts";
import { readyOrNull } from "../store/ready-reading.ts";
import { hasMarker } from "../system/admin-steps.ts";

function resolverSends(file: string, port: number): boolean {
  try {
    const text = fs.readFileSync(file, "utf8");
    return hasMarker(text) && new RegExp("\\b" + String(port) + "\\b").test(text);
  } catch {
    return false;
  }
}

export function provedByLastServer(dir: string, installed: JsonObject | null): boolean {
  const port = installed?.["name_server_port"];
  const resolver = installed?.["resolver"];
  if (typeof port !== "number" || typeof resolver !== "string") return false;
  const last = readyOrNull(dir);
  if (last === null || last.state_dir !== realOrNull(dir)) return false;
  return last.pages?.lahe_proved_on === port && resolverSends(resolver, port);
}
