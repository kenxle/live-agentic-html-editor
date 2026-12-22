/*
 * read-when: Changing how the browser remembers what the helper confirmed or refused.
 */

import type { Failure } from "../../../contract/failures.ts";
import { isJsonObject } from "../../../contract/json-object.ts";
import type { JsonObject } from "../../../contract/json-object.ts";
import type { Item } from "../../../contract/record.ts";
import type { StoragePort } from "./browser-storage.ts";
import { readJson, requireReviewId, writeJson } from "./stored-json.ts";

export interface DeliveryMarks {
  confirm: (reviewId: string, records: readonly Pick<Item, "id" | "rev">[]) => void;
  confirmedRev: (reviewId: string, id: string) => number | null;
  refuse: (reviewId: string, id: string, refusal: Failure) => void;
  clearRefusal: (reviewId: string, id: string) => void;
  refusalFor: (reviewId: string, id: string) => Failure | null;
}

const CONFIRMED_PREFIX = "lahe.acked.v1:";
const REFUSED_PREFIX = "lahe.refused.v1:";

function isFailure(value: unknown): value is Failure {
  return isJsonObject(value) && typeof value["code"] === "string" && typeof value["message"] === "string";
}

export function createDeliveryMarks(storage: StoragePort): DeliveryMarks {
  function table(prefix: string, reviewId: string): JsonObject {
    requireReviewId(reviewId);
    const stored = readJson(storage, prefix + reviewId);
    return isJsonObject(stored) ? stored : {};
  }

  const entry = (held: JsonObject, id: string): unknown => (Object.hasOwn(held, id) ? held[id] : undefined);

  return {
    confirm: (reviewId, records) => {
      const held = table(CONFIRMED_PREFIX, reviewId);
      const fresh = records.filter((record) => entry(held, record.id) !== record.rev);
      if (fresh.length === 0) return;
      const marks = Object.fromEntries(fresh.map((record) => [record.id, record.rev]));
      writeJson(storage, CONFIRMED_PREFIX + reviewId, { ...held, ...marks });
    },
    confirmedRev: (reviewId, id) => {
      const rev = entry(table(CONFIRMED_PREFIX, reviewId), id);
      return typeof rev === "number" ? rev : null;
    },
    refuse: (reviewId, id, refusal) => {
      writeJson(storage, REFUSED_PREFIX + reviewId, { ...table(REFUSED_PREFIX, reviewId), [id]: refusal });
    },
    clearRefusal: (reviewId, id) => {
      const held = table(REFUSED_PREFIX, reviewId);
      if (!Object.hasOwn(held, id)) return;
      writeJson(storage, REFUSED_PREFIX + reviewId, Object.fromEntries(Object.entries(held).filter(([at]) => at !== id)));
    },
    refusalFor: (reviewId, id) => {
      const refusal = entry(table(REFUSED_PREFIX, reviewId), id);
      return isFailure(refusal) ? refusal : null;
    }
  };
}
