/*
 * read-when: Changing how a long-running process remembers who owns each review, or when a moved review is missed.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { LEGACY_ID } from "../sessions/agent-sessions.ts";
import { metaPath, reviewsRoot } from "./state-dir.ts";

export const SLICE = 256;

export type Claims = Readonly<Partial<Record<string, { readonly agent_session_id?: string | undefined }>>>;

export interface ReviewOwners {
  owners(dir: string, ids: readonly string[]): ReadonlySet<string>;
  ownedBy(dir: string, sessionId: string, ids: readonly string[], claims?: Claims | null): string[];
}

interface Seen {
  readonly key: string | null;
  readonly owner: string | null;
}

export function fileKey(file: string): string | null {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  return [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join(":");
}

export function createReviewOwners(): ReviewOwners {
  const seen = new Map<string, Seen>();
  let turn = 0;

  function look(dir: string, root: string, reviewId: string): string | null {
    let key = fileKey(path.join(root, reviewId, "meta.json"));
    const held = seen.get(reviewId);
    if (key !== null && held?.key === key) return held.owner;
    let owner: string | null = null;
    try {
      const meta: unknown = JSON.parse(fs.readFileSync(metaPath(dir, reviewId), "utf8"));
      const named = isJsonObject(meta) ? meta["agent_session_id"] : null;
      owner = typeof named === "string" ? named : null;
    } catch {
      key = null;
    }
    seen.set(reviewId, { key, owner });
    return owner;
  }

  function forgetUnlisted(ids: readonly string[]): void {
    const listed = new Set(ids);
    for (const id of seen.keys()) {
      if (!listed.has(id)) seen.delete(id);
    }
  }

  return {
    owners(dir, ids) {
      const root = reviewsRoot(dir);
      const out = new Set<string>();
      for (const id of ids) {
        const owner = look(dir, root, id);
        if (owner) out.add(owner);
      }
      forgetUnlisted(ids);
      return out;
    },
    ownedBy(dir, sessionId, ids, claims) {
      if (ids.length === 0) return [];
      const root = reviewsRoot(dir);
      const from = turn % ids.length;
      turn = from + SLICE;
      const mine = ids.filter((id, index) => {
        const held = seen.get(id);
        const owner =
          held === undefined ||
          held.owner === sessionId ||
          held.owner === null ||
          held.owner === LEGACY_ID ||
          claims?.[id]?.agent_session_id === sessionId ||
          (index - from + ids.length) % ids.length < SLICE
            ? look(dir, root, id)
            : held.owner;
        return (owner ?? LEGACY_ID) === sessionId;
      });
      forgetUnlisted(ids);
      return mine;
    }
  };
}
