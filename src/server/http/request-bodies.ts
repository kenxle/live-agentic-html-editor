/*
 * read-when: Changing what a request's body may hold.
 */

import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { acceptsNotesFlag, isRegisterableOrigin, LOOPBACK_ORIGIN_HOSTS } from "../../contract/review-write.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import type { SiteMode } from "../sites/site-entry.ts";
import type { RecordedPath } from "../store/review-changes.ts";
import type { ClaimRequest } from "../store/window-holders.ts";

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly detail: string };

export interface WriteBody {
  readonly origins: readonly string[];
  readonly adoptSession: unknown;
  readonly paths: RecordedPath | null;
  readonly only: boolean;
  readonly source: { readonly hint: string; readonly page: string | null } | null;
  readonly notes: boolean;
}

export interface BindBody {
  readonly review: SafeId;
  readonly root: string;
  readonly mode: SiteMode;
  readonly entry: string | undefined;
  readonly mounts: unknown;
  readonly containing: boolean;
  readonly linked: readonly string[] | null;
  readonly stamp: boolean;
}

function fieldsOf(body: unknown): JsonObject {
  return isJsonObject(body) ? body : {};
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function parsed<T>(value: T): Parsed<T> {
  return { ok: true, value };
}

function refused(detail: string): { readonly ok: false; readonly detail: string } {
  return { ok: false, detail };
}

export function parseEvents(body: unknown): Parsed<readonly unknown[]> {
  const events = fieldsOf(body)["events"];
  return Array.isArray(events) ? parsed<readonly unknown[]>(events) : refused("the body must be {review, events: [event, ...]}");
}

export function parseClaim(body: unknown): Parsed<ClaimRequest> {
  const fields = fieldsOf(body);
  const windowId = fields["window_id"];
  if (typeof windowId !== "string" || windowId === "") return refused("the body must be {review, window_id, takeover}");
  return parsed({
    window_id: windowId,
    session_secret: textOf(fields["session_secret"]),
    takeover: fields["takeover"] === true,
    quiet: fields["quiet"] === true,
    claim_nonce: textOf(fields["claim_nonce"])
  });
}

export function parseRelease(body: unknown): { readonly session_secret: string | undefined } {
  return { session_secret: textOf(fieldsOf(body)["session_secret"]) };
}

export function parseReviewWrite(body: unknown): Parsed<WriteBody> {
  const fields = fieldsOf(body);
  const asked: readonly unknown[] = Array.isArray(fields["origins"]) ? fields["origins"] : [];
  const origins: string[] = [];
  for (const origin of asked) {
    if (typeof origin !== "string" || !isRegisterableOrigin(origin)) {
      return refused(
        "refused origin " + JSON.stringify(String(origin)) + ': this route registers only "null" and http/https origins on ' +
          LOOPBACK_ORIGIN_HOSTS.join(", ")
      );
    }
    origins.push(origin);
  }
  const target = textOf(fields["target_path"]);
  const source = textOf(fields["source_path"]);
  const hint = textOf(fields["source_hint"]);
  return parsed({
    origins,
    adoptSession: fields["adopt_session"],
    paths: target === undefined && source === undefined ? null : { target_path: target ?? null, source_path: source ?? null },
    only: fields["only_recorded_pages"] === true,
    source: hint === undefined || hint === "" ? null : { hint, page: textOf(fields["page_path"]) || null },
    notes: acceptsNotesFlag(fields)
  });
}

export function parseRetire(body: unknown): Parsed<{ readonly review: SafeId; readonly session: SafeId }> {
  const { review, session } = fieldsOf(body);
  if (!isSafeId(review)) return refused("review must be a review id");
  if (!isSafeId(session)) return refused("session must be an agent session id");
  return parsed({ review, session });
}

function isHidden(entry: string): boolean {
  return entry.split("/").some((part) => part.startsWith("."));
}

export function parseBind(body: unknown): Parsed<BindBody> {
  const fields = fieldsOf(body);
  const { review, root, mode, entry, linked } = fields;
  if (!isSafeId(review)) return refused("review must be a review id");
  if (typeof root !== "string" || !path.isAbsolute(root)) return refused("root must be an absolute path");
  if (mode !== "folder" && mode !== "page-only") return refused("mode must be folder or page-only");
  if (entry !== undefined && (typeof entry !== "string" || isHidden(entry))) return refused("entry must be a plain path under the root");
  return parsed({
    review,
    root,
    mode,
    entry,
    mounts: fields["mounts"],
    containing: fields["containing"] === true,
    linked: Array.isArray(linked)
      ? linked.filter((file): file is string => typeof file === "string" && path.isAbsolute(file))
      : null,
    stamp: fields["stamp"] !== false
  });
}

export function parseSummaryOpen(body: unknown): Parsed<{ readonly review: SafeId }> {
  const review = fieldsOf(body)["review"];
  return isSafeId(review) ? parsed({ review }) : refused("the body must be {review, summary_version}");
}
