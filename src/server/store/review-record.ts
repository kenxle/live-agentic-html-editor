/*
 * read-when: Adding or changing a field of a review's meta.json.
 */

import crypto from "node:crypto";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { targetsOf } from "../sites/recorded-files.ts";
import type { ReviewMeta } from "./review-files.ts";

export const LEGACY_OWNER = "legacy";

const TOKEN_BYTES = 32;
const ID_BYTES = 6;

export interface Review extends ReviewMeta {
  readonly id: SafeId;
  readonly token: string;
  readonly origins: readonly string[];
  readonly target_path: string | null;
  readonly target_paths: readonly string[];
  readonly source_path: string | null;
  readonly source_paths?: readonly string[] | undefined;
  readonly agent_session_id: string;
  readonly only_recorded_pages: boolean;
  readonly notes: boolean;
  readonly created_at: string;
  readonly served_at?: string | null | undefined;
  readonly retired_at?: string | undefined;
}

export function mintToken(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString("hex");
}

export function mintReviewId(): SafeId {
  const id = "r" + crypto.randomBytes(ID_BYTES).toString("hex");
  if (!isSafeId(id)) throw new Error("minted an unsafe review id: " + id);
  return id;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function textsIn(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : undefined;
}

export function reviewOf(id: SafeId, meta: ReviewMeta): Review {
  return Object.freeze({
    id,
    token: meta.token,
    origins: textsIn(meta["origins"]) ?? [],
    target_path: textOrNull(meta.target_path),
    target_paths: textsIn(meta.target_paths) ?? [],
    source_path: textOrNull(meta.source_path),
    source_paths: textsIn(meta.source_paths),
    agent_session_id: textOrNull(meta.agent_session_id) ?? LEGACY_OWNER,
    only_recorded_pages: meta.only_recorded_pages === true,
    notes: meta.notes === true,
    created_at: textOrNull(meta.created_at) || new Date().toISOString(),
    served_at: textOrNull(meta.served_at),
    retired_at: textOrNull(meta.retired_at) ?? undefined
  });
}

export function targetPathsOf(review: Review): readonly string[] {
  return targetsOf(review);
}
