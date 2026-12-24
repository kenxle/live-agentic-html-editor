/*
 * read-when: A reload is taken for a second window by the server.
 */

import { randomId } from "../../../domain/mint.ts";
import type { StoragePort } from "./browser-storage.ts";

export interface WindowSession {
  readonly windowId: string;
  sessionSecretFor: (reviewId: string) => string | null;
  rememberSessionSecret: (reviewId: string, secret: string | null) => void;
}

const WINDOW_ID_KEY = "lahe.window.id.v1";
const SECRET_PREFIX = "lahe.session.v1:";

function stableWindowId(storage: StoragePort): string {
  const minted = randomId("win");
  try {
    const existing = storage.getItem(WINDOW_ID_KEY);
    if (existing) return existing;
    storage.setItem(WINDOW_ID_KEY, minted);
  } catch {
    return minted;
  }
  return minted;
}

export function createWindowSession(storage: StoragePort): WindowSession {
  return {
    windowId: stableWindowId(storage),
    sessionSecretFor: (reviewId) => {
      try {
        return storage.getItem(SECRET_PREFIX + reviewId) || null;
      } catch {
        return null;
      }
    },
    rememberSessionSecret: (reviewId, secret) => {
      try {
        if (secret) storage.setItem(SECRET_PREFIX + reviewId, secret);
        else storage.removeItem(SECRET_PREFIX + reviewId);
      } catch {
        return;
      }
    }
  };
}
