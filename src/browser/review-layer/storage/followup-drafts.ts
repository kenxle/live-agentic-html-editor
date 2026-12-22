/*
 * read-when: An unsent message on an answered card is lost on reload.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import type { JsonObject } from "../../../contract/json-object.ts";
import type { StoragePort } from "./browser-storage.ts";
import { readJson, requireReviewId, writeJson } from "./stored-json.ts";

export interface FollowupDrafts {
  readFollowupDraft: (reviewId: string, itemId: string) => string;
  writeFollowupDraft: (reviewId: string, itemId: string, text: string) => void;
  clearFollowupDraft: (reviewId: string, itemId: string) => void;
}

const DRAFTS_PREFIX = "lahe.followups.v1:";

export function createFollowupDrafts(storage: StoragePort): FollowupDrafts {
  function drafts(reviewId: string): JsonObject {
    requireReviewId(reviewId);
    const stored = readJson(storage, DRAFTS_PREFIX + reviewId);
    return isJsonObject(stored) ? stored : {};
  }

  return {
    readFollowupDraft: (reviewId, itemId) => {
      const text = drafts(reviewId)[itemId];
      return typeof text === "string" ? text : "";
    },
    writeFollowupDraft: (reviewId, itemId, text) => {
      writeJson(storage, DRAFTS_PREFIX + reviewId, { ...drafts(reviewId), [itemId]: text });
    },
    clearFollowupDraft: (reviewId, itemId) => {
      const held = drafts(reviewId);
      if (!Object.hasOwn(held, itemId)) return;
      const kept = Object.entries(held).filter(([id]) => id !== itemId);
      writeJson(storage, DRAFTS_PREFIX + reviewId, Object.fromEntries(kept));
    }
  };
}
