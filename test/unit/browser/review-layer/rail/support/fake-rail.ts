/*
 * read-when: Testing what a tab of the rail asks of the rail.
 */

import type { Item } from "../../../../../../src/contract/record.ts";
import type { Failure } from "../../../../../../src/contract/failures.ts";
import type { CardHandle, Rail } from "../../../../../../src/browser/review-layer/rail/rail-types.ts";
import { asElement, asFake, FakeNode } from "./fake-dom.ts";
import type { FakePage } from "./fake-dom.ts";

export type FakeRailSurface = Pick<
  Rail,
  | "ensureStyleSheet" | "batchCards" | "upsertCard" | "attachCardNode" | "detachCardNode" | "releaseCard"
  | "cardNode" | "isHeld" | "nudgeRefusal" | "failures"
>;

export interface FakeRail {
  readonly rail: FakeRailSurface;
  readonly calls: string[];
  readonly raised: Failure[];
  readonly pane: FakeNode;
  held: boolean;
  card(id: string): FakeNode | null;
  remove(id: string): void;
}

export function fakeRail(page: FakePage): FakeRail {
  const cards = new Map<string, FakeNode>();
  const calls: string[] = [];
  const raised: Failure[] = [];
  const pane = page.body.appendChild(page.createElement("div"));
  let sheet: FakeNode | null = null;

  function handle(id: string): CardHandle {
    return { id, node: null, body: null, holdsFocus: () => false };
  }
  function cardFor(id: string): FakeNode {
    const held = cards.get(id);
    if (held) return held;
    const made = page.createElement("article");
    pane.appendChild(made);
    cards.set(id, made);
    return made;
  }

  const world: FakeRail = {
    calls,
    raised,
    pane,
    held: false,
    card: (id) => cards.get(id) ?? null,
    remove: (id) => {
      cards.get(id)?.remove();
      cards.delete(id);
    },
    rail: {
      ensureStyleSheet: () => {
        sheet ??= page.createElement("style");
        return null;
      },
      batchCards: (run) => {
        calls.push("batch");
        return run();
      },
      upsertCard: (item: Item) => {
        calls.push("upsert " + item.id);
        cardFor(item.id);
        return handle(item.id);
      },
      attachCardNode: (id, node) => {
        calls.push("attach " + id);
        cardFor(id).appendChild(asFake(node));
        return handle(id);
      },
      detachCardNode: (id, node) => {
        calls.push("detach " + id);
        const fake = asFake(node);
        if (fake.parentNode === null) return false;
        fake.remove();
        return true;
      },
      releaseCard: (id, tab) => {
        calls.push("release " + id + " " + tab);
        return true;
      },
      cardNode: (id) => {
        const held = cards.get(id);
        return held ? asElement(held) : null;
      },
      isHeld: () => world.held,
      nudgeRefusal: () => {
        calls.push("nudge");
        return true;
      },
      failures: {
        add: (failure) => {
          raised.push(failure);
          return null;
        },
        dismiss: () => false,
        clear: () => false,
        isDismissed: () => false,
        list: () => [],
        count: () => raised.length
      }
    }
  };
  return world;
}
