/*
 * read-when: Changing which reviews lahe status reports on, or how it finds a session's reviews without reading every one.
 */

import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import { findJson, whyOf } from "../../server/store/found-file.ts";
import type { Found } from "../../server/store/found-file.ts";
import { metaPath, reviewsRoot } from "../../server/store/state-dir.ts";
import { heldReviews } from "./service-list.ts";

export interface Unknown {
  readonly id: string;
  readonly why: string;
}

export interface OwnedReviews {
  ownedBy(session: string): Promise<readonly string[]>;
  unknown(): readonly Unknown[];
}

export interface ReviewIndex extends OwnedReviews {
  all(): readonly string[];
  metaOf(id: string): JsonObject | null;
  ownerOf(id: string): string | null;
  idsOf(session: string): readonly string[];
}

export type Which =
  | { readonly state: "some"; readonly ids: readonly string[]; readonly unread: readonly Unknown[] }
  | { readonly state: "refused"; readonly code: number; readonly why: string };

export function reviewsOnDisk(dir: string): readonly string[] {
  let root: string;
  try {
    root = reviewsRoot(dir);
  } catch {
    return [];
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isDirectory() && isSafeId(entry.name))
    .map((entry) => entry.name)
    .sort();
}

export function createReviewIndex(dir: string): ReviewIndex {
  const read = new Map<string, Found<JsonObject>>();
  const unknown = new Map<string, string>();

  function found(id: string): Found<JsonObject> {
    let held = read.get(id);
    if (held === undefined) {
      try {
        held = findJson(metaPath(dir, id));
      } catch {
        held = { state: "damaged" };
      }
      read.set(id, held);
    }
    return held;
  }

  function ownerOf(id: string): string | null {
    const meta = found(id);
    if (meta.state === "unreadable") return null;
    const owner = meta.state === "read" ? meta.value["agent_session_id"] : null;
    return typeof owner === "string" ? owner : LEGACY_ID;
  }

  function all(): readonly string[] {
    return [...new Set([...heldReviews(dir).keys(), ...reviewsOnDisk(dir)])].sort();
  }

  function idsOf(session: string): readonly string[] {
    return all().filter((id) => {
      const owner = ownerOf(id);
      const meta = found(id);
      if (meta.state === "unreadable") unknown.set(id, meta.why);
      return owner === session;
    });
  }

  return {
    all,
    ownerOf,
    idsOf,
    metaOf(id) {
      const meta = found(id);
      return meta.state === "read" ? meta.value : null;
    },
    ownedBy: (session) => Promise.resolve(idsOf(session)),
    unknown: () => [...unknown].map(([id, why]) => ({ id, why }))
  };
}

export function serverOwned(
  index: ReviewIndex,
  ask: (session: string) => Promise<{ readonly complete: boolean; readonly reviews: readonly { readonly id: string }[] } | null>
): OwnedReviews {
  return {
    async ownedBy(session) {
      const answer = await ask(session);
      return answer?.complete === true ? answer.reviews.map((one) => one.id) : index.idsOf(session);
    },
    unknown: () => index.unknown()
  };
}

export async function whichReviews(
  args: { readonly session: string | null; readonly review: string | null },
  facts: { readonly dir: string; readonly owned: OwnedReviews }
): Promise<Which> {
  const { session, review } = args;
  const { dir, owned } = facts;
  try {
    if (review !== null) {
      if (session === null) return { state: "some", ids: [review], unread: [] };
      const index = createReviewIndex(dir);
      const owner = index.ownerOf(review);
      if (owner === session) return { state: "some", ids: [review], unread: [] };
      if (owner === null) {
        index.idsOf(session);
        return { state: "some", ids: [], unread: index.unknown().filter((one) => one.id === review) };
      }
      return {
        state: "refused",
        code: CLI_EXIT.UNKNOWN_REVIEW,
        why: "review " + review + " is not owned by agent session " + session
      };
    }
    if (session === null) return { state: "some", ids: createReviewIndex(dir).all(), unread: [] };
    const ids = await owned.ownedBy(session);
    return { state: "some", ids, unread: owned.unknown() };
  } catch (error) {
    return { state: "refused", code: CLI_EXIT.HELPER_UNREACHABLE, why: whyOf(error) };
  }
}
