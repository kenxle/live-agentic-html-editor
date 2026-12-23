/*
 * read-when: Changing what the body of a Library action may hold.
 */

import type { HandOver } from "../../contract/library-list.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { LEGACY_ID } from "../sessions/agent-sessions.ts";
import { ACTIONS } from "./requests.ts";

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly detail: string };
export interface OpenBody {
  readonly review: SafeId;
  readonly handoff: boolean;
  readonly confirmed: boolean;
}
export interface StarBody {
  readonly review: SafeId;
  readonly starred: boolean;
}
export type RenameBody =
  | { readonly kind: "review"; readonly review: SafeId; readonly name: string }
  | { readonly kind: "session"; readonly session: SafeId; readonly name: string };
export interface RequestBody {
  readonly review: SafeId;
  readonly action: HandOver;
  readonly confirmed: boolean;
}

const NO_REVIEW = "review must be a review id";
const NO_NAME = "name must be a string; an empty one clears it";

function refused(detail: string): { readonly ok: false; readonly detail: string } {
  return { ok: false, detail };
}

function fields(body: unknown): JsonObject {
  return isJsonObject(body) ? body : {};
}

export function parseOpen(body: unknown): Parsed<OpenBody> {
  const { review, handoff, confirmed } = fields(body);
  if (!isSafeId(review)) return refused(NO_REVIEW);
  return { ok: true, value: { review, handoff: handoff === true, confirmed: confirmed === true } };
}

export function parseStar(body: unknown): Parsed<StarBody> {
  const { review, starred } = fields(body);
  if (!isSafeId(review)) return refused(NO_REVIEW);
  if (typeof starred !== "boolean") return refused("starred must be true or false");
  return { ok: true, value: { review, starred } };
}

export function parseRename(body: unknown): Parsed<RenameBody> {
  const { review, session, name } = fields(body);
  if (session !== undefined) {
    if (review !== undefined) return refused("rename one thing: a review or a session");
    if (!isSafeId(session) || session === LEGACY_ID) return refused("session must be an agent session id");
    if (typeof name !== "string") return refused(NO_NAME);
    return { ok: true, value: { kind: "session", session, name } };
  }
  if (!isSafeId(review)) return refused(NO_REVIEW);
  if (typeof name !== "string") return refused(NO_NAME);
  return { ok: true, value: { kind: "review", review, name } };
}

export function parseRequest(body: unknown): Parsed<RequestBody> {
  const { review, action, confirmed } = fields(body);
  if (!isSafeId(review)) return refused(NO_REVIEW);
  const wanted = ACTIONS.find((one) => one === action);
  if (wanted === undefined) return refused("action must be one of " + ACTIONS.join(", "));
  return { ok: true, value: { review, action: wanted, confirmed: confirmed === true } };
}
