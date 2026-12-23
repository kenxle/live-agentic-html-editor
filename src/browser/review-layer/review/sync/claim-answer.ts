/*
 * read-when: Reading a new field of the answer to a claim.
 */

import { isJsonObject } from "../../../../contract/json-object.ts";
import type { JsonObject } from "../../../../contract/json-object.ts";
import type { Answer } from "./requests.ts";

export interface Beats {
  readonly beatMs: number | null;
  readonly quietBeatMs: number | null;
}

export type ClaimAnswer =
  | ({ readonly kind: "granted"; readonly secret: string | null; readonly tookOver: boolean } & Beats)
  | ({ readonly kind: "refused"; readonly deposed: boolean; readonly reason: string } & Beats)
  | { readonly kind: "no_answer" };

const SHORTEST_BEAT_SECONDS = 1;
const LONGEST_BEAT_SECONDS = 86400;

function msOf(seconds: unknown): number | null {
  if (typeof seconds !== "number") return null;
  return seconds >= SHORTEST_BEAT_SECONDS && seconds <= LONGEST_BEAT_SECONDS ? seconds * 1000 : null;
}

function beatsIn(body: JsonObject): Beats {
  return { beatMs: msOf(body["heartbeat_seconds"]), quietBeatMs: msOf(body["quiet_heartbeat_seconds"]) };
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function parseClaimAnswer(answer: Answer): ClaimAnswer {
  if (answer.kind !== "ok" && answer.kind !== "refused") return { kind: "no_answer" };
  const body = isJsonObject(answer.body) ? answer.body : {};
  if (answer.kind === "ok" && body["granted"] !== false) {
    return { kind: "granted", secret: textOf(body["session_secret"]), tookOver: body["took_over"] === true, ...beatsIn(body) };
  }
  const error = isJsonObject(body["error"]) ? body["error"] : {};
  if (body["granted"] !== false && error["code"] !== "PROTO_SECOND_WINDOW") return { kind: "no_answer" };
  const said = textOf(body["reason"]) ?? textOf(error["detail"]) ?? "this review is already open in another window.";
  return { kind: "refused", deposed: body["deposed"] === true, reason: "The helper says " + said, ...beatsIn(body) };
}
