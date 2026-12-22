/*
 * read-when: A previewed style does not come back after a reload.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import { isStyleId, isStyleName } from "../../../contract/style-rules.ts";
import type { StyleName } from "../../../contract/style-rules.ts";
import type { StoragePort } from "../storage/browser-storage.ts";
import type { DocumentStyleId } from "./installed-styles.ts";

export type KeptStyleReading =
  | { readonly state: "kept"; readonly id: DocumentStyleId; readonly name: StyleName | null }
  | { readonly state: "none" | "unreadable" };

export interface KeptStyle {
  read: () => KeptStyleReading;
  write: (id: DocumentStyleId, name: StyleName | null) => void;
  clear: () => void;
}

const KEPT_PREFIX = "lahe.style.v1:";
const NOTHING: KeptStyleReading = { state: "none" };
const UNREADABLE: KeptStyleReading = { state: "unreadable" };

function decode(value: string): KeptStyleReading {
  if (isStyleId(value)) return { state: "kept", id: value, name: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return UNREADABLE;
  }
  if (!isJsonObject(parsed)) return UNREADABLE;
  const { id, name } = parsed;
  if (!isStyleId(id)) return UNREADABLE;
  return { state: "kept", id, name: isStyleName(name) ? name : null };
}

export function createKeptStyle(storage: () => StoragePort | null, reviewId: string, pagePath: () => string): KeptStyle {
  function onStorage(run: (held: StoragePort, key: string) => void): void {
    try {
      const held = storage();
      if (held && reviewId !== "") run(held, KEPT_PREFIX + reviewId + ":" + pagePath());
    } catch {
      return;
    }
  }

  return {
    read: () => {
      let reading = NOTHING;
      onStorage((held, key) => {
        const value = held.getItem(key);
        if (value !== null) reading = decode(value);
      });
      return reading;
    },
    write: (id, name) => {
      onStorage((held, key) => {
        held.setItem(key, JSON.stringify({ id, name }));
      });
    },
    clear: () => {
      onStorage((held, key) => {
        held.removeItem(key);
      });
    }
  };
}
