/*
 * read-when: A second tab shows old records, or caching anything read from browser storage.
 */

import { randomId } from "../../../domain/mint.ts";
import type { StoragePort } from "./browser-storage.ts";
import { writeText } from "./stored-json.ts";

export interface Stamps {
  current: (key: string) => string | null;
  move: (key: string) => string;
}

const STAMP_PREFIX = "lahe.gen.v1:";

export function createStamps(storage: StoragePort): Stamps {
  const writer = randomId("gen");
  let moves = 0;
  return {
    current: (key) => storage.getItem(STAMP_PREFIX + key),
    move: (key) => {
      moves += 1;
      const stamp = writer + ":" + String(moves);
      try {
        writeText(storage, STAMP_PREFIX + key, stamp);
      } catch (refused) {
        try {
          storage.removeItem(STAMP_PREFIX + key);
        } catch {
          throw refused;
        }
        throw refused;
      }
      return stamp;
    }
  };
}
