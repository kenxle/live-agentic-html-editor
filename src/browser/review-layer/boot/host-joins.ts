/*
 * read-when: Changing what a remount does, or what the rail keeps while its host is off the page.
 */

import { shared as highlights } from "../protection/highlight.ts";
import { TAB } from "../rail/rail-names.ts";
import type { InjectOptions } from "./inject.ts";
import { followPage, merge } from "./load-joins.ts";
import type { Parts } from "./parts.ts";
import type { createSurfaceKeeper } from "./surface-keeper.ts";

export function hostPorts(parts: Parts): Parameters<typeof createSurfaceKeeper>[0] {
  const { doc, win, rail } = parts;
  const root = rail.tabBody(TAB.ACTIVE)?.getRootNode();
  return {
    document: doc,
    surface: () => highlights.surface(),
    rail: {
      root: root instanceof ShadowRoot ? root : null,
      read: () => rail.railState(),
      restore: ({ scroll }) => {
        rail.applyRailState({ scroll });
      }
    },
    clock: {
      now: () => Date.now(),
      setTimeout: (run, ms) => win.setTimeout(run, ms),
      clearTimeout: (timer) => {
        win.clearTimeout(timer);
      }
    },
    again: () => {
      parts.injector.remount("mutation");
    }
  };
}

export function remountPorts(parts: Parts): InjectOptions {
  const { doc, win, rail, access, keeper } = parts;
  return {
    document: doc,
    window: win,
    isHostOnPage: keeper.isOnPage,
    isHostWaiting: keeper.isWaiting,
    ensureRoot: () => keeper.putBack() === "put back",
    rebind: () => {
      followPage(parts);
      access.arm();
      rail.refreshScheme();
      parts.styleDesk.refresh();
    },
    merge: () => {
      merge(parts);
    }
  };
}
