/*
 * read-when: The tabs, the pill, the Hold button or the Send buttons show something old.
 */

import type { Highlights } from "../protection/highlight.ts";
import type { ActiveFilter } from "../storage/preferences.ts";
import type { CardTally } from "./card-facts.ts";
import { setAttribute } from "./elements.ts";
import type { HeldNow } from "./held-queue.ts";
import type { RailParts } from "./rail-frame.ts";
import { TABS } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";
import type { PillWait } from "./rail-status.ts";
import { paintSendButtons } from "./send-button.ts";
import type { FreshCounts } from "./tab-strip.ts";

export interface DrawnFacts {
  parts(): RailParts | null;
  tab(): TabName;
  filter(): ActiveFilter;
  tally(): CardTally;
  held(): HeldNow;
  pillWait(): PillWait;
  surface(): ReturnType<Highlights["surface"]>;
  readonly fresh: FreshCounts;
}
export interface RailDraw {
  rebuilt(): void;
  tally(): void;
  hold(): void;
  sends(): void;
}

export function createRailDraw(facts: DrawnFacts): RailDraw {
  let painted: boolean | null = null;

  function drawPill(parts: RailParts): void {
    const held = facts.held().count;
    const { open, total } = facts.tally();
    const wait = facts.pillWait();
    const title = held > 0 ? String(held) + " held. Nothing sends to the agent until you release Hold." : wait.title;
    const fresh = TABS.reduce((sum, tab) => sum + facts.fresh[tab], 0);
    parts.pill.draw({ held, late: wait.late ? wait.text : null, title, open, total, fresh });
  }

  function sends(): void {
    const parts = facts.parts();
    if (!parts) return;
    painted = facts.held().on;
    const surface = facts.surface();
    paintSendButtons(parts.shadow, painted);
    paintSendButtons(surface.root ?? surface.host, painted);
  }

  return {
    sends,
    rebuilt: () => {
      painted = null;
    },
    tally: () => {
      const parts = facts.parts();
      if (!parts) return;
      const [tab, filter, tally] = [facts.tab(), facts.filter(), facts.tally()];
      parts.tabs.draw(tab, tally, facts.fresh);
      parts.empty.draw(tally.active > 0);
      for (const name of TABS) {
        setAttribute(parts.panes[name], "data-current", String(name === tab));
        setAttribute(parts.panes[name], "data-lahe-filter", filter);
        parts.heads[name].drawFilter(filter);
      }
      drawPill(parts);
    },
    hold: () => {
      const parts = facts.parts();
      if (!parts) return;
      const held = facts.held();
      parts.hold.draw(held);
      if (painted !== held.on) sends();
      drawPill(parts);
    }
  };
}
