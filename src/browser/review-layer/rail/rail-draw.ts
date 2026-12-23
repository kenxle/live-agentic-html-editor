/*
 * read-when: The tabs, the pill, the Hold button or the Send buttons show something old.
 */

import type { Highlights } from "../protection/highlight.ts";
import type { ActiveFilter } from "../storage/preferences.ts";
import type { CardTally } from "./card-facts.ts";
import { CARDS_COMING_ATTR } from "./coming-order.ts";
import { setAttribute } from "./elements.ts";
import { PILL_TITLE } from "./head-words.ts";
import type { HeldNow } from "./held-queue.ts";
import type { PillView } from "./pill.ts";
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
  coming(): CardTally;
  held(): HeldNow;
  pillWait(): PillWait;
  surface(): ReturnType<Highlights["surface"]>;
  readonly fresh: FreshCounts;
}
export interface RailDraw {
  tally(): void;
  hold(): void;
  holdAndEverySend(): void;
}

export function createRailDraw(facts: DrawnFacts): RailDraw {
  let painted: boolean | null = null;
  let waiting: Pick<PillView, "held" | "late" | "title"> = { held: 0, late: null, title: PILL_TITLE };

  function drawPill(parts: RailParts): void {
    const { open, total } = facts.tally();
    const fresh = TABS.reduce((sum, tab) => sum + facts.fresh[tab], 0);
    parts.pill.draw({ ...waiting, open, total, fresh });
  }

  function waitingOn(held: number): typeof waiting {
    if (held > 0) return { held, late: null, title: String(held) + " held. Nothing sends to the agent until you release Hold." };
    const { late, text, title } = facts.pillWait();
    return { held, late: late ? text : null, title };
  }

  function paintSends(parts: RailParts, held: boolean): void {
    if (painted === held) return;
    painted = held;
    const surface = facts.surface();
    paintSendButtons(parts.shadow, held);
    paintSendButtons(surface.root ?? surface.host, held);
  }

  function hold(): void {
    const parts = facts.parts();
    if (!parts) return;
    const held = facts.held();
    parts.hold.draw(held);
    paintSends(parts, held.on);
    waiting = waitingOn(held.count);
    drawPill(parts);
  }

  return {
    hold,
    holdAndEverySend: () => {
      painted = null;
      hold();
    },
    tally: () => {
      const parts = facts.parts();
      if (!parts) return;
      const [tab, filter, tally, coming] = [facts.tab(), facts.filter(), facts.tally(), facts.coming()];
      parts.tabs.draw(tab, tally, facts.fresh);
      parts.empty.draw(tally.active > 0);
      for (const name of TABS) {
        setAttribute(parts.panes[name], "data-current", String(name === tab));
        setAttribute(parts.panes[name], "data-lahe-filter", filter);
        setAttribute(parts.panes[name], CARDS_COMING_ATTR, coming[name] > 0 ? "true" : null);
        parts.heads[name].drawFilter(filter);
      }
      drawPill(parts);
    }
  };
}
