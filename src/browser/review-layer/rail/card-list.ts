/*
 * read-when: A card is lost, doubled, moved under the reviewer, or a refresh is slow.
 */

import type { Failure } from "../../../contract/failures.ts";
import { validateItem } from "../../../contract/item-check.ts";
import { isItemState } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { attach, attachAfter, detach, prepend, putBack } from "./card-attach.ts";
import { NO_CARDS, factsOf, followsTheAgent, messageOf, newCard, recount, shareOf, stateOf } from "./card-facts.ts";
import type { Card, CardTally } from "./card-facts.ts";
import { createCardNode } from "./card-node.ts";
import type { CardNode } from "./card-node.ts";
import { activityAt, paneForItem } from "./card-place.ts";
import { cardView, withRefusal } from "./card-view.ts";
import { cardWait } from "./card-wait.ts";
import type { CardWait, WaitFacts } from "./card-wait.ts";
import type { ChoicePage } from "./choice-answer.ts";
import type { HeldNow } from "./held-queue.ts";
import { createPaneOrder } from "./pane-order.ts";
import type { PaneOrder } from "./pane-order.ts";
import type { PopoverGroup } from "./popover.ts";
import { createPressWatch } from "./press-watch.ts";
import type { PressWatch } from "./press-watch.ts";
import { createQuoteWatch } from "./quote-more.ts";
import type { QuoteWatch } from "./quote-more.ts";
import type { RailMemory } from "./rail-memory.ts";
import { isTabName } from "./rail-names.ts";
import type { TabName } from "./rail-names.ts";
import type { CardHandle, RailCards } from "./rail-types.ts";

export interface CardListHost {
  readonly memory: RailMemory;
  readonly page: ChoicePage | null;
  held(): HeldNow;
  facts(): Pick<WaitFacts, "status" | "answer" | "now">;
  changed(what: "tally" | "record"): void;
  activate(id: string): void;
  folded(id: string, folded: boolean, more: boolean): void;
  close(id: string): void;
  canClose(): boolean;
  isStored(id: string): boolean;
}
export interface CardList extends Omit<RailCards, "batchCards" | "revealCard"> {
  tally(): CardTally;
  coming(): CardTally;
  redraw(): void;
  drawWaiting(): void;
  mount(shadow: ShadowRoot, panes: Readonly<Record<TabName, HTMLElement>>, popovers: PopoverGroup): void;
  unmount(): void;
  focusLeft(): void;
  paneShown(): void;
  readonly widthChanged: () => void;
}

interface Coming {
  readonly item: Item;
  readonly sequence: number;
  readonly share: CardTally;
}
interface Frame {
  readonly shadow: ShadowRoot;
  readonly orders: Readonly<Record<TabName, PaneOrder>>;
  readonly quotes: QuoteWatch;
  readonly press: PressWatch;
  build(id: string): CardNode;
}

const NOT_WAITING: CardWait = { overdue: false, waitedMs: null, text: "" };

