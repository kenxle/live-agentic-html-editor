/*
 * read-when: Changing what the card list builds when the rail is mounted: the order of each tab, the quotes' watch, the press watch or a card's node.
 */

import { createCardNode } from "./card-node.ts";
import type { CardNode } from "./card-node.ts";
import { createPaneOrder } from "./pane-order.ts";
import type { PaneOrder } from "./pane-order.ts";
import type { PopoverGroup } from "./popover.ts";
import { createPressWatch } from "./press-watch.ts";
import type { PressWatch } from "./press-watch.ts";
import { createQuoteWatch } from "./quote-more.ts";
import type { QuoteWatch } from "./quote-more.ts";
import type { TabName } from "./rail-names.ts";

export interface CardFrame {
  readonly shadow: ShadowRoot;
  readonly orders: Readonly<Record<TabName, PaneOrder>>;
  readonly quotes: QuoteWatch;
  readonly press: PressWatch;
  build(id: string): CardNode;
}

export function createCardFrame(
  shadow: ShadowRoot,
  panes: Readonly<Record<TabName, HTMLElement>>,
  popovers: PopoverGroup,
  acts: {
    readonly placeWaiting: () => void;
    readonly fold: (id: string) => void;
    readonly activate: (id: string) => void;
    readonly close: (id: string) => void;
  }
): CardFrame {
  const doc = shadow.ownerDocument;
  const view = doc.defaultView;
  const quotes = createQuoteWatch((run) => view?.requestAnimationFrame(run));
  return {
    shadow,
    orders: { active: createPaneOrder(panes.active), done: createPaneOrder(panes.done) },
    quotes,
    press: createPressWatch(doc, shadow, acts.placeWaiting),
    build: (id) =>
      createCardNode(doc, shadow, popovers, id, {
        fold: acts.fold,
        activate: acts.activate,
        close: acts.close,
        quoteChanged: (quote) => {
          quotes.changed(quote);
        }
      })
  };
}
