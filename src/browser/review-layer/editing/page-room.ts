/*
 * read-when: The page jumps when an edit opens or ends.
 */

import { GROUP } from "../listeners.ts";
import type { ListenerHandle, ListenerRegistry } from "../listeners.ts";
import type { Highlights } from "../protection/highlight.ts";
import { roomWanted } from "./bar-place.ts";

export interface PageRoom {
  keep: () => void;
  release: () => void;
  drop: () => void;
}

export function createPageRoom(options: {
  readonly window: Window;
  readonly document: Document;
  readonly highlights: Pick<Highlights, "pageRoom" | "setPageRoom">;
  readonly listeners: Pick<ListenerRegistry, "on">;
}): PageRoom {
  const { window: view, document: page, highlights, listeners } = options;
  let shrinking: ListenerHandle | null = null;

  const stop = (): void => {
    shrinking?.off();
    shrinking = null;
  };
  const stillNeeded = (): number => {
    const scroller = page.scrollingElement ?? page.documentElement;
    const room = highlights.pageRoom();
    const reach = view.scrollY + (view.innerHeight || scroller.clientHeight);
    return Math.max(0, Math.min(room, Math.ceil(reach - (scroller.scrollHeight - room))));
  };
  const shrink = (): void => {
    const need = stillNeeded();
    if (need !== highlights.pageRoom()) highlights.setPageRoom(need);
    if (!need) stop();
  };

  return {
    keep: () => {
      stop();
      const want = roomWanted(view.innerHeight);
      if (highlights.pageRoom() !== want) highlights.setPageRoom(want);
    },
    release: () => {
      if (!highlights.pageRoom()) return;
      shrink();
      if (highlights.pageRoom() && !shrinking) shrinking = listeners.on(view, "scroll", shrink, { passive: true }, GROUP.EDITING);
    },
    drop: () => {
      stop();
      if (highlights.pageRoom()) highlights.setPageRoom(0);
    }
  };
}
