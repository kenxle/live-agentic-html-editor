/*
 * read-when: A failure chip or its dismissal does not survive a reload.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import type { JsonObject } from "../../../contract/json-object.ts";
import type { StoragePort } from "./browser-storage.ts";
import { readJson, requireReviewId, writeJson } from "./stored-json.ts";

export interface StoredChips {
  readonly chips: readonly JsonObject[];
  readonly dismissed: readonly string[];
}

export interface ChipStore {
  readChips: (reviewId: string) => StoredChips;
  writeChips: (reviewId: string, value: StoredChips) => void;
}

const CHIPS_PREFIX = "lahe.chips.v1:";

export function createChipStore(storage: StoragePort): ChipStore {
  function stored(reviewId: string): JsonObject {
    requireReviewId(reviewId);
    try {
      const value = readJson(storage, CHIPS_PREFIX + reviewId);
      return isJsonObject(value) ? value : {};
    } catch {
      return {};
    }
  }

  return {
    readChips: (reviewId) => {
      const value = stored(reviewId);
      const chips = value["chips"];
      const dismissed = value["dismissed"];
      return {
        chips: Array.isArray(chips) ? chips.filter(isJsonObject) : [],
        dismissed: Array.isArray(dismissed) ? dismissed.filter((code) => typeof code === "string") : []
      };
    },
    writeChips: (reviewId, value) => {
      requireReviewId(reviewId);
      writeJson(storage, CHIPS_PREFIX + reviewId, { chips: value.chips, dismissed: value.dismissed });
    }
  };
}
