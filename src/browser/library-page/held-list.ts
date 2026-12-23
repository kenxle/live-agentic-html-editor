/*
 * read-when: Changing how the Library page brings the list it holds up to date, or when it asks for the whole list again.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type { LibraryChanges, ListedSession } from "../../contract/library-list.ts";
import { applyChanges } from "../../domain/library-changes.ts";

type Whole = JsonObject & { readonly sessions: readonly ListedSession[] };

export type HeldList =
  | { readonly stamp: string; readonly top: string; readonly value: Whole }
  | { readonly stamp: null; readonly top: string; readonly value: JsonObject };

export type Joined =
  | { readonly kind: "same"; readonly held: HeldList }
  | { readonly kind: "new"; readonly held: HeldList }
  | { readonly kind: "ask-whole" }
  | { readonly kind: "unreadable" };

function hasRows(value: unknown): boolean {
  return isJsonObject(value) && typeof value["id"] === "string" && Array.isArray(value["reviews"]) && value["reviews"].every((row) => isJsonObject(row) && typeof row["id"] === "string");
}

function isWhole(value: JsonObject): value is Whole {
  return Array.isArray(value["sessions"]) && value["sessions"].every(hasRows);
}

function isChanges(value: JsonObject): value is JsonObject & LibraryChanges {
  const sessions = value["sessions"];
  return (
    typeof value["stamp"] === "string" &&
    Array.isArray(value["gone"]) &&
    Array.isArray(sessions) &&
    sessions.every((one) => hasRows(one) && isJsonObject(one) && Array.isArray(one["gone_reviews"]))
  );
}

function topOf(value: JsonObject): string {
  return JSON.stringify([value["attached"], value["notice"], value["state_dir"], value["launch"]]);
}

export function joinList(held: HeldList | null, value: unknown): Joined {
  if (!isJsonObject(value)) return { kind: "unreadable" };
  const top = topOf(value);
  if (value["since"] === undefined) {
    if (!Array.isArray(value["sessions"])) return { kind: "unreadable" };
    const stamp = value["stamp"];
    if (typeof stamp === "string" && isWhole(value)) return { kind: "new", held: { stamp, top, value } };
    return { kind: "new", held: { stamp: null, top, value } };
  }
  if (!isChanges(value)) return { kind: "unreadable" };
  if (held === null || held.stamp === null || held.stamp !== value.since) return { kind: "ask-whole" };
  const { attached, notice, state_dir: stateDir, launch, stamp } = value;
  if (value.sessions.length === 0 && value.gone.length === 0 && top === held.top) return { kind: "same", held: { ...held, stamp } };
  const sessions = applyChanges(held.value.sessions, value);
  return { kind: "new", held: { stamp, top, value: { attached, notice, state_dir: stateDir, launch, sessions } } };
}
