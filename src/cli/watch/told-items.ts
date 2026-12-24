/*
 * read-when: Changing which work a monitor has already woken its agent for, or when it wakes an agent twice for one item.
 */

import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import { findJson } from "../../server/store/found-file.ts";
import { deliveredPath } from "../../server/store/state-dir.ts";
import type { Drained } from "../status/drain.ts";
import type { Watched } from "./watch-set.ts";

export interface ToldItems {
  hasNews(one: Watched, drained: Drained): boolean;
  record(one: Watched, drained: Drained): void;
}

function reviewOf(key: string): string {
  return key.slice(0, key.indexOf("/"));
}

export function toldItems(dir: string, store: Pick<SessionStore, "writeDelivered">): ToldItems {
  function told(one: Watched): readonly unknown[] {
    const file = deliveredPath(dir, one.id);
    const found = findJson(file);
    if (found.state === "unreadable") throw new Error("could not read " + file + ": " + found.why);
    if (found.state !== "read" || found.value["handoff_rev"] !== one.handoffRev) return [];
    const keys = found.value["keys"];
    return Array.isArray(keys) ? keys : [];
  }

  function movedOn(one: Watched): boolean {
    const found = findJson(deliveredPath(dir, one.id));
    const rev = found.state === "read" ? found.value["handoff_rev"] : null;
    return typeof rev === "number" && rev > one.handoffRev;
  }

  return {
    hasNews(one, drained) {
      if (drained.ended.length + drained.requests.length > 0) return true;
      if (drained.items.length === 0) return false;
      const known = new Set(told(one));
      return drained.items.some((item) => !known.has(item.key));
    },
    record(one, drained) {
      if (movedOn(one)) return;
      const unread = new Set(drained.unread.map((review) => review.review));
      const kept = unread.size === 0 ? [] : told(one).filter((key) => typeof key === "string" && unread.has(reviewOf(key)));
      const now = drained.items.map((item) => item.key);
      const keys = [...new Set([...now, ...kept.map(String)])];
      store.writeDelivered(one.id, { handoff_rev: one.handoffRev, keys });
    }
  };
}