export function createCardList(host: CardListHost): CardList {
  const cards = new Map<string, Card>();
  const coming = new Map<string, Coming>();
  const following = new Set<Card>();
  const moves = new Set<Card>();
  let tally = NO_CARDS;
  let comingTally = NO_CARDS;
  let sequence = 0;
  let askRefusal: ((id: string) => Failure | null) | null = null;
  let frame: Frame | null = null;

  function refusalOf(id: string): Failure | null {
    try {
      return askRefusal?.(id) ?? null;
    } catch {
      return null;
    }
  }

  function isFolded(id: string): boolean {
    return host.memory.read().cards[id] === true;
  }

  function holds(node: Node | null | undefined): boolean {
    const active = frame?.shadow.activeElement ?? null;
    return active !== null && node?.contains(active) === true;
  }

  function handle(card: Card): CardHandle {
    return {
      id: card.id,
      node: card.drawn?.node ?? null,
      body: card.drawn?.body ?? null,
      holdsFocus: () => holds(card.drawn?.node)
    };
  }

  function count(card: Card, share: CardTally): void {
    tally = recount(tally, card.share, share);
    card.share = share;
  }

  function comesNoMore(id: string): Coming | null {
    const known = coming.get(id);
    if (!known) return null;
    coming.delete(id);
    comingTally = recount(comingTally, known.share, NO_CARDS);
    return known;
  }

  function settle(card: Card): void {
    count(card, shareOf(card));
    if (followsTheAgent(card)) following.add(card);
    else following.delete(card);
  }

  function place(card: Card): void {
    if (!frame || !card.drawn) return;
    const { node } = card.drawn;
    if ((frame.press.isDown() && card.stands !== null) || holds(node)) {
      moves.add(card);
      return;
    }
    const pane = paneForItem(card.item);
    if (card.stands !== null && card.stands !== pane) {
      frame.orders[card.stands].drop(node);
      frame.quotes.shown();
    }
    frame.orders[pane].place({ node, at: activityAt(card.item), sequence: card.sequence });
    card.stands = pane;
    moves.delete(card);
  }

  function placeWaiting(): void {
    if (frame?.press.isDown()) return;
    for (const card of moves) place(card);
  }

  function drawWait(card: Card, refused: boolean): void {
    card.drawn?.drawWait(cardWait(card.item, { ...host.facts(), refused, held: card.held }));
  }

  function draw(card: Card): void {
    if (!card.drawn) return;
    const refusal = refusalOf(card.id);
    const view = cardView({
      item: card.item,
      state: card.named,
      held: card.held,
      refusal,
      badges: card.badges,
      message: card.message,
      notice: card.notice,
      folded: isFolded(card.id),
      closeable: host.canClose(),
      page: host.page
    });
    card.drawn.draw(view, new Date(host.facts().now).toDateString());
    drawWait(card, refusal !== null);
  }

  function show(card: Card): void {
    if (!frame) return;
    card.drawn = frame.build(card.id);
    putBack(card);
    place(card);
    draw(card);
  }

  function takeHeld(card: Card): void {
    card.held = host.held().items.has(card.id);
  }

  function change(id: string, run: (card: Card) => void): CardHandle | null {
    const card = cards.get(id);
    if (!card) return null;
    run(card);
    draw(card);
    return handle(card);
  }

  function fold(id: string, folded: boolean): CardHandle | null {
    const card = cards.get(id);
    if (!card) return null;
    if (isFolded(id) !== folded) foldAll([id], folded);
    return handle(card);
  }

  function foldAll(changed: readonly string[], folded: boolean): void {
    if (changed.length === 0) return;
    const kept = { ...host.memory.read().cards };
    const ids = new Set(changed);
    const rest = Object.entries(kept).filter(([id]) => !ids.has(id));
    const added = folded ? [...ids].map((id) => [id, true] as const) : [];
    host.memory.change({ cards: Object.fromEntries([...rest, ...added]) });
    for (const id of changed) {
      const card = cards.get(id);
      if (card) draw(card);
    }
    if (!folded) frame?.quotes.shown();
    changed.forEach((id, at) => {
      host.folded(id, folded, at < changed.length - 1);
    });
  }

  function close(id: string): void {
    const card = cards.get(id);
    if (!card) return;
    draw(card);
    if (card.drawn?.isCloseable()) host.close(id);
  }

  function remove(card: Card): boolean {
    if (holds(card.drawn?.node)) return false;
    card.drawn?.closeMenu();
    if (card.drawn && card.stands !== null) frame?.orders[card.stands].drop(card.drawn.node);
    card.drawn?.node.remove();
    count(card, NO_CARDS);
    cards.delete(card.id);
    following.delete(card);
    moves.delete(card);
    host.changed("record");
    return true;
  }

  return {
    paneForItem,
    tally: () => recount(tally, NO_CARDS, comingTally),
    coming: () => comingTally,
    expectCards: (items) => {
      const before = new Map(coming);
      coming.clear();
      comingTally = NO_CARDS;
      const fresh = items.filter(({ id }) => !cards.has(id) && !before.has(id)).length;
      let next = (sequence += fresh);
      for (const item of items) {
        if (cards.has(item.id)) continue;
        const share = shareOf(newCard(item, 0));
        coming.set(item.id, { item, share, sequence: before.get(item.id)?.sequence ?? next-- });
        comingTally = recount(comingTally, NO_CARDS, share);
      }
      host.changed("tally");
    },
    upsertCard: (item) => {
      validateItem(item);
      const known = cards.get(item.id);
      const expected = comesNoMore(item.id);
      const card = known ?? newCard(item, expected?.sequence ?? (sequence += 1));
      cards.set(item.id, card);
      card.item = item;
      card.named = null;
      takeHeld(card);
      settle(card);
      if (known) {
        place(card);
        draw(card);
      } else show(card);
      host.changed("record");
      return handle(card);
    },
    setCardState: (id, state) => {
      if (!isItemState(state)) throw new Error("setCardState: unknown state " + String(state));
      const card = cards.get(id);
      if (!card) return null;
      card.named = state;
      card.item = { ...card.item, state };
      takeHeld(card);
      settle(card);
      place(card);
      draw(card);
      host.changed("tally");
      return handle(card);
    },
    removeCard: (id) => {
      const card = cards.get(id);
      if (card) return remove(card);
      if (comesNoMore(id)) host.changed("tally");
      return false;
    },
    releaseCard: (id, tab) => {
      if (!isTabName(tab)) throw new Error("releaseCard: unknown tab " + String(tab));
      const card = cards.get(id);
      if (!card || (paneForItem(card.item) !== tab && host.isStored(id))) return false;
      return remove(card);
    },
    refreshCard: (id) => change(id, () => undefined),
    setCardNotice: (id, text) =>
      change(id, (card) => {
        card.notice = text || null;
      }),
    setAgentMessage: (id, reply) =>
      change(id, (card) => {
        card.message = reply && messageOf(reply);
      }),
    setCardBadge: (id, failure) =>
      change(id, (card) => {
        card.badges = [...card.badges.filter((badge) => badge.code !== failure.code), failure];
      }),
    clearCardBadge: (id, code) => {
      const card = cards.get(id);
      if (!card?.badges.some((badge) => badge.code === code)) return false;
      card.badges = card.badges.filter((badge) => badge.code !== code);
      draw(card);
      return true;
    },
    cardBadges: (id) => {
      const card = cards.get(id);
      return card ? withRefusal(card.badges, refusalOf(id)) : [];
    },
    setRefusalSource: (ask) => {
      askRefusal = ask;
      cards.forEach(draw);
    },
    attachCardNode: (id, node) => {
      const card = cards.get(id);
      return card && attach(card, node, holds) ? handle(card) : null;
    },
    prependCardNode: (id, node) => {
      const card = cards.get(id);
      if (!card) return null;
      prepend(card, node);
      return handle(card);
    },
    attachCardContinuation: (id, node) => {
      const card = cards.get(id);
      if (!card) return null;
      attachAfter(card, node);
      return handle(card);
    },
    detachCardNode: (id, node) => {
      const card = cards.get(id);
      if (!card) return false;
      detach(card, node);
      return true;
    },
    getCard: (id) => {
      const card = cards.get(id);
      return card ? factsOf(card) : null;
    },
    cardNode: (id) => cards.get(id)?.drawn?.node ?? null,
    cardBody: (id) => cards.get(id)?.drawn?.body ?? null,
    cardIds: () => [...cards.keys()],
    countFor: (tab) => tally[tab],
    cardWait: (id) => {
      const card = cards.get(id);
      if (!card) return NOT_WAITING;
      return cardWait(card.item, { ...host.facts(), refused: refusalOf(id) !== null, held: host.held().items.has(id) });
    },
    holdsFocus: (id) => holds(cards.get(id)?.drawn?.node),
    focusedCardId: () => {
      const id = frame?.shadow.activeElement?.closest("[data-card-id]")?.getAttribute("data-card-id") ?? null;
      return id !== null && cards.has(id) ? id : null;
    },
    isCardCollapsed: isFolded,
    collapsedCardIds: () => Object.keys(host.memory.read().cards),
    setCardCollapsed: fold,
    setCardsCollapsed: (tab, folded) => {
      const changed = [...cards.values(), ...coming.values()]
        .filter(({ item }) => paneForItem(item) === tab && isFolded(item.id) !== folded)
        .map(({ item }) => item.id);
      foldAll(changed, folded);
      return changed;
    },
    redraw: () => {
      cards.forEach(draw);
    },
    drawWaiting: () => {
      for (const card of [...following]) {
        const before = stateOf(card);
        card.named = null;
        takeHeld(card);
        if (stateOf(card) === before) {
          drawWait(card, refusalOf(card.id) !== null);
          continue;
        }
        const { open } = tally;
        settle(card);
        draw(card);
        if (tally.open !== open) host.changed("tally");
      }
    },
    mount: (shadow, panes, popovers) => {
      const doc = shadow.ownerDocument;
      const view = doc.defaultView;
      const quotes = createQuoteWatch((run) => view?.requestAnimationFrame(run));
      frame = {
        shadow,
        orders: { active: createPaneOrder(panes.active), done: createPaneOrder(panes.done) },
        quotes,
        press: createPressWatch(doc, shadow, placeWaiting),
        build: (id) =>
          createCardNode(doc, shadow, popovers, id, {
            fold: (each) => fold(each, !isFolded(each)),
            activate: (each) => {
              host.activate(each);
            },
            close,
            quoteChanged: (quote) => {
              quotes.changed(quote);
            }
          })
      };
      cards.forEach(show);
    },
    unmount: () => {
      frame?.quotes.stop();
      frame?.press.stop();
      frame = null;
      moves.clear();
      for (const card of cards.values()) {
        card.drawn = null;
        card.stands = null;
      }
    },
    widthChanged: () => {
      for (const card of cards.values()) if (card.drawn) frame?.quotes.changed(card.drawn.quote);
    },
    focusLeft: placeWaiting,
    paneShown: () => {
      frame?.quotes.shown();
    }
  };
}
