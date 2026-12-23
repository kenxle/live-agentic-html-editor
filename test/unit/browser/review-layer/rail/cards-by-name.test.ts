/*
 * read-when: A notice, a badge or a clash that comes during a load is not on its card, or is slow to come.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createCardsByName } from "../../../../../src/browser/review-layer/rail/cards-by-name.ts";

function world(...inAlready: readonly string[]) {
  const isIn = new Set(inAlready);
  const calls: string[] = [];
  const state = { broken: "" };
  const note = (what: string) => (id: string): null => {
    calls.push(what + " " + id);
    if (state.broken === what + " " + id) throw new Error(what + " broke");
    return null;
  };
  const cards = createCardsByName(
    {
      upsertCard: (item) => {
        calls.push("card " + item.id);
        return { id: item.id, node: null, body: null, holdsFocus: () => false };
      },
      setCardState: note("state"),
      setCardNotice: note("notice"),
      setCardBadge: note("badge"),
      attachCardNode: note("node")
    },
    {
      isIn: (id) => isIn.has(id),
      letIn: (ids) => {
        const fresh = ids.filter((id) => !isIn.has(id));
        if (fresh.length > 0) calls.push("let in " + fresh.join(" "));
        for (const id of fresh) isIn.add(id);
      }
    }
  );
  return { cards, calls, state };
}

test("whatever is said about a card lets it in first", () => {
  const { cards, calls } = world();
  cards.setCardNotice("a", "said once");
  cards.setCardState("a", "ready");
  assert.deepEqual(calls, ["let in a", "notice a", "state a"]);
});

test("what is said together comes after one letting in, in its own order", () => {
  const { cards, calls } = world("known");
  cards.together(() => {
    cards.setCardNotice("a", "one");
    cards.setCardNotice("known", "at once");
    cards.setCardNotice("b", "two");
    cards.setCardState("a", "ready");
  });
  assert.deepEqual(calls, ["notice known", "let in a b a", "notice a", "notice b", "state a"]);
  cards.setCardNotice("c", "after");
  assert.deepEqual(calls.slice(-2), ["let in c", "notice c"]);
});

test("a pass that fails still says what it had found, and its error goes on", () => {
  const { cards, calls } = world();
  assert.throws(() => {
    cards.together(() => {
      cards.setCardNotice("a", "one");
      throw new Error("the pass broke");
    });
  }, /the pass broke/);
  assert.deepEqual(calls, ["let in a", "notice a"]);
});

test("one card that cannot be written to does not keep the others from hearing", () => {
  const { cards, calls, state } = world();
  state.broken = "notice a";
  assert.throws(() => {
    cards.together(() => {
      cards.setCardNotice("a", "one");
      cards.setCardNotice("b", "two");
    });
  }, /notice broke/);
  assert.deepEqual(calls.at(-1), "notice b");
});
