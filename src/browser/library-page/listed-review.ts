/*
 * read-when: Reading a new field of the list's answer, or when a field the server sent is missing on the Library page.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type {
  AttachedAgent,
  AwayAgent,
  ExpiryReason,
  ListedPage,
  ListedRequest,
  ListedReview,
  Openable,
  RequestState,
  ReviewKind,
  WatchingAgent
} from "../../contract/library-list.ts";

export function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

export function texts(value: unknown): readonly string[] {
  return list(value).filter((entry): entry is string => typeof entry === "string");
}

function openableOf(value: unknown): Openable {
  return value === "via-agent" || value === "missing" ? value : "yes";
}

function kindOf(value: unknown): ReviewKind {
  return value === "worktree" || value === "dev-server" || value === "legacy" ? value : "static";
}

function stateOf(value: unknown): RequestState | null {
  return value === "waiting" || value === "done" || value === "refused" || value === "expired" ? value : null;
}

function reasonOf(value: unknown): ExpiryReason | null {
  return value === "attach_changed" || value === "monitor_dead" || value === "timeout" ? value : null;
}

function requestOf(value: unknown): ListedRequest | null {
  if (!isJsonObject(value)) return null;
  const state = stateOf(value["state"]);
  if (state === null) return null;
  return {
    id: text(value["id"]) ?? "",
    action: value["action"] === "launch" ? "launch" : "pickup",
    at: text(value["at"]) ?? "",
    state,
    by_name: text(value["by_name"]),
    text: text(value["text"]),
    answered_at: text(value["answered_at"]),
    reason: reasonOf(value["reason"])
  };
}

function pagesOf(value: unknown): readonly ListedPage[] {
  return list(value)
    .filter(isJsonObject)
    .map((page) => ({ title: text(page["title"]), path: text(page["path"]), source: text(page["source"]) }));
}

export function reviewOf(id: string, raw: JsonObject): ListedReview {
  return {
    id,
    title: text(raw["title"]),
    display_name: text(raw["display_name"]),
    file: text(raw["file"]),
    folder: text(raw["folder"]),
    path_hint: text(raw["path_hint"]),
    project_path: text(raw["project_path"]),
    fold_kind: raw["fold_kind"] === "document" || raw["fold_kind"] === "folder" ? raw["fold_kind"] : null,
    project: text(raw["project"]),
    last: text(raw["last"]),
    waiting: count(raw["waiting"]),
    total: count(raw["total"]),
    counts_as_of: text(raw["counts_as_of"]),
    ended: raw["ended"] === true,
    retired: raw["retired"] === true,
    served_url: text(raw["served_url"]),
    openable: openableOf(raw["openable"]),
    kind: kindOf(raw["kind"]),
    starred: raw["starred"] === true,
    custom_name: text(raw["custom_name"]),
    unreadable: raw["unreadable"] === true,
    request: requestOf(raw["request"]),
    pages: pagesOf(raw["pages"]),
    folded_from: texts(raw["folded_from"]),
    address: text(raw["address"]),
    moved: raw["moved"] === true
  };
}

export function attachedOf(value: unknown): AttachedAgent | null {
  if (!isJsonObject(value)) return null;
  return { session: text(value["session"]) ?? "", name: text(value["name"]), watching: value["watching"] === true, closed: value["closed"] === true };
}

export function watchingOf(value: unknown): WatchingAgent | null {
  if (!isJsonObject(value)) return null;
  return {
    session: text(value["session"]) ?? "",
    name: text(value["name"]),
    state: value["state"] === "working" ? "working" : "listening",
    last_active: text(value["last_active"])
  };
}

export function awayOf(value: unknown): AwayAgent | null {
  if (!isJsonObject(value)) return null;
  return { session: text(value["session"]) ?? "", name: text(value["name"]), last_active: text(value["last_active"]) };
}
