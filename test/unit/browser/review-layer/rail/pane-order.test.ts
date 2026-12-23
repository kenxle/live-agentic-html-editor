/*
 * read-when: A test of the order of the cards in a pane fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { standsBefore } from "../../../../../src/browser/review-layer/rail/card-place.ts";
import { createPaneOrder } from "../../../../../src/browser/review-layer/rail/pane-order.ts";
import type { OrderedNode, OrderedPane, PaneOrder, PlacedNode } from "../../../../../src/browser/review-layer/rail/pane-order.ts";

export function domTypesFit(pane: HTMLElement): PaneOrder {
  return createPaneOrder(pane);
}

interface FakeNode extends OrderedNode {
  readonly name: string;
  parentNode: FakePane | null;
  nextSibling: FakeNode | null;
}
interface FakePane extends OrderedPane<FakeNode> {
  readonly children: FakeNode[];
  inserts: number;
}

function link(pane: FakePane): void {
  pane.children.forEach((node, at) => {
    node.parentNode = pane;
    node.nextSibling = pane.children[at + 1] ?? null;
  });
}

function fakePane(): FakePane {
  const pane: FakePane = {
    children: [],
    inserts: 0,
    insertBefore: (node, before) => {
      pane.inserts += 1;
      const from = pane.children.indexOf(node);
      if (from !== -1) pane.children.splice(from, 1);
      const to = before === null ? pane.children.length : pane.children.indexOf(before);
      pane.children.splice(to, 0, node);
      link(pane);
    }
  };
  return pane;
}

const nodeNamed = (name: string): FakeNode => ({ name, parentNode: null, nextSibling: null });
const names = (pane: FakePane): string => pane.children.map((node) => node.name).join("");
const card = (node: FakeNode, at: number, sequence: number): PlacedNode<FakeNode> => ({ node, at, sequence });

function remove(pane: FakePane, node: FakeNode): void {
  pane.children.splice(pane.children.indexOf(node), 1);
  node.parentNode = null;
  node.nextSibling = null;
  link(pane);
}

test("newest activity first, and between equals the card made later", () => {
  const pane = fakePane();
  const order = createPaneOrder(pane);
  order.place(card(nodeNamed("a"), 10, 1));
  order.place(card(nodeNamed("b"), 30, 2));
  order.place(card(nodeNamed("c"), 20, 3));
  order.place(card(nodeNamed("d"), 20, 4));
  order.place(card(nodeNamed("e"), -Infinity, 5));
  assert.equal(names(pane), "bdcae");
});

test("a card in its place is not touched, and a wrong one moves with one insert", () => {
  const pane = fakePane();
  const order = createPaneOrder(pane);
  const nodes = ["a", "b", "c", "d"].map(nodeNamed);
  nodes.forEach((node, at) => order.place(card(node, 100 - at, at)));
  pane.inserts = 0;
  nodes.forEach((node, at) => {
    assert.equal(order.place(card(node, 100 - at, at)), false);
  });
  const [, , third] = nodes;
  assert.ok(third);
  assert.equal(order.place(card(third, 98.5, 2)), false, "newer, but still between its neighbors");
  assert.equal(pane.inserts, 0);
  assert.equal(order.place(card(third, 200, 2)), true);
  assert.equal(pane.inserts, 1);
  assert.equal(names(pane), "cabd");
});

test("something the page of cards does not know is stepped over, as the old rail did", () => {
  const pane = fakePane();
  const order = createPaneOrder(pane);
  const first = nodeNamed("a");
  order.place(card(first, 10, 1));
  pane.insertBefore(nodeNamed("-"), null);
  assert.equal(order.place(card(first, 10, 1)), true, "the last card stands last");
  assert.equal(names(pane), "-a");
  assert.equal(order.place(card(first, 10, 1)), false);
});

test("a dropped card leaves the others comparing with each other, and an unknown one drops nothing", () => {
  const pane = fakePane();
  const order = createPaneOrder(pane);
  const [a, b, c] = ["a", "b", "c"].map(nodeNamed);
  assert.ok(a && b && c);
  order.place(card(a, 30, 1));
  order.place(card(b, 20, 2));
  order.place(card(c, 10, 3));
  order.drop(b);
  remove(pane, b);
  order.drop(nodeNamed("z"));
  assert.equal(order.place(card(c, 10, 3)), false);
  assert.equal(order.place(card(c, 40, 3)), true);
  assert.equal(names(pane), "ca");
});

test("a waiting card does not disturb the others, and lands where a plain sort puts it", () => {
  let seed = 7;
  const random = (below: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  for (let run = 0; run < 40; run += 1) {
    const pane = fakePane();
    const order = createPaneOrder(pane);
    const cards: { readonly node: FakeNode; at: number; readonly sequence: number }[] = Array.from(Array(12).keys(), (at) => ({ node: nodeNamed(String.fromCharCode(97 + at)), at: random(50), sequence: at }));
    for (const each of cards) order.place({ ...each });
    const held = cards[random(cards.length)];
    assert.ok(held);
    for (let step = 0; step < 60; step += 1) {
      const moved = cards[random(cards.length)];
      assert.ok(moved);
      moved.at = random(50);
      if (moved !== held) order.place({ ...moved });
      const others: readonly { readonly node: FakeNode }[] = cards.filter((each) => each !== held).sort((one, two) => (standsBefore(one, two) ? -1 : 1));
      const drawn: string = names(pane).replace(held.node.name, "");
      assert.equal(drawn, others.map((each) => each.node.name).join(""), "the others are in order around it");
    }
    order.place({ ...held });
    const plain = [...cards].sort((one, two) => (standsBefore(one, two) ? -1 : 1));
    assert.equal(names(pane), plain.map((each) => each.node.name).join(""));
  }
});

test("placing a card that is in its place looks at its neighbors, however many cards there are", () => {
  const looks = (count: number): number => {
    const pane = fakePane();
    const order = createPaneOrder(pane);
    const cards = Array.from(Array(count).keys(), (at) => card(nodeNamed(String(at)), count - at, at));
    let read = 0;
    const watched = cards.map((each) => ({
      ...each,
      get at() {
        read += 1;
        return each.at;
      }
    }));
    for (const each of watched) order.place(each);
    read = 0;
    const middle = watched[count / 2];
    assert.ok(middle);
    order.place(card(middle.node, middle.at, middle.sequence));
    return read;
  };
  assert.ok(looks(1000) <= looks(100) + 8, String(looks(100)) + " and " + String(looks(1000)));
});
